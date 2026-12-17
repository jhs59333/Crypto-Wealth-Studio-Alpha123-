import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import { COINS_CONFIG } from '../src/data/marketSnapshot.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function buildSamplePrices() {
  const out = {};
  for (const c of COINS_CONFIG) {
    out[c.symbol] = {
      price: c.fallbackPrice,
      change24h: c.fallbackChange24h,
      high24h: c.fallbackPrice * 1.03,
      low24h: c.fallbackPrice * 0.97,
      source: 'ws',
    };
  }
  return out;
}

test('1. index.css defines Obsidian Glow & Frosted White Bento design tokens', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(css.includes('#090b0f'), 'Obsidian Glow background missing');
  assert.ok(css.includes('#f5f7fa'), 'Frosted White background missing');
  assert.ok(css.includes('.cws-bento'), 'Bento card utility missing');
  assert.ok(css.includes('.cws-rail'), 'Left rail utility missing');
  assert.ok(css.includes('.cws-bottom-nav'), 'Mobile bottom nav utility missing');
  assert.ok(css.includes('.cws-segment-bar'), 'Segmented switcher utility missing');
});

test('2. Vite SSR verifies App shell, DualTabWorkspace, OverviewTab, MarketStructureTab & WealthLedgerTab', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const prevStorage = globalThis.localStorage;
  const mem = createMemStorage();
  mem.setItem('cws_v17_portfolio_state', JSON.stringify(createDefaultPortfolioState()));
  globalThis.localStorage = mem;

  const prices = buildSamplePrices();
  const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: true };

  try {
    const [appMod, dualWsMod, overviewMod, marketMod, wealthMod] = await Promise.all([
      vite.ssrLoadModule('/src/App.jsx'),
      vite.ssrLoadModule('/src/components/DualTabWorkspace.jsx'),
      vite.ssrLoadModule('/src/components/OverviewTab.jsx'),
      vite.ssrLoadModule('/src/components/MarketStructureTab.jsx'),
      vite.ssrLoadModule('/src/components/WealthLedgerTab.jsx'),
    ]);

    // A) App Shell: 5 top-level tabs + left rail + mobile bottom nav
    const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
    for (const label of ['總覽', '16:00 雙幣', '資產止盈', 'Alpha 空投', '市場總經']) {
      assert.ok(appHtml.includes(label), `App shell missing top-level tab: ${label}`);
    }
    assert.ok(appHtml.includes('主導覽選單'));
    assert.ok(appHtml.includes('手機版主導覽'));
    assert.equal(appHtml.includes('NaN'), false);

    // B) DualTabWorkspace: standalone first-class Dual page + Privacy Mode
    const dualNormalHtml = renderToStaticMarkup(
      React.createElement(dualWsMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
      })
    );
    assert.ok(dualNormalHtml.includes('每日 16:00 → 隔天 16:00 CST 自動趨勢判讀'));
    assert.ok(dualNormalHtml.includes('今日自動買低／高賣推薦點位'));
    assert.equal(dualNormalHtml.includes('NaN'), false);

    const dualPrivacyHtml = renderToStaticMarkup(
      React.createElement(dualWsMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
      })
    );
    assert.ok(dualPrivacyHtml.includes('•••••'));
    assert.equal(dualPrivacyHtml.includes('NaN'), false);

    // C) OverviewTab Bento Hero + Dual Quick-Launch + 6-Coin Grid
    const overviewHtml = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
        onJumpToDual: () => {},
      })
    );
    assert.ok(overviewHtml.includes('進入 16:00 雙幣獨立工作台'));
    assert.ok(overviewHtml.includes('6 幣實盤底倉配置'));
    assert.equal(overviewHtml.includes('NaN'), false);

    // D) MarketStructureTab 4-way segmented switcher
    const marketHtml = renderToStaticMarkup(
      React.createElement(marketMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
      })
    );
    for (const seg of ['K 線結構 &amp; ETF', '6 幣資金費率', '總經 &amp; 美國國債', '狼波週期 (WWI)']) {
      assert.ok(marketHtml.includes(seg), `MarketStructureTab missing segment: ${seg}`);
    }
    assert.equal(marketHtml.includes('NaN'), false);

    // E) WealthLedgerTab 2-way segmented switcher
    const wealthHtml = renderToStaticMarkup(
      React.createElement(wealthMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
      })
    );
    assert.ok(wealthHtml.includes('資產總覽 &amp; 再平衡'));
    assert.ok(wealthHtml.includes('止盈階梯 &amp; 交易流水'));
    assert.equal(wealthHtml.includes('NaN'), false);

    // F) Privacy Mode & NaN price resilience across HeaderAndRadar, OverviewTab, WealthLedgerTab & AlphaLedgerTab
    const [headerMod, alphaMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/HeaderAndRadar.jsx'),
      vite.ssrLoadModule('/src/components/AlphaLedgerTab.jsx'),
    ]);
    const nanPrices = {
      BTC: { price: NaN, change24h: NaN, source: 'ws' },
      ETH: { price: undefined, change24h: undefined, source: 'ws' },
    };
    const headerNanHtml = renderToStaticMarkup(
      React.createElement(headerMod.default, {
        prices: nanPrices,
        privacyMode: true,
        currencyPrefs,
        tabs: [{ id: 'overview', label: '總覽' }],
        activeTab: 'overview',
      })
    );
    assert.equal(headerNanHtml.includes('NaN'), false);

    const overviewPrivHtml = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
        onJumpToDual: () => {},
      })
    );
    assert.ok(overviewPrivHtml.includes('•••••'));
    assert.equal(overviewPrivHtml.includes('NaN'), false);

    const wealthPrivHtml = renderToStaticMarkup(
      React.createElement(wealthMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
      })
    );
    assert.ok(wealthPrivHtml.includes('•••••'));
    assert.equal(wealthPrivHtml.includes('NaN'), false);

    const alphaPrivHtml = renderToStaticMarkup(
      React.createElement(alphaMod.default, {
        privacyMode: true,
        currencyPrefs,
      })
    );
    assert.ok(alphaPrivHtml.includes('•••••'));
    assert.equal(alphaPrivHtml.includes('NaN'), false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
    await vite.close();
  }
});
