import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import { PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { computeDualMarketSignals } from '../src/utils/taMetrics.js';
import {
  DUAL_INVEST_STORAGE_KEY,
  buildBuyLowExecutionTicket,
  computeDailyDualDecision,
  createDefaultDualInvestState,
  normalizeDualInvestState,
} from '../src/utils/dualInvestEngine.js';

function makeCalmSignals() {
  return {
    BTC: computeDualMarketSignals({}, { price: 50177, change24h: 0.4, high24h: 51000, low24h: 49500 }, 'BTC'),
    ETH: computeDualMarketSignals({}, { price: 1505, change24h: 0.5, high24h: 1530, low24h: 1480 }, 'ETH'),
  };
}

test('1. Default allowLowGapDeepOverride=false blocks ETH (<15% gap), while opt-in unlock opens single deep tranche only', () => {
  const nowMs = Date.parse('2026-12-11T22:45:00+08:00');
  const prices = {
    BTC: { price: 50177, change24h: 0.4, high24h: 51000, low24h: 49500, source: 'ws' },
    ETH: { price: 1505, change24h: 0.5, high24h: 1530, low24h: 1480, source: 'ws' },
  };
  const signals = makeCalmSignals();

  const locked = computeDailyDualDecision({
    prices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: RADAR_EVENTS,
    nowMs,
    marketSignals: signals,
    allowLowGapDeepOverride: false,
  });

  assert.equal(locked.allowLowGapDeepOverride, false);
  assert.equal(locked.hasLowGapUnlockCandidate, true);
  assert.equal(locked.coins.ETH.lowGapGuard, true);
  assert.equal(locked.coins.ETH.isSkipped, true);
  assert.equal(locked.coins.ETH.principalUsd, 0);

  const unlocked = computeDailyDualDecision({
    prices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: RADAR_EVENTS,
    nowMs,
    marketSignals: signals,
    allowLowGapDeepOverride: true,
  });

  assert.equal(unlocked.allowLowGapDeepOverride, true);
  assert.equal(unlocked.coins.BTC.isSkipped, true, 'BTC (100% filled) stays skipped even when unlocked');
  assert.equal(unlocked.coins.ETH.isLowGapDeepUnlocked, true);
  assert.equal(unlocked.coins.ETH.isSkipped, false);
  assert.equal(unlocked.coins.ETH.tranches.length, 1, 'Low-gap unlock must only emit single deep defense leg');
  const leg = unlocked.coins.ETH.tranches[0];
  assert.equal(leg.role, 'far');
  assert.equal(leg.label, '低缺口深水單檔');
  assert.ok(leg.strikePrice <= 1360, `ETH deep strike (${leg.strikePrice}) must respect active $1,360 order`);
  assert.ok(leg.strikePrice < 1505);
  assert.equal(leg.strikePrice % 5, 0);
  assert.ok(leg.principalUsd >= 10);
});

test('2. Low-gap unlock NEVER bypasses Tier-1 macro lock or 3-rule falling-knife breaker', () => {
  const prices = {
    BTC: { price: 50177, change24h: 0.4, high24h: 51000, low24h: 49500, source: 'ws' },
    ETH: { price: 1505, change24h: 0.5, high24h: 1530, low24h: 1480, source: 'ws' },
  };
  // 2026-12-10 20:00 CST sits inside CPI Tier-1 lock window
  const macroNow = Date.parse('2026-12-10T20:00:00+08:00');
  const macroLocked = computeDailyDualDecision({
    prices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: RADAR_EVENTS,
    nowMs: macroNow,
    marketSignals: makeCalmSignals(),
    allowLowGapDeepOverride: true,
    allowTier1DeepOverride: false,
  });
  assert.equal(macroLocked.regimeId, 'tier1_macro_lock');
  assert.equal(macroLocked.coins.ETH.isSkipped, true);
  assert.equal(macroLocked.coins.ETH.principalUsd, 0);

  // Severe daily crash triggers falling-knife circuit breaker
  const crashSignals = {
    BTC: computeDualMarketSignals({}, { price: 47000, change24h: -5.5, high24h: 50000, low24h: 46800 }, 'BTC'),
    ETH: computeDualMarketSignals({}, { price: 1400, change24h: -6.5, high24h: 1510, low24h: 1390 }, 'ETH'),
  };
  const knifeLocked = computeDailyDualDecision({
    prices: {
      BTC: { price: 47000, change24h: -5.5, high24h: 50000, low24h: 46800, source: 'ws' },
      ETH: { price: 1400, change24h: -6.5, high24h: 1510, low24h: 1390, source: 'ws' },
    },
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-11T22:45:00+08:00'),
    marketSignals: crashSignals,
    allowLowGapDeepOverride: true,
  });
  assert.equal(knifeLocked.regimeId, 'knife_circuit_breaker');
  assert.equal(knifeLocked.coins.ETH.isSkipped, true);
  assert.equal(knifeLocked.coins.ETH.principalUsd, 0);
});

test('3. buildBuyLowExecutionTicket enforces live strikePrice < spot, tick alignment, $10 floor, and privacyMode masking', () => {
  const invalidAboveSpot = buildBuyLowExecutionTicket({
    sym: 'ETH',
    strikePrice: 1520,
    principalUsd: 35,
    spot: 1505,
  });
  assert.equal(invalidAboveSpot.ok, false);

  const belowFloor = buildBuyLowExecutionTicket({
    sym: 'ETH',
    strikePrice: 1360,
    principalUsd: 8.5,
    spot: 1505,
  });
  assert.equal(belowFloor.ok, false);

  const validMasked = buildBuyLowExecutionTicket({
    sym: 'ETH',
    strikePrice: 1363, // aligns to 1360 tick
    principalUsd: 31.92,
    aprPct: 100,
    spot: 1505,
    settlementLabel: '2026-12-12 16:00 CST',
    trancheLabel: '低缺口深水單檔',
    privacyMode: true,
  });
  assert.equal(validMasked.ok, true);
  assert.equal(validMasked.strikePrice, 1360);
  assert.ok(validMasked.clipboardText.includes('•••••'));
  assert.equal(validMasked.clipboardText.includes('31.92'), false);

  const normalized = normalizeDualInvestState({
    schemaVersion: 3,
    autoDecision: { allowLowGapDeepOverride: true },
  });
  assert.equal(normalized.autoDecision.allowLowGapDeepOverride, true);
});

test('4. Vite SSR renders DualInvestmentPanel cleanly with low-gap deep unlock enabled and privacyMode masking', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const panelMod = await vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx');
    const state = createDefaultDualInvestState();
    state.autoDecision.allowLowGapDeepOverride = true;

    const memStore = new Map([[DUAL_INVEST_STORAGE_KEY, JSON.stringify(state)]]);
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };

    try {
      const html = renderToStaticMarkup(
        React.createElement(panelMod.default, {
          prices: {
            BTC: { price: 50177, change24h: 0.4, high24h: 51000, low24h: 49500, source: 'ws' },
            ETH: { price: 1505, change24h: 0.5, high24h: 1530, low24h: 1480, source: 'ws' },
          },
          portfolio: PORTFOLIO_BASELINE,
          radarEvents: RADAR_EVENTS,
          privacyMode: true,
          nowMsOverride: Date.parse('2026-12-11T22:45:00+08:00'),
        })
      );

      assert.ok(html.includes('低缺口深水低買解鎖'));
      assert.ok(html.includes('已解鎖深水低買'));
      assert.ok(html.includes('低缺口深水單檔'));
      assert.ok(html.includes('複製下單參數'));
      assert.ok(html.includes('執行並記錄此單'));
      assert.equal(html.includes('1,399'), false, 'privacyMode must mask cash balance');
      assert.equal(html.includes('NaN'), false);
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});
