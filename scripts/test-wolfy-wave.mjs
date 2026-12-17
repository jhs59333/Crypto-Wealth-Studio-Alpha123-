import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import {
  BEAR_BLOCKS,
  BLOCK_BUCKETS,
  BULL_BLOCKS,
  WOLFY_HISTORICAL_CYCLES,
  buildWolfyChartSeries,
  computeCycleEchoes,
  computeWolfyWave,
  estimateFallbackTipHeight,
  getTrailingBlockMs,
  getWwiColor,
  heightToTimestampMs,
  timestampMsToHeight,
} from '../src/utils/wolfyWaveEngine.js';

test('1. Exact WWI landmarks, pre-Cycle-1 clamping, and boundary tactical zones', () => {
  for (const h of [210000, 420000, 630000, 840000, 1050000]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 0.5, `Halving #${h} must have WWI = 0.5`);
    assert.equal(res.phase, 'bull');
  }

  for (const h of [288750, 498750, 708750, 918750, 1128750]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 1, `Peak #${h} must have WWI = 1.0`);
    assert.equal(res.isPeakLandmark, true);
    assert.equal(res.zone.id, 'exact_cycle_peak', `Peak #${h} must NOT fall into bear_markdown`);
  }

  for (const h of [131250, 341250, 551250, 761250, 971250, 1181250]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 0, `Bottom #${h} must have WWI = 0.0`);
    assert.equal(res.isBottomLandmark, true);
    assert.equal(res.zone.id, 'exact_cycle_bottom');
  }

  // Pre-Cycle-1 boundary safety (never negative cycleStartBottom)
  const genesis = computeWolfyWave(0);
  assert.ok(genesis.milestones.cycleStartBottom >= 0);
  assert.equal(genesis.isPreCycleOne, true);
  assert.equal(genesis.nextMilestone.height, 78750);

  const pre105 = computeWolfyWave(105000);
  assert.ok(pre105.milestones.cycleStartBottom >= 0);
  assert.equal(pre105.isPreCycleOne, true);
  assert.equal(pre105.nextMilestone.height, 131250);
});

test('2. Exact 3:1 Bull/Bear slopes and upstream 6-stop WAVE_COLOR_STOPS endpoints', () => {
  const earlyBull = computeWolfyWave(761250 + 39375);
  assert.equal(earlyBull.wwi, 0.25);
  assert.equal(earlyBull.phase, 'bull');
  assert.equal(earlyBull.cycleNumber, 4);

  const midBear = computeWolfyWave(918750 + BEAR_BLOCKS / 2);
  assert.equal(midBear.wwi, 0.5);
  assert.equal(midBear.phase, 'bear');
  assert.equal(midBear.cycleNumber, 4);

  const a = computeWolfyWave(840000);
  const b = computeWolfyWave(840000 + BULL_BLOCKS * 0.1);
  assert.ok(Math.abs(b.wwi - a.wwi - 0.1) < 1e-5);

  // Exact upstream 6-stop palette
  assert.equal(getWwiColor(0.0), 'rgb(38, 60, 219)');
  assert.equal(getWwiColor(0.25), 'rgb(62, 196, 233)');
  assert.equal(getWwiColor(0.5), 'rgb(72, 190, 80)');
  assert.equal(getWwiColor(0.7), 'rgb(214, 223, 56)');
  assert.equal(getWwiColor(0.85), 'rgb(246, 156, 28)');
  assert.equal(getWwiColor(1.0), 'rgb(236, 38, 38)');
});

test('3. Exact mainnet timestamps, #971,250 fallback drift < 100 blocks, and 4,320-block pace clamping', () => {
  const exactDates = [
    [288750, '2014-03-03'],
    [551250, '2018-11-23'],
    [761250, '2022-11-01'],
    [840000, '2024-04-20'],
    [918750, '2025-10-12'],
    [971250, '2026-10-13'],
  ];
  for (const [h, expectedDate] of exactDates) {
    const ts = heightToTimestampMs(h);
    assert.equal(new Date(ts).toISOString().slice(0, 10), expectedDate);
    assert.equal(timestampMsToHeight(ts), h);
  }

  // Fallback tip height on 2026-12-04 anchored at #971,250 should sit near #978,706 (within ±100 blocks)
  const estDec04 = estimateFallbackTipHeight(Date.parse('2026-12-04T00:00:00Z'));
  assert.ok(Math.abs(estDec04 - 978706) <= 100, `Expected near 978706, got ${estDec04}`);

  // Trailing 4,320-block extrapolation pace & safety clamp [480,000ms, 720,000ms]
  const fastAnchor = {
    height: 978706,
    tsMs: Date.parse('2026-10-13T13:34:27Z') + 7456 * 400000, // abnormally fast
  };
  assert.equal(getTrailingBlockMs(fastAnchor), 480000);

  const slowAnchor = {
    height: 978706,
    tsMs: Date.parse('2026-10-13T13:34:27Z') + 7456 * 900000, // abnormally slow
  };
  assert.equal(getTrailingBlockMs(slowAnchor), 720000);
});

test('4. Block-bucket aggregation (144/1008/4368), clean live spot merge, Cycle Echo, and cycle metadata', () => {
  const anchor = { height: 978706, tsMs: Date.parse('2026-12-04T12:00:00Z') };

  // Build synthetic daily candles covering early & recent window across multiple 1,008-block buckets
  const sampleDaily = [];
  const startMs = Date.parse('2026-10-01T00:00:00Z');
  for (let d = 0; d < 64; d += 1) {
    const ts = startMs + d * 86400000;
    sampleDaily.push({
      ts,
      open: 60000 + d * 10,
      high: 60500 + d * 10,
      low: 59500 + d * 10,
      close: 60200 + d * 10,
    });
  }

  // With null liveSpotPrice, latest candle close must NOT be overwritten
  const weekSeriesNoSpot = buildWolfyChartSeries(sampleDaily, anchor, null, {
    bucketSize: BLOCK_BUCKETS.week,
    candleGranularity: '1d',
  });
  assert.equal(weekSeriesNoSpot.bucketSize, 1008);
  assert.equal(weekSeriesNoSpot.isDegraded, false);
  const lastNoSpot = weekSeriesNoSpot.pricePoints[weekSeriesNoSpot.pricePoints.length - 1];
  assert.equal(lastNoSpot.close, sampleDaily[sampleDaily.length - 1].close);

  // Month bucket should produce fewer points than Day bucket
  const daySeries = buildWolfyChartSeries(sampleDaily, anchor, 61500, {
    bucketSize: BLOCK_BUCKETS.day,
    candleGranularity: '1d',
  });
  const monthSeries = buildWolfyChartSeries(sampleDaily, anchor, 61500, {
    bucketSize: BLOCK_BUCKETS.month,
    candleGranularity: '1d',
  });
  assert.ok(daySeries.pricePoints.length > monthSeries.pricePoints.length);

  // Verified live spot merges into current active bucket and sets last point close
  const mergedLast = monthSeries.pricePoints[monthSeries.pricePoints.length - 1];
  assert.equal(mergedLast.height, 978706);
  assert.equal(mergedLast.close, 61500);

  // Cycle Echo calculation for #978,706
  const echoes = computeCycleEchoes(978706, weekSeriesNoSpot.pricePoints, anchor);
  assert.deepEqual(
    echoes.map((e) => e.height),
    [768706, 558706, 348706, 138706]
  );
  const targetWwi = computeWolfyWave(978706, anchor).wwi;
  for (const e of echoes) {
    assert.ok(Math.abs(e.wwi - targetWwi) < 1e-6);
  }

  // Out-of-range overflow timestamp in candles must be filtered without throwing RangeError
  const safeOverflowSeries = buildWolfyChartSeries(
    [...sampleDaily, { ts: 1e20, open: 100, high: 200, low: 90, close: 150 }],
    anchor,
    null,
    { bucketSize: BLOCK_BUCKETS.week, candleGranularity: '1d' }
  );
  assert.ok(safeOverflowSeries.pricePoints.length > 0);

  // Verified Cycle 4 historical table numbers
  assert.equal(WOLFY_HISTORICAL_CYCLES.length, 5);
  const c4 = WOLFY_HISTORICAL_CYCLES.find((c) => c.cycle === 4);
  assert.equal(c4.actualPeakDate, '2025-10-06');
  assert.equal(c4.actualPeakPrice, '$126,198');
  assert.equal(c4.theoreticalPeakDate, '2025-10-12');
  assert.equal(c4.theoreticalBottomDate, '2026-10-13');
});

test('5. Vite SSR verification of WolfyWaveTab, bucket controls, degraded banner, and Privacy Mode masking', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const wolfyMod = await vite.ssrLoadModule('/src/components/WolfyWaveTab.jsx');
    const WolfyWaveTab = wolfyMod.default;
    const marketMod = await vite.ssrLoadModule('/src/components/MarketStructureTab.jsx');
    const appMod = await vite.ssrLoadModule('/src/App.jsx');

    const memStore = new Map();
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };

    try {
      const prices = { BTC: { price: 59300, change24h: -2.2, source: 'ws' } };
      const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };

      const normalHtml = renderToStaticMarkup(
        React.createElement(WolfyWaveTab, { prices, privacyMode: false, currencyPrefs })
      );
      assert.ok(normalHtml.includes('Wolfy Wave Index'));
      assert.ok(normalHtml.includes('s = (h + 78,750) mod 210,000'));
      assert.ok(normalHtml.includes('日 144塊'));
      assert.ok(normalHtml.includes('週 1,008塊'));
      assert.ok(normalHtml.includes('月 4,368塊'));
      assert.ok(normalHtml.includes('往期同位共振 (Cycle Echo)'));
      assert.ok(normalHtml.includes('歷史 BTC/USD K 線尚未載入'));
      assert.ok(normalHtml.includes('我的 BTC 均價線'));
      assert.ok(normalHtml.includes('<svg'));
      assert.equal(normalHtml.includes('NaN'), false);

      // Privacy mode hides user's BTC average entry cost overlay
      const privacyHtml = renderToStaticMarkup(
        React.createElement(WolfyWaveTab, { prices, privacyMode: true, currencyPrefs })
      );
      assert.equal(privacyHtml.includes('我的持倉均價'), false);
      assert.equal(privacyHtml.includes('我的 BTC 均價線'), false);

      const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
      assert.ok(appHtml.includes('市場總經'));

      const marketHtml = renderToStaticMarkup(
        React.createElement(marketMod.default, { prices, privacyMode: false, currencyPrefs })
      );
      assert.ok(marketHtml.includes('狼波週期 (WWI)'));
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});
