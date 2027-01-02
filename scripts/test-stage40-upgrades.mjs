import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import * as engine from '../src/utils/dualInvestEngine.js';
import {
  applyDualSettlementToPortfolio,
  buildSellHighExecutionTicket,
  ceilToTick,
  computeDailyDualDecision,
  computeSellHighGuard,
  evaluateBmsbWwiCycleRegime,
  evaluateTwapSettlement,
  getOpenDualInvestSummary,
  settleDualInvestRecord,
} from '../src/utils/dualInvestEngine.js';
import {
  getMonthKeyTaipei,
  summarizeMonthlyPassiveCashflow,
} from '../src/utils/monthlyCashflow.js';
import { runWealthLoopPush } from './notify-wealth-loop.mjs';

const ROOT = path.resolve('.');

test('Track A: DualInvestmentPanel uses tr.aprPct, DualYieldDefenseBar has draft UX, and 16:00 TG syncs Yield-Defense + privacy', async () => {
  const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/DualInvestmentPanel.jsx'), 'utf8');
  assert.match(panelSrc, /const legAprPct =/);
  assert.match(panelSrc, /tr\.aprPct/);
  assert.match(panelSrc, /aprPct: legAprPct/);
  assert.match(panelSrc, /rawStrike < minSafeStrike/);

  const barSrc = fs.readFileSync(path.join(ROOT, 'src/components/DualYieldDefenseBar.jsx'), 'utf8');
  assert.match(barSrc, /capDraft/);
  assert.match(barSrc, /onBlur=\{\(\) => handleDraftBlur\(s\)\}/);
  assert.match(barSrc, /type=\{privacyMode \? 'password' : 'number'\}/);

  // Full-position BTC & ETH portfolio triggers extreme deep-water yield-defense in 16:00 Wealth Loop TG
  const nowMs = Date.parse('2026-12-28T08:00:00Z'); // 16:00 CST
  const fullPortfolio = {
    binanceAvailableUsdt: 1400,
    okxAvailableUsdt: 500,
    binanceDailyDca: 6.07,
    okxDailyDca: 6.07,
    positions: {
      BTC: { held: 0.05, avgPrice: 50000, target: 0.05 },
      ETH: { held: 1.0, avgPrice: 1600, target: 1.0 },
    },
    deepWaterOrders: [],
    realFilledOrderIds: {},
  };
  const quietPrices = {
    BTC: { price: 50000, change24h: 0.5, source: 'binance_rest' },
    ETH: { price: 1600, change24h: 0.4, source: 'binance_rest' },
  };
  const quietSignals = {
    BTC: { sigmaEffPct: 2.5, change1hPct: 0.1, drawdown4hAtr: 0.3, position24h: 0.55 },
    ETH: { sigmaEffPct: 3.0, change1hPct: 0.1, drawdown4hAtr: 0.3, position24h: 0.55 },
  };

  const resPublic = await runWealthLoopPush({
    dryRun: true,
    privacyMode: false,
    nowMs,
    portfolio: fullPortfolio,
    prices: quietPrices,
    marketSignals: quietSignals,
    radarEvents: [],
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 120, ETH: 90 },
  });
  assert.match(resPublic.message.body, /極端深水/);
  assert.doesNotMatch(resPublic.message.body, /手動解鎖 ETH/);

  const resPrivate = await runWealthLoopPush({
    dryRun: true,
    privacyMode: true,
    nowMs,
    portfolio: fullPortfolio,
    prices: quietPrices,
    marketSignals: quietSignals,
    radarEvents: [],
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { BTC: 120, ETH: 90 },
  });
  assert.match(resPrivate.message.body, /極端深水防守/);
  assert.doesNotMatch(resPrivate.message.body, /\$600/);
  assert.doesNotMatch(resPrivate.message.body, /\$120|\$90|\$1,400|\$6\.07/);
});

test('Track B: summarizeMonthlyPassiveCashflow rolls up Dual + Alpha + Spot/Exercised sells with zero double-counting', () => {
  assert.equal(getMonthKeyTaipei('2026-12-31T20:00:00Z'), '2027-01'); // 2027-01-01 04:00 CST
  assert.equal(getMonthKeyTaipei('2026-12-15'), '2026-12');

  const dualRecords = [
    {
      id: 'di-bl-1',
      symbol: 'BTC',
      side: 'buy_low',
      outcome: 'interest',
      dateKey: '2026-12-10',
      earnedInterestUsd: 1.5,
      tenorDays: 1,
    },
    {
      id: 'di-sh-int-1',
      symbol: 'ETH',
      side: 'sell_high',
      outcome: 'interest',
      dateKey: '2026-12-20',
      earnedCoinQty: 0.002,
      targetPrice: 2000,
      tenorDays: 1,
    },
    {
      id: 'di-sh-ex-1',
      symbol: 'BTC',
      side: 'sell_high',
      outcome: 'exercised',
      dateKey: '2027-01-02',
      coinQty: 0.01,
      targetPrice: 60000,
      proceedsUsd: 600,
      tenorDays: 1,
    },
    {
      id: 'di-open-1',
      symbol: 'BTC',
      side: 'buy_low',
      outcome: 'open',
      dateKey: '2027-01-03',
      earnedInterestUsd: 9.99,
      tenorDays: 1,
    },
  ];

  const alphaAccounts = [
    {
      id: 'acc-1',
      entries: {
        '2026-12-01': { wearCost: 30.0, airdrops: [{ name: 'A1', income: 60.0 }] },
        '2026-12-15': { wearCost: 33.2, airdropIncome: 54.28 },
        '2027-01-01': { wearCost: 2.1, airdrops: [] },
      },
    },
  ];

  const tradeHistory = [
    // Dual Buy-Low deposit cashflow MUST be ignored here (already counted from dualRecords!)
    { id: 't-dep-1', dualInvestRecordId: 'di-bl-1', type: 'deposit', dateKey: '2026-12-10', amountUsd: 1.5 },
    // Plain spot sell in 2026-12
    { id: 't-spot-1', type: 'sell', dateKey: '2026-12-22', realizedPnlUsd: 25.0 },
    // Dual Sell-High exercised sell in 2027-01
    { id: 't-sh-1', dualInvestRecordId: 'di-sh-ex-1', type: 'sell', dateKey: '2027-01-02', realizedPnlUsd: 100.0 },
  ];

  const report = summarizeMonthlyPassiveCashflow({
    dualRecords,
    alphaAccounts,
    tradeHistory,
    prices: { ETH: { price: 1800 }, BTC: { price: 58000 } },
    dailyDcaTotalUsd: 12.14,
    monthKey: '2026-12',
    nowMs: Date.parse('2027-01-02T07:00:00Z'),
  });

  const dec = report.summary;
  assert.equal(dec.key, '2026-12');
  assert.equal(dec.dualBuyLowInterestUsd, 1.5);
  assert.equal(dec.dualSellHighInterestUsd, 3.6); // 0.002 ETH * $1800 live spot
  assert.equal(dec.dualInterestTotalUsd, 5.1);
  assert.equal(dec.alphaAirdropUsd, 114.28);
  assert.equal(dec.alphaWearUsd, 63.2);
  assert.equal(dec.alphaNetUsd, 51.08);
  assert.equal(dec.alphaRoiPct, 80.8);
  assert.equal(dec.spotSellRealizedPnlUsd, 25);
  assert.equal(dec.dualExercisedSellPnlUsd, 0);
  assert.equal(dec.totalCashflowUsd, 81.18); // 5.1 + 51.08 + 25 (no double-count of t-dep-1!)

  const jan = report.byMonth['2027-01'];
  assert.equal(jan.dualInterestTotalUsd, 0); // open record excluded
  assert.equal(jan.dualExercisedSellPnlUsd, 100);
  assert.equal(jan.alphaNetUsd, -2.1);
  assert.equal(jan.totalCashflowUsd, 97.9);
  assert.equal(report.all.totalCashflowUsd, 179.08);
});

test('Track B SSR: MonthlyCashflowCard masks every sensitive number in privacyMode', async () => {
  const vite = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/MonthlyCashflowCard.jsx');
    const Card = mod.default;
    const htmlPrivate = renderToStaticMarkup(
      React.createElement(Card, {
        dualRecords: [
          { id: 'd1', symbol: 'BTC', side: 'buy_low', outcome: 'interest', dateKey: '2026-12-12', earnedInterestUsd: 12.34, tenorDays: 1 },
        ],
        alphaAccounts: [
          { id: 'a1', entries: { '2026-12-12': { wearCost: 63.2, airdrops: [{ name: 'T', income: 114.28 }] } } },
        ],
        tradeHistory: [{ id: 's1', type: 'sell', dateKey: '2026-12-12', realizedPnlUsd: 45.67 }],
        prices: { BTC: { price: 50000 } },
        dailyDcaTotalUsd: 12.14,
        currencyPrefs: { currency: 'USD', usdTwdRate: 32.5 },
        privacyMode: true,
      })
    );
    assert.match(htmlPrivate, /月度被動現金流總表/);
    assert.match(htmlPrivate, /•••••/);
    assert.doesNotMatch(htmlPrivate, /114\.28|63\.20|51\.08|12\.34|45\.67/);
  } finally {
    await vite.close();
  }
});

test('Track C: dualInvestEngine.js split stays < 100 KB and re-exports full public API', () => {
  const engineSize = fs.statSync(path.join(ROOT, 'src/utils/dualInvestEngine.js')).size;
  const mathSize = fs.statSync(path.join(ROOT, 'src/utils/dualInvestMath.js')).size;
  const recordsSize = fs.statSync(path.join(ROOT, 'src/utils/dualInvestRecords.js')).size;
  assert.ok(engineSize < 100 * 1024, `dualInvestEngine.js too large: ${engineSize}`);
  assert.ok(mathSize > 1000 && recordsSize > 10000);

  const requiredExports = [
    'DUAL_INVEST_STORAGE_KEY',
    'DUAL_INVEST_UPDATED_EVENT',
    'TENOR_DAYS',
    'DAYS_PER_YEAR',
    'DEFAULT_YIELD_DEFENSE_CAP_BY_SYM',
    'floorToTick',
    'ceilToTick',
    'ensureBuyLowStrike',
    'ensureSellHighStrike',
    'getDailySettlementSlot',
    'parseSettlementTimeMs',
    'evaluateBmsbWwiCycleRegime',
    'computeDailyDualDecision',
    'normalizeDualInvestRecord',
    'normalizeDualInvestState',
    'settleDualInvestRecord',
    'applyDualSettlementToPortfolio',
    'reconcileSettledSeedDualRecords',
    'readDualInvestState',
    'saveDualInvestState',
    'buildBuyLowExecutionTicket',
    'buildSellHighExecutionTicket',
    'summarizeDualPerformance',
  ];
  for (const name of requiredExports) {
    assert.ok(name in engine && engine[name] !== undefined, `Missing re-export: ${name}`);
  }
});

test('Track D: Protected Sell-High E2E lifecycle (cost guard, ticket, open lock, TWAP interest & exercise, idempotency, BMSB)', () => {
  // 1. Cost floor lock
  const locked = computeSellHighGuard({ sym: 'BTC', spot: 48000, avgPrice: 52000 });
  assert.equal(locked.isUnlocked, false);
  assert.equal(locked.minSellHighStrike, ceilToTick(52000 * 1.005, 250));

  const unlocked = computeSellHighGuard({ sym: 'BTC', spot: 60000, avgPrice: 52000 });
  assert.equal(unlocked.isUnlocked, true);

  // 2. Ticket validation rejects <= spot and < cost floor
  const badBelowSpot = buildSellHighExecutionTicket({
    sym: 'BTC',
    strikePrice: 59000,
    coinQty: 0.01,
    spot: 60000,
    costFloorPrice: 52000,
  });
  assert.equal(badBelowSpot.ok, false);

  const badBelowFloor = buildSellHighExecutionTicket({
    sym: 'BTC',
    strikePrice: 51500,
    coinQty: 0.01,
    spot: 51000,
    costFloorPrice: 52000,
  });
  assert.equal(badBelowFloor.ok, false);

  const goodTicket = buildSellHighExecutionTicket({
    sym: 'BTC',
    strikePrice: 62000,
    coinQty: 0.01,
    aprPct: 182.5,
    spot: 60000,
    costFloorPrice: 52000,
    privacyMode: true,
  });
  assert.equal(goodTicket.ok, true);
  assert.equal(goodTicket.strikePrice, 62000);
  assert.doesNotMatch(goodTicket.clipboardText, /0\.01000/);

  // 3. Open Sell-High locks held balance so availableSellHighQty deducts locked qty
  const openShRecord = {
    id: 'sh-open-1',
    symbol: 'BTC',
    side: 'sell_high',
    outcome: 'open',
    coinQty: 0.01,
    principalUsd: 620,
    targetPrice: 62000,
    aprPct: 182.5,
    tenorDays: 1,
    dateKey: '2027-01-03',
    settlementTime: '2027-01-03 16:00 CST',
  };
  const openSummary = getOpenDualInvestSummary([openShRecord], Date.parse('2027-01-02T08:00:00Z'));
  assert.equal(openSummary.openLockedUsd, 0);
  assert.equal(openSummary.openSellHighQtyBySym.BTC, 0.01);

  const decision = computeDailyDualDecision({
    prices: { BTC: { price: 60000, change24h: 1.0, source: 'binance_rest' }, ETH: { price: 2000, change24h: 0.5, source: 'binance_rest' } },
    portfolio: {
      binanceAvailableUsdt: 1500,
      positions: {
        BTC: { held: 0.03, avgPrice: 52000, target: 0.03 },
        ETH: { held: 1.0, avgPrice: 1800, target: 1.0 },
      },
      deepWaterOrders: [],
      realFilledOrderIds: {},
    },
    radarEvents: [],
    nowMs: Date.parse('2027-01-02T08:00:00Z'),
    openRecords: [openShRecord],
  });
  assert.equal(Number(decision.coins.BTC.sellHighPlan.availableSellHighQty.toFixed(6)), 0.02);

  // 4. TWAP Settlement — Case 1: NOT exercised (bonus coin lowers avgPrice, realizedPnl unchanged, idempotent)
  const basePortfolio = {
    binanceAvailableUsdt: 1500,
    realizedPnlTotal: 0,
    positions: { BTC: { held: 0.03, avgPrice: 52000, target: 0.03 } },
    tradeHistory: [],
  };
  const twapLow = evaluateTwapSettlement(openShRecord, { ok: true, twapPrice: 61500, source: 'binance_klines' });
  assert.equal(twapLow.suggestedOutcome, 'interest');
  const settledInt = settleDualInvestRecord(openShRecord, twapLow.suggestedOutcome, '2027-01-03T08:00:00Z');
  assert.ok(settledInt.earnedCoinQty > 0);
  const pAfterInt = applyDualSettlementToPortfolio(basePortfolio, settledInt, '2027-01-03');
  assert.ok(pAfterInt.positions.BTC.held > 0.03);
  assert.ok(pAfterInt.positions.BTC.avgPrice < 52000);
  assert.equal(pAfterInt.realizedPnlTotal, 0);
  // Idempotent on 2nd apply
  assert.equal(applyDualSettlementToPortfolio(pAfterInt, settledInt, '2027-01-03'), pAfterInt);

  // 5. TWAP Settlement — Case 2: Exercised (reduces held, adds USDT proceeds + realizedPnl, idempotent)
  const twapHigh = evaluateTwapSettlement(openShRecord, { ok: true, twapPrice: 62500, source: 'binance_klines' });
  assert.equal(twapHigh.suggestedOutcome, 'exercised');
  const settledEx = settleDualInvestRecord(openShRecord, twapHigh.suggestedOutcome, '2027-01-03T08:00:00Z');
  const pAfterEx = applyDualSettlementToPortfolio(basePortfolio, settledEx, '2027-01-03');
  assert.equal(Number(pAfterEx.positions.BTC.held.toFixed(6)), 0.02);
  assert.ok(pAfterEx.binanceAvailableUsdt > 1500 + 620);
  assert.ok(pAfterEx.realizedPnlTotal > 100);
  assert.equal(pAfterEx.tradeHistory[0].type, 'sell');
  assert.equal(pAfterEx.tradeHistory[0].dualInvestRecordId, 'sh-open-1');
  // Idempotent on 2nd apply
  assert.equal(applyDualSettlementToPortfolio(pAfterEx, settledEx, '2027-01-03'), pAfterEx);

  // 6. BMSB × WWI bull transition check flows cleanly into DualCoinStrategyCard anchor
  const baseTs = Date.parse('2026-06-01T00:00:00Z');
  const flatWeekly = Array.from({ length: 30 }, (_, i) => ({
    ts: baseTs + i * 7 * 24 * 3600 * 1000,
    close: 50000,
  }));
  const bullRegime = evaluateBmsbWwiCycleRegime({ btcWeeklyCandles: flatWeekly, btcSpot: 60000, wwiTipHeight: 1050000 });
  assert.equal(bullRegime.bmsbPosition, 'above');
  assert.equal(bullRegime.wwiPhase, 'bull');
  assert.equal(bullRegime.isBullTransitionConfirmed, true);
  assert.equal(bullRegime.lambdaBear, 1.1);
});
