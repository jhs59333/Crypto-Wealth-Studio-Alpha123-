import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGapAdjustedDcaWeights } from '../src/utils/rebalanceDcaHelper.js';
import {
  applyReconciledDualRows,
  applyReconciledSpotRows,
  parseExchangeCsv,
  reconcileCsvRows,
} from '../src/utils/exchangeCsvReconciler.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';
import { createDefaultDualInvestState, normalizeDualInvestState } from '../src/utils/dualInvestEngine.js';

const COCKPIT_COINS = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];

test('1. computeGapAdjustedDcaWeights normalizes positive gaps to 100, stays accumulation-only, and handles zero-gap unchanged', () => {
  const rows = [
    { symbol: 'BTC', targetUsd: 1000, currentUsd: 1100 }, // overweight -> 0
    { symbol: 'ETH', targetUsd: 600, currentUsd: 400 },   // gap 200
    { symbol: 'ADA', targetUsd: 300, currentUsd: 300 },   // on target -> 0
    { symbol: 'ONDO', targetUsd: 250, currentUsd: 150 },  // gap 100
    { symbol: 'HBAR', targetUsd: 200, currentUsd: 150 },  // gap 50
    { symbol: 'LINK', targetUsd: 200, currentUsd: 170 },  // gap 30
    { symbol: 'SOL', targetUsd: 500, currentUsd: 0 },     // out of scope -> ignored
  ];

  const currentWeights = { BTC: 40, ETH: 25, ADA: 10, ONDO: 9, HBAR: 8, LINK: 8 };
  const res = computeGapAdjustedDcaWeights({ rows, currentWeights, totalWeight: 100 });

  assert.equal(res.unchanged, false);
  assert.equal(res.totalGapUsd, 380);
  assert.equal(Object.keys(res.nextWeights).length, 6);
  for (const sym of COCKPIT_COINS) {
    assert.ok(Number.isInteger(res.nextWeights[sym]));
    assert.ok(res.nextWeights[sym] >= 0);
  }
  const weightSum = COCKPIT_COINS.reduce((s, sym) => s + res.nextWeights[sym], 0);
  assert.equal(weightSum, 100);
  assert.equal(res.nextWeights.BTC, 0);
  assert.equal(res.nextWeights.ADA, 0);
  assert.ok(res.nextWeights.ETH > res.nextWeights.ONDO);
  assert.ok(res.nextWeights.ONDO > res.nextWeights.HBAR);
  assert.ok(res.nextWeights.HBAR > res.nextWeights.LINK);
  assert.equal(res.changes.length, 6);

  // Zero-gap unchanged case
  const zeroRows = COCKPIT_COINS.map((sym) => ({
    symbol: sym,
    targetUsd: 100,
    currentUsd: 120,
  }));
  const zeroRes = computeGapAdjustedDcaWeights({
    rows: zeroRows,
    currentWeights: { BTC: 40, ETH: 25, ADA: 10, ONDO: 9, HBAR: 8, LINK: 8 },
  });
  assert.equal(zeroRes.unchanged, true);
  assert.equal(zeroRes.totalGapUsd, 0);
  assert.deepEqual(zeroRes.nextWeights, { BTC: 40, ETH: 25, ADA: 10, ONDO: 9, HBAR: 8, LINK: 8 });
  assert.ok(zeroRes.changes.every((c) => c.delta === 0));

  // Percentage fallback + grouped currentWeights
  const pctRes = computeGapAdjustedDcaWeights({
    rows: [
      { symbol: 'BTC', targetPct: 40, currentPct: 30 },
      { symbol: 'ETH', targetPct: 25, currentPct: 20 },
      { symbol: 'ADA', targetPct: 10, currentPct: 15 },
    ],
    currentWeights: {
      binance: { BTC: 50, ETH: 35, ADA: 15 },
      okx: { ONDO: 34, HBAR: 33, LINK: 33 },
    },
  });
  assert.equal(pctRes.unchanged, false);
  assert.equal(COCKPIT_COINS.reduce((s, sym) => s + pctRes.nextWeights[sym], 0), 100);
  assert.equal(pctRes.nextWeights.BTC, 67);
  assert.equal(pctRes.nextWeights.ETH, 33);
  assert.equal(pctRes.nextWeights.ADA, 0);
});

test('2. parseExchangeCsv parses Binance Spot EN + ZH with BOM, CRLF, quoted commas & skips out-of-scope coins', () => {
  const enCsv =
    '\uFEFFDate(UTC),Pair,Side,Price,Executed,Amount,Fee,Status\r\n' +
    '2026-12-05 18:00:00,BTCUSDT,BUY,"41,600.00","0.00096 BTC","39.94 USDT",0.04 USDT,Filled\r\n' +
    '2026-12-06 04:15:00,ETHUSDT,SELL,"1,650.50","0.25 ETH","412.63 USDT",0.41 USDT,Filled\r\n' +
    '2026-12-06 05:00:00,SOLUSDT,BUY,120.00,1.5 SOL,180.00 USDT,0.18 USDT,Filled\r\n' +
    '2026-12-06 06:00:00,ADAUSDT,BUY,0.1305,100 ADA,13.05 USDT,0.01 USDT,Canceled\r\n';

  const enParsed = parseExchangeCsv(enCsv);
  assert.equal(enParsed.format, 'binance_spot');
  assert.equal(enParsed.exchange, 'Binance');
  assert.equal(enParsed.totalRows, 4);
  assert.equal(enParsed.parsedRows.length, 2);
  assert.equal(enParsed.skippedCount, 2);
  assert.equal(enParsed.errors.length, 0);

  const btcRow = enParsed.parsedRows[0];
  assert.equal(btcRow.kind, 'spot');
  assert.equal(btcRow.symbol, 'BTC');
  assert.equal(btcRow.side, 'BUY');
  assert.equal(btcRow.price, 41600);
  assert.equal(btcRow.qty, 0.00096);
  assert.equal(btcRow.amountUsdt, 39.94);
  assert.equal(btcRow.dateKey, '2026-12-06'); // 18:00 UTC -> 02:00 UTC+8 next day
  assert.ok(btcRow.id.startsWith('csv-spot-'));

  const ethRow = enParsed.parsedRows[1];
  assert.equal(ethRow.symbol, 'ETH');
  assert.equal(ethRow.side, 'SELL');
  assert.equal(ethRow.price, 1650.5);

  // Traditional & Simplified Chinese Binance Spot headers
  const zhCsv =
    '\uFEFF日期(UTC),交易對,方向,成交均價,已成交,成交額,手續費\n' +
    '2026-12-07 01:00:00,ADAUSDT,買入,"0.1310","1,000 ADA","131.00 USDT","0.13 USDT"\n' +
    '2026-12-07 02:00:00,ONDOUSDT,買入,"0.2320","100 ONDO","23.20 USDT","0.02 USDT"\n';

  const zhParsed = parseExchangeCsv(zhCsv);
  assert.equal(zhParsed.format, 'binance_spot');
  assert.equal(zhParsed.parsedRows.length, 1);
  assert.equal(zhParsed.parsedRows[0].symbol, 'ADA');
  assert.equal(zhParsed.parsedRows[0].qty, 1000);
  assert.equal(zhParsed.skippedCount, 1); // ONDO is OKX-only, skipped on Binance
});

test('3. parseExchangeCsv parses Binance Dual Investment (BTC/ETH Buy Low & Sell High) and OKX Spot (ONDO/HBAR/LINK)', () => {
  const dualCsv =
    'Subscription Date,Invested Asset,Target Asset,Direction,Target Price,Subscription Amount,APR,Settlement Date,Settlement Price,Settled Amount,Settled Asset,Status\n' +
    '2026-12-03 05:10:48,USDT,BTC,Buy Low,"57,500",225,152.78%,2026-12-04,"51,042.83",0.00392908 BTC,BTC,Exercised\n' +
    '2026-12-08 14:30:00,ETH,USDT,Sell High,"1,850",0.5 ETH,95.4%,2026-12-09,"1,790.00",0.50130685 ETH,ETH,Not Exercised\n' +
    '2026-12-09 15:00:00,USDT,SOL,Buy Low,110,100,120%,2026-12-10,,,,Open\n';

  const dualParsed = parseExchangeCsv(dualCsv);
  assert.equal(dualParsed.format, 'binance_dual');
  assert.equal(dualParsed.exchange, 'Binance');
  assert.equal(dualParsed.parsedRows.length, 2);
  assert.equal(dualParsed.skippedCount, 1); // SOL skipped for Dual Invest

  const buyLow = dualParsed.parsedRows[0];
  assert.equal(buyLow.kind, 'dual');
  assert.equal(buyLow.symbol, 'BTC');
  assert.equal(buyLow.side, 'BUY_LOW');
  assert.equal(buyLow.strikePrice, 57500);
  assert.equal(buyLow.principalUsd, 225);
  assert.equal(buyLow.aprPct, 152.78);
  assert.equal(buyLow.outcome, 'exercised');
  assert.equal(buyLow.settledAsset, 'BTC');
  assert.ok(buyLow.id.startsWith('csv-dual-'));

  const sellHigh = dualParsed.parsedRows[1];
  assert.equal(sellHigh.symbol, 'ETH');
  assert.equal(sellHigh.side, 'SELL_HIGH');
  assert.equal(sellHigh.strikePrice, 1850);
  assert.equal(sellHigh.principalUsd, 925); // 0.5 ETH * 1850
  assert.equal(sellHigh.outcome, 'not_exercised');

  // OKX Spot (ONDO-USDT, HBAR-USDT, LINK-USDT, plus out-of-scope BTC-USDT on OKX)
  const okxCsv =
    'Order ID,FillTime,Instrument,Side,Filled Price,Filled Amount,Filled Value,Fee,Fee Currency,State\n' +
    'okx-101,2026-12-08 10:00:00,ONDO-USDT,Buy,0.2320,100,23.20,0.02,USDT,Filled\n' +
    'okx-102,2026-12-08 10:05:00,HBAR-USDT,Buy,0.0489,500,24.45,0.02,USDT,Filled\n' +
    'okx-103,2026-12-08 10:10:00,LINK-USDT,Sell,7.40,3,22.20,0.02,USDT,Filled\n' +
    'okx-104,2026-12-08 10:15:00,BTC-USDT,Buy,50000,0.001,50.00,0.05,USDT,Filled\n';

  const okxParsed = parseExchangeCsv(okxCsv);
  assert.equal(okxParsed.format, 'okx_spot');
  assert.equal(okxParsed.exchange, 'OKX');
  assert.equal(okxParsed.parsedRows.length, 3);
  assert.equal(okxParsed.skippedCount, 1); // BTC-USDT skipped on OKX
  assert.deepEqual(
    okxParsed.parsedRows.map((r) => r.symbol),
    ['ONDO', 'HBAR', 'LINK']
  );

  // Unknown CSV handling
  const unknownRes = parseExchangeCsv('Foo,Bar,Baz\n1,2,3\n');
  assert.equal(unknownRes.format, 'unknown');
  assert.ok(unknownRes.errors.length > 0);
});

test('4. reconcileCsvRows detects matched, partial_diff, and new rows within tolerances', () => {
  const spotCsv =
    'Date(UTC),Pair,Side,Price,Executed,Amount,Fee\n' +
    '2026-12-05 18:00:00,BTCUSDT,BUY,41600,0.00097,40.35,0.04\n' + // ~1.04% qty diff vs 0.00096 seed -> matched
    '2026-12-08 04:00:00,ETHUSDT,BUY,1360,0.045,61.20,0.06\n' +    // ~10% qty diff vs eth-deep-1 (0.05) -> partial_diff
    '2026-12-09 08:00:00,ADAUSDT,BUY,0.1300,200,26.00,0.03\n';     // missing -> new

  const parsedSpot = parseExchangeCsv(spotCsv);
  const portfolio = {
    ...createDefaultPortfolioState(),
    deepWaterOrders: [
      { id: 'eth-deep-1', symbol: 'ETH', exchange: 'binance', limitPrice: 1360, qty: 0.05 },
    ],
  };

  const dualCsv =
    'Subscription Date,Invested Asset,Target Asset,Direction,Target Price,Subscription Amount,APR,Settlement Date,Status\n' +
    '2026-12-03 05:10:48,USDT,BTC,Buy Low,57550,225.5,152.78%,2026-12-04,Exercised\n' + // within ±1% strike & ±$1 principal -> matched
    '2026-12-09 14:00:00,USDT,ETH,Buy Low,1450,150,140%,2026-12-10,Open\n';            // missing -> new

  const parsedDual = parseExchangeCsv(dualCsv);
  const dualState = createDefaultDualInvestState();

  const recon = reconcileCsvRows([...parsedSpot.parsedRows, ...parsedDual.parsedRows], {
    portfolio,
    dualState,
  });

  assert.equal(recon.matchedCount, 2); // BTC spot + BTC dual
  assert.equal(recon.diffCount, 1);    // ETH spot partial_diff
  assert.equal(recon.newCount, 2);     // ADA spot + ETH dual
  assert.equal(recon.totalUsdtDelta, -26); // ADA BUY -26, open dual 0
  assert.equal(recon.items.filter((i) => i.selected).length, 2);
});

test('5. applyReconciledSpotRows and applyReconciledDualRows are pure, idempotent, and schema-faithful', () => {
  const initialPortfolio = normalizePortfolioStateForTest();
  const initialSnapshot = JSON.stringify(initialPortfolio);

  const spotCsv =
    'Order ID,FillTime,Instrument,Side,Filled Price,Filled Amount,Filled Value,Fee,Fee Currency,State\n' +
    'okx-ondo-1,2026-12-08 10:00:00,ONDO-USDT,Buy,0.20,100,20.00,0.02,USDT,Filled\n' +
    'okx-ondo-2,2026-12-09 10:00:00,ONDO-USDT,Sell,0.30,40,12.00,0.00,USDT,Filled\n';

  const parsedSpot = parseExchangeCsv(spotCsv);
  const reconSpot = reconcileCsvRows(parsedSpot.parsedRows, { portfolio: initialPortfolio });

  const { nextPortfolio, appliedCount, cashImpactUsd } = applyReconciledSpotRows(
    initialPortfolio,
    reconSpot.items
  );

  // Input untouched
  assert.equal(JSON.stringify(initialPortfolio), initialSnapshot);
  assert.equal(appliedCount, 2);
  assert.equal(nextPortfolio.positions.ONDO.held, 60);
  assert.equal(nextPortfolio.positions.ONDO.avgPrice, 0.2);
  assert.equal(nextPortfolio.okxAvailableUsdt, 92); // 100 - 20 + 12
  assert.equal(nextPortfolio.realizedPnlTotal, 4); // (0.30 - 0.20) * 40
  assert.equal(cashImpactUsd.okx, -8);
  assert.ok(nextPortfolio.tradeHistory.some((t) => t.id.startsWith('csv-spot-')));

  // Re-applying same items is strictly idempotent
  const secondApply = applyReconciledSpotRows(nextPortfolio, reconSpot.items);
  assert.equal(secondApply.appliedCount, 0);
  assert.equal(secondApply.nextPortfolio.positions.ONDO.held, 60);
  assert.equal(secondApply.nextPortfolio.okxAvailableUsdt, 92);

  // Dual Investment merge + schema v2 upgrade + idempotency
  const legacyDualState = normalizeDualInvestState({
    schemaVersion: 2,
    records: [],
  });
  const dualCsv =
    'Subscription Date,Invested Asset,Target Asset,Direction,Target Price,Subscription Amount,APR,Settlement Date,Status\n' +
    '2026-12-09 14:00:00,USDT,ETH,Buy Low,1450,150,140%,2026-12-10,Not Exercised\n';
  const parsedDual = parseExchangeCsv(dualCsv);
  const reconDual = reconcileCsvRows(parsedDual.parsedRows, { dualState: legacyDualState });

  const dualApply1 = applyReconciledDualRows(legacyDualState, reconDual.items);
  assert.equal(dualApply1.appliedCount, 1);
  assert.equal(dualApply1.nextDualState.schemaVersion, 3);
  assert.equal(dualApply1.nextDualState.records.length, 1);
  assert.equal(dualApply1.nextDualState.records[0].outcome, 'interest');
  assert.equal(dualApply1.nextDualState.records[0].settlementTime, '2026-12-10 16:00 CST');
  assert.ok(dualApply1.nextDualState.records[0].id.startsWith('csv-dual-'));

  const dualApply2 = applyReconciledDualRows(dualApply1.nextDualState, reconDual.items);
  assert.equal(dualApply2.appliedCount, 0);
  assert.equal(dualApply2.nextDualState.records.length, 1);
});

test('6. Bugfix regressions: single-digit timestamps, same-second BUY before SELL, and SELL_HIGH settledQty bonus', () => {
  const sameSecCsv =
    'Date(UTC),Pair,Side,Price,Executed,Amount,Fee\n' +
    '2026-12-6 9:05:00,ADAUSDT,SELL,0.20,100,20.00,0.00\n' +
    '2026-12-6 9:05:00,ADAUSDT,BUY,0.10,100,10.00,0.00\n';
  const parsed = parseExchangeCsv(sameSecCsv);
  assert.equal(parsed.parsedRows.length, 2);
  assert.equal(parsed.parsedRows[0].timestampIso, '2026-12-06T09:05:00.000Z');

  const emptyPort = {
    ...normalizePortfolioStateForTest(),
    positions: {
      ...normalizePortfolioStateForTest().positions,
      ADA: { held: 0, avgPrice: 0, target: null, note: '' },
    },
  };
  const recon = reconcileCsvRows(parsed.parsedRows, { portfolio: emptyPort });
  const applied = applyReconciledSpotRows(emptyPort, recon.items);
  assert.equal(applied.appliedCount, 2);
  assert.equal(applied.nextPortfolio.positions.ADA.held, 0);
  assert.equal(applied.nextPortfolio.realizedPnlTotal, 10);

  const shBonusRes = applyReconciledDualRows(createDefaultDualInvestState(), [
    {
      id: 'csv-dual-sh-exact-bonus',
      kind: 'dual',
      symbol: 'ETH',
      side: 'SELL_HIGH',
      strikePrice: 1850,
      qty: 0.5,
      settledQty: 0.5025,
      principalUsd: 925,
      aprPct: 95.4,
      dateKey: '2026-12-10',
      outcome: 'not_exercised',
      selected: true,
    },
  ]);
  assert.equal(shBonusRes.appliedCount, 1);
  assert.equal(shBonusRes.nextDualState.records[0].earnedCoinQty, 0.0025);
  assert.equal(shBonusRes.nextDualState.records[0].acquiredQty, 0.0025);
});

function normalizePortfolioStateForTest() {
  const base = createDefaultPortfolioState();
  return {
    ...base,
    binanceAvailableUsdt: 500,
    okxAvailableUsdt: 100,
    positions: {
      ...base.positions,
      ONDO: { held: 0, avgPrice: 0, target: null, note: '' },
    },
    tradeHistory: [],
  };
}
