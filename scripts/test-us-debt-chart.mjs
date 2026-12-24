import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import macroLiveHandler from '../api/macro-live.js';
import {
  US_DEBT_CACHE_KEY,
  US_DEBT_CACHE_TTL_MS,
  alignYieldToDebtRows,
  computeDebtKpis,
  computeRangeStats,
  daysBetweenIso,
  filterDebtRowsByRange,
  formatDebtAxisTick,
  parseFiscalDebtRows,
  readUsDebtCache,
  subtractDaysIso,
  writeUsDebtCache,
} from '../src/utils/usDebtData.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function buildSyntheticSeries() {
  // ~6 years of monthly/regular points ending 2026-12-10
  return [
    { record_date: '2026-12-10', tot_pub_debt_out_amt: '40806765587446.26' },
    { record_date: '2026-09-11', tot_pub_debt_out_amt: '40266765587446.26' }, // 90 days prior -> +0.54T => 5400/90 = $60.0 億/day
    { record_date: '2025-12-10', tot_pub_debt_out_amt: '38606765587446.26' }, // 365 days prior -> +2.20T
    { record_date: '2023-12-11', tot_pub_debt_out_amt: '33800000000000.00' }, // ~3Y
    { record_date: '2021-12-10', tot_pub_debt_out_amt: '28900000000000.00' }, // ~5Y
    { record_date: '2018-01-02', tot_pub_debt_out_amt: '20490000000000.00' }, // >5Y (MAX)
  ];
}

test('1. parseFiscalDebtRows sorts ascending, converts to Trillions, deduplicates & filters invalid rows', () => {
  const raw = [
    { record_date: '2026-12-10', tot_pub_debt_out_amt: '40800000000000.00' },
    { record_date: '2026-12-08', tot_pub_debt_out_amt: '40750000000000.00' },
    { record_date: '2026-12-08', tot_pub_debt_out_amt: '40760000000000.00' }, // duplicate date
    { record_date: 'invalid-date', tot_pub_debt_out_amt: '40700000000000.00' },
    { record_date: '2026-02-30', tot_pub_debt_out_amt: '40700000000000.00' }, // non-existent calendar date
    { record_date: '2026-12-07', tot_pub_debt_out_amt: '-100' },
    { record_date: '2026-12-06', tot_pub_debt_out_amt: null },
    { record_date: '2020-01-02', tot_pub_debt_out_amt: '23200000000000.00' },
  ];

  const rows = parseFiscalDebtRows(raw);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].date, '2020-01-02');
  assert.equal(rows[0].debtT, 23.2);
  assert.equal(rows[1].date, '2026-12-08');
  assert.equal(rows[1].debtT, 40.76);
  assert.equal(rows[2].date, '2026-12-10');
  assert.equal(rows[2].debtT, 40.8);
});

test('2. filterDebtRowsByRange handles 1Y, 3Y, 5Y, MAX and edge cases cleanly', () => {
  const rows = parseFiscalDebtRows(buildSyntheticSeries());
  assert.equal(rows.length, 6);

  const r1y = filterDebtRowsByRange(rows, '1Y');
  assert.equal(r1y[0].date, '2025-12-10');
  assert.equal(r1y[r1y.length - 1].date, '2026-12-10');
  assert.equal(r1y.length, 3);

  const r3y = filterDebtRowsByRange(rows, '3Y');
  assert.equal(r3y[0].date, '2023-12-11');
  assert.equal(r3y.length, 4);

  const r5y = filterDebtRowsByRange(rows, '5Y');
  assert.equal(r5y[0].date, '2021-12-10');
  assert.equal(r5y.length, 5);

  const rMax = filterDebtRowsByRange(rows, 'MAX');
  assert.equal(rMax[0].date, '2018-01-02');
  assert.equal(rMax.length, 6);

  // Single-row edge case
  const one = filterDebtRowsByRange([rows[rows.length - 1]], '1Y');
  assert.equal(one.length, 1);
  assert.deepEqual(filterDebtRowsByRange([], '5Y'), []);
});

test('3. computeDebtKpis & computeRangeStats compute accurate YoY, 90D daily pace (億/天), and negative edge case', () => {
  const rows = parseFiscalDebtRows(buildSyntheticSeries());
  const kpis = computeDebtKpis(rows);
  assert.ok(kpis);
  assert.equal(kpis.latest.date, '2026-12-10');
  assert.ok(Math.abs(kpis.latest.debtT - 40.80676558744626) < 1e-6);

  assert.equal(kpis.yoy.available, true);
  assert.equal(kpis.yoy.baseDate, '2025-12-10');
  assert.ok(Math.abs(kpis.yoy.deltaT - 2.2) < 1e-6);
  assert.ok(Math.abs(kpis.yoy.pct - (2.2 / 38.60676558744626) * 100) < 1e-4);

  assert.equal(kpis.pace90d.available, true);
  assert.equal(kpis.pace90d.days, 90);
  assert.ok(Math.abs(kpis.pace90d.dailyYi - 60.0) < 1e-4);

  // Range stats for 5Y
  const r5y = filterDebtRowsByRange(rows, '5Y');
  const stats5y = computeRangeStats(r5y);
  assert.equal(stats5y.startDate, '2021-12-10');
  assert.equal(stats5y.endDate, '2026-12-10');
  assert.ok(Math.abs(stats5y.deltaT - (40.80676558744626 - 28.9)) < 1e-6);

  // Short dataset (< 14 days) should mark pace90d/yoy unavailable cleanly
  const shortRows = parseFiscalDebtRows([
    { record_date: '2026-12-09', tot_pub_debt_out_amt: '40790000000000' },
    { record_date: '2026-12-10', tot_pub_debt_out_amt: '40800000000000' },
  ]);
  const shortKpis = computeDebtKpis(shortRows);
  assert.equal(shortKpis.yoy.available, false);
  assert.equal(shortKpis.pace90d.available, false);

  // 200-day dataset should allow 90d pace but reject YoY (< 330 days)
  const midRows = parseFiscalDebtRows([
    { record_date: '2026-05-24', tot_pub_debt_out_amt: '39500000000000' },
    { record_date: '2026-09-11', tot_pub_debt_out_amt: '40260000000000' },
    { record_date: '2026-12-10', tot_pub_debt_out_amt: '40800000000000' },
  ]);
  const midKpis = computeDebtKpis(midRows);
  assert.equal(midKpis.yoy.available, false);
  assert.equal(midKpis.pace90d.available, true);

  // Axis tick formatting prevents duplicates on narrow & medium spans
  assert.equal(formatDebtAxisTick(40.824, 0.35), '$40.82T');
  assert.equal(formatDebtAxisTick(38.45, 2.5), '$38.5T');
  assert.equal(formatDebtAxisTick(36.2, 8.0), '$36T');
  assert.equal(daysBetweenIso('2026-09-11', '2026-12-10'), 90);
  assert.equal(subtractDaysIso('2026-12-10', 365), '2025-12-10');
});

test('4. Cache write/read respects cws_us_debt_cache key, 12h TTL, and corrupt JSON resilience', () => {
  const storage = createMemStorage();
  const rows = parseFiscalDebtRows(buildSyntheticSeries());
  const t0 = Date.UTC(2026, 11, 14, 1, 0, 0);

  writeUsDebtCache(rows, t0, storage);
  assert.ok(storage.getItem(US_DEBT_CACHE_KEY));

  // Fresh at +11h59m
  const fresh = readUsDebtCache(t0 + US_DEBT_CACHE_TTL_MS - 60_000, storage);
  assert.ok(fresh);
  assert.equal(fresh.isFresh, true);
  assert.equal(fresh.rows.length, 6);
  assert.equal(fresh.updatedDate, '2026-12-14');

  // Expired at +12h01m (still returns rows for fallback badge)
  const stale = readUsDebtCache(t0 + US_DEBT_CACHE_TTL_MS + 60_000, storage);
  assert.ok(stale);
  assert.equal(stale.isFresh, false);
  assert.equal(stale.rows.length, 6);

  // Corrupt JSON does not throw
  storage.setItem(US_DEBT_CACHE_KEY, '{not-valid-json');
  assert.equal(readUsDebtCache(t0, storage), null);

  // Non-finite debtT rows are safely filtered without throwing in writeUsDebtCache
  const filteredWrite = writeUsDebtCache(
    [
      { date: '2026-12-09', debtT: NaN },
      { date: '2026-12-10', debtT: 40.8 },
    ],
    t0,
    storage
  );
  assert.equal(filteredWrite.rows.length, 1);
  assert.equal(filteredWrite.rows[0].debtT, 40.8);
});

test('5. alignYieldToDebtRows aligns weekly 10Y yield series to daily debt dates', () => {
  const debtRows = [
    { date: '2026-11-20', debtT: 40.5 },
    { date: '2026-12-01', debtT: 40.6 },
    { date: '2026-12-10', debtT: 40.8 },
  ];
  const yieldPoints = [
    { date: '2026-11-30', yieldPct: 4.75 },
    { date: '2026-12-07', yieldPct: 4.88 },
  ];
  const aligned = alignYieldToDebtRows(debtRows, yieldPoints, 14);
  assert.deepEqual(aligned, [null, 4.75, 4.88]);
});

test('6. api/macro-live.js ?us10yHistory=1 normalizes ^TNX and handles failures gracefully', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes('%5ETNX'));
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              timestamp: [1765152000, 1796860800],
              indicators: { quote: [{ close: [42.15, 4.88] }] },
            },
          ],
        },
      }),
      { status: 200 }
    );
  };

  try {
    let statusCode = 0;
    let payload = null;
    await macroLiveHandler(
      { query: { us10yHistory: '1' } },
      {
        setHeader: () => {},
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              payload = data;
              return data;
            },
          };
        },
      }
    );
    assert.equal(statusCode, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.points.length, 2);
    assert.equal(payload.points[0].yieldPct, 4.215); // 42.15 / 10
    assert.equal(payload.points[1].yieldPct, 4.88);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('7. Vite SSR renders UsDebtChart (empty, stale cache fallback), OverviewTab & MarketStructureTab cleanly', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const prevStorage = globalThis.localStorage;
  try {
    const usDebtMod = await vite.ssrLoadModule('/src/components/UsDebtChart.jsx');
    const overviewMod = await vite.ssrLoadModule('/src/components/OverviewTab.jsx');
    const marketMod = await vite.ssrLoadModule('/src/components/MarketStructureTab.jsx');

    // A) Without localStorage (initial loading shell, no crash)
    const emptyHtml = renderToStaticMarkup(React.createElement(usDebtMod.default));
    assert.ok(emptyHtml.includes('美國聯邦總國債趨勢'));
    assert.equal(emptyHtml.includes('NaN'), false);

    // B) With expired cache in localStorage -> shows KPIs, 5Y active, and fallback cache badge
    const storage = createMemStorage();
    const rows = parseFiscalDebtRows(buildSyntheticSeries());
    const oldTs = Date.now() - US_DEBT_CACHE_TTL_MS - 3600_000;
    writeUsDebtCache(rows, oldTs, storage);
    globalThis.localStorage = storage;

    const cachedHtml = renderToStaticMarkup(React.createElement(usDebtMod.default));
    assert.ok(cachedHtml.includes('$40.81 T'));
    assert.ok(cachedHtml.includes('+$2.20 T'));
    assert.ok(cachedHtml.includes('平均每天新增 $60.0 億'));
    assert.ok(cachedHtml.includes('快取數據（更新於'));
    assert.ok(cachedHtml.includes('疊加 10Y 殖利率'));
    assert.ok(cachedHtml.includes('5Y'));
    assert.equal(cachedHtml.includes('NaN'), false);

    // C) OverviewTab & MarketStructureTab mount UsDebtChart without NaN or errors
    const prices = {
      BTC: { price: 47950, change24h: 0.3 },
      ETH: { price: 1478, change24h: 0.8 },
      ADA: { price: 0.125, change24h: -0.6 },
      ONDO: { price: 0.217, change24h: -0.88 },
      HBAR: { price: 0.0472, change24h: 0.75 },
      LINK: { price: 7.21, change24h: 1.24 },
    };

    const overviewHtml = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs: { currency: 'USD', usdTwdRate: 32.5, autoRate: true },
      })
    );
    assert.equal(overviewHtml.includes('NaN'), false);

    const marketHtml = renderToStaticMarkup(
      React.createElement(marketMod.default, {
        prices,
        privacyMode: false,
        initialSubTab: 'macro',
      })
    );
    assert.ok(marketHtml.includes('美國聯邦總國債趨勢'));
    assert.ok(marketHtml.includes('$40.81 T'));
    assert.equal(marketHtml.includes('NaN'), false);
  } finally {
    globalThis.localStorage = prevStorage;
    await vite.close();
  }
});
