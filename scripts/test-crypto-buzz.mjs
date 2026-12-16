import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import {
  BUZZ_CACHE_KEY,
  classifyBuzzText,
  computeFallbackSectorStatsFromBinanceTickers,
  rankCryptoBuzz,
  readCryptoBuzzCache,
  writeCryptoBuzzCache,
} from '../src/utils/cryptoBuzzEngine.js';
import { collectCryptoBuzz } from '../api/crypto-buzz.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('1. classifyBuzzText accurately maps EN/ZH headlines to narratives, sentiment, and tickers', () => {
  const rwa = classifyBuzzText('BlackRock expands tokenized Treasury RWA with ONDO & Chainlink CCIP surge');
  assert.ok(rwa.narrativeIds.includes('rwa'));
  assert.equal(rwa.sentiment, '熱議偏多');
  assert.ok(rwa.tickers.includes('ONDO'));
  assert.ok(rwa.tickers.includes('LINK'));

  const ai = classifyBuzzText('去中心化 AI Agent 算力板塊大漲，TAO 與 RENDER 成交暴增');
  assert.ok(ai.narrativeIds.includes('ai_agents'));
  assert.equal(ai.sentiment, '熱議偏多');
  assert.ok(ai.tickers.includes('TAO'));

  const exploit = classifyBuzzText('DeFi perpetual protocol hit by $12M exploit crash');
  assert.ok(exploit.narrativeIds.includes('defi_perp'));
  assert.equal(exploit.sentiment, '警覺偏空');
});

test('2. computeFallbackSectorStatsFromBinanceTickers calculates leader stats when CoinGecko is unavailable', () => {
  const stats = computeFallbackSectorStatsFromBinanceTickers([
    { symbol: 'ONDOUSDT', priceChangePercent: '9.50', quoteVolume: '120000000' },
    { symbol: 'LINKUSDT', priceChangePercent: '4.50', quoteVolume: '250000000' },
    { symbol: 'DOGEUSDT', priceChangePercent: '-2.00', quoteVolume: '400000000' },
  ]);

  assert.equal(stats.rwa.source, 'binance_leaders');
  assert.equal(stats.rwa.avgChange24h, 7);
  assert.equal(stats.rwa.totalQuoteVolUsd, 370000000);
  assert.equal(stats.meme.avgChange24h, -2);
});

test('3. rankCryptoBuzz deduplicates discussions, tags linkedPortfolio, and ranks narratives/trending coins', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const ranked = rankCryptoBuzz({
    nowMs,
    discussions: [
      {
        id: 'r-1',
        source: 'Reddit r/CryptoCurrency',
        sourceType: 'community',
        title: 'Why ONDO and BlackRock RWA Treasuries are surging this week',
        url: 'https://reddit.com/r/cc/1',
        publishedTs: nowMs - 1800_000,
        upvotes: 420,
        comments: 95,
      },
      {
        id: 'r-dup',
        source: 'BlockTempo',
        sourceType: 'zh_media',
        title: 'Why ONDO and BlackRock RWA Treasuries are surging this week',
        url: 'https://reddit.com/r/cc/1',
        publishedTs: nowMs - 900_000,
      },
      {
        id: 'r-2',
        source: '動區動趨',
        sourceType: 'zh_media',
        title: 'RWA 實體資產熱議：Hedera (HBAR) 與 Chainlink 串接銀行結算',
        url: 'https://blocktempo.com/rwa-hbar',
        publishedTs: nowMs - 3600_000,
      },
      {
        id: 'r-3',
        source: 'CoinDesk',
        sourceType: 'global_media',
        title: 'Bitcoin Spot ETF sees strong institutional inflow',
        url: 'https://coindesk.com/btc-etf',
        publishedTs: nowMs - 7200_000,
      },
    ],
    cgTrendingCoins: [
      {
        item: {
          id: 'ondo-finance',
          name: 'Ondo',
          symbol: 'ONDO',
          score: 0,
          market_cap_rank: 42,
          data: { price: 0.72, price_change_percentage_24h: { usd: 11.4 } },
        },
      },
    ],
    cgCategories: [
      { name: 'Real World Assets (RWA)', market_cap_change_24h: 8.4, market_cap: 5e9, volume_24h: 9e8 },
    ],
    cgTrendingCategories: [{ name: 'Real World Assets' }],
  });

  assert.equal(ranked.discussions.length, 3, 'duplicate URL/title must be removed');
  assert.equal(ranked.hotNarratives[0].id, 'rwa');
  assert.deepEqual(ranked.hotNarratives[0].linkedPortfolio, ['ONDO', 'HBAR', 'LINK']);
  assert.equal(ranked.trendingCoins[0].symbol, 'ONDO');
  assert.equal(ranked.trendingCoins[0].change24h, 11.4);
  assert.ok(ranked.hotKeywords.some((k) => k.keyword === '$ONDO'));
});

test('4. collectCryptoBuzz handles mocked multi-source fetch & partial CoinGecko/Reddit rate-limit failures', async () => {
  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('api.coingecko.com/api/v3/coins/categories')) {
      return { ok: false, status: 429, json: async () => ({}) };
    }
    if (s.includes('api.coingecko.com/api/v3/search/trending')) {
      return {
        ok: true,
        json: async () => ({
          coins: [
            {
              item: {
                id: 'bittensor',
                name: 'Bittensor',
                symbol: 'TAO',
                score: 0,
                market_cap_rank: 35,
                data: { price_change_percentage_24h: { usd: 6.2 } },
              },
            },
          ],
          categories: [{ name: 'Artificial Intelligence' }],
        }),
      };
    }
    if (s.includes('data-api.binance.vision')) {
      return {
        ok: true,
        json: async () => [
          { symbol: 'TAOUSDT', priceChangePercent: '6.80', quoteVolume: '180000000' },
          { symbol: 'ONDOUSDT', priceChangePercent: '4.10', quoteVolume: '90000000' },
        ],
      };
    }
    if (s.includes('reddit.com')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            children: [
              { data: { id: 'sticky', stickied: true, title: 'Daily Discussion', score: 999 } },
              {
                data: {
                  id: 'ai1',
                  stickied: false,
                  title: 'AI Agents and TAO compute surge across crypto markets',
                  score: 310,
                  num_comments: 44,
                  created_utc: Math.floor(Date.now() / 1000) - 600,
                  permalink: '/r/CryptoCurrency/comments/ai1/',
                },
              },
            ],
          },
        }),
      };
    }
    if (s.includes('blocktempo.com')) {
      return {
        ok: true,
        text: async () =>
          `<rss><channel><item><title>AI Agents 算力板塊全面領漲</title><link>https://www.blocktempo.com/ai</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`,
      };
    }
    return { ok: false, status: 503, text: async () => '' };
  };

  const result = await collectCryptoBuzz({ fetchImpl: mockFetch, translate: false });
  assert.equal(result.ok, true);
  assert.ok(result.sources.includes('CoinGecko 熱搜'));
  assert.ok(result.sources.includes('Reddit 社群'));
  assert.ok(result.sources.includes('動區動趨'));
  assert.equal(result.hotNarratives[0].id, 'ai_agents');
  assert.equal(result.trendingCoins[0].symbol, 'TAO');
  assert.equal(result.discussions.some((d) => d.id === 'reddit-sticky'), false);
});

test('5. Vite SSR renders CryptoBuzzTab & App with 幣圈熱點 nav and zero NaN', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const prevStorage = globalThis.localStorage;
  const mem = createMemStorage();
  globalThis.localStorage = mem;

  try {
    const [buzzMod, appMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/CryptoBuzzTab.jsx'),
      vite.ssrLoadModule('/src/App.jsx'),
    ]);

    // A) Empty/baseline state
    const emptyHtml = renderToStaticMarkup(React.createElement(buzzMod.default));
    assert.ok(emptyHtml.includes('B圈熱點 × 熱門賽道雷達'));
    assert.ok(emptyHtml.includes('10 大熱門賽道排行榜'));
    assert.ok(emptyHtml.includes('大家正在聊什麼'));
    assert.equal(emptyHtml.includes('NaN'), false);

    // B) Cached payload state
    const samplePayload = {
      ok: true,
      updatedAt: '12/16 19:20',
      updatedAtMs: Date.now(),
      sources: ['Reddit 社群', 'CoinGecko 熱搜', '動區動趨'],
      ...rankCryptoBuzz({
        discussions: [
          {
            id: 'd1',
            source: '動區動趨',
            sourceType: 'zh_media',
            title: 'RWA 賽道資金回流：ONDO 與 LINK 成為討論焦點',
            url: 'https://www.blocktempo.com/rwa-focus',
            publishedTs: Date.now() - 600_000,
            publishedAt: '12/16 19:10',
            upvotes: 120,
            comments: 25,
          },
        ],
        cgTrendingCoins: [
          {
            item: {
              id: 'ondo-finance',
              name: 'Ondo',
              symbol: 'ONDO',
              score: 0,
              market_cap_rank: 42,
              data: { price_change_percentage_24h: { usd: 6.45 } },
            },
          },
        ],
      }),
    };
    writeCryptoBuzzCache(samplePayload, mem);
    assert.ok(readCryptoBuzzCache(mem));
    assert.equal(BUZZ_CACHE_KEY, 'cws_v17_crypto_buzz_cache');

    const cachedHtml = renderToStaticMarkup(React.createElement(buzzMod.default));
    assert.ok(cachedHtml.includes('RWA 實體資產代幣化'));
    assert.ok(cachedHtml.includes('RWA 賽道資金回流：ONDO 與 LINK 成為討論焦點'));
    assert.ok(cachedHtml.includes('全球熱搜人氣幣'));
    assert.ok(cachedHtml.includes('Ondo'));
    assert.ok(cachedHtml.includes('+6.45%'));
    assert.equal(cachedHtml.includes('NaN'), false);

    // C) App Shell includes 幣圈熱點 nav item
    const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
    assert.ok(appHtml.includes('幣圈熱點'));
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
