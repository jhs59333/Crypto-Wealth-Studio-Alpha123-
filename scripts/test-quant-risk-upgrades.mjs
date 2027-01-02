import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyMacroEventTier,
  computeDailyDualDecision,
  normalizeDualInvestRecord,
  normalizeDualInvestState,
  resolveBtcDeepWaterTarget,
} from '../src/utils/dualInvestEngine.js';
import {
  buildDailyAutopilotActions,
  computeDailyRitualProgress,
} from '../src/utils/autopilotEngine.js';
import { computeGapAdjustedDcaWeights } from '../src/utils/rebalanceDcaHelper.js';
import {
  buildDailyDcaPreview,
  computeCashflowAdjustedNetWorthStats,
  createDefaultPortfolioState,
  normalizePortfolioState,
  summarizeDeepWaterOrders,
} from '../src/utils/portfolioStore.js';
import { applyReconciledDualRows } from '../src/utils/exchangeCsvReconciler.js';

const QUIET_EVENTS = [
  { id: 'fomc-future', level: '最高級央行事件', title: 'FOMC', targetIso: '2027-01-28T03:00:00+08:00' },
];

test('1. P0-1: BTC dynamic deep-water anchor & strict 50% deep reserve cap (no ETH near-leg leak)', () => {
  const filledBtcPortfolio = {
    ...createDefaultPortfolioState(),
    binanceAvailableUsdt: 2000,
    positions: {
      ...createDefaultPortfolioState().positions,
      BTC: { held: 0.02, avgPrice: 60000, target: 0.02 },
      ETH: { held: 0.5, avgPrice: 1700, target: 1.5 },
    },
    deepWaterOrders: [
      { id: 'eth-d1', symbol: 'ETH', exchange: 'binance', label: 'ETH 深水', limitPrice: 1200, qty: 0.2 },
    ],
  };

  // No BTC orders & spot <= 52750 -> dynamic 92% floored to $250 tick
  const btcTargetLow = resolveBtcDeepWaterTarget(44900, filledBtcPortfolio);
  assert.ok(btcTargetLow.tick < 44900 && btcTargetLow.tick % 250 === 0);
  assert.equal(btcTargetLow.tick, 41250);

  // With unfilled BTC order below spot -> tracks order tick
  const btcOrderPortfolio = {
    ...filledBtcPortfolio,
    deepWaterOrders: [
      ...filledBtcPortfolio.deepWaterOrders,
      { id: 'btc-d1', symbol: 'BTC', exchange: 'binance', label: 'BTC 深水', limitPrice: 40500, qty: 0.01 },
    ],
  };
  assert.equal(resolveBtcDeepWaterTarget(44900, btcOrderPortfolio).tick, 40500);

  // BTC is 100% filled (budget 0) while btcSpot < $52,750:
  // ETH near-strike ($1,500 > $1,200 deep anchor) MUST NOT unlock 50% deep-water reserve!
  // freeCashBeforeDeepWater = 2000 - 600 = 1400; 50% deep reserve = 700 -> freeCashStandard = 700.
  const decision = computeDailyDualDecision({
    prices: {
      BTC: { price: 44900, change24h: 0.5, high24h: 45500, low24h: 44200, source: 'ws' },
      ETH: { price: 1560, change24h: 0.5, high24h: 1580, low24h: 1530, source: 'ws' },
    },
    portfolio: filledBtcPortfolio,
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T22:45:00+08:00'),
    customAprs: { BTC: 120, ETH: 120 },
  });
  assert.equal(decision.coins.BTC.principalUsd, 0);
  assert.ok(decision.coins.ETH.principalUsd <= 700.01, `ETH non-deep principal ${decision.coins.ETH.principalUsd} leaked past freeCashStandard 700`);
});

test('2. P0-4: Autopilot honors marketSignals knife breaker, hard target caps & live prices in ritual progress', () => {
  const basePortfolio = {
    ...createDefaultPortfolioState(),
    gapAwareDca: true,
    binanceAvailableUsdt: 1500,
    binanceDailyDca: 10,
    okxAvailableUsdt: 500,
    okxDailyDca: 10,
    positions: {
      ...createDefaultPortfolioState().positions,
      BTC: { held: 0.02, avgPrice: 60000, target: 0.02 },
      ETH: { held: 1.0, avgPrice: 1700, target: 1.1 },
    },
    targetAllocation: { BTC: 60, ETH: 20, ADA: 5, ONDO: 5, HBAR: 5, LINK: 5 },
  };
  const prices = {
    BTC: { price: 44000, change24h: -2.0, high24h: 46000, low24h: 43800, source: 'ws' },
    ETH: { price: 1450, change24h: -1.5, high24h: 1500, low24h: 1440, source: 'ws' },
    ADA: { price: 0.25, change24h: 0, source: 'ws' },
    ONDO: { price: 0.3, change24h: 0, source: 'ws' },
    HBAR: { price: 0.06, change24h: 0, source: 'ws' },
    LINK: { price: 10, change24h: 0, source: 'ws' },
  };

  // Passing falling-knife marketSignals suppresses dual_golden_window
  const actionsKnife = buildDailyAutopilotActions({
    portfolio: basePortfolio,
    dualState: { records: [] },
    prices,
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T22:45:00+08:00'),
    marketSignals: {
      BTC: { sigmaEffPct: 3.5, change1hPct: -2.5, drawdown4hPct: 4.5, atr4hPct: 2.0, position24h: 0.1 },
      ETH: { sigmaEffPct: 4.2, change1hPct: -1.0, drawdown4hPct: 2.0, atr4hPct: 2.0, position24h: 0.3 },
    },
  });
  assert.equal(
    actionsKnife.some((a) => a.kind === 'dual_golden_window'),
    false,
    'Autopilot must not suggest dual golden entry during falling-knife breaker'
  );

  // BTC is at hard pos.target (0.02 / 0.02), so it must be excluded from allocation_drift
  const driftAct = actionsKnife.find((a) => a.kind === 'allocation_drift');
  if (driftAct) {
    assert.equal(
      driftAct.payload.underweight.some((u) => u.symbol === 'BTC'),
      false,
      'Hard-target-filled BTC must not be flagged as underweight in allocation_drift'
    );
  }

  // computeDailyRitualProgress accepts live prices cleanly
  const ritual = computeDailyRitualProgress({
    portfolio: basePortfolio,
    dualState: { records: [] },
    prices,
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T22:45:00+08:00'),
  });
  assert.ok(Array.isArray(ritual.items) && ritual.items.length === 3);
});

test('3. P1-6: Options expiry classified Tier-2, explicit (Tier-1)/(Tier-2) labels & independent farAprPct', () => {
  assert.equal(
    classifyMacroEventTier({
      id: 'deribit-options-dec25',
      title: '$9.8B BTC 選擇權到期',
      level: '交割風險',
    }),
    2
  );
  assert.equal(
    classifyMacroEventTier({ id: 'custom-1', title: '特別會議 (Tier-1)', level: '自訂' }),
    1
  );
  assert.equal(
    classifyMacroEventTier({ id: 'custom-2', title: '數據發布 (Tier-2)', level: '自訂' }),
    2
  );

  const portfolio = {
    ...createDefaultPortfolioState(),
    binanceAvailableUsdt: 4000,
    positions: {
      ...createDefaultPortfolioState().positions,
      BTC: { held: 0.005, avgPrice: 60000, target: 0.03 },
      ETH: { held: 0.2, avgPrice: 1700, target: 2.0 },
    },
  };
  const dec = computeDailyDualDecision({
    prices: {
      BTC: { price: 50000, change24h: 0.1, high24h: 50500, low24h: 49500, source: 'ws' },
      ETH: { price: 1600, change24h: 0.1, high24h: 1620, low24h: 1580, source: 'ws' },
    },
    portfolio,
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T22:45:00+08:00'),
    customAprs: { BTC: 150, ETH: 150, far: { BTC: 18, ETH: 16 } },
  });
  assert.equal(dec.coins.ETH.farSpotLimitRecommended, true);
  assert.equal(dec.coins.BTC.farSpotLimitRecommended, true);
});

test('4. P1-7: respectTargetQtyCap in rebalanceDcaHelper & openLockedUsd deduction in portfolioStore', () => {
  const res = computeGapAdjustedDcaWeights({
    rows: [
      { symbol: 'BTC', currentUsd: 800, targetUsd: 2000, heldQty: 0.02, targetQty: 0.02 },
      { symbol: 'ETH', currentUsd: 500, targetUsd: 1000, heldQty: 0.5, targetQty: 1.0 },
      { symbol: 'ADA', currentUsd: 300, targetUsd: 800, heldQty: 1000, targetQty: null },
    ],
    currentWeights: { BTC: 50, ETH: 35, ADA: 15, ONDO: 34, HBAR: 33, LINK: 33 },
    respectTargetQtyCap: true,
  });
  assert.equal(res.exchangeWeights.binance.BTC, 0);
  const btcChange = res.exchangeChanges.find((c) => c.symbol === 'BTC');
  assert.equal(btcChange.cappedByTargetQty, true);
  assert.equal(res.exchangeWeights.binance.ETH + res.exchangeWeights.binance.ADA, 100);

  const p = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 1000, binanceDailyDca: 10 };
  const s0 = summarizeDeepWaterOrders(p, {}, {}, { openLockedUsd: 0 });
  const s1 = summarizeDeepWaterOrders(p, {}, {}, { openLockedUsd: 400 });
  assert.ok(s1.excessAfterAllOrders <= s0.excessAfterAllOrders);
  assert.ok(s1.runwayDaysFullLoad < s0.runwayDaysFullLoad);

  const dcaLocked = buildDailyDcaPreview(p, {}, { openLockedUsd: 995 });
  assert.ok(dcaLocked.bBudget <= 5.01);
});

test('5. P1-8: Autopilot skips take-profit tranches marked status=executed', () => {
  const p = {
    ...createDefaultPortfolioState(),
    positions: {
      ...createDefaultPortfolioState().positions,
      LINK: { held: 10, avgPrice: 10, target: null },
    },
    takeProfitPlans: {
      LINK: [
        { id: 'tp-done', label: '第一槍', targetPrice: 12, sellPct: 20, status: 'executed' },
        { id: 'tp-open', label: '第二槍', targetPrice: 20, sellPct: 20, status: 'pending' },
      ],
    },
  };
  const acts = buildDailyAutopilotActions({
    portfolio: p,
    dualState: { records: [] },
    prices: { LINK: { price: 15, change24h: 2, source: 'ws' } },
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T12:00:00+08:00'),
  });
  assert.equal(acts.some((a) => a.kind === 'take_profit_hit'), false);
});

test('6. P2-11: CSV dual import preserves csvRowHash & markSynced; TWR stats exclude cashflows', () => {
  const applied = applyReconciledDualRows(
    normalizeDualInvestState({}),
    [
      {
        selected: true,
        kind: 'dual',
        rowHash: 'csv-hash-abc123',
        symbol: 'ETH',
        side: 'buy_low',
        outcome: 'exercised',
        principalUsd: 200,
        strikePrice: 1400,
        settlementDate: '2026-12-09',
        aprPct: 120,
      },
    ],
    { markSynced: true }
  );
  assert.equal(applied.appliedCount, 1);
  const rec = applied.nextDualState.records[0];
  assert.equal(rec.csvRowHash, 'csv-hash-abc123');
  assert.equal(rec.syncedToPortfolio, true);
  assert.equal(normalizeDualInvestRecord(rec).csvRowHash, 'csv-hash-abc123');

  // Deposit +$500 with zero market gain -> adjusted investment PnL = 0 and TWR max drawdown = 0
  const stats = computeCashflowAdjustedNetWorthStats(
    [
      { date: '2026-12-01', totalUsd: 1000 },
      { date: '2026-12-02', totalUsd: 1500 },
      { date: '2026-12-03', totalUsd: 1000 }, // withdraw 500
    ],
    [
      { id: 'dep-1', type: 'deposit', dateKey: '2026-12-02', totalProceedsUsd: 500, amountUsd: 500 },
      { id: 'wd-1', type: 'withdraw', dateKey: '2026-12-03', totalProceedsUsd: 500, amountUsd: 500 },
    ]
  );
  assert.equal(stats.netCashflowUsd, 0);
  assert.equal(Math.round(stats.adjustedPnlUsd), 0);
  assert.equal(Number(stats.twrMaxDrawdownPct.toFixed(2)), 0);
});

test('7. Regression: buildTranchesAndCoin never leaks 50% deep reserve into non-deep near leg', () => {
  // freeCashBeforeDeepWater = 1000 - 600 = 400 -> freeCashStandard = 200
  // Lock 200 via open Dual Invest so freeCashStandard becomes 0, while 200 deep-water reserve remains
  const portfolio = {
    ...createDefaultPortfolioState(),
    binanceAvailableUsdt: 1000,
    positions: {
      ...createDefaultPortfolioState().positions,
      BTC: { held: 0.01, avgPrice: 60000, target: 0.06 },
      ETH: { held: 1.0, avgPrice: 1700, target: 1.0 },
    },
    deepWaterOrders: [
      { id: 'btc-d-cap', symbol: 'BTC', exchange: 'binance', label: 'BTC 深水', limitPrice: 48250, qty: 0.01 },
    ],
  };
  const openRecords = [
    {
      id: 'open-lock-200',
      symbol: 'ETH',
      side: 'buy_low',
      outcome: 'open',
      principalUsd: 200,
      targetPrice: 1300,
      settlementTime: '2026-12-11 16:00 CST',
    },
  ];
  const dec = computeDailyDualDecision({
    prices: {
      BTC: { price: 50000, change24h: 0.5, high24h: 50500, low24h: 49500, source: 'ws' },
      ETH: { price: 1500, change24h: 0.5, high24h: 1520, low24h: 1480, source: 'ws' },
    },
    portfolio,
    radarEvents: QUIET_EVENTS,
    openRecords,
    nowMs: Date.parse('2026-12-10T22:45:00+08:00'),
    customAprs: { BTC: 120, ETH: 120 },
  });
  const nonDeepTotal = [...dec.coins.BTC.tranches, ...dec.coins.ETH.tranches]
    .filter((t) => !t.isDeepWater)
    .reduce((sum, t) => sum + t.principalUsd, 0);
  assert.ok(
    nonDeepTotal <= dec.deployableCashCap + 0.01,
    `non-deep tranches (${nonDeepTotal}) must not exceed deployableCashCap (${dec.deployableCashCap})`
  );
  assert.equal(dec.deployableCashCap, 0);
  // Also verify normalizeTakeProfitPlans preserves executed status, executedAt & planBaseHeld standalone
  const norm = normalizePortfolioState({
    takeProfitPlans: {
      LINK: [
        {
          id: 'tp-1',
          label: 'L1',
          targetPrice: 20,
          sellPct: 25,
          status: 'executed',
          executedAt: '2026-12-20T00:00:00Z',
          planBaseHeld: 50,
        },
      ],
    },
  });
  assert.equal(norm.takeProfitPlans.LINK[0].status, 'executed');
  assert.equal(norm.takeProfitPlans.LINK[0].executedAt, '2026-12-20T00:00:00Z');
  assert.equal(norm.takeProfitPlans.LINK[0].planBaseHeld, 50);

  // Verify computeDailyRitualProgress respects openLockedUsd when gapAwareDca is enabled
  const ritual = computeDailyRitualProgress({
    portfolio: {
      ...createDefaultPortfolioState(),
      gapAwareDca: true,
      binanceAvailableUsdt: 200,
      okxAvailableUsdt: 0,
      binanceDailyDca: 10,
      okxDailyDca: 0,
      tradeHistory: [],
    },
    dualState: { records: openRecords },
    alphaAccounts: [],
    prices: { BTC: { price: 50000, source: 'ws' }, ETH: { price: 1500, source: 'ws' } },
    radarEvents: QUIET_EVENTS,
    nowMs: Date.parse('2026-12-10T12:00:00+08:00'),
  });
  assert.equal(ritual.items.find((it) => it.id === 'dca')?.done, true);
});
