import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import { PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';
import { computeDualMarketSignals } from '../src/utils/taMetrics.js';
import { buildDailyAutopilotActions } from '../src/utils/autopilotEngine.js';
import { applyReconciledDualRows } from '../src/utils/exchangeCsvReconciler.js';
import { mergeSyncPayloads } from '../src/utils/gistSync.js';
import { runDualDigest } from './notify-dual-invest-digest.mjs';
import {
  DUAL_INVEST_STORAGE_KEY,
  applyDualSettlementToPortfolio,
  buildSellHighExecutionTicket,
  computeDailyDualDecision,
  computeSellHighGuard,
  computeSellHighMinFairApr,
  createDefaultDualInvestState,
  evaluateCycle16hTrend,
  evaluateTwapSettlement,
  getDailySettlementSlot,
  getPostExerciseStatus,
  normalizeDualInvestState,
  settleDualInvestRecord,
} from '../src/utils/dualInvestEngine.js';

function makeHourlyCandlesEndingAt({ endMs, count = 72, startPrice = 60000, stepPerBar = 0, range = 300 }) {
  const arr = [];
  const startMs = endMs - (count - 1) * 3600_000;
  for (let i = 0; i < count; i += 1) {
    const p = Math.max(1, startPrice + stepPerBar * i);
    arr.push({
      ts: startMs + i * 3600_000,
      open: p,
      high: p + range * 0.5,
      low: Math.max(0.5, p - range * 0.5),
      close: p,
      volume: 100 + (i % 5) * 10,
    });
  }
  return arr;
}

function make4hCandlesEndingAt({ endMs, count = 60, startPrice = 60000, stepPerBar = 0, range = 700 }) {
  const arr = [];
  const startMs = endMs - (count - 1) * 4 * 3600_000;
  for (let i = 0; i < count; i += 1) {
    const p = Math.max(1, startPrice + stepPerBar * i);
    arr.push({
      ts: startMs + i * 4 * 3600_000,
      open: p,
      high: p + range * 0.5,
      low: Math.max(0.5, p - range * 0.5),
      close: p,
      volume: 400,
    });
  }
  return arr;
}

test('1. computeDualMarketSignals extracts 16:00 CST anchor drift, EMAs, and 4H swing structure', () => {
  // 2026-12-16 22:00 CST -> latest 16:00 CST anchor is 2026-12-16 16:00 CST
  const nowMs = Date.parse('2026-12-16T22:00:00+08:00');
  const anchor16Ms = Date.parse('2026-12-16T16:00:00+08:00');
  const k1h = makeHourlyCandlesEndingAt({ endMs: nowMs, count: 72, startPrice: 62000, stepPerBar: -40, range: 250 });
  const k4h = make4hCandlesEndingAt({ endMs: nowMs, count: 60, startPrice: 65000, stepPerBar: -100, range: 600 });
  const spot = k1h[k1h.length - 1].close;

  const sig = computeDualMarketSignals(
    { '1H': k1h, '4H': k4h },
    { price: spot, change24h: -2.2, high24h: spot + 1400, low24h: spot - 200 },
    'BTC',
    { nowMs }
  );

  const expectedAnchorBar = k1h.find((b) => b.ts === anchor16Ms);
  assert.ok(expectedAnchorBar, 'test fixture must contain exact 16:00 CST candle');
  assert.equal(sig.cycle16h.anchorSource, '1h_16h_cst');
  assert.ok(Math.abs(sig.cycle16h.anchor16hPrice - expectedAnchorBar.open) < 1);
  assert.ok(sig.cycle16h.since16hReturnPct < 0, 'declining candles since 16:00 CST should yield negative drift');
  assert.equal(sig.structure4h, 'lh_ll');
  assert.ok(sig.ema4h.spreadPct < 0);
  assert.ok(sig.ema1h.spreadPct < 0);
  assert.ok(sig.rsi4h < 45);
});

test('2. Automated 16:00->16:00 CST trend classifier handles bear_breakdown, bear_drift, range_neutral, bull_rebound & ETH contagion', () => {
  const nowMs = Date.parse('2026-12-16T22:30:00+08:00');

  // Bearish downtrend with falling 4H structure & negative drift since 16:00 CST
  const bear1h = makeHourlyCandlesEndingAt({ endMs: nowMs, count: 72, startPrice: 62500, stepPerBar: -45, range: 220 });
  const bear4h = make4hCandlesEndingAt({ endMs: nowMs, count: 60, startPrice: 65500, stepPerBar: -110, range: 500 });
  const bearSpot = bear1h[bear1h.length - 1].close;
  const bearSig = computeDualMarketSignals(
    { '1H': bear1h, '4H': bear4h },
    { price: bearSpot, change24h: -3.2, high24h: bearSpot + 1600, low24h: bearSpot - 100 },
    'BTC',
    { nowMs }
  );

  const bearTrend = evaluateCycle16hTrend({
    sym: 'BTC',
    spot: bearSpot,
    change24h: -3.2,
    signal: bearSig,
    fundingRatePct: 0.035,
  });
  assert.equal(bearTrend.regimeId, 'bear_breakdown');
  assert.ok(bearTrend.trendScore <= -38);
  assert.equal(bearTrend.trendDiscountMult, 1.2);
  assert.ok(bearTrend.expectedRange16h.bandLow < bearTrend.expectedRange16h.expectedMidPrice);
  assert.ok(bearTrend.expectedRange16h.expectedMidPrice < bearSpot);
  assert.ok(bearTrend.expectedRange16h.bandHigh > bearTrend.expectedRange16h.bandLow);

  // BTC bear_breakdown contagion penalizes calm ETH
  const ethCalmTrendWithContagion = evaluateCycle16hTrend({
    sym: 'ETH',
    spot: 1500,
    change24h: 0.0,
    signal: computeDualMarketSignals({}, { price: 1500, change24h: 0, high24h: 1520, low24h: 1480 }, 'ETH', { nowMs }),
    btcTrend: bearTrend,
  });
  assert.ok(ethCalmTrendWithContagion.components.scoreRisk <= -10);

  // Bullish rebound structure + negative funding squeeze fuel
  const bull1h = makeHourlyCandlesEndingAt({ endMs: nowMs, count: 72, startPrice: 55000, stepPerBar: 65, range: 200 });
  const bull4h = make4hCandlesEndingAt({ endMs: nowMs, count: 60, startPrice: 51000, stepPerBar: 120, range: 450 });
  const bullSpot = bull1h[bull1h.length - 1].close;
  const bullSig = computeDualMarketSignals(
    { '1H': bull1h, '4H': bull4h },
    { price: bullSpot, change24h: 3.1, high24h: bullSpot + 120, low24h: bullSpot - 1800 },
    'BTC',
    { nowMs }
  );
  const bullTrend = evaluateCycle16hTrend({
    sym: 'BTC',
    spot: bullSpot,
    change24h: 3.1,
    signal: bullSig,
    fundingRatePct: -0.02,
  });
  assert.equal(bullTrend.regimeId, 'bull_rebound');
  assert.ok(bullTrend.trendScore >= 18);
  assert.equal(bullTrend.trendDiscountMult, 1.0);
  assert.ok(bullTrend.expectedRange16h.expectedMidPrice > bullSpot);

  // Neutral range chop
  const flat1h = makeHourlyCandlesEndingAt({ endMs: nowMs, count: 72, startPrice: 58000, stepPerBar: 0, range: 250 });
  const flat4h = make4hCandlesEndingAt({ endMs: nowMs, count: 60, startPrice: 58000, stepPerBar: 0, range: 500 });
  const flatSig = computeDualMarketSignals(
    { '1H': flat1h, '4H': flat4h },
    { price: 58000, change24h: 0.1, high24h: 58400, low24h: 57600 },
    'BTC',
    { nowMs }
  );
  const rangeTrend = evaluateCycle16hTrend({
    sym: 'BTC',
    spot: 58000,
    change24h: 0.1,
    signal: flatSig,
  });
  assert.equal(rangeTrend.regimeId, 'range_neutral');

  // Bearish drift (-38 < score <= -14) widens Buy-Low strike vs neutral
  const portfolio = createDefaultPortfolioState();
  portfolio.binanceAvailableUsdt = 5000;
  portfolio.positions.BTC = { held: 0.005, avgPrice: 60000, target: 0.02 };
  portfolio.positions.ETH = { held: 0.2, avgPrice: 1700, target: 1.5 };

  const driftDec = computeDailyDualDecision({
    prices: {
      BTC: { price: 58000, change24h: -2.0, high24h: 59500, low24h: 57900, source: 'ws' },
      ETH: { price: 1600, change24h: -1.8, high24h: 1650, low24h: 1595, source: 'ws' },
    },
    portfolio,
    radarEvents: [],
    nowMs,
  });
  assert.ok(['bear_drift', 'bear_breakdown'].includes(driftDec.coins.BTC.trend16h.regimeId));
  assert.ok(driftDec.marketTrend16h);
  assert.ok(driftDec.coins.BTC.discountPct >= 2.2);
  assert.ok(driftDec.coins.ETH.discountPct >= 3.2);
});

test('3. Full Sell-High lifecycle: ticket guard, TWAP evaluator, settlement & idempotent portfolio accounting', () => {
  const fairCall = computeSellHighMinFairApr({
    spot: 64000,
    strikePrice: 66000,
    sigmaEffPct: 3.5,
    tauDays: 1,
  });
  assert.ok(fairCall.minFairAprPct >= 5);

  // Blocked below cost floor
  const blockedTicket = buildSellHighExecutionTicket({
    sym: 'BTC',
    strikePrice: 61000,
    coinQty: 0.005,
    aprPct: 120,
    spot: 60500,
    costFloorPrice: 62000,
  });
  assert.equal(blockedTicket.ok, false);

  // Valid Sell-High ticket with privacyMode masking
  const validTicket = buildSellHighExecutionTicket({
    sym: 'BTC',
    strikePrice: 65900, // ceilToTick -> 66000
    coinQty: 0.005,
    aprPct: 146,
    spot: 64000,
    costFloorPrice: 60800,
    settlementLabel: '2026-12-17 16:00 CST',
    privacyMode: true,
  });
  assert.equal(validTicket.ok, true);
  assert.equal(validTicket.strikePrice, 66000);
  assert.equal(validTicket.strikePrice % 250, 0);
  assert.ok(validTicket.clipboardText.includes('•••••'));
  assert.equal(validTicket.clipboardText.includes('0.005'), false);

  // TWAP Sell-High evaluation: >= strike => exercised, < strike => interest
  const openSh = {
    id: 'di-btc-sh-1',
    symbol: 'BTC',
    side: 'sell_high',
    outcome: 'open',
    coinQty: 0.005,
    acquiredQty: 0.005,
    principalUsd: 330,
    targetPrice: 66000,
    aprPct: 146,
    tenorDays: 1,
    dateKey: '2026-12-17',
    settlementTime: '2026-12-17 16:00 CST',
  };
  assert.equal(
    evaluateTwapSettlement(openSh, { ok: true, twapPrice: 66100, settlementDate: '2026-12-17' }).suggestedOutcome,
    'exercised'
  );
  assert.equal(
    evaluateTwapSettlement(openSh, { ok: true, twapPrice: 65200, settlementDate: '2026-12-17' }).suggestedOutcome,
    'interest'
  );

  // Settle as interest -> adds coin bonus & lowers avgPrice idempotently
  const basePortfolio = createDefaultPortfolioState();
  const settledInt = settleDualInvestRecord(openSh, 'interest', '2026-12-17T08:05:00Z');
  assert.ok(settledInt.earnedCoinQty > 0);
  const pInt = applyDualSettlementToPortfolio(basePortfolio, settledInt, '2026-12-17');
  assert.ok(pInt.positions.BTC.held > basePortfolio.positions.BTC.held);
  assert.ok(pInt.positions.BTC.avgPrice < basePortfolio.positions.BTC.avgPrice);
  assert.equal(applyDualSettlementToPortfolio(pInt, settledInt, '2026-12-17'), pInt);

  // Settle as exercised -> deducts coin qty & credits USDT proceeds idempotently
  const settledEx = settleDualInvestRecord(openSh, 'exercised', '2026-12-17T08:05:00Z');
  assert.ok(settledEx.proceedsUsd > 330);
  const pEx = applyDualSettlementToPortfolio(basePortfolio, settledEx, '2026-12-17');
  assert.ok(pEx.positions.BTC.held < basePortfolio.positions.BTC.held);
  assert.ok(pEx.binanceAvailableUsdt > basePortfolio.binanceAvailableUsdt);
  assert.equal(applyDualSettlementToPortfolio(pEx, settledEx, '2026-12-17'), pEx);
});

test('4. autopilotEngine detects dual_golden_window (principalUsd bugfix) and Vite SSR renders DualTrendRadar & Sell-High safely', async () => {
  const portfolio = createDefaultPortfolioState();
  portfolio.binanceAvailableUsdt = 5000;
  portfolio.positions.BTC = { held: 0.01, avgPrice: 55000, target: 0.03 };
  portfolio.positions.ETH = { held: 0.5, avgPrice: 1400, target: 2.0 };

  const actions = buildDailyAutopilotActions({
    portfolio,
    dualState: { records: [] },
    prices: {
      BTC: { price: 58000, change24h: 0.5, source: 'ws' },
      ETH: { price: 1650, change24h: 0.6, source: 'ws' },
    },
    radarEvents: [],
    nowMs: Date.parse('2026-12-16T22:45:00+08:00'),
    privacyMode: false,
  });
  const goldenAct = actions.find((a) => a.kind === 'dual_golden_window');
  assert.ok(goldenAct, 'dual_golden_window must trigger using principalUsd');
  assert.ok(goldenAct.detail.includes('16:00→16:00'));

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const panelMod = await vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx');
    const state = createDefaultDualInvestState();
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
            BTC: { price: 58000, change24h: -1.4, high24h: 59000, low24h: 57500, source: 'ws' },
            ETH: { price: 1650, change24h: -1.1, high24h: 1680, low24h: 1620, source: 'ws' },
          },
          portfolio: PORTFOLIO_BASELINE,
          radarEvents: RADAR_EVENTS,
          privacyMode: false,
          nowMsOverride: Date.parse('2026-12-16T22:45:00+08:00'),
        })
      );
      assert.ok(html.includes('每日 16:00 → 隔天 16:00 CST 自動趨勢判讀'));
      assert.ok(html.includes('預期明日 16:00 結算落點區間'));
      assert.ok(html.includes('折扣防護係數'));
      assert.equal(html.includes('NaN'), false);

      const maskedHtml = renderToStaticMarkup(
        React.createElement(panelMod.default, {
          prices: {
            BTC: { price: 58000, change24h: -1.4, high24h: 59000, low24h: 57500, source: 'ws' },
            ETH: { price: 1650, change24h: -1.1, high24h: 1680, low24h: 1620, source: 'ws' },
          },
          portfolio: PORTFOLIO_BASELINE,
          radarEvents: RADAR_EVENTS,
          privacyMode: true,
          nowMsOverride: Date.parse('2026-12-16T22:45:00+08:00'),
        })
      );
      assert.ok(maskedHtml.includes('•••••'));
      assert.equal(maskedHtml.includes('1,399'), false);
      assert.equal(maskedHtml.includes('60,800'), false);
      assert.equal(maskedHtml.includes('NaN'), false);

      // Unlocked Sell-High records in ledger + privacyMode zero-leak check
      const shState = createDefaultDualInvestState();
      shState.records = [
        {
          id: 'di-btc-sh-open-ssr',
          symbol: 'BTC',
          side: 'sell_high',
          coinQty: 0.0045,
          acquiredQty: 0.0045,
          earnedCoinQty: 0.000018,
          principalUsd: 297,
          targetPrice: 66000,
          aprPct: 146,
          earnedInterestUsd: 1.188,
          dateKey: '2026-12-17',
          settlementTime: '2026-12-17 16:00 CST',
          outcome: 'open',
        },
        {
          id: 'di-btc-sh-settled-ssr',
          symbol: 'BTC',
          side: 'sell_high',
          coinQty: 0.0032,
          acquiredQty: 0.000012,
          earnedCoinQty: 0.000012,
          principalUsd: 208,
          targetPrice: 65000,
          aprPct: 140,
          earnedInterestUsd: 0.78,
          dateKey: '2026-12-16',
          settlementTime: '2026-12-16 16:00 CST',
          outcome: 'interest',
        },
      ];
      memStore.set(DUAL_INVEST_STORAGE_KEY, JSON.stringify(shState));
      const shMaskedHtml = renderToStaticMarkup(
        React.createElement(panelMod.default, {
          prices: {
            BTC: { price: 64000, change24h: 2.5, high24h: 64500, low24h: 61500, source: 'ws' },
            ETH: { price: 1850, change24h: 2.0, high24h: 1870, low24h: 1780, source: 'ws' },
          },
          portfolio: PORTFOLIO_BASELINE,
          radarEvents: RADAR_EVENTS,
          privacyMode: true,
          nowMsOverride: Date.parse('2026-12-16T22:45:00+08:00'),
        })
      );
      assert.ok(shMaskedHtml.includes('高賣 Sell-High'));
      assert.ok(shMaskedHtml.includes('高賣成交換 U'));
      assert.ok(shMaskedHtml.includes('含高賣幣息'));
      assert.equal(shMaskedHtml.includes('0.00001'), false, 'privacyMode must mask sellHighCoinInterestBySym');
      assert.equal(shMaskedHtml.includes('0.00450'), false, 'privacyMode must mask open Sell-High coinQty');
      assert.equal(shMaskedHtml.includes('297.00'), false, 'privacyMode must mask open Sell-High notional');
      assert.equal(shMaskedHtml.includes('NaN'), false);
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});

test('5. Edge cases: empty/NaN inputs, 16:00 CST boundary rollover, and digest integration', async () => {
  // Empty / malformed inputs must never produce NaN
  const emptySig = computeDualMarketSignals({}, {}, 'BTC', { nowMs: NaN });
  assert.equal(emptySig.signalQuality, 'fallback');
  assert.ok(Number.isFinite(emptySig.sigmaEffPct) && emptySig.sigmaEffPct > 0);
  const emptyTrend = evaluateCycle16hTrend({ sym: 'BTC', spot: 0, change24h: NaN, signal: emptySig });
  assert.ok(Number.isFinite(emptyTrend.trendScore));
  assert.equal(emptyTrend.expectedRange16h.bandLow, 0);

  // Invalid / boundary Sell-High tickets
  assert.equal(buildSellHighExecutionTicket({ sym: 'ADA', strikePrice: 1, coinQty: 100, spot: 0.5 }).ok, false);
  assert.equal(buildSellHighExecutionTicket({ sym: 'BTC', strikePrice: 60000, coinQty: 0, spot: 59000 }).ok, false);
  assert.equal(buildSellHighExecutionTicket({ sym: 'BTC', strikePrice: 58000, coinQty: 0.01, spot: 59000 }).ok, false);

  // Exact 16:00 CST boundary: 15:59:59 uses yesterday 16:00 CST anchor; 16:00:01 switches to today 16:00 CST anchor
  const t1559 = Date.parse('2026-12-16T15:59:59+08:00');
  const t1600 = Date.parse('2026-12-16T16:00:01+08:00');
  const k1hBoundary = makeHourlyCandlesEndingAt({
    endMs: Date.parse('2026-12-16T17:00:00+08:00'),
    count: 72,
    startPrice: 55000,
    stepPerBar: 50,
    range: 200,
  });
  const sigBefore = computeDualMarketSignals({ '1H': k1hBoundary }, { price: 58500 }, 'BTC', { nowMs: t1559 });
  const sigAfter = computeDualMarketSignals({ '1H': k1hBoundary }, { price: 58500 }, 'BTC', { nowMs: t1600 });
  assert.equal(sigBefore.cycle16h.activeStartMs, Date.parse('2026-12-15T16:00:00+08:00'));
  assert.equal(sigAfter.cycle16h.activeStartMs, Date.parse('2026-12-16T16:00:00+08:00'));
  assert.ok(sigBefore.cycle16h.anchor16hPrice < sigAfter.cycle16h.anchor16hPrice);

  // Digest integration includes 16:00->16:00 trend line without NaN
  const digest = await runDualDigest({
    window: '2230',
    dryRun: true,
    skipNetwork: true,
    nowMs: Date.parse('2026-12-16T22:30:00+08:00'),
    radarEvents: [],
  });
  assert.equal(digest.ok, true);
  assert.ok(digest.message.body.includes('16:00→16:00 趨勢判讀'));
  assert.equal(digest.message.body.includes('NaN'), false);
  assert.equal(digest.message.body.includes('+-'), false, 'summaryText must never render +- for negative trendScore');
});

test('6. Regression guards: negative summaryText sign, proceedsUsd persistence, Sell-High full-exit realizedPnlTotal, 15:00->16:00 anchor close, & CSV Sell-High fields', () => {
  const nowMs = Date.parse('2026-12-16T22:30:00+08:00');
  const bear1h = makeHourlyCandlesEndingAt({ endMs: nowMs, count: 72, startPrice: 62500, stepPerBar: -45, range: 220 });
  const bear4h = make4hCandlesEndingAt({ endMs: nowMs, count: 60, startPrice: 65500, stepPerBar: -110, range: 500 });
  const bearSpot = bear1h[bear1h.length - 1].close;
  const portfolio = createDefaultPortfolioState();
  portfolio.binanceAvailableUsdt = 5000;

  const bearDec = computeDailyDualDecision({
    prices: {
      BTC: { price: bearSpot, change24h: -3.4, high24h: bearSpot + 1600, low24h: bearSpot - 100, source: 'ws' },
      ETH: { price: 1450, change24h: -3.2, high24h: 1520, low24h: 1440, source: 'ws' },
    },
    marketSignals: {
      BTC: computeDualMarketSignals({ '1H': bear1h, '4H': bear4h }, { price: bearSpot, change24h: -3.4 }, 'BTC', { nowMs }),
      ETH: computeDualMarketSignals({ '1H': bear1h, '4H': bear4h }, { price: 1450, change24h: -3.2 }, 'ETH', { nowMs }),
    },
    portfolio,
    radarEvents: [],
    nowMs,
  });
  assert.ok(bearDec.marketTrend16h.trendScore < 0);
  assert.equal(bearDec.marketTrend16h.summaryText.includes('+-'), false, 'summaryText must not contain +-');

  // proceedsUsd survives normalizeDualInvestState
  const openShFull = {
    id: 'di-btc-sh-full',
    symbol: 'BTC',
    side: 'sell_high',
    outcome: 'open',
    coinQty: portfolio.positions.BTC.held,
    acquiredQty: portfolio.positions.BTC.held,
    principalUsd: Number((portfolio.positions.BTC.held * 66000).toFixed(2)),
    targetPrice: 66000,
    aprPct: 146,
    tenorDays: 1,
    dateKey: '2026-12-17',
    settlementTime: '2026-12-17 16:00 CST',
  };
  const settledShFull = settleDualInvestRecord(openShFull, 'exercised', '2026-12-17T08:05:00Z');
  assert.ok(settledShFull.proceedsUsd > openShFull.principalUsd);

  const normalized = normalizeDualInvestState({
    schemaVersion: 3,
    records: [settledShFull],
  });
  assert.equal(normalized.records[0].proceedsUsd, settledShFull.proceedsUsd);

  // Full-exit Sell-High updates realizedPnlTotal and resets avgPrice to 0
  const afterFullExit = applyDualSettlementToPortfolio(portfolio, normalized.records[0], '2026-12-17');
  assert.equal(afterFullExit.positions.BTC.held, 0);
  assert.equal(afterFullExit.positions.BTC.avgPrice, 0);
  assert.ok(afterFullExit.realizedPnlTotal > 0);
  assert.equal(applyDualSettlementToPortfolio(afterFullExit, normalized.records[0], '2026-12-17'), afterFullExit);

  // Right after 16:00 CST rollover when 16:00 bar hasn't arrived yet (only 15:00 bar exists), use 15:00 bar close (not open)
  const rolloverNow = Date.parse('2026-12-16T16:05:00+08:00');
  const bar1500End = Date.parse('2026-12-16T15:00:00+08:00');
  const k1hPreBar = [
    {
      ts: bar1500End,
      open: 59000,
      high: 60200,
      low: 58900,
      close: 60100,
      volume: 100,
    },
  ];
  const sigJustRolled = computeDualMarketSignals({ '1H': k1hPreBar }, { price: 60200 }, 'BTC', { nowMs: rolloverNow });
  assert.equal(sigJustRolled.cycle16h.anchor16hPrice, 60100, 'should use 15:00 bar close (~16:00 price) instead of 15:00 open');
  assert.equal(sigJustRolled.cycle16h.since16hHigh, 60200);
  assert.equal(sigJustRolled.cycle16h.since16hLow, 60100);

  // CSV reconciler populates coinQty / earnedCoinQty / proceedsUsd for SELL_HIGH
  const csvRes = applyReconciledDualRows(createDefaultDualInvestState(), [
    {
      id: 'csv-dual-sh-1',
      kind: 'dual',
      symbol: 'BTC',
      side: 'SELL_HIGH',
      strikePrice: 66000,
      qty: 0.005,
      principalUsd: 330,
      aprPct: 146,
      dateKey: '2026-12-17',
      outcome: 'not_exercised',
      selected: true,
    },
  ]);
  assert.equal(csvRes.appliedCount, 1);
  assert.equal(csvRes.nextDualState.records[0].side, 'sell_high');
  assert.equal(csvRes.nextDualState.records[0].coinQty, 0.005);
  assert.ok(csvRes.nextDualState.records[0].earnedCoinQty > 0);
});

test('7. Bugfix regressions: null RSI/EMA guard, Sell-High post-exercise isolation, empty-string APR, single-strike budget & Gist legacy merge', () => {
  // (a) Null RSI/EMA must not coerce via Number(null) -> 0 and inject -7 bear bias
  const emptySig = computeDualMarketSignals({}, {}, 'BTC', { nowMs: Date.now() });
  const emptyTrend = evaluateCycle16hTrend({ sym: 'BTC', spot: 0, change24h: 0, signal: emptySig });
  assert.equal(emptyTrend.rsi1h, null);
  assert.equal(emptyTrend.rsi4h, null);
  assert.equal(emptyTrend.ema1hSpreadPct, null);
  assert.equal(emptyTrend.ema4hSpreadPct, null);
  assert.equal(emptyTrend.trendScore, 0);

  // (b) Exercised Sell-High record must NOT poison Buy-Low post-exercise cooldown or costFloorPrice
  const nowMs = Date.parse('2026-12-17T22:45:00+08:00');
  const portfolio = createDefaultPortfolioState();
  portfolio.positions.BTC = { held: 0.01, avgPrice: 58000, target: 0.03 };
  const shExRecord = {
    id: 'sh-ex-high-70k',
    symbol: 'BTC',
    side: 'sell_high',
    outcome: 'exercised',
    settledAt: '2026-12-17T08:05:00Z',
    targetPrice: 70000,
    effectiveEntryPrice: 70000,
  };
  const postEx = getPostExerciseStatus([shExRecord], 'BTC', nowMs, portfolio);
  assert.equal(postEx.inCooldown48h, false);
  assert.equal(postEx.lastExercisedEffectivePrice, 0);
  const shGuard = computeSellHighGuard({
    sym: 'BTC',
    spot: 65000,
    avgPrice: postEx.avgPrice,
    lastExercisedEffectivePrice: postEx.lastExercisedEffectivePrice,
  });
  assert.equal(shGuard.costFloorPrice, 58000);
  assert.equal(shGuard.isUnlocked, true);

  // (c) Empty-string / null APR & open earnedInterestUsd must not coerce to 0
  const normState = normalizeDualInvestState({
    schemaVersion: 3,
    btc: { aprPct: '', sellHighAprPct: null },
    records: [
      {
        id: 'open-empty-int',
        symbol: 'BTC',
        outcome: 'open',
        principalUsd: 365,
        targetPrice: 55000,
        aprPct: 100,
        earnedInterestUsd: '',
        dateKey: '2026-12-18',
      },
    ],
  });
  assert.equal(normState.btc.aprPct, 150);
  assert.equal(normState.btc.sellHighAprPct, 150);
  assert.ok(normState.records[0].earnedInterestUsd > 0.99);

  // (d) Single-strike Tier-1 deep override sizes budget using farStrike (<= 52750), not unused nearStrike
  const richPortfolio = createDefaultPortfolioState();
  richPortfolio.binanceAvailableUsdt = 50000;
  richPortfolio.positions.BTC = { held: 0, avgPrice: 0, target: 0.1 };
  richPortfolio.positions.ETH = { held: 0, avgPrice: 0, target: 0 };
  const tier1Dec = computeDailyDualDecision({
    prices: {
      BTC: { price: 64000, change24h: 0.5, high24h: 64500, low24h: 63200, source: 'ws' },
      ETH: { price: 1800, change24h: 0.4, high24h: 1820, low24h: 1770, source: 'ws' },
    },
    portfolio: richPortfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-04T16:05:00+08:00'),
    allowTier1DeepOverride: true,
  });
  const expectedBtcBudget = Math.floor(0.1 * tier1Dec.coins.BTC.strikePrice * 0.15 * 100) / 100;
  assert.equal(tier1Dec.coins.BTC.principalUsd, expectedBtcBudget);

  // (e) Gist mergeSyncPayloads migrates legacy v2 8H records from secondary, preserves newer tie edits, and unions alpha seenIds
  const merged = mergeSyncPayloads(
    {
      updatedAt: '2026-12-17T10:00:00Z',
      data: {
        cws_v17_dual_invest: {
          schemaVersion: 3,
          records: [
            {
              id: 'shared-1',
              symbol: 'BTC',
              outcome: 'interest',
              principalUsd: 200,
              targetPrice: 55000,
              aprPct: 140,
              earnedInterestUsd: 0.77,
              settledAt: '2026-12-17T08:00:00Z',
              syncedToPortfolio: true,
              note: 'updated-primary',
            },
          ],
        },
        cws_v17_alpha_announcements: { initialized: true, seenIds: ['ann-2'], lastCheckedAt: '2026-12-17T10:00:00Z' },
      },
    },
    {
      updatedAt: '2026-12-17T09:00:00Z',
      data: {
        cws_v17_dual_invest: {
          schemaVersion: 2,
          records: [
            {
              id: 'shared-1',
              symbol: 'BTC',
              outcome: 'interest',
              principalUsd: 200,
              targetPrice: 55000,
              aprPct: 140,
              earnedInterestUsd: 0.77,
              settledAt: '2026-12-17T08:00:00Z',
              syncedToPortfolio: false,
              note: 'stale-secondary',
            },
            {
              id: 'legacy-v2-rec',
              symbol: 'ETH',
              dateKey: '2026-12-01',
              outcome: 'interest',
              principalUsd: 300,
              targetPrice: 1550,
              aprPct: 24,
              earnedInterestUsd: 0.65,
            },
          ],
        },
        cws_v17_alpha_announcements: { initialized: false, seenIds: ['ann-1', 'ann-2'], lastCheckedAt: '' },
      },
    }
  );
  const shared = merged.data.cws_v17_dual_invest.records.find((r) => r.id === 'shared-1');
  const legV2 = merged.data.cws_v17_dual_invest.records.find((r) => r.id === 'legacy-v2-rec');
  assert.equal(shared.note, 'updated-primary');
  assert.equal(shared.syncedToPortfolio, true);
  assert.equal(legV2.migratedFrom8h, true);
  assert.equal(legV2.tenorDays, 8 / 24);
  assert.deepEqual(merged.data.cws_v17_alpha_announcements.seenIds.sort(), ['ann-1', 'ann-2']);
});

test('8. Regression: null/empty/zero nowMsOverride never reverts DualTabWorkspace or DualInvestmentPanel to 1970-01-02', async () => {
  const slotNull = getDailySettlementSlot(null);
  const slotEmpty = getDailySettlementSlot('');
  const slotZero = getDailySettlementSlot(0);
  const currentYear = String(new Date().getUTCFullYear());
  assert.equal(slotNull.targetSettlementDateKey.startsWith('1970-'), false);
  assert.equal(slotEmpty.targetSettlementDateKey.startsWith('1970-'), false);
  assert.equal(slotZero.targetSettlementDateKey.startsWith('1970-'), false);
  assert.ok(slotNull.targetSettlementLabel.startsWith(currentYear) || Number(slotNull.targetSettlementDateKey.slice(0, 4)) >= 2026);

  const decNull = computeDailyDualDecision({ nowMs: null, portfolio: createDefaultPortfolioState() });
  assert.equal(decNull.settlementDateKey.startsWith('1970-'), false);

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const mem = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  try {
    const workspaceMod = await vite.ssrLoadModule('/src/components/DualTabWorkspace.jsx');
    const html = renderToStaticMarkup(
      React.createElement(workspaceMod.default, {
        prices: {
          BTC: { price: 46000, change24h: -1.2, high24h: 47000, low24h: 45500, source: 'ws' },
          ETH: { price: 1410, change24h: -0.8, high24h: 1440, low24h: 1380, source: 'ws' },
        },
        nowMsOverride: null,
      })
    );
    assert.equal(html.includes('1970-'), false, 'null nowMsOverride must not render 1970-01-01/02');
    assert.equal(html.includes('NaN'), false);
  } finally {
    globalThis.localStorage = prevStorage;
    await vite.close();
  }
});
