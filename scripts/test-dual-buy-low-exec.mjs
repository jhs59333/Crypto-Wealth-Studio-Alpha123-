import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import { PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { computeDualMarketSignals } from '../src/utils/taMetrics.js';
import {
  DEFAULT_YIELD_DEFENSE_CAP_BY_SYM,
  DUAL_INVEST_STORAGE_KEY,
  buildBuyLowExecutionTicket,
  computeDailyDualDecision,
  createDefaultDualInvestState,
  normalizeDualInvestState,
} from '../src/utils/dualInvestEngine.js';
import { runDualDigest } from './notify-dual-invest-digest.mjs';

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

test('5. Stage 39: Extreme Deep-Water Yield-Defense mode (default ON, per-coin caps, Tier-2 halving, hard safety locks & TG digest)', async () => {
  const def = createDefaultDualInvestState();
  assert.equal(def.autoDecision.yieldDefenseEnabled, true);
  assert.deepEqual(def.autoDecision.yieldDefenseCapBySym, DEFAULT_YIELD_DEFENSE_CAP_BY_SYM);

  const nowMs = Date.parse('2026-12-11T22:45:00+08:00');
  const calmPrices = {
    BTC: { price: 49115, change24h: 0.2, high24h: 50000, low24h: 48200, source: 'ws' },
    ETH: { price: 1615, change24h: 1.1, high24h: 1630, low24h: 1560, source: 'ws' },
  };
  const calmSignals = {
    BTC: computeDualMarketSignals({}, calmPrices.BTC, 'BTC'),
    ETH: computeDualMarketSignals({}, calmPrices.ETH, 'ETH'),
  };

  // Both BTC (dust-full) and ETH (<15% gap) activate Yield-Defense at exact extreme deep line
  const ydDec = computeDailyDualDecision({
    prices: calmPrices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [],
    nowMs,
    marketSignals: calmSignals,
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 100, ETH: 100 },
  });
  for (const sym of ['BTC', 'ETH']) {
    const c = ydDec.coins[sym];
    assert.equal(c.isYieldDefense, true, `${sym} should enter Yield-Defense`);
    assert.equal(c.isSkipped, false);
    assert.equal(c.principalUsd, 100);
    assert.equal(c.tranches.length, 1);
    assert.equal(c.tranches[0].label, '極端深水收息單檔');
    assert.equal(c.tranches[0].strikePrice, c.referenceStrikes.deep.strikePrice);
    assert.ok(c.tranches[0].strikePrice < calmPrices[sym].price);
  }
  assert.equal(ydDec.coins.BTC.isDustFull, true);
  assert.equal(ydDec.coins.BTC.tranches[0].strikePrice % 250, 0);
  assert.equal(ydDec.coins.ETH.tranches[0].strikePrice % 5, 0);

  // BTC=0 pauses BTC cleanly with target-filled reason (never low-gap <15% text)
  const btcZero = computeDailyDualDecision({
    prices: calmPrices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [],
    nowMs,
    marketSignals: calmSignals,
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 0, ETH: 100 },
  });
  assert.equal(btcZero.coins.BTC.isSkipped, true);
  assert.equal(btcZero.coins.BTC.isYieldDefense, false);
  assert.equal(btcZero.coins.BTC.skipReason.includes('剩餘缺口低於 15%'), false);
  assert.equal(btcZero.coins.ETH.isYieldDefense, true);
  assert.equal(btcZero.coins.ETH.principalUsd, 100);

  // Tier-2 macro halves caps ($100 -> $50)
  const tier2Dec = computeDailyDualDecision({
    prices: calmPrices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [
      { id: 't2-ism', title: '美國 ISM 服務業 PMI', targetIso: '2026-12-12T10:00:00+08:00', level: 'Tier-2' },
    ],
    nowMs,
    marketSignals: calmSignals,
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 100, ETH: 100 },
  });
  assert.equal(tier2Dec.regimeId, 'macro_caution');
  assert.equal(tier2Dec.coins.BTC.principalUsd, 50);
  assert.equal(tier2Dec.coins.ETH.principalUsd, 50);

  // Tier-1 lock & falling-knife breaker STILL strictly block Yield-Defense
  const tier1Dec = computeDailyDualDecision({
    prices: calmPrices,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [
      { id: 't1-cpi', title: '美國 CPI 消費者物價指數', targetIso: '2026-12-12T10:00:00+08:00', level: '一級通膨催化劑' },
    ],
    nowMs,
    marketSignals: calmSignals,
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 100, ETH: 100 },
  });
  assert.equal(tier1Dec.coins.BTC.isSkipped, true);
  assert.equal(tier1Dec.coins.ETH.isSkipped, true);
  assert.equal(tier1Dec.coins.BTC.principalUsd, 0);

  // TG digest reflects 極端深水收息 in calm window & masks money in privacyMode
  const digestCalm = await runDualDigest({
    window: '2230',
    dryRun: true,
    nowMs,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [],
    prices: calmPrices,
    marketSignals: calmSignals,
    privacyMode: false,
  });
  assert.ok(digestCalm.message.body.includes('極端深水收息 $100.00 U'));

  const digestPriv = await runDualDigest({
    window: '2230',
    dryRun: true,
    nowMs,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [],
    prices: calmPrices,
    marketSignals: calmSignals,
    privacyMode: true,
  });
  assert.ok(digestPriv.message.body.includes('極端深水收息 •••••'));
  assert.equal(digestPriv.message.body.includes('$100.00'), false);

  // SSR privacy check: cap inputs render as type="password" in privacyMode
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const panelMod = await vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx');
    const html = renderToStaticMarkup(
      React.createElement(panelMod.default, {
        prices: calmPrices,
        portfolio: PORTFOLIO_BASELINE,
        radarEvents: [],
        privacyMode: true,
        nowMsOverride: nowMs,
      })
    );
    assert.ok(html.includes('極端深水純收息模式'));
    assert.ok(html.includes('type="password"'));
    assert.ok(html.includes('極端深水收息單輪上限'));
    assert.equal(html.includes('1,399'), false);
    assert.equal(html.includes('NaN'), false);
  } finally {
    await vite.close();
  }
});
