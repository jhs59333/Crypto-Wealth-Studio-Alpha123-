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

test('1. index.css defines Deep Navy L-Frame Light SaaS & Obsidian Dark design tokens', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(css.includes('#090b0f'), 'Obsidian Glow dark background missing');
  assert.ok(css.includes('#f8fafc'), 'Crisp light canvas background missing');
  assert.ok(css.includes('#11224d'), 'Deep navy sidebar token missing');
  assert.ok(css.includes('#142754'), 'Deep navy topbar token missing');
  assert.ok(css.includes('#253d73'), 'Light navy pill collapse token missing');
  assert.ok(css.includes('.cws-navy-sidebar'), 'Navy sidebar utility missing');
  assert.ok(css.includes('.cws-navy-topbar'), 'Navy topbar utility missing');
  assert.ok(css.includes('.cws-section-underline'), 'Section underline utility missing');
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

test('3. index.css includes WCAG focus-visible, skip-link, calm skeleton, and kbd tokens', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(css.includes(':focus-visible'), 'Global focus-visible ring missing');
  assert.ok(css.includes('.cws-skip-link'), 'Skip-to-content link class missing');
  assert.ok(css.includes('.cws-skeleton'), 'Calm static skeleton class missing');
  assert.ok(css.includes('.cws-kbd'), 'Keyboard shortcut badge class missing');
});

test('4. CommandPaletteModal, DeepWaterOrdersCards, OverviewTab quick actions & App a11y SSR verification', async () => {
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
  const sampleOrders = [
    {
      id: 'eth-deep-1',
      symbol: 'ETH',
      exchange: 'binance',
      label: 'ETH 深水第一槍',
      limitPrice: 1360,
      marketPrice: 1500,
      qty: 0.05,
      limitCost: 68,
      note: '極端插針低接',
      isRealFilled: false,
    },
  ];

  try {
    const [cmdMod, cardsMod, overviewMod, appMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/CommandPaletteModal.jsx'),
      vite.ssrLoadModule('/src/components/DeepWaterOrdersCards.jsx'),
      vite.ssrLoadModule('/src/components/OverviewTab.jsx'),
      vite.ssrLoadModule('/src/App.jsx'),
    ]);

    // A) CommandPaletteModal closed vs open
    const closedHtml = renderToStaticMarkup(
      React.createElement(cmdMod.default, { isOpen: false, onClose: () => {}, commands: [] })
    );
    assert.equal(closedHtml, '');

    const openHtml = renderToStaticMarkup(
      React.createElement(cmdMod.default, {
        isOpen: true,
        onClose: () => {},
        commands: [
          { id: 'go-dual', group: '分頁導覽', label: '前往 16:00 雙幣', hint: 'BTC & ETH', onSelect: () => {} },
          { id: 'toggle-priv', group: '快捷設定', label: '切換隱私模式', hint: '遮罩金額', onSelect: () => {} },
        ],
      })
    );
    assert.ok(openHtml.includes('role="dialog"'));
    assert.ok(openHtml.includes('aria-modal="true"'));
    assert.ok(openHtml.includes('aria-label="搜尋分頁或指令"'));
    assert.ok(openHtml.includes('前往 16:00 雙幣'));
    assert.ok(openHtml.includes('切換隱私模式'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(openHtml), false, 'nested button in CommandPaletteModal');
    assert.equal(openHtml.includes('NaN'), false);

    // B) DeepWaterOrdersCards normal, empty, and privacyMode
    const fmt = (usd) => `$${Number(usd).toFixed(2)}`;
    const cardsNormal = renderToStaticMarkup(
      React.createElement(cardsMod.default, {
        orders: sampleOrders,
        privacyMode: false,
        fmtUsdOrTwd: fmt,
        copiedId: null,
        onCopyLimit: () => {},
        onRealFill: () => {},
        onUndoRealFill: () => {},
        onDeleteOrder: () => {},
        onAddOrderClick: () => {},
      })
    );
    assert.ok(cardsNormal.includes('$1,360'));
    assert.ok(cardsNormal.includes('複製限價'));
    assert.ok(cardsNormal.includes('實盤成交'));
    assert.ok(cardsNormal.includes('aria-label="刪除此掛單"'));
    assert.equal(cardsNormal.includes('NaN'), false);

    const cardsEmpty = renderToStaticMarkup(
      React.createElement(cardsMod.default, {
        orders: [],
        privacyMode: false,
        fmtUsdOrTwd: fmt,
        copiedId: null,
        onCopyLimit: () => {},
        onRealFill: () => {},
        onUndoRealFill: () => {},
        onDeleteOrder: () => {},
        onAddOrderClick: () => {},
      })
    );
    assert.ok(cardsEmpty.includes('role="status"'));
    assert.ok(cardsEmpty.includes('新增深水掛單'));

    const cardsPriv = renderToStaticMarkup(
      React.createElement(cardsMod.default, {
        orders: sampleOrders,
        privacyMode: true,
        fmtUsdOrTwd: () => '•••••',
        copiedId: null,
        onCopyLimit: () => {},
        onRealFill: () => {},
        onUndoRealFill: () => {},
        onDeleteOrder: () => {},
        onAddOrderClick: () => {},
      })
    );
    assert.ok(cardsPriv.includes('•••••'));
    assert.equal(cardsPriv.includes('1,360'), false, 'limit price leaked in privacy mode');
    assert.equal(cardsPriv.includes('0.0500'), false, 'qty leaked in privacy mode');
    assert.equal(cardsPriv.includes('極端插針低接'), false, 'order note leaked in privacy mode');

    // C) OverviewTab: exchange filters, 24h change, quick actions, mobile cards + desktop table
    const overviewHtml = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
        onJumpToDual: () => {},
        onJumpToWealth: () => {},
        onJumpToMarket: () => {},
      })
    );
    assert.ok(overviewHtml.includes('全部 6 幣'));
    assert.ok(overviewHtml.includes('Binance (3)'));
    assert.ok(overviewHtml.includes('OKX RWA (3)'));
    assert.ok(overviewHtml.includes('攤平試算'));
    assert.ok(overviewHtml.includes('K線'));
    assert.ok(overviewHtml.includes('md:hidden'));
    assert.ok(overviewHtml.includes('hidden md:block'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(overviewHtml), false, 'nested button in OverviewTab');
    assert.equal(overviewHtml.includes('NaN'), false);

    // D) App a11y landmarks & command trigger
    const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
    assert.ok(appHtml.includes('跳至主內容'));
    assert.ok(appHtml.includes('id="main-content"'));
    assert.ok(appHtml.includes('aria-current="page"'));
    assert.ok(appHtml.includes('快速跳轉'));
    assert.equal(appHtml.includes('NaN'), false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
    await vite.close();
  }
});

test('5. v18 Precision Terminal design tokens, UI Primitives, Asymmetric Overview & Mobile Wealth/CSV cards', async () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  for (const tok of [
    '--radius-lg',
    '--radius-md',
    '--radius-sm',
    '--surface-hairline',
    '.cws-surface',
    '.cws-well',
    '.cws-metric-label',
    '.cws-table-row',
  ]) {
    assert.ok(css.includes(tok), `Missing v18 design token or class: ${tok}`);
  }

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
  const sampleLedgerRows = [
    {
      id: 'tx-sell-1',
      type: 'sell',
      exchange: 'okx',
      dateKey: '2026-12-20',
      items: [{ symbol: 'LINK', qty: 12.5, price: 20 }],
      totalProceedsUsd: 500,
      realizedPnlUsd: 125.5,
      note: '秘密止盈備註',
    },
    {
      id: 'tx-fill-1',
      type: 'order-fill',
      exchange: 'binance',
      dateKey: '2026-12-19',
      items: [{ symbol: 'ETH', qty: 0.05, price: 1360 }],
      totalCostUsd: 68,
      note: '深水插針掛單',
    },
  ];

  try {
    const [primMod, wlCardsMod, csvMod, overviewMod, appMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/ui/Primitives.jsx'),
      vite.ssrLoadModule('/src/components/WealthLedgerCards.jsx'),
      vite.ssrLoadModule('/src/components/CsvReconcileModal.jsx'),
      vite.ssrLoadModule('/src/components/OverviewTab.jsx'),
      vite.ssrLoadModule('/src/App.jsx'),
    ]);

    // A) Primitives
    const primHtml = renderToStaticMarkup(
      React.createElement(
        'div',
        null,
        React.createElement(primMod.SectionHeader, { title: '測試區段', subtitle: '副標說明', badge: 'v18' }),
        React.createElement(primMod.MetricWell, { label: '淨值指標', value: '$1,234.56', subtext: '正常狀態' }),
        React.createElement(primMod.EmptyStateCard, { title: '無資料', description: '目前沒有紀錄' })
      )
    );
    assert.ok(primHtml.includes('測試區段'));
    assert.ok(primHtml.includes('$1,234.56'));
    assert.ok(primHtml.includes('role="status"'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(primHtml), false);
    assert.equal(primHtml.includes('NaN'), false);

    // B) WealthLedgerCards (normal, empty, privacy)
    const wlNormal = renderToStaticMarkup(
      React.createElement(wlCardsMod.default, {
        rows: sampleLedgerRows,
        privacyMode: false,
        currencyPrefs,
        coinMetaMap: { LINK: { decimals: 2 }, ETH: { decimals: 2 } },
        onDeleteRow: () => {},
      })
    );
    assert.ok(wlNormal.includes('賣出止盈'));
    assert.ok(wlNormal.includes('掛單成交'));
    assert.ok(wlNormal.includes('500.00'));
    assert.ok(wlNormal.includes('125.50'));
    assert.ok(wlNormal.includes('秘密止盈備註'));
    assert.ok(wlNormal.includes('aria-label="刪除此筆流水紀錄"'));
    assert.equal(wlNormal.includes('NaN'), false);

    const wlEmpty = renderToStaticMarkup(
      React.createElement(wlCardsMod.default, {
        rows: [],
        privacyMode: false,
        currencyPrefs,
        coinMetaMap: {},
        onDeleteRow: () => {},
      })
    );
    assert.ok(wlEmpty.includes('role="status"'));

    const wlPriv = renderToStaticMarkup(
      React.createElement(wlCardsMod.default, {
        rows: sampleLedgerRows,
        privacyMode: true,
        currencyPrefs,
        coinMetaMap: { LINK: { decimals: 2 }, ETH: { decimals: 2 } },
        onDeleteRow: () => {},
      })
    );
    assert.ok(wlPriv.includes('•••••'));
    assert.equal(wlPriv.includes('500.00'), false, 'sell proceeds leaked in WealthLedgerCards privacy mode');
    assert.equal(wlPriv.includes('125.50'), false, 'realized PnL leaked in WealthLedgerCards privacy mode');
    assert.equal(wlPriv.includes('秘密止盈備註'), false, 'note leaked in WealthLedgerCards privacy mode');
    assert.equal(wlPriv.includes('12.5'), false, 'qty leaked in WealthLedgerCards privacy mode');

    // C) Asymmetric OverviewTab
    const overviewHtml = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
        onJumpToDual: () => {},
        onJumpToWealth: () => {},
        onJumpToMarket: () => {},
      })
    );
    assert.ok(overviewHtml.includes('雙帳戶流動性占比'));
    assert.ok(overviewHtml.includes('旗艦雙核 · 支援 16:00 雙幣'));
    assert.ok(overviewHtml.includes('累積與 RWA 底倉'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(overviewHtml), false);
    assert.equal(overviewHtml.includes('NaN'), false);

    const overviewPriv = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
        onJumpToDual: () => {},
        onJumpToWealth: () => {},
        onJumpToMarket: () => {},
      })
    );
    assert.ok(overviewPriv.includes('•••••'));
    assert.equal(overviewPriv.includes('NaN'), false);

    // D) App grouped left rail & quick theme toggle
    const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
    assert.ok(appHtml.includes('核心作戰'));
    assert.ok(appHtml.includes('情報與套利'));
    assert.ok(appHtml.includes('aria-label="切換介面外觀主題"'));
    assert.equal(appHtml.includes('NaN'), false);

    // E) CsvReconcileModal dialog semantics
    const csvHtml = renderToStaticMarkup(
      React.createElement(csvMod.default, {
        onClose: () => {},
        portfolio: createDefaultPortfolioState(),
        onCommitPortfolio: () => {},
        privacyMode: true,
        currencyPrefs,
      })
    );
    assert.ok(csvHtml.includes('role="dialog"'));
    assert.ok(csvHtml.includes('aria-modal="true"'));
    assert.ok(csvHtml.includes('aria-label="關閉對帳匯入視窗"'));
    assert.equal(csvHtml.includes('NaN'), false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
    await vite.close();
  }
});

test('6. PR audit fixes: AlphaLedgerTab throwing-storage resilience, CloudSyncModal dialog ARIA & v18 theme-color alignment', async () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(html.includes('content="#090b0f"'), 'index.html theme-color should align with v18 Obsidian Glow #090b0f');
  assert.ok(html.includes('v18 Precision Terminal'), 'index.html title should reflect v18 Precision Terminal');

  const manifest = fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf8');
  assert.ok(manifest.includes('"background_color": "#090b0f"'), 'manifest background_color should be #090b0f');
  assert.ok(manifest.includes('"theme_color": "#090b0f"'), 'manifest theme_color should be #090b0f');

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const prevStorage = globalThis.localStorage;

  try {
    const [cloudMod, alphaMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/CloudSyncModal.jsx'),
      vite.ssrLoadModule('/src/components/AlphaLedgerTab.jsx'),
    ]);

    // A) CloudSyncModal dialog ARIA semantics & labeled close button
    globalThis.localStorage = createMemStorage();
    const cloudHtml = renderToStaticMarkup(
      React.createElement(cloudMod.default, {
        isOpen: true,
        onClose: () => {},
        syncState: { status: 'unconfigured', label: '雲端同步' },
        onSyncSuccess: () => {},
      })
    );
    assert.ok(cloudHtml.includes('role="dialog"'), 'CloudSyncModal missing role="dialog"');
    assert.ok(cloudHtml.includes('aria-modal="true"'), 'CloudSyncModal missing aria-modal="true"');
    assert.ok(cloudHtml.includes('aria-label="關閉雲端同步視窗"'), 'CloudSyncModal close button missing aria-label');
    assert.equal(cloudHtml.includes('NaN'), false);

    // B) AlphaLedgerTab survives throwing localStorage (Safari Private Mode / QuotaExceededError)
    globalThis.localStorage = {
      getItem: () => {
        throw new Error('QuotaExceededError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const alphaHtml = renderToStaticMarkup(
      React.createElement(alphaMod.default, {
        privacyMode: false,
        currencyPrefs: { currency: 'USD', usdTwdRate: 32.5, autoRate: true },
      })
    );
    assert.ok(alphaHtml.length > 0);
    assert.equal(alphaHtml.includes('NaN'), false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
    await vite.close();
  }
});

test('7. Performance & Mobile UX: lazy DualPanel, conditional Market sub-tabs, mobile ⌘K, ModalShell/ConfirmDialog & mobile cards', async () => {
  const overviewSrc = fs.readFileSync(path.resolve('src/components/OverviewTab.jsx'), 'utf8');
  assert.equal(
    overviewSrc.includes('import DualInvestmentPanel'),
    false,
    'OverviewTab must NOT statically import DualInvestmentPanel'
  );
  assert.ok(
    overviewSrc.includes('DualInvestCountdownBadge'),
    'OverviewTab should import standalone DualInvestCountdownBadge'
  );
  assert.ok(
    overviewSrc.includes('lazyWithChunkRetry'),
    'OverviewTab should load DualInvestmentPanel via lazyWithChunkRetry'
  );

  const marketSrc = fs.readFileSync(path.resolve('src/components/MarketStructureTab.jsx'), 'utf8');
  assert.ok(
    marketSrc.includes('lazyWithChunkRetry'),
    'MarketStructureTab should use lazyWithChunkRetry for WolfyWaveTab'
  );
  assert.equal(
    marketSrc.includes("activeSubTab === 'funding' ? 'space-y-5' : 'hidden'"),
    false,
    'MarketStructureTab should conditionally mount PerpetualFundingRadar instead of CSS hidden'
  );
  assert.equal(
    marketSrc.includes("activeSubTab === 'macro' ? 'space-y-5' : 'hidden'"),
    false,
    'MarketStructureTab should conditionally mount UsDebtChart macro view instead of CSS hidden'
  );

  const wealthSrc = fs.readFileSync(path.resolve('src/components/WealthLedgerTab.jsx'), 'utf8');
  assert.ok(
    wealthSrc.includes('lazyWithChunkRetry'),
    'WealthLedgerTab should load CsvReconcileModal via lazyWithChunkRetry'
  );

  const headerSrc = fs.readFileSync(path.resolve('src/components/HeaderAndRadar.jsx'), 'utf8');
  assert.ok(
    headerSrc.includes('MacroCountdownChip'),
    'HeaderAndRadar should isolate its 1s countdown inside MacroCountdownChip'
  );
  const headerBody = headerSrc.split('export default function HeaderAndRadar')[1] || '';
  assert.equal(
    headerBody.includes('setInterval(() => setNowMs(Date.now()), 1000)'),
    false,
    'HeaderAndRadar should not keep a top-level 1s nowMs interval'
  );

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
    const [primMod, headerMod, alphaMod, overviewMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/ui/Primitives.jsx'),
      vite.ssrLoadModule('/src/components/HeaderAndRadar.jsx'),
      vite.ssrLoadModule('/src/components/AlphaLedgerTab.jsx'),
      vite.ssrLoadModule('/src/components/OverviewTab.jsx'),
    ]);

    // A) ModalShell & ConfirmDialog SSR
    const modalHtml = renderToStaticMarkup(
      React.createElement(
        primMod.ModalShell,
        { isOpen: true, onClose: () => {}, ariaLabel: '測試彈窗' },
        React.createElement('p', null, '彈窗內容')
      )
    );
    assert.ok(modalHtml.includes('role="dialog"'));
    assert.ok(modalHtml.includes('aria-modal="true"'));
    assert.ok(modalHtml.includes('aria-label="測試彈窗"'));
    assert.ok(modalHtml.includes('彈窗內容'));
    assert.equal(modalHtml.includes('NaN'), false);

    const confirmHtml = renderToStaticMarkup(
      React.createElement(primMod.ConfirmDialog, {
        isOpen: true,
        title: '確認執行定投',
        message: '隱私模式已遮罩金額與顆數',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.ok(confirmHtml.includes('role="dialog"'));
    assert.ok(confirmHtml.includes('aria-modal="true"'));
    assert.ok(confirmHtml.includes('確認執行定投'));
    assert.ok(confirmHtml.includes('隱私模式已遮罩金額與顆數'));
    assert.equal(confirmHtml.includes('NaN'), false);

    // B) HeaderAndRadar mobile command palette button
    const headerHtml = renderToStaticMarkup(
      React.createElement(headerMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
        tabs: [{ id: 'overview', label: '總覽' }],
        activeTab: 'overview',
        onOpenCommandPalette: () => {},
      })
    );
    assert.ok(headerHtml.includes('sm:hidden'), 'HeaderAndRadar missing mobile-only command button');
    assert.ok(headerHtml.includes('aria-label="開啟快速指令面板"'));
    assert.equal(headerHtml.includes('NaN'), false);

    // C) AlphaLedgerTab mobile multi-account cards (seed 2 accounts so matrix defaults open)
    const twoAccMem = createMemStorage();
    twoAccMem.setItem(
      'cws_v17_alpha_accounts',
      JSON.stringify([
        { id: 'acc-1', name: '主帳號', defaultBalancePts: 2, entries: {} },
        { id: 'acc-2', name: '副帳號', defaultBalancePts: 2, entries: {} },
      ])
    );
    globalThis.localStorage = twoAccMem;
    const alphaHtml = renderToStaticMarkup(
      React.createElement(alphaMod.default, {
        privacyMode: true,
        currencyPrefs,
      })
    );
    globalThis.localStorage = mem;
    assert.ok(alphaHtml.includes('md:hidden'), 'AlphaLedgerTab missing mobile account matrix cards');
    assert.ok(alphaHtml.includes('•••••'));
    assert.equal(alphaHtml.includes('NaN'), false);

    // D) OverviewTab normal & privacy SSR clean
    const overviewNormal = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
        onJumpToDual: () => {},
      })
    );
    assert.equal(overviewNormal.includes('NaN'), false);

    const overviewPriv = renderToStaticMarkup(
      React.createElement(overviewMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
        onJumpToDual: () => {},
      })
    );
    assert.ok(overviewPriv.includes('•••••'));
    assert.equal(overviewPriv.includes('NaN'), false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
    await vite.close();
  }
});
