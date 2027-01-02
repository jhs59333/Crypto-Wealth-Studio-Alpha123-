import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import { RADAR_EVENTS, SETTLED_DUAL_SEED_RECORDS, SPOT_FILL_SEED_RECORDS } from '../src/data/marketSnapshot.js';
import { createDefaultPortfolioState, normalizePortfolioState, reconcileSpotFillSeeds } from '../src/utils/portfolioStore.js';
import {
  calcBullMarketSupportBand,
  calcEMA,
  computeDualMarketSignals,
  mapWeeklyBmsbToCandles,
} from '../src/utils/taMetrics.js';
import {
  DAYS_PER_YEAR,
  DEFAULT_REFERENCE_APR,
  LAMBDA_BEAR_DEFAULT,
  LAMBDA_BULL_TRANSITION,
  MIN_ORDER_USD,
  PRE_ROLLOVER_NOTIFY_MS,
  applyDualSettlementToPortfolio,
  claimNotificationSlot,
  classifyMacroEventTier,
  computeDailyDualDecision,
  computeMinFairApr,
  computeSellHighGuard,
  createDefaultDualInvestState,
  evaluateAprEdge,
  evaluateBmsbWwiCycleRegime,
  evaluateFallingKnife,
  evaluateTwapSettlement,
  floorToTick,
  getDailySettlementSlot,
  getNextMajorMacroEvent,
  getOpenDualInvestSummary,
  getPostExerciseStatus,
  isLivePriceSource,
  normalizeDualInvestState,
  readCachedBmsbWwiInputs,
  reconcileSettledSeedDualRecords,
  resetSessionNotificationClaims,
  settleDualInvestRecord,
} from '../src/utils/dualInvestEngine.js';
import { applyCloudSyncData, collectLocalSyncPayload } from '../src/utils/gistSync.js';

function makeOpenGapPortfolio(overrides = {}) {
  const base = createDefaultPortfolioState();
  return normalizePortfolioState({
    ...base,
    asOf: '2026/11/25',
    binanceAvailableUsdt: 2286,
    positions: {
      ...base.positions,
      BTC: { ...base.positions.BTC, held: 0.0147, avgPrice: 63000, target: 0.01959 },
      ETH: { ...base.positions.ETH, held: 0.6305, avgPrice: 1804.99, target: 1.1103 },
    },
    deepWaterOrders: [
      { id: 'btc-deep-1', symbol: 'BTC', exchange: 'binance', label: 'BTC 深水接針主單', limitPrice: 52650, qty: 0.00491 },
      { id: 'eth-deep-1', symbol: 'ETH', exchange: 'binance', label: 'ETH 第 1 槍', limitPrice: 1558, qty: 0.2 },
      { id: 'eth-deep-2', symbol: 'ETH', exchange: 'binance', label: 'ETH 第 2 槍', limitPrice: 1360, qty: 0.15 },
      { id: 'eth-deep-3', symbol: 'ETH', exchange: 'binance', label: 'ETH 第 3 槍', limitPrice: 1160, qty: 0.131 },
    ],
    appliedSeedSettlementIds: {},
    tradeHistory: [],
    ...overrides,
  });
}

function makeCandles(count, { base = 60000, step = 0, range = 600, prevCloseDropPct = 0 } = {}) {
  const arr = [];
  let price = base;
  for (let i = 0; i < count; i += 1) {
    if (i === count - 1 && prevCloseDropPct !== 0) {
      price = price * (1 + prevCloseDropPct / 100);
    } else {
      price = price + step;
    }
    arr.push({
      ts: 1700000000000 + i * 3600000,
      open: price,
      high: price + range * 0.5,
      low: price - range * 0.5,
      close: price,
      volume: 100,
    });
  }
  return arr;
}

test('1. Daily 16:00 CST settlement engine tracks subscribable 1D, 23:59 cutoff windows & tau scaling', () => {
  const extendedMorning = getDailySettlementSlot(Date.parse('2026-12-03T12:15:00+08:00'));
  assert.equal(extendedMorning.isBeforeToday16, true);
  assert.equal(extendedMorning.cycleDateKey, '2026-12-03');
  assert.equal(extendedMorning.targetSettlementDateKey, '2026-12-04');
  assert.equal(extendedMorning.entryWindow.id, 'extended_lock');
  assert.ok(extendedMorning.tauDays > 1.1 && extendedMorning.tauDays < 1.2);

  const pre1550 = getDailySettlementSlot(Date.parse('2026-12-03T15:50:00+08:00'));
  assert.equal(pre1550.activeRemainingMs, PRE_ROLLOVER_NOTIFY_MS);

  const after1600 = getDailySettlementSlot(Date.parse('2026-12-03T16:00:05+08:00'));
  assert.equal(after1600.isBeforeToday16, false);
  assert.equal(after1600.cycleDateKey, '2026-12-04');
  assert.equal(after1600.entryWindow.id, 'standard');

  const golden = getDailySettlementSlot(Date.parse('2026-12-03T22:45:00+08:00'));
  assert.equal(golden.entryWindow.id, 'golden');
  assert.ok(golden.tauDays > 0.7 && golden.tauDays < 0.75);

  const cutoffSoon = getDailySettlementSlot(Date.parse('2026-12-03T23:50:00+08:00'));
  assert.equal(cutoffSoon.entryWindow.id, 'cutoff_soon');

  const postMidnight = getDailySettlementSlot(Date.parse('2026-12-04T01:15:00+08:00'));
  assert.equal(postMidnight.cycleDateKey, '2026-12-04');
  assert.equal(postMidnight.targetSettlementDateKey, '2026-12-05');
  assert.equal(postMidnight.entryWindow.id, 'extended_lock');
  assert.ok(postMidnight.tauDays > 1.5);
});

test('2. Macro Tier-1 / Tier-2 lock-window classification & BTC Math.min deep override bugfix', () => {
  assert.equal(classifyMacroEventTier(RADAR_EVENTS.find((e) => e.id === 'us-claims-ism-svc')), 2);
  assert.equal(classifyMacroEventTier(RADAR_EVENTS.find((e) => e.id === 'us-nfp-nov')), 1);
  assert.equal(classifyMacroEventTier(RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')), 1);
  assert.equal(classifyMacroEventTier(RADAR_EVENTS.find((e) => e.id === 'alpha-ct-pieverse-end')), 0);

  const portfolio = makeOpenGapPortfolio({ binanceAvailableUsdt: 5000 });
  const prices = {
    BTC: { price: 60600, change24h: 1.5, high24h: 61200, low24h: 59800, source: 'ws' },
    ETH: { price: 1686, change24h: 1.2, high24h: 1705, low24h: 1665, source: 'ws' },
  };

  // Scenario B + Tier-2 on 12/03 12:15 (12/03 21:30 Claims/ISM inside current round; 12/04 21:30 NFP next round)
  const res1203 = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-03T12:15:00+08:00'),
  });
  assert.equal(res1203.regimeId, 'macro_caution');
  assert.equal(res1203.deployRatioPct, 15);
  assert.equal(res1203.isCurrentRoundMacroAlert, false);
  assert.ok(res1203.currentRoundTier2Warning);
  assert.ok(res1203.nextRoundMacroWarning);

  // Scenario A on 12/04 16:05 (NFP 12/04 21:30 inside current round) -> default 0% NO-TRADE
  const nfpNow = Date.parse('2026-12-04T16:05:00+08:00');
  const resTier1Locked = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: nfpNow,
  });
  assert.equal(resTier1Locked.regimeId, 'tier1_macro_lock');
  assert.equal(resTier1Locked.deployRatioPct, 0);
  assert.equal(resTier1Locked.coins.BTC.principalUsd, 0);
  assert.equal(resTier1Locked.coins.ETH.principalUsd, 0);
  assert.equal(resTier1Locked.coins.BTC.isSkipped, true);
  assert.equal(resTier1Locked.coins.ETH.isSkipped, true);
  // Even during 0% NO-TRADE pause, always populate valid < spot referenceStrikes (near + far)
  assert.ok(resTier1Locked.coins.BTC.referenceStrikes.near.strikePrice < 60600);
  assert.equal(resTier1Locked.coins.BTC.referenceStrikes.near.strikePrice % 250, 0);
  assert.ok(resTier1Locked.coins.BTC.referenceStrikes.far.strikePrice <= 52750);
  assert.equal(resTier1Locked.coins.BTC.referenceStrikes.far.strikePrice % 250, 0);
  assert.ok(resTier1Locked.coins.ETH.referenceStrikes.near.strikePrice < 1686);
  assert.equal(resTier1Locked.coins.ETH.referenceStrikes.near.strikePrice % 5, 0);
  assert.ok(resTier1Locked.coins.ETH.referenceStrikes.far.strikePrice <= 1555);
  assert.equal(resTier1Locked.coins.ETH.referenceStrikes.far.strikePrice % 5, 0);

  // Scenario A with explicit Tier-1 Deep-Water Override: BTC MUST retreat via Math.min to <= 52750, ETH <= 1555
  const resTier1Override = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: nfpNow,
    allowTier1DeepOverride: true,
  });
  assert.equal(resTier1Override.regimeId, 'tier1_macro_lock');
  assert.equal(resTier1Override.deployRatioPct, 15);
  assert.ok(resTier1Override.coins.BTC.strikePrice <= 52750, 'BTC Math.min fix must retreat to <= $52,750');
  assert.equal(resTier1Override.coins.BTC.strikePrice % 250, 0);
  assert.ok(resTier1Override.coins.ETH.strikePrice <= 1555, 'ETH must retreat to <= $1,555');
  assert.equal(resTier1Override.coins.ETH.strikePrice % 5, 0);
});

test('3. Dynamic sigma_eff, ETH >= 3.2% vs BTC >= 2.2% discount ordering, 25% cap & 40/60 split', () => {
  const portfolio = makeOpenGapPortfolio({ binanceAvailableUsdt: 5000 });
  const nowMs = Date.parse('2026-12-02T22:45:00+08:00'); // quiet golden window before 12/03 Claims
  const quietEvents = [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')];
  const prices = {
    BTC: { price: 60000, change24h: 0.4, high24h: 60800, low24h: 59400, source: 'ws' },
    ETH: { price: 1680, change24h: 0.3, high24h: 1715, low24h: 1650, source: 'ws' },
  };
  const marketSignals = {
    BTC: computeDualMarketSignals(
      { '1H': makeCandles(48, { base: 60000, range: 350 }), '4H': makeCandles(42, { base: 60000, range: 700 }), '1D': makeCandles(30, { base: 60000, range: 1800 }) },
      prices.BTC,
      'BTC'
    ),
    ETH: computeDualMarketSignals(
      { '1H': makeCandles(48, { base: 1680, range: 15 }), '4H': makeCandles(42, { base: 1680, range: 30 }), '1D': makeCandles(30, { base: 1680, range: 80 }) },
      prices.ETH,
      'ETH'
    ),
  };

  const res = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: quietEvents,
    nowMs,
    marketSignals,
  });

  assert.equal(res.regimeId, 'normal_precision');
  assert.equal(res.deployRatioPct, 25);
  assert.ok(res.coins.BTC.discountPct >= 2.2);
  assert.ok(res.coins.ETH.discountPct >= 3.2);
  assert.ok(res.coins.ETH.discountPct > res.coins.BTC.discountPct, 'ETH discount must be wider than BTC (fix inversion)');
  assert.equal(res.coins.ETH.tranches.length, 2, 'ETH budget > $40 should split 40/60 into 2 tranches');
  assert.ok(res.coins.ETH.tranches[1].principalUsd > res.coins.ETH.tranches[0].principalUsd, 'far deep defense gets 60%');
  assert.ok(res.coins.ETH.tranches[1].strikePrice < res.coins.ETH.tranches[0].strikePrice);
  for (const sym of ['BTC', 'ETH']) {
    for (const tr of res.coins[sym].tranches) {
      assert.equal(tr.strikePrice % (sym === 'BTC' ? 250 : 5), 0);
      assert.ok(tr.strikePrice < res.coins[sym].spot);
      assert.ok(tr.principalUsd >= MIN_ORDER_USD);
    }
  }
});

test('4. Falling-knife 3-rule breaker replaces oversold_dip with BTC->ETH contagion', () => {
  const quietEvents = [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')];
  const portfolio = makeOpenGapPortfolio({ binanceAvailableUsdt: 5000 });
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');

  // Rule 1 & 2: BTC 1H crash (-2.1%) + near 24H low -> locks BTC AND contagiously locks calm ETH
  const btcDumpSignals = {
    BTC: computeDualMarketSignals(
      { '1H': makeCandles(24, { base: 59500, prevCloseDropPct: -2.1, range: 400 }) },
      { price: 58250, change24h: -3.0, high24h: 60400, low24h: 58100 },
      'BTC'
    ),
    ETH: computeDualMarketSignals(
      { '1H': makeCandles(24, { base: 1650, range: 10 }) },
      { price: 1650, change24h: -0.5, high24h: 1680, low24h: 1620 },
      'ETH'
    ),
  };

  const resContagion = computeDailyDualDecision({
    prices: {
      BTC: { price: 58250, change24h: -3.0, high24h: 60400, low24h: 58100, source: 'ws' },
      ETH: { price: 1650, change24h: -0.5, high24h: 1680, low24h: 1620, source: 'ws' },
    },
    portfolio,
    radarEvents: quietEvents,
    nowMs,
    marketSignals: btcDumpSignals,
  });
  assert.equal(resContagion.regimeId, 'knife_circuit_breaker');
  assert.equal(resContagion.coins.BTC.knifeStatus.triggered, true);
  assert.equal(resContagion.coins.ETH.knifeStatus.triggered, true);
  assert.equal(resContagion.coins.ETH.knifeStatus.contagionFromBtc, true);
  assert.equal(resContagion.coins.BTC.principalUsd, 0);
  assert.equal(resContagion.coins.ETH.principalUsd, 0);

  // One-way: ETH solo drop locks ETH only, calm BTC remains tradable
  const ethOnlyKnife = evaluateFallingKnife({
    sym: 'ETH',
    change24h: -6.2,
    signal: { change1hPct: -2.4, position24h: 0.1 },
  });
  assert.equal(ethOnlyKnife.triggered, true);

  const resEthOnly = computeDailyDualDecision({
    prices: {
      BTC: { price: 60000, change24h: 0.4, high24h: 60600, low24h: 59500, source: 'ws' },
      ETH: { price: 1580, change24h: -6.2, high24h: 1690, low24h: 1575, source: 'ws' },
    },
    portfolio,
    radarEvents: quietEvents,
    nowMs,
  });
  assert.equal(resEthOnly.coins.ETH.principalUsd, 0);
  assert.equal(resEthOnly.coins.ETH.knifeStatus.triggered, true);
  assert.equal(resEthOnly.coins.BTC.knifeStatus.triggered, false);
  assert.ok(resEthOnly.coins.BTC.principalUsd >= MIN_ORDER_USD);
});

test('5. BSM minFairApr & APR < 25% spot-limit-order gate', () => {
  const fairNear = computeMinFairApr({
    spot: 1650,
    strikePrice: 1585,
    sigmaEffPct: 4.5,
    tauDays: 1,
    lambdaBear: 1.35,
  });
  assert.ok(fairNear.minFairAprPct > 100 && fairNear.minFairAprPct < 150, `expected ~122%, got ${fairNear.minFairAprPct}`);

  const lowYieldEval = evaluateAprEdge({ aprPct: 14, principalUsd: 400, minFairAprPct: 33 });
  assert.equal(lowYieldEval.status, 'low_yield_limit_better');

  const negEvEval = evaluateAprEdge({ aprPct: 80, principalUsd: 400, minFairAprPct: 122 });
  assert.equal(negEvEval.status, 'negative_ev');

  const fairEval = evaluateAprEdge({ aprPct: 160, principalUsd: 400, minFairAprPct: 122 });
  assert.equal(fairEval.status, 'fair_ev');
});

test('6. Accounting locks (open cash, 50% deep reserve, effGapQty, <15% gap lock), 48H cooldown & Sell-High floor', () => {
  const quietEvents = [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')];
  const nowMs = Date.parse('2026-12-02T22:45:00+08:00');
  const portfolio = makeOpenGapPortfolio(); // 2286 USDT, ~926.07 deep water -> 50% reserve = ~463.03
  const openRecords = [
    {
      id: 'open-eth-1',
      symbol: 'ETH',
      outcome: 'open',
      settlementTime: '2026-12-03 16:00 CST',
      principalUsd: 622,
      targetPrice: 1620,
      aprPct: 150,
      earnedInterestUsd: 2.55,
      acquiredQty: 0.385528,
    },
    {
      id: 'open-btc-1',
      symbol: 'BTC',
      outcome: 'open',
      settlementTime: '2026-12-03 16:00 CST',
      principalUsd: 225,
      targetPrice: 57500,
      aprPct: 150,
      earnedInterestUsd: 0.92,
      acquiredQty: 0.003929,
    },
  ];
  const openSum = getOpenDualInvestSummary(openRecords, Date.parse('2026-12-03T16:05:00+08:00'));
  assert.equal(openSum.openLockedUsd, 847);
  assert.equal(openSum.dueNowCount, 2);

  // Remaining ETH gap: 1.1103 - 0.6305 - 0.385528 = 0.094272 (< 15% of 1.1103 = 0.1665) -> lowGapGuard!
  // Remaining BTC gap: 0.01959 - 0.0147 - 0.003929 = 0.000961 (< 15% of 0.01959 = 0.00294) -> lowGapGuard!
  const resWithOpen = computeDailyDualDecision({
    prices: {
      BTC: { price: 58600, change24h: -1.5, source: 'ws' },
      ETH: { price: 1645, change24h: -1.2, source: 'ws' },
    },
    portfolio,
    radarEvents: quietEvents,
    nowMs,
    openRecords,
  });
  assert.equal(resWithOpen.openLockedUsd, 847);
  assert.ok(resWithOpen.deepWaterReserveUsd > 400);
  assert.equal(resWithOpen.coins.BTC.lowGapGuard, true);
  assert.equal(resWithOpen.coins.ETH.lowGapGuard, true);
  assert.equal(resWithOpen.coins.BTC.principalUsd, 0);
  assert.equal(resWithOpen.coins.ETH.principalUsd, 0);

  // 48H cooldown + Sell-High cost floor guard
  const settledRecent = [
    {
      id: 'ex-recent',
      symbol: 'BTC',
      outcome: 'exercised',
      settledAt: '2026-12-02T08:00:00Z',
      targetPrice: 57500,
      effectiveEntryPrice: 57265,
    },
  ];
  const postEx = getPostExerciseStatus(settledRecent, 'BTC', nowMs, portfolio);
  assert.equal(postEx.inCooldown48h, true);
  const shLocked = computeSellHighGuard({ sym: 'BTC', spot: 58600, avgPrice: 63000 });
  assert.equal(shLocked.isUnlocked, false);
  assert.ok(shLocked.minSellHighStrike > 63000);
  assert.ok(shLocked.suggestedNearStrike >= shLocked.minSellHighStrike);
  assert.ok(shLocked.suggestedFarStrike > shLocked.suggestedNearStrike);
  const shUnlocked = computeSellHighGuard({ sym: 'BTC', spot: 64000, avgPrice: 63000 });
  assert.equal(shUnlocked.isUnlocked, true);
  assert.ok(shUnlocked.suggestedNearStrike >= shUnlocked.minSellHighStrike);

  // Spot below deep-water ticks ($41,600 BTC / $1,391 ETH) during Tier-1 lock must still obey min discounts
  const lowSpotTier1 = computeDailyDualDecision({
    prices: {
      BTC: { price: 41600, change24h: -2.0, high24h: 43000, low24h: 41200, source: 'ws' },
      ETH: { price: 1391, change24h: -1.5, high24h: 1440, low24h: 1380, source: 'ws' },
    },
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-04T16:05:00+08:00'),
    allowTier1DeepOverride: true,
  });
  assert.ok(lowSpotTier1.coins.BTC.referenceStrikes.far.discountPct >= 2.2);
  assert.ok(lowSpotTier1.coins.ETH.referenceStrikes.far.discountPct >= 3.2);
  assert.ok(lowSpotTier1.coins.BTC.referenceStrikes.far.strikePrice <= lowSpotTier1.coins.BTC.referenceStrikes.near.strikePrice);
  assert.ok(lowSpotTier1.coins.ETH.referenceStrikes.far.strikePrice <= lowSpotTier1.coins.ETH.referenceStrikes.near.strikePrice);
  assert.ok(lowSpotTier1.coins.BTC.referenceStrikes.deep.strikePrice < 41600);
  assert.ok(lowSpotTier1.coins.ETH.referenceStrikes.deep.strikePrice < 1391);
  assert.ok(lowSpotTier1.coins.BTC.referenceStrikes.deep.strikePrice <= lowSpotTier1.coins.BTC.referenceStrikes.far.strikePrice);
  assert.ok(lowSpotTier1.coins.ETH.referenceStrikes.deep.strikePrice <= lowSpotTier1.coins.ETH.referenceStrikes.far.strikePrice);

  // Spot just above deep-water ticks ($53,500 BTC / $1,560 ETH) must keep deep <= far < near < spot and guard ETH deep switch
  const nearDeepSpot = computeDailyDualDecision({
    prices: {
      BTC: { price: 53500, change24h: 0.2, high24h: 54000, low24h: 52800, source: 'ws' },
      ETH: { price: 1580, change24h: 0.2, high24h: 1600, low24h: 1550, source: 'ws' },
    },
    portfolio,
    radarEvents: quietEvents,
    nowMs,
    ethUseDeepWater: true,
  });
  assert.equal(nearDeepSpot.canSwitchEthToDeepWater, false, 'ETH deep switch must disable when $1,555 < 3.2% discount');
  assert.ok(nearDeepSpot.coins.ETH.referenceStrikes.far.discountPct >= 3.2);
  assert.ok(nearDeepSpot.coins.ETH.referenceStrikes.deep.strikePrice <= nearDeepSpot.coins.ETH.referenceStrikes.far.strikePrice);
  assert.ok(nearDeepSpot.coins.BTC.referenceStrikes.deep.strikePrice <= nearDeepSpot.coins.BTC.referenceStrikes.far.strikePrice);
  assert.ok(nearDeepSpot.coins.BTC.referenceStrikes.far.strikePrice < nearDeepSpot.coins.BTC.referenceStrikes.near.strikePrice);
  assert.ok(nearDeepSpot.coins.ETH.referenceStrikes.far.strikePrice < nearDeepSpot.coins.ETH.referenceStrikes.near.strikePrice);
});

test('7. 15:30–16:00 CST 30m TWAP settlement evaluator determines exercised vs interest', () => {
  const rec = { id: 'twap-1', symbol: 'ETH', targetPrice: 1620, outcome: 'open' };
  const exVerdict = evaluateTwapSettlement(rec, {
    ok: true,
    settlementDate: '2026-12-04',
    twapPrice: 1608.5,
    candleCount: 30,
    provider: 'OKX',
  });
  assert.equal(exVerdict.suggestedOutcome, 'exercised');

  const intVerdict = evaluateTwapSettlement(rec, {
    ok: true,
    settlementDate: '2026-12-04',
    twapPrice: 1632.0,
    candleCount: 30,
    provider: 'OKX',
  });
  assert.equal(intVerdict.suggestedOutcome, 'interest');
});

test('8. Legacy 8H migration via normalizeDualInvestState & gistSync + idempotent settlement sync', () => {
  const legacy8hState = {
    schemaVersion: 2,
    btc: { tier: 'balanced', aprPct: 24, targetPrice: 57800 },
    eth: { tier: 'deepwater', aprPct: 6, targetPrice: 1558 },
    autoDecision: { lastEvaluatedWindow: '2026-12-02 08:00–16:00 CST', recommendation: { regimeId: 'range_yield' } },
    records: [
      { id: 'legacy-1', symbol: 'BTC', dateKey: '2026/12/01', outcome: 'interest', principalUsd: 400, targetPrice: 57500, aprPct: 24, earnedInterestUsd: 2.15 },
      { id: 'legacy-2', symbol: 'ETH', windowSlot: '2026-12-02 00:00–08:00 CST', dateKey: '2026-12-02', outcome: 'exercised', principalUsd: 400, targetPrice: 1558, aprPct: 16, earnedInterestUsd: 0.058, acquiredQty: 0.2568, effectiveEntryPrice: 1557.77 },
      { id: 'legacy-3', symbol: 'ETH', windowSlot: '2026-12-02 16:00–24:00 CST', dateKey: '2026-12-02', outcome: 'open', principalUsd: 300, targetPrice: 1600, aprPct: 45, earnedInterestUsd: 'NaN' },
    ],
  };

  const migrated = normalizeDualInvestState(legacy8hState);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.btc.aprPct, 150);
  assert.equal(migrated.eth.aprPct, 150);
  assert.equal(migrated.autoDecision.recommendation, null);
  assert.equal(migrated.records[0].migratedFrom8h, true);
  assert.equal(migrated.records[0].tenorDays, 8 / 24);
  assert.equal(migrated.records[0].earnedInterestUsd, 2.15);
  assert.equal(migrated.records[1].acquiredQty, 0.2568);
  assert.ok(Number.isFinite(migrated.records[2].earnedInterestUsd) && migrated.records[2].earnedInterestUsd > 0);

  const memStore = new Map();
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };
  globalThis.window = { dispatchEvent: () => {} };
  try {
    applyCloudSyncData({ updatedAt: '2026-12-03T10:00:00Z', data: { cws_v17_dual_invest: legacy8hState } });
    const payload = collectLocalSyncPayload();
    assert.equal(payload.data.cws_v17_dual_invest.records[0].earnedInterestUsd, 2.15);
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWindow;
  }

  // Settlement + idempotent portfolio sync
  const basePortfolio = createDefaultPortfolioState();
  const recEx = settleDualInvestRecord(
    { id: 'ex-1', symbol: 'BTC', settlementTime: '2026-12-04 16:00 CST', tenorDays: 1, dateKey: '2026-12-04', outcome: 'open', principalUsd: 225, targetPrice: 57500, aprPct: 150 },
    'exercised',
    '2026-12-04T08:00:00Z'
  );
  const p1 = applyDualSettlementToPortfolio(basePortfolio, recEx, '2026-12-04');
  assert.equal(p1.binanceAvailableUsdt, basePortfolio.binanceAvailableUsdt - 225);
  assert.ok(p1.positions.BTC.held > basePortfolio.positions.BTC.held);
  assert.equal(applyDualSettlementToPortfolio(p1, recEx, '2026-12-04'), p1);
});

test('9. Vite SSR Verification: Consolidated Panel, OverviewTab, App & zero-leak Privacy Mode', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx');
    const DualInvestmentPanel = mod.default;
    const portfolio = makeOpenGapPortfolio({ binanceAvailableUsdt: 5000 });
    const prices = {
      BTC: { price: 60600, change24h: 0.8, high24h: 61200, low24h: 59800, source: 'ws' },
      ETH: { price: 1686, change24h: 0.5, high24h: 1705, low24h: 1665, source: 'ws' },
    };
    const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };

    const normalHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        privacyMode: false,
        currencyPrefs,
        radarEvents: [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')],
        nowMsOverride: Date.parse('2026-12-02T22:45:00+08:00'),
      })
    );
    assert.ok(normalHtml.includes('每日 16:00 雙幣動態精度看板'));
    assert.ok(normalHtml.includes('黃金進場窗'));
    assert.ok(normalHtml.includes('自動判斷點位'));
    assert.ok(normalHtml.includes('近防收息點位'));
    assert.ok(normalHtml.includes('深防接針點位'));
    assert.ok(normalHtml.includes('近防收息層'));
    assert.ok(normalHtml.includes('深防接針層'));
    assert.ok(normalHtml.includes('minFairApr'));
    assert.ok(normalHtml.includes('Sell-High'));
    assert.equal(normalHtml.includes('NaN'), false);

    // Tier-1 NFP day (2026-12-04 10:45) 0% NO-TRADE must STILL display auto-judged near/far strike prices
    const nfpPauseHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        privacyMode: false,
        currencyPrefs,
        radarEvents: RADAR_EVENTS,
        nowMsOverride: Date.parse('2026-12-04T10:45:00+08:00'),
      })
    );
    assert.ok(nfpPauseHtml.includes('Tier-1 重大數據禁單'));
    assert.ok(nfpPauseHtml.includes('自動判斷點位'));
    assert.ok(nfpPauseHtml.includes('近防收息點位'));
    assert.ok(nfpPauseHtml.includes('深水防線點位'));
    assert.ok(nfpPauseHtml.includes('$52,750'));
    assert.ok(nfpPauseHtml.includes('$1,555.00'));
    assert.equal(nfpPauseHtml.includes('NaN'), false);

    // Privacy Mode masks balances, principals, quantities, and health diagnosis
    const privacyHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        privacyMode: true,
        currencyPrefs,
        radarEvents: RADAR_EVENTS,
        nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
      })
    );
    assert.ok(privacyHtml.includes('•••••'));
    assert.equal(privacyHtml.includes('5,000'), false);
    assert.equal(privacyHtml.includes('$600'), false);

    const overviewMod = await vite.ssrLoadModule('/src/components/OverviewTab.jsx');
    const wealthMod = await vite.ssrLoadModule('/src/components/WealthLedgerTab.jsx');
    const marketMod = await vite.ssrLoadModule('/src/components/MarketStructureTab.jsx');
    const appMod = await vite.ssrLoadModule('/src/App.jsx');

    const memStore = new Map();
    memStore.set(
      'cws_v17_dual_invest',
      JSON.stringify({
        schemaVersion: 2,
        btc: { tier: 'balanced', aprPct: 24, targetPrice: 57800 },
        eth: { tier: 'deepwater', aprPct: 6, targetPrice: 1558 },
        records: [
          {
            id: 'legacy-ssr-1',
            symbol: 'BTC',
            windowSlot: '2026-12-01 08:00–16:00 CST',
            dateKey: '2026-12-01',
            outcome: 'interest',
            principalUsd: 500,
            targetPrice: 57500,
            aprPct: 35,
            earnedInterestUsd: 12.34,
          },
          {
            id: 'legacy-ssr-open',
            symbol: 'ETH',
            settlementTime: '2026-12-04 16:00 CST',
            dateKey: '2026-12-04',
            outcome: 'open',
            principalUsd: 622,
            targetPrice: 1620,
            aprPct: 150,
            earnedInterestUsd: 2.556,
          },
        ],
      })
    );

    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };
    try {
      const migratedHtml = renderToStaticMarkup(
        React.createElement(DualInvestmentPanel, {
          prices,
          portfolio,
          pendingOrdersSummary: {},
          privacyMode: false,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
          nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
        })
      );
      assert.equal(migratedHtml.includes('NaN'), false, 'must never render NaN after 8H migration');
      assert.ok(migratedHtml.includes('12.34'), 'must preserve historical earnedInterestUsd');
      assert.ok(migratedHtml.includes('8H 遷移'), 'must label migrated 8H records');

      const overviewNormalHtml = renderToStaticMarkup(
        React.createElement(overviewMod.default, {
          prices,
          privacyMode: false,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
        })
      );
      assert.ok(overviewNormalHtml.includes('雙幣進行中鎖倉'));
      assert.ok(overviewNormalHtml.includes('622'));

      const overviewPrivacyHtml = renderToStaticMarkup(
        React.createElement(overviewMod.default, {
          prices,
          privacyMode: true,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
        })
      );
      assert.ok(overviewPrivacyHtml.includes('16:00 雙幣低買 (BTC/ETH)'));
      assert.equal(overviewPrivacyHtml.includes('2,286'), false);
      assert.equal(overviewPrivacyHtml.includes('1,439'), false);
      assert.equal(overviewPrivacyHtml.includes('$622'), false);
      assert.equal(overviewPrivacyHtml.includes('622.00'), false);
      assert.equal(overviewPrivacyHtml.includes('1,664'), false);

      const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
      assert.ok(appHtml.includes('Crypto Wealth Studio'));

      // Filled BTC / low-gap ETH baseline still displays actionable Dual Investment recommendations
      const defPortfolio = createDefaultPortfolioState();
      const filledDualHtml = renderToStaticMarkup(
        React.createElement(DualInvestmentPanel, {
          prices: {
            BTC: { price: 41600, change24h: -2.0, high24h: 43000, low24h: 41200, source: 'ws' },
            ETH: { price: 1391, change24h: -1.5, high24h: 1440, low24h: 1380, source: 'ws' },
          },
          portfolio: defPortfolio,
          pendingOrdersSummary: {},
          privacyMode: false,
          currencyPrefs,
          radarEvents: [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')],
          nowMsOverride: Date.parse('2026-12-06T22:45:00+08:00'),
        })
      );
      assert.ok(filledDualHtml.includes('今日自動買低／高賣推薦點位'));
      assert.ok(filledDualHtml.includes('極端深水純收息'));
      assert.ok(filledDualHtml.includes('極端深水線'));
      assert.ok(filledDualHtml.includes('安全線'));
      assert.equal(filledDualHtml.includes('NaN'), false);

      // OverviewTab shows actual pending order count (2) rather than hardcoded "4 筆"
      assert.equal(overviewNormalHtml.includes('4 筆滿血後預備金'), false);

      // Privacy Mode masks win rate in DualInvestmentPanel and avgPrice in WealthLedgerTab
      assert.equal(privacyHtml.includes('(勝率'), false);

      // WealthLedgerTab: no bogus "Free Roll $0.00" when take-profit ladder is empty, and Privacy Mode masks avgPrice
      const wealthHtml = renderToStaticMarkup(
        React.createElement(wealthMod.default, {
          prices,
          privacyMode: false,
          currencyPrefs,
        })
      );
      assert.equal(wealthHtml.includes('Free Roll $0.00'), false);

      const wealthPrivacyHtml = renderToStaticMarkup(
        React.createElement(wealthMod.default, {
          prices,
          privacyMode: true,
          currencyPrefs,
        })
      );
      assert.equal(wealthPrivacyHtml.includes('60,800.99'), false);
      assert.equal(wealthPrivacyHtml.includes('1,399.06'), false);

      // MarketStructureTab: Bull Market Support Band · W only (no MA20/50/200) & Privacy Mode hiding personal lines
      const marketNormalHtml = renderToStaticMarkup(
        React.createElement(marketMod.default, {
          prices,
          privacyMode: false,
        })
      );
      assert.ok(marketNormalHtml.includes('Bull Market Support Band'));
      assert.ok(marketNormalHtml.includes('20W SMA'));
      assert.ok(marketNormalHtml.includes('21W EMA'));
      assert.equal(marketNormalHtml.includes('>MA20<'), false);
      assert.equal(marketNormalHtml.includes('>MA50<'), false);
      assert.equal(marketNormalHtml.includes('>MA200<'), false);
      assert.equal(marketNormalHtml.includes('NaN'), false);

      const marketPrivacyHtml = renderToStaticMarkup(
        React.createElement(marketMod.default, {
          prices,
          privacyMode: true,
        })
      );
      assert.equal(marketPrivacyHtml.includes('持有均價'), false);
      assert.equal(marketPrivacyHtml.includes('ETH 深水第 1 槍'), false);
      assert.ok(marketPrivacyHtml.includes('•••••'));
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});

test('10. Live price source & notification slot helpers remain intact', () => {
  assert.equal(isLivePriceSource('baseline'), false);
  assert.equal(isLivePriceSource('cached'), false);
  assert.equal(isLivePriceSource('ws'), true);
  assert.ok(getNextMajorMacroEvent(RADAR_EVENTS, Date.parse('2026-12-03T12:15:00+08:00')));

  resetSessionNotificationClaims();
  assert.equal(claimNotificationSlot('rollover:2026-12-03'), true);
  assert.equal(claimNotificationSlot('rollover:2026-12-03'), false);
});

test('11. 2026-12-04 16:00 CST Dual Investment + 2026-12-06 BTC $41,600 spot fill baseline & idempotent reconciler', () => {
  assert.equal(SETTLED_DUAL_SEED_RECORDS.length, 2);
  assert.equal(SPOT_FILL_SEED_RECORDS.length, 1);

  // Default state reflects settled #18775999 (BTC) & #18776008 (ETH) + 2026-12-06 BTC $41,600 fill
  const defPortfolio = createDefaultPortfolioState();
  assert.equal(defPortfolio.asOf, '2026/12/06');
  assert.equal(defPortfolio.binanceAvailableUsdt, 1399.06);
  assert.equal(defPortfolio.positions.BTC.held, 0.01958908);
  assert.equal(defPortfolio.positions.BTC.avgPrice, 60800.99);
  assert.ok(Math.abs((defPortfolio.positions.BTC.target - defPortfolio.positions.BTC.held) - 0.00000092) < 1e-8);
  assert.equal(defPortfolio.positions.ETH.held, 1.01640876);
  assert.equal(defPortfolio.positions.ETH.avgPrice, 1731.63);
  assert.ok(Math.abs((defPortfolio.positions.ETH.target - defPortfolio.positions.ETH.held) - 0.09389124) < 1e-8);
  assert.equal(defPortfolio.deepWaterOrders.length, 2);
  assert.equal(defPortfolio.deepWaterOrders.some((o) => o.id === 'btc-deep-1'), false);
  assert.equal(defPortfolio.appliedSeedSettlementIds['binance-di-18775999'], true);
  assert.equal(defPortfolio.appliedSeedSettlementIds['binance-di-18776008'], true);
  assert.equal(defPortfolio.appliedSeedSettlementIds['btc-spot-fill-2026-12-06-41600'], true);

  const defDual = createDefaultDualInvestState();
  assert.ok(defDual.records.some((r) => r.id === 'binance-di-18775999' && r.outcome === 'exercised'));
  assert.ok(defDual.records.some((r) => r.id === 'binance-di-18776008' && r.outcome === 'exercised'));

  // Low-gap guard (<15% remaining) & 48H post-exercise cooldown both trigger automatically on 2026-12-04 16:30 CST
  const quietDec = computeDailyDualDecision({
    prices: {
      BTC: { price: 51500, change24h: -1.5, high24h: 53000, low24h: 50500, source: 'ws' },
      ETH: { price: 1560, change24h: -1.2, high24h: 1620, low24h: 1530, source: 'ws' },
    },
    portfolio: defPortfolio,
    radarEvents: [RADAR_EVENTS.find((e) => e.id === 'fomc-dec9')],
    nowMs: Date.parse('2026-12-04T16:30:00+08:00'),
    openRecords: defDual.records,
  });
  assert.equal(quietDec.coins.BTC.lowGapGuard, true);
  assert.equal(quietDec.coins.ETH.lowGapGuard, true);
  assert.equal(quietDec.coins.BTC.inCooldown48h, true);
  assert.equal(quietDec.coins.ETH.inCooldown48h, true);

  // Reconciler on fresh default state is an idempotent no-op
  const noopRes = reconcileSettledSeedDualRecords(defPortfolio, defDual);
  assert.equal(noopRes.changed, false);

  // Reconciling a 2026-12-04 portfolio (post-DI, pre-BTC-41600-fill) applies ONLY the BTC spot fill once
  const dec04Portfolio = normalizePortfolioState({
    ...defPortfolio,
    asOf: '2026/12/04',
    binanceAvailableUsdt: 1439.0,
    positions: {
      ...defPortfolio.positions,
      BTC: { held: 0.01862908, avgPrice: 61790.49, target: 0.01959 },
    },
    deepWaterOrders: [
      { id: 'btc-deep-1', symbol: 'BTC', exchange: 'binance', label: 'BTC 深水接針補缺口', limitPrice: 52650, qty: 0.00096 },
      ...defPortfolio.deepWaterOrders,
    ],
    appliedSeedSettlementIds: {
      'binance-di-18775999': true,
      'binance-di-18776008': true,
    },
    tradeHistory: defPortfolio.tradeHistory.filter((t) => t.seedFillId !== 'btc-spot-fill-2026-12-06-41600'),
  });
  const recDec04 = reconcileSpotFillSeeds(dec04Portfolio);
  assert.equal(recDec04.changed, true);
  assert.equal(recDec04.portfolio.binanceAvailableUsdt, 1399.06);
  assert.equal(recDec04.portfolio.positions.BTC.held, 0.01958908);
  assert.equal(recDec04.portfolio.deepWaterOrders.length, 2);
  assert.equal(recDec04.portfolio.appliedSeedSettlementIds['btc-spot-fill-2026-12-06-41600'], true);
  assert.equal(reconcileSpotFillSeeds(recDec04.portfolio).changed, false);

  // Reconciling legacy pre-settlement 12/03 portfolio upgrades holdings, cash, and trimmed orders once
  const legacyPortfolio = makeOpenGapPortfolio();
  const legacyDual = { ...createDefaultDualInvestState(), records: [] };
  const recLegacy = reconcileSettledSeedDualRecords(legacyPortfolio, legacyDual);
  assert.equal(recLegacy.changed, true);
  assert.equal(recLegacy.portfolio.binanceAvailableUsdt, 1399.06);
  assert.equal(recLegacy.portfolio.positions.BTC.held, 0.01958908);
  assert.equal(recLegacy.portfolio.positions.ETH.held, 1.01640876);
  assert.equal(recLegacy.portfolio.deepWaterOrders.length, 2);
  assert.equal(recLegacy.dualState.records.length, 2);
  // 2nd run is idempotent no-op
  assert.equal(reconcileSettledSeedDualRecords(recLegacy.portfolio, recLegacy.dualState).changed, false);

  // Matching open 12/03 records are upgraded in-place to exercised without duplication
  const withOpenDual = {
    ...createDefaultDualInvestState(),
    records: [
      {
        id: 'user-open-btc',
        symbol: 'BTC',
        outcome: 'open',
        dateKey: '2026-12-04',
        settlementTime: '2026-12-04 16:00 CST',
        principalUsd: 225,
        targetPrice: 57500,
        aprPct: 150,
        earnedInterestUsd: 0.92,
      },
      {
        id: 'user-open-eth',
        symbol: 'ETH',
        outcome: 'open',
        dateKey: '2026-12-04',
        settlementTime: '2026-12-04 16:00 CST',
        principalUsd: 622,
        targetPrice: 1620,
        aprPct: 150,
        earnedInterestUsd: 2.55,
      },
    ],
  };
  const recOpen = reconcileSettledSeedDualRecords(makeOpenGapPortfolio(), withOpenDual);
  assert.equal(recOpen.changed, true);
  assert.equal(recOpen.dualState.records.length, 2);
  assert.equal(recOpen.dualState.records[0].outcome, 'exercised');
  assert.equal(recOpen.dualState.records[0].acquiredQty, 0.00392908);
  assert.equal(recOpen.dualState.records[1].outcome, 'exercised');
  assert.equal(recOpen.dualState.records[1].acquiredQty, 0.38590876);
  assert.equal(recOpen.portfolio.binanceAvailableUsdt, 1399.06);

  // Already manually updated holdings (>= threshold) do NOT double-add coins or double-deduct USDT
  const manualUpdatedPortfolio = makeOpenGapPortfolio({
    binanceAvailableUsdt: 1399.06,
    positions: {
      ...defPortfolio.positions,
      BTC: { ...defPortfolio.positions.BTC, held: 0.0196, avgPrice: 60800, target: 0.01959 },
      ETH: { ...defPortfolio.positions.ETH, held: 1.02, avgPrice: 1730, target: 1.1103 },
    },
  });
  const recManual = reconcileSettledSeedDualRecords(manualUpdatedPortfolio, legacyDual);
  assert.equal(recManual.changed, true);
  assert.equal(recManual.portfolio.positions.BTC.held, 0.0196);
  assert.equal(recManual.portfolio.positions.ETH.held, 1.02);
  assert.equal(recManual.portfolio.binanceAvailableUsdt, 1399.06);
});

test('12. TradingView Bull Market Support Band (20W SMA + 21W EMA) & daily alignment', () => {
  const constantEma = calcEMA(Array(25).fill(2000), 21);
  assert.equal(constantEma[19], null);
  assert.equal(constantEma[20], 2000);
  assert.ok(Math.abs(constantEma[24] - 2000) < 1e-9);

  // Build 30 weekly candles stepping up linearly: 20W SMA and 21W EMA are exact and distinct
  const weekMs = 7 * 86400000;
  const startTs = Date.parse('2026-05-04T00:00:00Z');
  const weeklyCandles = Array.from({ length: 30 }, (_, i) => ({
    ts: startTs + i * weekMs,
    open: 1500 + i * 50,
    high: 1540 + i * 50,
    low: 1470 + i * 50,
    close: 1500 + i * 50,
  }));

  // Last close = 1500 + 29*50 = 2950 -> above rising 20W SMA & 21W EMA
  const bmsbAbove = calcBullMarketSupportBand(weeklyCandles);
  assert.equal(bmsbAbove.points.length, 30);
  assert.equal(bmsbAbove.position, 'above');
  assert.ok(bmsbAbove.latestSma20W > bmsbAbove.latestEma21W);
  assert.ok(Number.isFinite(bmsbAbove.latestSma20W) && Number.isFinite(bmsbAbove.latestEma21W));

  // With sharp crash livePrice ($1,395 like ETH screenshot), position flips below band and last week tracks livePrice
  const bmsbBelow = calcBullMarketSupportBand(weeklyCandles, 1395);
  assert.equal(bmsbBelow.position, 'below');
  assert.ok(bmsbBelow.latestSma20W < bmsbAbove.latestSma20W);

  // Smooth linear mapping onto 1D candles with zero NaN
  const dailyCandles = Array.from({ length: 70 }, (_, d) => ({
    ts: startTs + 20 * weekMs + d * 86400000,
    close: 2000,
  }));
  const mapped1d = mapWeeklyBmsbToCandles(dailyCandles, bmsbBelow.points, '1D');
  assert.equal(mapped1d.length, dailyCandles.length);
  for (const pt of mapped1d) {
    assert.ok(Number.isFinite(pt.sma20W) && Number.isFinite(pt.ema21W));
  }
  const mapped1w = mapWeeklyBmsbToCandles(weeklyCandles, bmsbBelow.points, '1W');
  assert.equal(mapped1w[29].sma20W, bmsbBelow.latestSma20W);
  assert.equal(mapped1w[29].ema21W, bmsbBelow.latestEma21W);
});

test('13. summarizeDualPerformance & DualPerformanceCard SSR privacy masking', async () => {
  const { normalizeDualInvestRecord, summarizeDualPerformance } = await import('../src/utils/dualInvestEngine.js');
  const empty = summarizeDualPerformance([]);
  assert.equal(empty.settledCount, 0);
  assert.equal(empty.interestWinRatePct, null);
  assert.equal(empty.weightedRealizedApr, null);

  // normalizeDualInvestRecord preserves positive spotAtEntry and omits invalid values
  const withSpot = normalizeDualInvestRecord({
    id: 'norm-1',
    symbol: 'ETH',
    outcome: 'exercised',
    principalUsd: 300,
    targetPrice: 1400,
    spotAtEntry: 1500,
    aprPct: 150,
  });
  assert.equal(withSpot.spotAtEntry, 1500);
  const withoutSpot = normalizeDualInvestRecord({
    id: 'norm-2',
    symbol: 'ETH',
    outcome: 'exercised',
    principalUsd: 300,
    targetPrice: 1400,
    spotAtEntry: 0,
    aprPct: 150,
  });
  assert.equal(withoutSpot.spotAtEntry, undefined);

  const records = [
    {
      id: 'r1',
      symbol: 'BTC',
      side: 'buy_low',
      trancheRole: 'near_income',
      outcome: 'interest',
      principalUsd: 200,
      targetPrice: 46000,
      aprPct: 120,
      tenorDays: 1,
      earnedInterestUsd: 0.66,
    },
    {
      id: 'r2',
      symbol: 'ETH',
      side: 'buy_low',
      trancheRole: 'deep_defense',
      outcome: 'exercised',
      principalUsd: 300,
      targetPrice: 1400,
      spotAtEntry: 1500,
      effectiveEntryPrice: 1395,
      acquiredQty: 0.215,
      aprPct: 150,
      tenorDays: 1,
      earnedInterestUsd: 1.23,
    },
    {
      id: 'r2-legacy-no-spot',
      symbol: 'ETH',
      side: 'buy_low',
      trancheRole: 'deep_defense',
      outcome: 'exercised',
      principalUsd: 100,
      targetPrice: 1400,
      effectiveEntryPrice: 1395,
      acquiredQty: 0.071,
      aprPct: 150,
      tenorDays: 1,
      earnedInterestUsd: 0.41,
    },
    {
      id: 'r3',
      symbol: 'BTC',
      side: 'buy_low',
      trancheRole: 'single',
      outcome: 'open',
      principalUsd: 100,
      targetPrice: 45000,
      aprPct: 100,
      tenorDays: 1,
      earnedInterestUsd: 0.27,
    },
  ];
  const perf = summarizeDualPerformance(
    records,
    { BTC: { price: 48600 }, ETH: { price: 1548 } },
    { BTC: 48600, ETH: 1548 }
  );
  assert.equal(perf.openCount, 1);
  assert.equal(perf.settledCount, 3);
  assert.equal(perf.interestCount, 1);
  assert.equal(perf.exercisedCount, 2);
  assert.equal(perf.interestWinRatePct, 33.3);
  assert.equal(perf.weightedRealizedApr, 140); // (200*120 + 400*150)/600 = 140
  // Only outcome === 'interest' counts toward USDT interest (matches ledgerStats.totalUsdtInterest)
  assert.equal(perf.totalUsdtInterestUsd, 0.66);
  assert.equal(perf.bySymbol.BTC.interestUsd, 0.66);
  assert.equal(perf.bySymbol.ETH.interestUsd, 0);
  assert.equal(perf.bySymbol.BTC.winRatePct, 100);
  assert.equal(perf.bySymbol.ETH.winRatePct, 0);
  assert.equal(perf.byTranche.near.count, 1);
  assert.equal(perf.byTranche.deep.count, 2);
  // Only r2 (explicit spotAtEntry) counts toward exercisedSavings; legacy record without spotAtEntry is excluded
  assert.equal(perf.exercisedSavings.count, 1);
  assert.ok(perf.exercisedSavings.avgDiscountSavedPct > 0);
  assert.ok(perf.exercisedSavings.totalSavedUsd > 0);

  const { createServer } = await import('vite');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/DualPerformanceCard.jsx');
    const DualPerformanceCard = mod.default;
    const ledgerStats = {
      settledCount: 3,
      openCount: 1,
      interestWinRatePct: 33.3,
      totalUsdtInterest: 0.66,
      sellHighCoinInterestUsd: 0,
      sellHighCoinInterestBySym: { BTC: 0, ETH: 0 },
      btcAcquired: 0,
      ethAcquired: 0.286,
      exercisedCount: 2,
      exercisedUnrealizedUsd: 42.82,
      diagnosis: '策略健檢：正收益 +43.48 U',
    };
    const fmtMoney = (v) => `NT$${(Number(v) * 32).toFixed(0)}`;
    const normalHtml = renderToStaticMarkup(
      React.createElement(DualPerformanceCard, { ledgerStats, perfStats: perf, privacyMode: false, fmtMoney })
    );
    assert.ok(normalHtml.includes('140%'));
    assert.ok(normalHtml.includes('NT$21'), 'bySymbol interest pill should use fmtMoney for TWD conversion');
    assert.ok(normalHtml.includes('近防 40%'));
    assert.ok(normalHtml.includes('深防 60%'));

    // Negative savings (溢價) must use cws-badge-warn, not green cws-badge-pos
    const negSavingsPerf = {
      ...perf,
      exercisedSavings: { count: 1, avgDiscountSavedPct: -1.5, totalSavedUsd: -12.34 },
    };
    const warnHtml = renderToStaticMarkup(
      React.createElement(DualPerformanceCard, { ledgerStats, perfStats: negSavingsPerf, privacyMode: false, fmtMoney })
    );
    assert.ok(warnHtml.includes('cws-badge-warn px-2.5 py-1 rounded-full font-num'));
    assert.ok(warnHtml.includes('溢價'));

    const privHtml = renderToStaticMarkup(
      React.createElement(DualPerformanceCard, { ledgerStats, perfStats: perf, privacyMode: true, fmtMoney: () => '•••••' })
    );
    assert.ok(privHtml.includes('•••••'));
    assert.equal(privHtml.includes('140%'), false);
    assert.equal(privHtml.includes('正收益 +43.48'), false);
  } finally {
    await vite.close();
  }
});

test('14. Stage 38: WWI × weekly BMSB cycle switch relaxes BSM lambda 1.35 -> 1.10 and emits autopilot advisory', async () => {
  const { buildDailyAutopilotActions } = await import('../src/utils/autopilotEngine.js');
  const weekMs = 7 * 86400000;
  const startTs = Date.parse('2026-06-01T00:00:00Z');
  const weeklyUp = Array.from({ length: 28 }, (_, i) => ({
    ts: startTs + i * weekMs,
    open: 50000 + i * 500,
    high: 51000 + i * 500,
    low: 49500 + i * 500,
    close: 50000 + i * 500,
  }));

  // 1) Bull WWI height (#980,000 is after 971,250 bottom -> bull phase) + spot above BMSB -> lambda = 1.10
  const bullRegime = evaluateBmsbWwiCycleRegime({
    btcWeeklyCandles: weeklyUp,
    btcSpot: 80000,
    wwiTipHeight: 980000,
  });
  assert.equal(bullRegime.bmsbReady, true);
  assert.equal(bullRegime.bmsbPosition, 'above');
  assert.equal(bullRegime.wwiPhase, 'bull');
  assert.equal(bullRegime.isBullTransitionConfirmed, true);
  assert.equal(bullRegime.lambdaBear, LAMBDA_BULL_TRANSITION);
  assert.equal(bullRegime.regimeId, 'bull_transition');

  // 2) Above BMSB but BEAR WWI height (#940,000 is inside 918,750..971,250) -> stays defensive 1.35
  const bearPhaseWatch = evaluateBmsbWwiCycleRegime({
    btcWeeklyCandles: weeklyUp,
    btcSpot: 80000,
    wwiTipHeight: 940000,
  });
  assert.equal(bearPhaseWatch.bmsbPosition, 'above');
  assert.equal(bearPhaseWatch.wwiPhase, 'bear');
  assert.equal(bearPhaseWatch.isBullTransitionConfirmed, false);
  assert.equal(bearPhaseWatch.lambdaBear, LAMBDA_BEAR_DEFAULT);
  assert.equal(bearPhaseWatch.regimeId, 'bmsb_reclaim_watch');

  // 3) Below BMSB even in bull phase -> stays defensive 1.35
  const belowDefense = evaluateBmsbWwiCycleRegime({
    btcWeeklyCandles: weeklyUp,
    btcSpot: 45000,
    wwiTipHeight: 980000,
  });
  assert.equal(belowDefense.bmsbPosition, 'below');
  assert.equal(belowDefense.isBullTransitionConfirmed, false);
  assert.equal(belowDefense.lambdaBear, LAMBDA_BEAR_DEFAULT);
  assert.equal(belowDefense.regimeId, 'bear_defense');

  // 4) Corrupt/missing storage never throws
  const brokenStorage = { getItem() { return '{not-json'; } };
  const emptyInputs = readCachedBmsbWwiInputs(brokenStorage);
  assert.equal(emptyInputs.btcWeeklyCandles, null);
  assert.equal(emptyInputs.wwiTipHeight, null);

  // 5) computeDailyDualDecision uses lambda=1.10 and yields strictly lower minFairAprPct while preserving floors
  const basePortfolio = makeOpenGapPortfolio({ binanceAvailableUsdt: 2000 });
  const quietNow = Date.parse('2026-12-06T22:45:00+08:00');
  const commonArgs = {
    prices: { BTC: { price: 80000, change24h: 1.0 }, ETH: { price: 2900, change24h: 0.8 } },
    portfolio: basePortfolio,
    radarEvents: [],
    nowMs: quietNow,
  };
  const decBear = computeDailyDualDecision({ ...commonArgs, cycleRegime: belowDefense });
  const decBull = computeDailyDualDecision({ ...commonArgs, cycleRegime: bullRegime });
  assert.equal(decBear.lambdaBear, 1.35);
  assert.equal(decBull.lambdaBear, 1.1);
  assert.ok(decBull.coins.BTC.minFairAprPct <= decBear.coins.BTC.minFairAprPct);
  assert.ok(decBull.coins.BTC.strikePrice < 80000);
  assert.ok(decBull.coins.BTC.discountPct >= 2.2);

  // 6) buildDailyAutopilotActions emits cycle_switch_bull only when confirmed & masks BMSB price in privacyMode
  const actsNormal = buildDailyAutopilotActions({
    portfolio: basePortfolio,
    dualState: createDefaultDualInvestState(),
    prices: commonArgs.prices,
    radarEvents: [],
    cycleRegime: bullRegime,
    nowMs: quietNow,
    privacyMode: false,
  });
  const bullAct = actsNormal.find((a) => a.kind === 'cycle_switch_bull');
  assert.ok(bullAct);
  assert.equal(bullAct.tab, 'market');
  assert.ok(bullAct.detail.includes('1.35 → 1.10'));

  const actsPriv = buildDailyAutopilotActions({
    portfolio: basePortfolio,
    dualState: createDefaultDualInvestState(),
    prices: commonArgs.prices,
    radarEvents: [],
    cycleRegime: bullRegime,
    nowMs: quietNow,
    privacyMode: true,
  });
  const bullActPriv = actsPriv.find((a) => a.kind === 'cycle_switch_bull');
  assert.ok(bullActPriv);
  assert.equal(bullActPriv.detail.includes('$'), false);

  const actsBear = buildDailyAutopilotActions({
    portfolio: basePortfolio,
    dualState: createDefaultDualInvestState(),
    prices: commonArgs.prices,
    radarEvents: [],
    cycleRegime: belowDefense,
    nowMs: quietNow,
  });
  assert.equal(actsBear.some((a) => a.kind === 'cycle_switch_bull'), false);
});
