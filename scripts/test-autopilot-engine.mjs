import test from 'node:test';
import assert from 'node:assert/strict';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import {
  buildDailyAutopilotActions,
  computeDailyRitualProgress,
} from '../src/utils/autopilotEngine.js';
import {
  applyDeepWaterOrderFill,
  createDefaultPortfolioState,
  executeDailyDca,
  summarizeDeepWaterOrders,
  undoLatestDcaRecord,
} from '../src/utils/portfolioStore.js';
import { createDefaultDualInvestState } from '../src/utils/dualInvestEngine.js';

function makePrices(overrides = {}) {
  return {
    BTC: { price: 44000, change24h: -0.5, source: 'ws', ...overrides.BTC },
    ETH: { price: 1450, change24h: -0.4, source: 'ws', ...overrides.ETH },
    ADA: { price: 0.12, change24h: 0.1, source: 'ws', ...overrides.ADA },
    ONDO: { price: 0.22, change24h: 0.2, source: 'ws', ...overrides.ONDO },
    HBAR: { price: 0.05, change24h: 1.0, source: 'ws', ...overrides.HBAR },
    LINK: { price: 7.4, change24h: -0.2, source: 'ws', ...overrides.LINK },
  };
}

test('1. Detects pending daily DCA and suppresses once executed on the same CST day', () => {
  const portfolio = createDefaultPortfolioState();
  const dualState = createDefaultDualInvestState();
  const nowMs = Date.parse('2026-12-06T22:35:00+08:00');
  const prices = makePrices();

  const before = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices,
    radarEvents: [],
    nowMs,
    privacyMode: false,
  });
  const dcaItem = before.find((a) => a.kind === 'dca_pending');
  assert.ok(dcaItem, 'should detect pending DCA when none logged today');

  const execRes = executeDailyDca(portfolio, prices, '2026-12-06');
  assert.equal(execRes.changed, true);
  assert.ok(execRes.portfolio.tradeHistory[0]?.type === 'dca');

  const after = buildDailyAutopilotActions({
    portfolio: execRes.portfolio,
    dualState,
    prices,
    radarEvents: [],
    nowMs,
  });
  assert.equal(after.some((a) => a.kind === 'dca_pending'), false);

  const undone = undoLatestDcaRecord(execRes.portfolio, execRes.record, '2026-12-06');
  assert.equal(undone.changed, true);
  assert.equal(undone.portfolio.binanceAvailableUsdt, portfolio.binanceAvailableUsdt);
});

test('2. Detects deep-water limit order hits, applies 1-click fill, and respects privacyMode', () => {
  const portfolio = createDefaultPortfolioState();
  const dualState = createDefaultDualInvestState();
  const hitPrices = makePrices({ ETH: { price: 1350 } }); // <= eth-deep-1 ($1,360)
  const nowMs = Date.parse('2026-12-06T14:00:00+08:00');

  const maskedActions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices: hitPrices,
    radarEvents: [],
    nowMs,
    privacyMode: true,
  });
  const maskedHit = maskedActions.find((a) => a.kind === 'deep_water_hit');
  assert.ok(maskedHit, 'should detect eth-deep-1 hit at $1,350');
  assert.equal(maskedHit.detail.includes('$1,350'), false, 'privacyMode must hide dollar prices');

  const ethOrder = portfolio.deepWaterOrders.find((o) => o.symbol === 'ETH' && o.limitPrice === 1360);
  const fillRes = applyDeepWaterOrderFill(portfolio, ethOrder, '2026-12-06');
  assert.equal(fillRes.changed, true);
  assert.ok(fillRes.portfolio.realFilledOrderIds[ethOrder.id]);

  const afterFill = buildDailyAutopilotActions({
    portfolio: fillRes.portfolio,
    dualState,
    prices: hitPrices,
    radarEvents: [],
    nowMs,
  });
  assert.equal(
    afterFill.some((a) => a.id === `deep-hit-${ethOrder.id}`),
    false,
    'filled order must no longer trigger hit alert'
  );
});

test('3. Detects overdue 16:00 CST Dual Investment settlement, TWAP readiness, TP hits, and Alpha alerts', () => {
  const base = createDefaultPortfolioState();
  const portfolio = {
    ...base,
    takeProfitPlans: {
      BTC: [{ id: 'tp1', label: '第一階止盈', targetPrice: 43000, sellPct: 20 }],
    },
  };
  const dualState = createDefaultDualInvestState();
  dualState.records = [
    {
      id: 'di-open-1',
      symbol: 'BTC',
      direction: 'buy_low',
      principalUsd: 100,
      targetPrice: 42000,
      aprPct: 120,
      dateKey: '2026-12-06',
      settlementTime: '2026-12-06T16:00:00+08:00',
      outcome: 'open',
    },
  ];
  const actions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices: makePrices({ BTC: { price: 44500 } }),
    radarEvents: [],
    alphaUnreadCount: 2,
    alphaLatestTitle: 'Binance Alpha New Airdrop TEST',
    alphaAccounts: [{ id: 'a1', entries: { '2026-12-05': { actualVolume: 1025 } } }],
    twapMap: { 'BTC:2026-12-06': { twapPrice: 43900 } },
    nowMs: Date.parse('2026-12-06T16:15:00+08:00'),
  });

  assert.ok(actions.some((a) => a.kind === 'dual_settlement_due' && a.detail.includes('1/1')));
  assert.ok(actions.some((a) => a.kind === 'take_profit_hit'));
  assert.ok(actions.some((a) => a.kind === 'alpha_airdrop_unread'));
  assert.ok(actions.some((a) => a.kind === 'alpha_checkin_pending'));
});

test('4. Bugfix regressions: malformed deepWaterOrders never emit NaN in autopilot or summarizeDeepWaterOrders', () => {
  const base = createDefaultPortfolioState();
  const portfolio = {
    ...base,
    deepWaterOrders: [
      { id: 'bad-order-nan', symbol: 'BTC', exchange: 'binance', label: '壞掉的掛單', limitPrice: 50000, qty: 'NaN' },
      ...base.deepWaterOrders,
    ],
  };
  const actions = buildDailyAutopilotActions({
    portfolio,
    dualState: createDefaultDualInvestState(),
    prices: makePrices({ BTC: { price: 44000 }, ETH: { price: 1450 } }),
    radarEvents: [],
    nowMs: Date.parse('2026-12-06T14:00:00+08:00'),
    privacyMode: false,
  });
  assert.equal(actions.some((a) => a.id === 'deep-hit-bad-order-nan'), false);
  assert.equal(actions.some((a) => String(a.detail).includes('NaN')), false);

  const summary = summarizeDeepWaterOrders(base, {
    BTC: { price: 0 },
    ETH: { price: Number.NaN },
  });
  assert.ok(Number.isFinite(summary.totalMarketCost) && summary.totalMarketCost > 0);
  assert.ok(Number.isFinite(summary.totalSavings));
});

test('5. P0-3 computeDailyRitualProgress & DailyAutopilotBar SSR render 60s daily loop badges cleanly', async () => {
  const nowMs = Date.parse('2026-12-17T22:45:00+08:00');
  const portfolio0 = createDefaultPortfolioState();
  const dual0 = createDefaultDualInvestState();
  const alpha0 = [{ id: 'a1', entries: { '2026-12-16': { actualVolume: 1024 } } }];

  const prog0 = computeDailyRitualProgress({
    portfolio: portfolio0,
    dualState: dual0,
    alphaAccounts: alpha0,
    radarEvents: [],
    nowMs,
  });
  assert.equal(prog0.completedCount, 0);
  assert.equal(prog0.totalCount, 3);
  assert.equal(prog0.allDone, false);

  const afterDca = executeDailyDca(portfolio0, makePrices(), '2026-12-17').portfolio;
  const prog2 = computeDailyRitualProgress({
    portfolio: afterDca,
    dualState: dual0,
    alphaAccounts: [{ id: 'a1', entries: { '2026-12-17': { actualVolume: 1024 } } }],
    radarEvents: [],
    nowMs,
  });
  assert.equal(prog2.completedCount, 2);

  const dualDoneState = {
    ...dual0,
    records: [
      {
        id: 'di-tomorrow',
        symbol: 'BTC',
        side: 'buy_low',
        outcome: 'open',
        dateKey: '2026-12-18',
        settlementTime: '2026-12-18 16:00 CST',
      },
    ],
  };
  const prog3 = computeDailyRitualProgress({
    portfolio: afterDca,
    dualState: dualDoneState,
    alphaAccounts: [{ id: 'a1', entries: { '2026-12-17': { actualVolume: 1024 } } }],
    radarEvents: [],
    nowMs,
  });
  assert.equal(prog3.completedCount, 3);
  assert.equal(prog3.allDone, true);

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const barMod = await vite.ssrLoadModule('/src/components/DailyAutopilotBar.jsx');
    const htmlPending = renderToStaticMarkup(
      React.createElement(barMod.default, {
        actions: [{ id: 'dca-pending', kind: 'dca_pending', severity: 'medium', title: '今日定投待執行', detail: '詳情', actionLabel: '執行' }],
        ritualProgress: prog2,
      })
    );
    assert.ok(htmlPending.includes('今日閉環 2/3'));
    assert.ok(htmlPending.includes('✓ 今日定投'));
    assert.ok(htmlPending.includes('○ 16:00 雙幣'));
    assert.equal(htmlPending.includes('NaN'), false);

    const htmlAllDone = renderToStaticMarkup(
      React.createElement(barMod.default, { actions: [], ritualProgress: prog3 })
    );
    assert.ok(htmlAllDone.includes('今日閉環 3/3'));
    assert.ok(htmlAllDone.includes('✓ 16:00 雙幣'));
  } finally {
    await vite.close();
  }
});
