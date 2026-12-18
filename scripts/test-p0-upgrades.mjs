import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PORTFOLIO_BASELINE,
  RADAR_EVENTS,
  SNAPSHOT_META,
  ETF_AND_ONCHAIN,
  computeBearMarketDay,
} from '../src/data/marketSnapshot.js';
import {
  DCA_RESERVE_USD,
  computeDailyDualDecision,
} from '../src/utils/dualInvestEngine.js';
import { computeGapAdjustedDcaWeights } from '../src/utils/rebalanceDcaHelper.js';
import {
  buildDailyAutopilotActions,
  evaluateMacroCalendarStaleness,
} from '../src/utils/autopilotEngine.js';
import {
  buildDailyDcaPreview,
  createDefaultPortfolioState,
  executeDailyDca,
  undoLatestDcaRecord,
} from '../src/utils/portfolioStore.js';
import { mergeSyncPayloads } from '../src/utils/gistSync.js';

test('1. computeBearMarketDay computes UTC+8 cycle days dynamically and post-12/10 macro calendar is not stale', () => {
  assert.equal(computeBearMarketDay(Date.parse('2026-12-10T16:00:00+08:00')), 430);
  assert.equal(computeBearMarketDay(Date.parse('2026-12-11T09:05:00+08:00')), 431);
  assert.equal(SNAPSHOT_META.bearMarketDay, ETF_AND_ONCHAIN.bearMarketDay);

  const stalenessDec11 = evaluateMacroCalendarStaleness(
    RADAR_EVENTS,
    Date.parse('2026-12-11T10:00:00+08:00'),
    14
  );
  assert.equal(stalenessDec11.isStale, false);
  assert.ok(stalenessDec11.upcomingTier1Count >= 2, 'Dec 15 PPI & Dec 23 PCE must cover 14d window after Dec 10 CPI');
});

test('2. Dual Invest resolves ETH deep-water anchor dynamically from active orders while keeping $600 DCA reserve', () => {
  assert.equal(DCA_RESERVE_USD, 600);
  const nowMs = Date.parse('2026-12-11T22:45:00+08:00');
  const res = computeDailyDualDecision({
    prices: {
      BTC: { price: 50177, change24h: 0.5, high24h: 51000, low24h: 49500, source: 'ws' },
      ETH: { price: 1680, change24h: 0.4, high24h: 1700, low24h: 1650, source: 'ws' },
    },
    portfolio: {
      ...PORTFOLIO_BASELINE,
      binanceAvailableUsdt: 1399.06,
      realFilledOrderIds: {},
    },
    radarEvents: RADAR_EVENTS,
    ethUseDeepWater: true,
    nowMs,
  });

  // Since baseline active ETH order is $1,360/$1,160 (NOT legacy $1,558), deep-water mode aligns to $1,360 instead of stale $1,555!
  assert.equal(
    res.coins.ETH.referenceStrikes.far.strikePrice,
    1360,
    `ETH far reference strike (${res.coins.ETH.referenceStrikes.far.strikePrice}) should track active $1,360 order`
  );
  assert.ok(res.coins.ETH.referenceStrikes.near.strikePrice < 1680);
  assert.equal(res.dcaReserveUsd, 600);
  assert.equal(res.deployableCashWithDeepWater, 799.06);
});

test('3. computeGapAdjustedDcaWeights computes independent 100% per-exchange DCA weights while keeping flat nextWeights', () => {
  const res = computeGapAdjustedDcaWeights({
    rows: [
      { symbol: 'BTC', actualUsd: 1200, targetUsd: 1000 }, // overweight -> 0
      { symbol: 'ETH', actualUsd: 1500, targetUsd: 1800 }, // gap 300
      { symbol: 'ADA', actualUsd: 700, targetUsd: 1000 },  // gap 300
      { symbol: 'ONDO', actualUsd: 200, targetUsd: 600 },  // gap 400
      { symbol: 'HBAR', actualUsd: 100, targetUsd: 300 },  // gap 200
      { symbol: 'LINK', actualUsd: 400, targetUsd: 600 },  // gap 200
    ],
    currentWeights: {
      binance: { BTC: 50, ETH: 35, ADA: 15 },
      okx: { ONDO: 34, HBAR: 33, LINK: 33 },
    },
  });

  const flatSum = Object.values(res.nextWeights).reduce((s, n) => s + n, 0);
  const binSum = res.exchangeWeights.binance.BTC + res.exchangeWeights.binance.ETH + res.exchangeWeights.binance.ADA;
  const okxSum = res.exchangeWeights.okx.ONDO + res.exchangeWeights.okx.HBAR + res.exchangeWeights.okx.LINK;

  assert.equal(flatSum, 100);
  assert.equal(binSum, 100);
  assert.equal(okxSum, 100);
  assert.equal(res.exchangeWeights.binance.BTC, 0);
  assert.equal(res.exchangeWeights.binance.ETH, 50);
  assert.equal(res.exchangeWeights.binance.ADA, 50);
  assert.equal(res.exchangeWeights.okx.ONDO, 50);
  assert.equal(res.exchangeWeights.okx.HBAR, 25);
  assert.equal(res.exchangeWeights.okx.LINK, 25);
});

test('4. buildDailyAutopilotActions emits privacy-safe allocation_drift for underweight coins', () => {
  const actions = buildDailyAutopilotActions({
    portfolio: PORTFOLIO_BASELINE,
    dualState: { records: [] },
    prices: {
      BTC: { price: 50177, change24h: 0.5, source: 'ws' },
      ETH: { price: 1505, change24h: 0.4, source: 'ws' },
      ADA: { price: 0.1305, change24h: 0.2, source: 'ws' },
      ONDO: { price: 0.232, change24h: 0.2, source: 'ws' },
      HBAR: { price: 0.05, change24h: 0.1, source: 'ws' },
      LINK: { price: 7.4, change24h: 0.1, source: 'ws' },
    },
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-11T10:00:00+08:00'),
    privacyMode: true,
  });

  const drift = actions.find((a) => a.kind === 'allocation_drift');
  assert.ok(drift, 'should emit allocation_drift when coins lag targetAllocation');
  assert.equal(drift.tab, 'wealth');
  assert.equal(drift.detail.includes('$'), false, 'privacyMode must not leak USD values');
});

test('5. mergeSyncPayloads merges desktop Dual Invest and mobile Alpha check-ins idempotently by ID', () => {
  const localPayload = {
    updatedAt: '2026-12-10T10:00:00.000Z',
    data: {
      cws_v17_alpha_accounts: [
        {
          id: 'acc-main',
          name: '主號',
          entries: {
            '2026-12-09': { actualVolume: 1025 },
            '2026-12-10': { actualVolume: 1030 }, // edited locally
          },
        },
      ],
      cws_v17_dual_invest: {
        schemaVersion: 3,
        records: [
          { id: 'di-1', symbol: 'BTC', outcome: 'open', principalUsd: 100, targetPrice: 48500, aprPct: 90, dateKey: '2026-12-10', settlementTime: '2026-12-10 16:00 CST' },
        ],
      },
      cws_v17_portfolio_state: {
        binanceAvailableUsdt: 1399.06,
        tradeHistory: [{ id: 'tr-local', timestamp: '2026-12-10T09:00:00Z' }],
      },
    },
  };

  const cloudPayload = {
    updatedAt: '2026-12-10T12:00:00.000Z', // newer timestamp on other device
    data: {
      cws_v17_alpha_accounts: [
        {
          id: 'acc-main',
          name: '主號',
          entries: {
            '2026-12-09': { actualVolume: 1025 },
          },
        },
        {
          id: 'acc-sub',
          name: '小號',
          entries: { '2026-12-10': { actualVolume: 512 } },
        },
      ],
      cws_v17_dual_invest: {
        schemaVersion: 3,
        records: [
          { id: 'di-1', symbol: 'BTC', outcome: 'interest', principalUsd: 100, targetPrice: 48500, aprPct: 90, dateKey: '2026-12-10', settlementTime: '2026-12-10 16:00 CST', settledAt: '2026-12-10T08:01:00Z' },
          { id: 'di-cloud-2', symbol: 'ETH', outcome: 'open', principalUsd: 120, targetPrice: 1435, aprPct: 110, dateKey: '2026-12-11', settlementTime: '2026-12-11 16:00 CST' },
        ],
      },
      cws_v17_portfolio_state: {
        binanceAvailableUsdt: 1405.5,
        tradeHistory: [{ id: 'tr-cloud', timestamp: '2026-12-10T11:30:00Z' }],
      },
    },
  };

  const merged = mergeSyncPayloads(localPayload, cloudPayload);
  const accMain = merged.data.cws_v17_alpha_accounts.find((a) => a.id === 'acc-main');
  const accSub = merged.data.cws_v17_alpha_accounts.find((a) => a.id === 'acc-sub');
  assert.ok(accMain.entries['2026-12-10'], 'local mobile alpha entry must NOT be wiped by newer cloud sync');
  assert.ok(accSub.entries['2026-12-10'], 'cloud sub-account entry must be preserved');

  const rec1 = merged.data.cws_v17_dual_invest.records.find((r) => r.id === 'di-1');
  const rec2 = merged.data.cws_v17_dual_invest.records.find((r) => r.id === 'di-cloud-2');
  assert.equal(rec1.outcome, 'interest', 'settled state must win over stale open state');
  assert.ok(rec2, 'additional cloud record must be preserved');

  const tradeIds = merged.data.cws_v17_portfolio_state.tradeHistory.map((t) => t.id);
  assert.deepEqual(tradeIds, ['tr-cloud', 'tr-local']);
});

test('6. P0-1 Gap-Aware Daily DCA zeros out target-reached coins and pauses full exchanges cleanly', () => {
  const prices = {
    BTC: { price: 46000 },
    ETH: { price: 1400 },
    ADA: { price: 0.38 },
    ONDO: { price: 0.25 },
    HBAR: { price: 0.06 },
    LINK: { price: 7.5 },
  };
  const base = createDefaultPortfolioState();
  // Baseline BTC is 0.01958908 / 0.01959 (100% full), ETH 1.0164 / 1.1103 (has gap), ADA overweight at targetAllocation
  const gapPreview = buildDailyDcaPreview({ ...base, gapAwareDca: true }, prices);
  assert.equal(gapPreview.gapAwareMode, true);
  assert.equal(gapPreview.effectiveWeights.binance.BTC, 0);
  assert.equal(gapPreview.effectiveWeights.binance.ETH, 100);
  assert.ok(gapPreview.zeroedSymbols.includes('BTC'));
  assert.equal(gapPreview.bBudget, base.binanceDailyDca);

  const execRes = executeDailyDca({ ...base, gapAwareDca: true }, prices, '2026-12-17');
  assert.equal(execRes.changed, true);
  assert.ok(execRes.record.note.includes('[缺口動態]'));
  const btcItem = execRes.record.items.find((i) => i.symbol === 'BTC');
  const ethItem = execRes.record.items.find((i) => i.symbol === 'ETH');
  assert.equal(btcItem, undefined, '100% filled BTC must receive $0 in gap-aware mode');
  assert.ok(ethItem && ethItem.cost === base.binanceDailyDca);

  // Undo restores exact prior cash & positions
  const undone = undoLatestDcaRecord(execRes.portfolio, execRes.record, '2026-12-17');
  assert.equal(undone.portfolio.binanceAvailableUsdt, base.binanceAvailableUsdt);
  assert.equal(undone.portfolio.positions.ETH.held, base.positions.ETH.held);

  // When all Binance coins reach >= 100% target, Binance DCA pauses and preserves USDT
  const fullBinance = {
    ...base,
    gapAwareDca: true,
    positions: {
      ...base.positions,
      BTC: { ...base.positions.BTC, held: 0.02, target: 0.01959 },
      ETH: { ...base.positions.ETH, held: 1.12, target: 1.1103 },
      ADA: { ...base.positions.ADA, held: 6000, target: 5000 },
    },
  };
  const pausedPreview = buildDailyDcaPreview(fullBinance, prices);
  assert.ok(pausedPreview.pausedExchanges.includes('Binance'));
  assert.equal(pausedPreview.bBudget, 0);
  assert.equal(pausedPreview.bTotalW, 0);
});
