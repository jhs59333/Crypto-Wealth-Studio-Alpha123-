import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import {
  BEAR_BLOCKS,
  BULL_BLOCKS,
  WOLFY_HISTORICAL_CYCLES,
  buildWolfyChartSeries,
  computeWolfyWave,
  getWwiColor,
  heightToTimestampMs,
  timestampMsToHeight,
} from '../src/utils/wolfyWaveEngine.js';

test('1. Exact WWI landmarks: Halvings = 0.5, Peaks = 1.0, Bottoms = 0.0', () => {
  for (const h of [210000, 420000, 630000, 840000, 1050000]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 0.5, `Halving #${h} must have WWI = 0.5`);
    assert.equal(res.phase, 'bull');
  }

  for (const h of [288750, 498750, 708750, 918750, 1128750]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 1, `Peak #${h} must have WWI = 1.0`);
  }

  for (const h of [131250, 341250, 551250, 761250, 971250, 1181250]) {
    const res = computeWolfyWave(h);
    assert.equal(res.wwi, 0, `Bottom #${h} must have WWI = 0.0`);
    assert.equal(res.phase, 'bull');
  }
});

test('2. Exact 3:1 Bull/Bear slopes and Blue -> Red color endpoints', () => {
  // Mid-bull midpoint between bottom 761250 and halving 840000 -> +39375 blocks -> WWI = 0.25
  const earlyBull = computeWolfyWave(761250 + 39375);
  assert.equal(earlyBull.wwi, 0.25);
  assert.equal(earlyBull.phase, 'bull');
  assert.equal(earlyBull.cycleNumber, 4);

  // Mid-bear midpoint between peak 918750 and bottom 971250 -> +26250 blocks -> WWI = 0.50 bear
  const midBear = computeWolfyWave(918750 + BEAR_BLOCKS / 2);
  assert.equal(midBear.wwi, 0.5);
  assert.equal(midBear.phase, 'bear');
  assert.equal(midBear.cycleNumber, 4);

  // Slope per block check
  const a = computeWolfyWave(840000);
  const b = computeWolfyWave(840000 + BULL_BLOCKS * 0.1);
  assert.ok(Math.abs((b.wwi - a.wwi) - 0.1) < 1e-5);

  // Semantic colors
  assert.equal(getWwiColor(0), 'rgb(37, 99, 235)');
  assert.equal(getWwiColor(0.5), 'rgb(16, 185, 129)');
  assert.equal(getWwiColor(1), 'rgb(239, 68, 68)');
});

test('3. Block height <-> timestamp conversion & full chart series without NaN', () => {
  const h4Ts = heightToTimestampMs(840000);
  assert.equal(new Date(h4Ts).toISOString().slice(0, 10), '2024-04-20');
  assert.equal(timestampMsToHeight(h4Ts), 840000);

  // Future projection from live anchor
  const anchor = { height: 978000, tsMs: Date.parse('2026-12-04T00:00:00Z') };
  const futureH = timestampMsToHeight(Date.parse('2028-04-15T00:00:00Z'), anchor);
  assert.ok(futureH > 1040000 && futureH < 1070000);

  const series = buildWolfyChartSeries(
    [
      { ts: Date.parse('2020-05-11T00:00:00Z'), open: 8500, high: 9100, low: 8200, close: 8800 },
      { ts: Date.parse('2024-04-20T00:00:00Z'), open: 63500, high: 65000, low: 61000, close: 64000 },
    ],
    anchor,
    59500
  );
  assert.ok(series.pricePoints.length >= 25);
  assert.ok(series.wwiCurve.length >= 100);
  assert.equal(series.endProjectionHeight, 1181250);
  for (const pt of series.pricePoints) {
    assert.ok(Number.isFinite(pt.height) && Number.isFinite(pt.close) && Number.isFinite(pt.wwi));
  }
  for (const pt of series.wwiCurve) {
    assert.ok(Number.isFinite(pt.height) && Number.isFinite(pt.wwi));
  }
  assert.equal(WOLFY_HISTORICAL_CYCLES.length, 5);
});

test('4. Vite SSR verification of WolfyWaveTab, App tab navigation, and Privacy Mode masking', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const wolfyMod = await vite.ssrLoadModule('/src/components/WolfyWaveTab.jsx');
    const WolfyWaveTab = wolfyMod.default;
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

      // Normal mode renders Wolfy Wave Index UI, dual SVG charts, simulator & avg cost line
      const normalHtml = renderToStaticMarkup(
        React.createElement(WolfyWaveTab, { prices, privacyMode: false, currencyPrefs })
      );
      assert.ok(normalHtml.includes('Wolfy Wave Index'));
      assert.ok(normalHtml.includes('s = (h + 78,750) mod 210,000'));
      assert.ok(normalHtml.includes('我的 BTC 均價線'));
      assert.ok(normalHtml.includes('<svg'));
      assert.equal(normalHtml.includes('NaN'), false);

      // Privacy mode hides user's BTC average entry cost overlay
      const privacyHtml = renderToStaticMarkup(
        React.createElement(WolfyWaveTab, { prices, privacyMode: true, currencyPrefs })
      );
      assert.equal(privacyHtml.includes('我的持倉均價'), false);
      assert.equal(privacyHtml.includes('63,000'), false);

      // App renders the new top navigation tab
      const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
      assert.ok(appHtml.includes('狼波週期 (WWI)'));
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});
