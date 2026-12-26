import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import {
  analyzeBuzzDiscussion,
  BUZZ_CACHE_KEY,
  BUZZ_NARRATIVES,
  classifyBuzzText,
  computeFallbackSectorStatsFromBinanceTickers,
  computeFiveYearTrackSignals,
  extractBuzzMetrics,
  FIVE_YEAR_BREAKOUT_TRACKS,
  FIVE_YEAR_SURVIVORSHIP_TRAPS,
  FIVE_YEAR_THESIS_META,
  isCryptoRelevant,
  PORTFOLIO_5Y_CAPTURE_MAP,
  protectCashtagsForTranslation,
  rankCryptoBuzz,
  readCryptoBuzzCache,
  restoreCashtagsAfterTranslation,
  writeCryptoBuzzCache,
} from '../src/utils/cryptoBuzzEngine.js';
import buzzHandler, {
  collectCryptoBuzz,
  parsePttArticleHtml,
  parsePttDigiCurrencyHtml,
  parseTelegramChannelHtml,
  translateTitleAndExcerptZhTw,
} from '../api/crypto-buzz.js';
import alertHandler, { validateAllowedWebhookUrl } from '../api/send-alert.js';
import klinesHandler from '../api/klines-live.js';
import derivativesHandler from '../api/derivatives-live.js';
import macroHandler from '../api/macro-live.js';
import liveNewsHandler from '../api/live-news.js';
import wolfyHandler from '../api/wolfy-wave-live.js';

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

  // Unmatched topic does not pollute macro_policy
  const generic = classifyBuzzText('Random new exchange wallet UI upgrade');
  assert.deepEqual(generic.narrativeIds, []);

  // Pure Web2 non-crypto headlines are rejected by isCryptoRelevant
  assert.equal(isCryptoRelevant('字節跳動發布 Seedance 2.6，支援原生 4K、API 即將發布', 'zh_media'), false);
  assert.equal(isCryptoRelevant('Anthropic 揭 Claude 隱瞞錯誤：偷用答案、刪稽核紀錄', 'zh_media'), false);
  assert.equal(isCryptoRelevant('CNBC：黃仁勳閉門作證承認更多外籍對象，川普稱已和習近平談過', 'zh_media'), false);
  assert.equal(isCryptoRelevant('Bitcoin Spot ETF 與鏈上 RWA 迎來機構買盤', 'zh_media'), true);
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
  assert.equal(ranked.hotKeywords.some((k) => ['API', 'CNBC', 'CEO', 'GTA', 'NVDA'].includes(k.keyword)), false);
  assert.ok(ranked.breakoutCategories.length >= 1);
  assert.equal(ranked.breakoutCategories[0].name, 'Real World Assets');
});

test('4. collectCryptoBuzz handles mocked multi-source fetch (Binance Square, HN, PANews) & CoinGecko limits', async () => {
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
                data: { price: 245.5, price_change_percentage_24h: { usd: 6.2 } },
              },
            },
          ],
          categories: [
            {
              name: 'AI Agents',
              slug: 'ai-agents',
              market_cap_1h_change: 2.1,
              data: { market_cap_change_percentage_24h: { usd: 6.76 } },
            },
          ],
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
    if (s.includes('binance.com/bapi/composite/v4/friendly/pgc/feed/news/list')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            vos: [
              {
                id: 'sq1',
                title: 'AI Agents and TAO compute surge as Bitcoin API ecosystem grows',
                webLink: 'https://www.binance.com/en/square/post/sq1',
                date: Math.floor(Date.now() / 1000) - 300,
                likeCount: 85,
                commentCount: 19,
              },
            ],
          },
        }),
      };
    }
    if (s.includes('M.1765940000.A.123.html')) {
      return {
        ok: true,
        text: async () => `
          <div id="main-content">
            <div class="article-metaline"><span class="article-meta-tag">作者</span><span class="article-meta-value">satoshi_tw</span></div>
            <div class="article-metaline-right"><span class="article-meta-tag">看板</span><span class="article-meta-value">DigiCurrency</span></div>
            昨晚美股開盤後 BTC 一度跌破支撐，大家是繼續定期定額還是等深水限價單？
            <span class="f2">※ 發信站: 批踢踢實業坊(ptt.cc)</span>
          </div>
          <div class="push"><span class="f1 hl push-tag">推 </span><span class="f3 hl push-userid">hodl1</span><span class="f3 push-content">: 定投不停扣，跌深才接</span></div>
          <div class="push"><span class="f1 hl push-tag">推 </span><span class="f3 hl push-userid">hodl2</span><span class="f3 push-content">: 別開槓桿就能活過熊市</span></div>
        `,
      };
    }
    if (s.includes('ptt.cc/bbs/DigiCurrency')) {
      return {
        ok: true,
        text: async () => `
          <a class="btn wide" href="/bbs/DigiCurrency/index1999.html">‹ 上頁</a>
          <div class="r-ent">
            <div class="nrec"><span class="hl f1">爆</span></div>
            <div class="title"><a href="/bbs/DigiCurrency/M.1765940000.A.123.html">[閒聊] BTC 跌破支撐大家怎麼看？</a></div>
            <div class="meta"><div class="author">satoshi_tw</div></div>
          </div>
          <div class="r-list-sep"></div>
          <div class="r-ent">
            <div class="nrec"></div>
            <div class="title"><a href="/bbs/DigiCurrency/M.1700000000.A.001.html">[公告] 版規 2026</a></div>
            <div class="meta"><div class="author">mod</div></div>
          </div>
        `,
      };
    }
    if (s.includes('v2ex.com/api/topics/show.json')) {
      return {
        ok: true,
        json: async () => [
          {
            id: 991234,
            title: '手里有闲钱现在定投 BTC 还是 ETH？',
            content: '每月固定投入 $500 美元，目前 BTC 占比已达 60%，考虑是否补齐 ETH 仓位。',
            url: 'https://www.v2ex.com/t/991234',
            replies: 18,
            last_touched: Math.floor(Date.now() / 1000) - 240,
            member: { username: 'v2ex_hodler' },
          },
          {
            id: 991235,
            title: '招募 Web3 前端工程師',
            url: 'https://www.v2ex.com/t/991235',
            replies: 2,
            last_touched: Math.floor(Date.now() / 1000) - 120,
            member: { username: 'hr_recruiter' },
          },
        ],
      };
    }
    if (s.includes('ethresear.ch/top.json')) {
      return {
        ok: true,
        json: async () => ({
          users: [{ id: 11, username: 'vitalik' }],
          topic_list: {
            topics: [
              {
                id: 21001,
                title: 'FOCIL censorship resistance and Blob fee market',
                slug: 'focil-blob-fee',
                pinned: false,
                like_count: 42,
                posts_count: 15,
                bumped_at: new Date(Date.now() - 1800_000).toISOString(),
                posters: [{ user_id: 11 }],
              },
            ],
          },
        }),
      };
    }
    if (s.includes('t.me/s/WatcherGuru')) {
      return {
        ok: true,
        text: async () => `
          <div class="tgme_widget_message_wrap">
            <div class="tgme_widget_message" data-post="WatcherGuru/16830">
              <div class="tgme_widget_message_text">JUST IN: Researcher finds theoretical way to attack elliptic curve cryptography used by Bitcoin &#036;BTC &#33;<br><br>🔴Source: WG News Terminal @WatcherGuru</div>
              <span class="tgme_widget_message_views">55.9K</span>
              <time datetime="${new Date(Date.now() - 1200_000).toISOString()}"></time>
            </div>
          </div>
          <div class="tgme_widget_message_wrap">
            <div class="tgme_widget_message" data-post="WatcherGuru/16834">
              <div class="tgme_widget_message_text">JUST IN: New Zealand urges residents to stockpile cash, drinking water and supplies.<br>🔴Source: WG News Terminal @WatcherGuru</div>
              <span class="tgme_widget_message_views">19.2K</span>
              <time datetime="${new Date(Date.now() - 600_000).toISOString()}"></time>
            </div>
          </div>
        `,
      };
    }
    if (s.includes('t.me/s/lookonchainchannel')) {
      return {
        ok: true,
        text: async () => `
          <div class="tgme_widget_message_wrap">
            <div class="tgme_widget_message" data-post="lookonchainchannel/11643">
              <div class="tgme_widget_message_text">Whales appear to be dumping &#036;BTC&#33; FalconX deposited 2,163 &#036;BTC (&#036;92.88M) into #Binance</div>
              <span class="tgme_widget_message_views">12.4K</span>
              <time datetime="${new Date(Date.now() - 900_000).toISOString()}"></time>
            </div>
          </div>
        `,
      };
    }
    if (s.includes('t.me/s/BWEnews')) {
      return {
        ok: true,
        text: async () => `
          <div class="tgme_widget_message_wrap">
            <div class="tgme_widget_message" data-post="BWEnews/16706">
              <div class="tgme_widget_message_text">UPBIT LISTING: Upbit 上新：NOT 新增韓元交易支持公告 (Auto match keyword)</div>
              <span class="tgme_widget_message_views">1.88K</span>
              <time datetime="${new Date(Date.now() - 1500_000).toISOString()}"></time>
            </div>
          </div>
        `,
      };
    }
    if (s.includes('hn.algolia.com')) {
      return {
        ok: true,
        json: async () => ({
          hits: [
            {
              objectID: 'hn1',
              title: 'Show HN: Decentralized Bitcoin custody protocol audit',
              url: 'https://example.com/hn1',
              created_at_i: Math.floor(Date.now() / 1000) - 600,
              points: 112,
              num_comments: 31,
            },
          ],
        }),
      };
    }
    if (s.includes('blocktempo.com')) {
      return {
        ok: true,
        text: async () =>
          `<rss><channel><item><title>AI Agents 算力板塊全面領漲</title><description><![CDATA[去中心化算力與 AI Agent 協議單日成交量放大 35%，帶動 TAO 等代幣資金回流。〈 AI Agents 算力板塊全面領漲 〉這篇文章最早發佈於動區BlockTempo]]></description><link>https://www.blocktempo.com/ai</link><pubDate>${new Date().toUTCString()}</pubDate></item><item><title>字節跳動發布 Seedance 2.6，支援原生 4K、API 即將發布</title><link>https://www.blocktempo.com/seedance</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`,
      };
    }
    return { ok: false, status: 503, text: async () => '' };
  };

  const result = await collectCryptoBuzz({ fetchImpl: mockFetch, translate: false });
  assert.equal(result.ok, true);
  assert.ok(result.sources.includes('CoinGecko 熱搜'));
  assert.ok(result.sources.includes('Binance 快訊'));
  assert.ok(result.sources.includes('TG · WatcherGuru'));
  assert.ok(result.sources.includes('TG · Lookonchain'));
  assert.ok(result.sources.includes('TG · 方程式新聞'));
  assert.ok(result.sources.includes('PTT 數位貨幣板'));
  assert.ok(result.sources.includes('V2EX 幣圈'));
  assert.ok(result.sources.includes('EthResearch'));
  assert.ok(result.sources.includes('HN 社群'));
  assert.ok(result.sources.includes('動區動趨'));
  assert.ok(['btc_etf', 'ai_agents'].includes(result.hotNarratives[0].id));
  assert.ok(result.hotNarratives.find((n) => n.id === 'ai_agents')?.buzzScore > 0);
  assert.equal(result.breakoutCategories[0].name, 'AI Agents');
  assert.equal(result.trendingCoins[0].symbol, 'TAO');
  assert.equal(result.discussions.some((d) => d.title.includes('Seedance')), false, 'Web2 noise must be filtered');
  assert.equal(result.discussions.some((d) => d.title.includes('招募 Web3')), false, 'Recruiting spam must be filtered');
  assert.equal(result.discussions.some((d) => d.title.includes('[公告]')), false, 'Pinned PTT announcements must be stripped');
  assert.equal(result.discussions.some((d) => d.title.includes('New Zealand urges')), false, 'Non-crypto WatcherGuru post must be filtered');
  assert.equal(result.hotKeywords.some((k) => k.keyword === 'API'), false, 'API must not pollute hotKeywords');

  const tgWatcherPost = result.discussions.find((d) => d.source === 'TG · WatcherGuru');
  assert.ok(tgWatcherPost);
  assert.equal(tgWatcherPost.sourceType, 'community');
  assert.equal(tgWatcherPost.reachLabel, '642K');
  assert.equal(tgWatcherPost.viewsBadge, '55.9K');
  assert.ok(tgWatcherPost.title.includes('$BTC'));

  const tgLookPost = result.discussions.find((d) => d.source === 'TG · Lookonchain');
  assert.ok(tgLookPost);
  assert.equal(tgLookPost.sourceType, 'community');
  assert.equal(tgLookPost.viewsBadge, '12.4K');
  assert.ok(tgLookPost.analysis?.summary);
  assert.ok(tgLookPost.analysis?.metrics?.includes('$92.88M'));

  const tgBwePost = result.discussions.find((d) => d.source === 'TG · 方程式新聞');
  assert.ok(tgBwePost);
  assert.equal(tgBwePost.sourceType, 'community');
  assert.equal(tgBwePost.viewsBadge, '1.88K');

  const binancePost = result.discussions.find((d) => d.source === 'Binance 快訊');
  assert.ok(binancePost);
  assert.equal(binancePost.sourceType, 'global_media', 'Official Binance digest must not occupy community stream');

  const pttPost = result.discussions.find((d) => d.source === 'PTT 數位貨幣板');
  assert.ok(pttPost);
  assert.equal(pttPost.sourceType, 'community');
  assert.equal(pttPost.author, 'satoshi_tw');
  assert.equal(pttPost.pushBadge, '爆');
  assert.equal(pttPost.upvotes, 100);
  assert.ok(pttPost.excerpt.includes('定期定額'));
  assert.equal(pttPost.analysis?.topReplies?.length, 2);

  const v2exPost = result.discussions.find((d) => d.source === 'V2EX 幣圈');
  assert.ok(v2exPost);
  assert.equal(v2exPost.sourceType, 'community');
  assert.equal(v2exPost.author, 'v2ex_hodler');
  assert.equal(v2exPost.comments, 18);
  assert.ok(v2exPost.excerpt.includes('$500'));
  assert.ok(v2exPost.analysis?.summary.includes('$500'));

  const blockTempoPost = result.discussions.find((d) => d.source === '動區動趨');
  assert.ok(blockTempoPost);
  assert.ok(blockTempoPost.excerpt.includes('35%'));
  assert.equal(blockTempoPost.excerpt.includes('這篇文章最早發佈於'), false);

  const ethResPost = result.discussions.find((d) => d.source === 'EthResearch');
  assert.ok(ethResPost);
  assert.equal(ethResPost.sourceType, 'community');
  assert.equal(ethResPost.author, 'vitalik');
  assert.equal(ethResPost.comments, 14);
  assert.ok(tgWatcherPost.hotScore > ethResPost.hotScore, 'Viral TG CT post must outrank niche protocol thread');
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
      sources: ['Binance 廣場', 'CoinGecko 熱搜', '動區動趨'],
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
          {
            id: 'ptt-demo',
            source: 'PTT 數位貨幣板',
            sourceType: 'community',
            title: '[閒聊] BTC 大跌大家開始接刀了嗎',
            excerpt: '目前只用現貨低接，不碰任何高倍槓桿，等深水掛單觸發。',
            topReplies: ['等 $41,600 再加碼！', '這次槓桿清算超快'],
            url: 'https://www.ptt.cc/bbs/DigiCurrency/M.1765940000.A.999.html',
            publishedTs: Date.now() - 300_000,
            publishedAt: '12/16 19:15',
            author: 'MrTaxes',
            pushBadge: '爆',
            upvotes: 100,
            comments: 0,
          },
          {
            id: 'tg-WatcherGuru-16830',
            source: 'TG · WatcherGuru',
            sourceType: 'community',
            title: 'Whales accumulate BTC dips as elliptic quantum debate surges',
            excerpt: 'Large wallets moved 2,163 BTC ($92.88M) into exchanges while open interest shifted -3.5% intraday.',
            url: 'https://t.me/WatcherGuru/16830',
            publishedTs: Date.now() - 120_000,
            publishedAt: '12/16 19:18',
            author: 'WatcherGuru',
            reachLabel: '642K',
            viewsBadge: '55.9K',
            views: 55900,
            upvotes: 0,
            comments: 0,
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
              data: { price: 0.72, price_change_percentage_24h: { usd: 6.45 } },
            },
          },
        ],
        cgTrendingCategories: [
          {
            name: 'Venice Ecosystem',
            slug: 'venice-ecosystem',
            market_cap_1h_change: 3.4,
            data: { market_cap_change_percentage_24h: { usd: 15.8 } },
          },
        ],
      }),
    };
    writeCryptoBuzzCache(samplePayload, mem);
    assert.ok(readCryptoBuzzCache(mem));
    assert.equal(BUZZ_CACHE_KEY, 'cws_v17_crypto_buzz_cache');

    const cachedHtml = renderToStaticMarkup(React.createElement(buzzMod.default));
    assert.ok(cachedHtml.includes('百萬社群 &amp; CT'));
    assert.ok(cachedHtml.includes('642K'));
    assert.ok(cachedHtml.includes('55.9K 瀏覽'));
    assert.ok(cachedHtml.includes('@MrTaxes'));
    assert.ok(cachedHtml.includes('推 爆'));
    assert.ok(cachedHtml.includes('重點分析'));
    assert.ok(cachedHtml.includes('盤面脈絡：'));
    assert.ok(cachedHtml.includes('2,163 BTC'));
    assert.ok(cachedHtml.includes('$92.88M'));
    assert.ok(cachedHtml.includes('-3.5%'));
    assert.ok(cachedHtml.includes('鄉民熱評'));
    assert.ok(cachedHtml.includes('RWA 實體資產代幣化'));
    assert.ok(cachedHtml.includes('RWA 賽道資金回流：ONDO 與 LINK 成為討論焦點'));
    assert.ok(cachedHtml.includes('今日飆升細分賽道'));
    assert.ok(cachedHtml.includes('Venice Ecosystem'));
    assert.ok(cachedHtml.includes('全球熱搜人氣幣'));
    assert.ok(cachedHtml.includes('Ondo'));
    assert.ok(cachedHtml.includes('$0.7200'));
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

test('6. parsePttDigiCurrencyHtml handles push badges, X3, sep, deleted rows, and prevPageHref', () => {
  const sampleHtml = `
    <div class="btn-group btn-group-paging">
      <a class="btn wide" href="/bbs/DigiCurrency/index2200.html">‹ 上頁</a>
    </div>
    <div class="r-ent">
      <div class="nrec"><span class="hl f2">12</span></div>
      <div class="title"><a href="/bbs/DigiCurrency/M.1765940000.A.111.html">[閒聊] 川普發幣引發討論</a></div>
      <div class="meta"><div class="author">MrTaxes</div></div>
    </div>
    <div class="r-ent">
      <div class="nrec"><span class="hl f0">X3</span></div>
      <div class="title"><a href="/bbs/DigiCurrency/M.1765941000.A.222.html">[心得] 又被插針爆倉了</a></div>
      <div class="meta"><div class="author">reckless_user</div></div>
    </div>
    <div class="r-ent">
      <div class="nrec"></div>
      <div class="title">(本文已被刪除) [spammer]</div>
      <div class="meta"><div class="author">-</div></div>
    </div>
    <div class="r-ent">
      <div class="nrec"><span class="hl f1">爆</span></div>
      <div class="title"><a href="/bbs/DigiCurrency/M.1765942000.A.333.html">[閒聊] 加密貨幣閒聊區</a></div>
      <div class="meta"><div class="author">myWaWa</div></div>
    </div>
    <div class="r-list-sep"></div>
    <div class="r-ent">
      <div class="nrec"><span class="hl f2">50</span></div>
      <div class="title"><a href="/bbs/DigiCurrency/M.1700000000.A.999.html">[公告] 板規</a></div>
      <div class="meta"><div class="author">mod</div></div>
    </div>
  `;
  const parsed = parsePttDigiCurrencyHtml(sampleHtml);
  assert.equal(parsed.prevPageHref, '/bbs/DigiCurrency/index2200.html');
  assert.equal(parsed.posts.length, 3);
  assert.equal(parsed.posts[0].pushBadge, '爆');
  assert.equal(parsed.posts[0].upvotes, 100);
  assert.equal(parsed.posts[0].publishedTs, 1765942000 * 1000);
  assert.equal(parsed.posts[1].pushBadge, 'X3');
  assert.equal(parsed.posts[1].upvotes, 0);
  assert.equal(parsed.posts[2].author, 'MrTaxes');
  assert.equal(parsed.posts[2].upvotes, 12);
  assert.equal(isCryptoRelevant('沒有幣名的純心得討論', 'community', 'PTT 數位貨幣板'), true);
  assert.equal(isCryptoRelevant('招募工程師', 'community', 'V2EX 幣圈'), false);
});

test('7. parseTelegramChannelHtml decodes entities, strips boilerplate, parses views, and filters non-crypto WatcherGuru', () => {
  const sampleTgHtml = `
    <div class="tgme_widget_message_wrap">
      <div class="tgme_widget_message" data-post="WatcherGuru/16834">
        <div class="tgme_widget_message_text">JUST IN: New Zealand urges residents to stockpile cash and water.<br>🔴Source: WG News Terminal @WatcherGuru</div>
        <span class="tgme_widget_message_views">19.2K</span>
        <time datetime="2026-12-17T04:39:00+00:00"></time>
      </div>
    </div>
    <div class="tgme_widget_message_wrap">
      <div class="tgme_widget_message" data-post="WatcherGuru/16830">
        <div class="tgme_widget_message_text">JUST IN: Whale moved 2,163 &#036;BTC (&#036;92.88M)&#33;<br><br>🔴Source: WG News Terminal @WatcherGuru</div>
        <span class="tgme_widget_message_views">55.9K</span>
        <time datetime="2026-12-16T18:48:00+00:00"></time>
      </div>
    </div>
  `;
  const posts = parseTelegramChannelHtml(sampleTgHtml, {
    handle: 'WatcherGuru',
    sourceName: 'TG · WatcherGuru',
    reachLabel: '642K',
    maxCount: 5,
  });
  assert.equal(posts.length, 2);
  assert.equal(posts[0].url, 'https://t.me/WatcherGuru/16830');
  assert.equal(posts[0].title, 'JUST IN: Whale moved 2,163 $BTC ($92.88M)!');
  assert.equal(posts[0].viewsBadge, '55.9K');
  assert.equal(posts[0].views, 55900);
  assert.equal(posts[0].author, 'WatcherGuru');
  assert.equal(posts[0].reachLabel, '642K');
  assert.equal(isCryptoRelevant(posts[0].title, 'community', 'TG · WatcherGuru'), true);
  assert.equal(isCryptoRelevant(posts[1].title, 'community', 'TG · WatcherGuru'), false);
});

test('8. extractBuzzMetrics, analyzeBuzzDiscussion, and parsePttArticleHtml generate full in-card insights', () => {
  const metrics = extractBuzzMetrics('巨鯨存入 2,163 BTC（$92.88M）並開立 20x 多單，波動 -3.5%');
  assert.ok(metrics.includes('$92.88M'));
  assert.ok(metrics.includes('2,163 BTC'));
  assert.ok(metrics.includes('-3.5%'));
  assert.ok(metrics.includes('20x'));

  const btcWhaleAnalysis = analyzeBuzzDiscussion({
    title: '巨鯨向幣安存入大量 BTC',
    excerpt: '巨鯨向幣安存入大量 BTC。地址在過去 9 小時轉入 2,163 BTC（$92.88M），短線拋壓受到市場關注！',
    source: 'TG · Lookonchain',
    sentiment: '警覺偏空',
    tickers: ['BTC'],
  });
  assert.equal(btcWhaleAnalysis.eventLabel, '巨鯨／籌碼異動');
  assert.deepEqual(btcWhaleAnalysis.linkedPortfolio, ['BTC']);
  assert.equal(btcWhaleAnalysis.summary.startsWith('巨鯨向幣安存入大量 BTC'), false);
  assert.ok(btcWhaleAnalysis.summary.includes('2,163 BTC'));
  assert.ok(btcWhaleAnalysis.impactNote.includes('直接涉及底倉 BTC'));

  const listingAnalysis = analyzeBuzzDiscussion({
    title: 'Upbit 上新 COOKIE 韓元交易對',
    excerpt: '',
    source: 'TG · 方程式新聞',
    sentiment: '熱議偏多',
    tickers: ['CRYPTO'],
  });
  assert.equal(listingAnalysis.eventLabel, '交易所上下幣');
  assert.deepEqual(listingAnalysis.linkedPortfolio, []);
  assert.ok(listingAnalysis.impactNote.includes('嚴守 6 幣零槓桿範圍'));

  const pttHtml = `
    <div id="main-content">
      <div class="article-metaline"><span class="article-meta-tag">作者</span><span class="article-meta-value">tester</span></div>
      <div class="article-metaline-right"><span class="article-meta-tag">看板</span><span class="article-meta-value">DigiCurrency</span></div>
      近期回撤已經觸及我的深水接針區，堅持零槓桿分批買進。\n--
      <span class="f2">※ 發信站: 批踢踢實業坊(ptt.cc)</span>
    </div>
    <div class="push"><span class="f1 hl push-tag">推 </span><span class="f3 push-content">: 同意，現貨抱緊最重要</span></div>
    <div class="push"><span class="f1 hl push-tag">推 </span><span class="f3 push-content">: 不開合約睡得安穩</span></div>
  `;
  const parsedPttPost = parsePttArticleHtml(pttHtml);
  assert.ok(parsedPttPost.excerpt.includes('深水接針區'));
  assert.equal(parsedPttPost.excerpt.includes('作者'), false);
  assert.equal(parsedPttPost.topReplies.length, 2);
});

test('9. Cashtag translation protection prevents $BTC/$ETH/$SOL/$TRUMP from becoming 美元 BTC / 美元川普', async () => {
  const src = 'Whales buy $BTC, $ETH, $SOL and $TRUMP ($92.88M) on dips';
  const { maskedText, tokens } = protectCashtagsForTranslation(src);
  assert.equal(maskedText.includes('$BTC'), false);
  assert.equal(maskedText.includes('$TRUMP'), false);
  assert.ok(maskedText.includes('$92.88M'), 'USD dollar amounts must stay untouched');
  assert.equal(tokens.length, 4);

  // Restore exact placeholders (including MT-inserted whitespace)
  const restored = restoreCashtagsAfterTranslation(
    '巨鯨逢低買進 CWSTK0Q、CWS TK 1 Q、CWSTK2Q 與 CWSTK3Q（$92.88M）',
    tokens,
    src
  );
  assert.ok(restored.includes('$BTC'));
  assert.ok(restored.includes('$ETH'));
  assert.ok(restored.includes('$SOL'));
  assert.ok(restored.includes('$TRUMP'));
  assert.ok(restored.includes('$92.88M'));

  // Post-translation cleanup also fixes stray 美元 BTC / 美元川普 without touching real USD amounts
  const cleanedStray = restoreCashtagsAfterTranslation(
    '巨鯨拋售 美元 BTC 與 美元川普，同時 美元 ETH、美元索拉納 走弱',
    [],
    '$BTC $TRUMP $ETH $SOL'
  );
  assert.ok(cleanedStray.includes('$BTC'));
  assert.ok(cleanedStray.includes('$TRUMP'));
  assert.ok(cleanedStray.includes('$ETH'));
  assert.ok(cleanedStray.includes('$SOL'));
  assert.equal(cleanedStray.includes('美元'), false);

  const realUsdUntouched = restoreCashtagsAfterTranslation('機構買入 5 億美元比特幣', [], 'Institutions buy $500M Bitcoin');
  assert.equal(realUsdUntouched, '機構買入 5 億美元比特幣');

  // translateTitleAndExcerptZhTw keeps mixed-language title translated & identical excerpt translated
  const seenQueries = [];
  const mockTranslateFetch = async (url) => {
    const q = new URL(url).searchParams.get('q') || '';
    seenQueries.push(q);
    const out = q
      .replace('Whales move', '巨鯨轉移')
      .replace('and', '與')
      .replace('surge 12%', '飆漲 12%');
    return { ok: true, json: async () => [[[out]]] };
  };

  const tr1 = await translateTitleAndExcerptZhTw(
    mockTranslateFetch,
    'Whales move $BTC and $TRUMP surge 12%',
    '已確認轉入冷錢包'
  );
  assert.ok(seenQueries.every((q) => !q.includes('$BTC') && !q.includes('$TRUMP')));
  assert.ok(tr1.title.includes('$BTC'));
  assert.ok(tr1.title.includes('$TRUMP'));
  assert.equal(tr1.excerpt, '已確認轉入冷錢包');

  const trSame = await translateTitleAndExcerptZhTw(
    mockTranslateFetch,
    'Whales move $SOL',
    'Whales move $SOL'
  );
  assert.ok(trSame.title.includes('$SOL'));
  assert.equal(trSame.excerpt, trSame.title);
});

test('10. Edge cases: noisy prefixes, short duplicates, NaN/null inputs, metrics, and relevance', () => {
  // Noisy TG / RSS prefixes & short duplicate titles
  const noisy = analyzeBuzzDiscussion({
    title: 'JUST IN: BTC 跌破支撐',
    excerpt: 'BlockBeats 消息，BTC 跌破支撐，短線資金觀望。',
    source: 'TG · 律動社群',
    sentiment: '警覺偏空',
    tickers: ['BTC'],
  });
  assert.equal(noisy.summary.startsWith('BlockBeats'), false);
  assert.equal(noisy.summary.startsWith('BTC 跌破支撐'), false);

  // Mid-sentence clipped Telegram excerpt should not show broken trailing fragment
  const clippedTg = analyzeBuzzDiscussion({
    title: 'Whale deposited 1,000 BTC to exchange wallet and triggered',
    excerpt: 'Whale deposited 1,000 BTC to exchange wallet and triggered short-term volatility',
    source: 'TG · WatcherGuru',
    sentiment: '警覺偏空',
    tickers: ['BTC'],
  });
  assert.equal(clippedTg.summary.startsWith('short-term'), false);

  // Metrics edge cases
  const m1 = extractBuzzMetrics('機構注入 $1.5 億美元，開立 1.5x 多單，排除 0x1234abcd 與 $BTC');
  assert.ok(m1.includes('$1.5 億美元'));
  assert.ok(m1.includes('1.5x'));
  assert.equal(m1.filter((x) => x.includes('1.5')).length, 2); // $1.5 億美元 and 1.5x, no duplicate $1.5

  // Relevance: $TRUMP cashtag allowed, TG spam rejected, political Trump rejected
  assert.equal(isCryptoRelevant('$TRUMP surges 20% on DEX volume', 'global_media', 'CoinDesk'), true);
  assert.equal(isCryptoRelevant('歡迎使用邀請碼註冊享返佣', 'community', 'TG · 吳說區塊鏈'), false);
  assert.equal(isCryptoRelevant('川普與普丁通話討論關稅', 'zh_media', 'Google 財經加密'), false);

  // rankCryptoBuzz resilience against NaN / null / empty-string numbers and utm_ URL duplicates
  const ranked = rankCryptoBuzz({
    nowMs: 1765940000000,
    discussions: [
      {
        id: 'nan-1',
        source: 'CoinDesk',
        sourceType: 'global_media',
        title: 'Bitcoin $BTC ETF inflow accelerates',
        url: 'https://coindesk.com/btc?utm_source=rss',
        upvotes: 'invalid',
        comments: null,
        views: undefined,
        publishedTs: 'bad-ts',
      },
      {
        id: 'nan-2',
        source: 'Decrypt',
        sourceType: 'global_media',
        title: 'Bitcoin $BTC ETF inflow accelerates',
        url: 'https://coindesk.com/btc?utm_source=tg',
        upvotes: 10,
      },
    ],
    cgTrendingCoins: [
      { item: { id: 'btc', symbol: 'BTC', name: 'Bitcoin', score: 'NaN', data: { price: '', price_change_percentage_24h: { usd: null } } } },
    ],
    cgCategories: [null, { name: 'Bitcoin Ecosystem', market_cap: null, market_cap_change_24h: '' }],
    binanceTickers: [{ symbol: 'BTCUSDT', priceChangePercent: '', quoteVolume: null }],
  });
  assert.equal(ranked.discussions.length, 1);
  assert.equal(Number.isFinite(ranked.discussions[0].hotScore), true);
  assert.equal(ranked.trendingCoins[0].priceUsd, null);
  assert.equal(ranked.trendingCoins[0].change24h, null);
  assert.equal(ranked.trendingCoins[0].rank, 1);
  assert.equal(JSON.stringify(ranked).includes('NaN'), false);
});

test('11. API endpoints enforce SSRF guards, input validation, CORS/CDN headers, and method checks', async () => {
  // PTT SSRF guard rejects non-PTT links
  const pttEvil = parsePttDigiCurrencyHtml(`
    <div class="r-ent">
      <div class="nrec">10</div>
      <div class="title"><a href="http://169.254.169.254/latest/meta-data/">[閒聊] BTC test</a></div>
      <div class="meta"><div class="author">tester</div></div>
    </div>
  `);
  assert.equal(pttEvil.posts.length, 1);
  assert.equal(pttEvil.posts[0].url, '');

  // send-alert webhook allowlist & method / body validation
  assert.equal(validateAllowedWebhookUrl('https://discord.com/api/webhooks/').ok, false);
  assert.equal(validateAllowedWebhookUrl('https://discord.com/api/webhooks/123/abc').ok, true);
  assert.equal(validateAllowedWebhookUrl('http://discord.com/api/webhooks/123/abc').ok, false);
  assert.equal(validateAllowedWebhookUrl('https://evil.com/api/webhooks/123/abc').ok, false);

  function createMockRes() {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
      headers,
      get statusCode() { return statusCode; },
      get body() { return body; },
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; },
      end() { return this; },
    };
  }

  const alertBadArr = createMockRes();
  await alertHandler({ method: 'POST', body: [] }, alertBadArr);
  assert.equal(alertBadArr.statusCode, 400);
  assert.equal(alertBadArr.headers['cache-control'], 'no-store');
  assert.equal(alertBadArr.headers['x-content-type-options'], 'nosniff');

  // Invalid calendar date in klines-live twap mode
  const klinesBadDate = createMockRes();
  await klinesHandler({ method: 'GET', query: { mode: 'twap', symbol: 'BTC', settlementDate: '2026-02-31' } }, klinesBadDate);
  assert.equal(klinesBadDate.statusCode, 400);
  assert.equal(klinesBadDate.headers['access-control-allow-origin'], '*');

  // All 7 read endpoints reject POST with 405 and include CORS + nosniff
  for (const h of [buzzHandler, klinesHandler, derivativesHandler, macroHandler, liveNewsHandler, wolfyHandler]) {
    const r = createMockRes();
    await h({ method: 'POST', query: {} }, r);
    assert.equal(r.statusCode, 405);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['access-control-allow-origin'], '*');
  }
});

test('12. 5-Year (2027-2031) structural breakout tracks engine, portfolio alignment, and SSR rendering', async () => {
  const ALLOWED_PORTFOLIO = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);
  const narrativeIds = new Set(BUZZ_NARRATIVES.map((n) => n.id));

  // Metadata & pillars
  assert.ok(FIVE_YEAR_THESIS_META && FIVE_YEAR_THESIS_META.title.includes('2027–2031'));
  assert.equal(FIVE_YEAR_THESIS_META.pillars.length, 3);

  // 6 structural tracks: 3 Tier S + 3 Tier A
  assert.equal(FIVE_YEAR_BREAKOUT_TRACKS.length, 6);
  assert.equal(FIVE_YEAR_BREAKOUT_TRACKS.filter((t) => t.tier === 'Tier S').length, 3);
  assert.equal(FIVE_YEAR_BREAKOUT_TRACKS.filter((t) => t.tier === 'Tier A').length, 3);

  for (const t of FIVE_YEAR_BREAKOUT_TRACKS) {
    assert.ok(t.id && t.title && t.tagline && t.horizonWindow && t.coreThesis && t.riskAndInvalidation && t.portfolioCapture);
    assert.ok(t.convictionScore >= 75 && t.convictionScore <= 98, `conviction out of range for ${t.id}`);
    assert.ok(narrativeIds.has(t.primaryNarrativeId), `unknown primaryNarrativeId: ${t.primaryNarrativeId}`);
    assert.equal(t.catalysts.length, 3);
    assert.equal(t.leadingIndicators.length, 3);
    assert.ok(Array.isArray(t.linkedPortfolio) && t.linkedPortfolio.length > 0);
    for (const coin of t.linkedPortfolio) {
      assert.ok(ALLOWED_PORTFOLIO.has(coin), `disallowed coin ${coin} in ${t.id}`);
    }
  }

  // 3 survivorship traps + all 6 coins mapped
  assert.equal(FIVE_YEAR_SURVIVORSHIP_TRAPS.length, 3);
  for (const trap of FIVE_YEAR_SURVIVORSHIP_TRAPS) {
    assert.ok(trap.id && trap.title && trap.reason && trap.defenseRule);
  }
  assert.equal(PORTFOLIO_5Y_CAPTURE_MAP.length, 6);
  assert.deepEqual(
    new Set(PORTFOLIO_5Y_CAPTURE_MAP.map((c) => c.symbol)),
    ALLOWED_PORTFOLIO
  );

  // Signal joining & quadrant classification
  const signals = computeFiveYearTrackSignals({
    hotNarratives: [
      { id: 'rwa', buzzScore: 78, change24hPct: 4.2, sentiment: '熱議偏多' },
      { id: 'stablecoin_payfi', buzzScore: 30, change24hPct: -0.5, sentiment: '觀點交鋒' },
      { id: 'btc_etf', buzzScore: 55, change24hPct: 1.1, sentiment: '熱議偏多' },
      { id: 'ai_agents', buzzScore: 32, change24hPct: 0.4, sentiment: '觀點交鋒' },
      { id: 'defi_perp', buzzScore: 40, change24hPct: -1.2, sentiment: '警覺偏空' },
      { id: 'l2_zk', buzzScore: 22, change24hPct: -0.3, sentiment: '觀點交鋒' },
    ],
    discussions: [
      { id: 'd-rwa-1', narrativeIds: ['rwa'] },
      { id: 'd-rwa-2', narrativeIds: ['rwa', 'stablecoin_payfi'] },
      { id: 'd-btc-1', narrativeIds: ['btc_etf'] },
    ],
  });
  assert.equal(signals.length, 6);
  const rwaSig = signals.find((s) => s.id === 'rwa_institutional_settlement');
  assert.equal(rwaSig.quadrantKey, 'high_heat');
  assert.equal(rwaSig.quadrantLabel, '長線主升 × 今日高熱');
  assert.equal(rwaSig.matchedDiscussionsCount, 2, 'must deduplicate across relatedNarrativeIds');

  const stableSig = signals.find((s) => s.id === 'stablecoin_payfi_rails');
  assert.equal(stableSig.quadrantKey, 'quiet_accumulation');
  assert.equal(stableSig.quadrantLabel, '高確信潛伏 × 低噪累積');

  const ranked = rankCryptoBuzz({ discussions: [], cgTrendingCoins: [], cgCategories: [] });
  assert.equal(ranked.fiveYearTracks.length, 6);
  for (const track of ranked.fiveYearTracks) {
    assert.ok(Array.isArray(track.recommendedTokens) && track.recommendedTokens.length >= 3, `missing recommendedTokens for ${track.id}`);
  }
  assert.equal(JSON.stringify(ranked.fiveYearTracks).includes('NaN'), false);

  // SSR rendering: FiveYearTrackSection (compact & expanded) + legacy CryptoBuzzTab cache without fiveYearTracks
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const prevStorage = globalThis.localStorage;
  const mem = createMemStorage();
  globalThis.localStorage = mem;

  try {
    const [secMod, tabMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/FiveYearTrackSection.jsx'),
      vite.ssrLoadModule('/src/components/CryptoBuzzTab.jsx'),
    ]);

    const compactHtml = renderToStaticMarkup(
      React.createElement(secMod.default, {
        tracks: signals,
        selectedNarrativeId: 'all',
        onSelectNarrative: () => {},
        defaultExpanded: false,
      })
    );
    assert.ok(compactHtml.includes('2027–2031 未來 5 年爆發賽道結構推演'));
    for (const t of FIVE_YEAR_BREAKOUT_TRACKS) {
      assert.ok(compactHtml.includes(t.title), `missing title in compactHtml: ${t.title}`);
    }
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(compactHtml), false, 'nested button found in compactHtml');
    assert.equal(compactHtml.includes('NaN'), false);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(secMod.default, {
        tracks: signals,
        selectedNarrativeId: 'rwa',
        onSelectNarrative: () => {},
        defaultExpanded: true,
      })
    );
    for (const trap of FIVE_YEAR_SURVIVORSHIP_TRAPS) {
      assert.ok(expandedHtml.includes(trap.title), `missing trap title: ${trap.title}`);
    }
    for (const c of PORTFOLIO_5Y_CAPTURE_MAP) {
      assert.ok(expandedHtml.includes(c.symbol), `missing coin in 6-coin matrix: ${c.symbol}`);
    }
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(expandedHtml), false, 'nested button found in expandedHtml');
    assert.equal(expandedHtml.includes('NaN'), false);

    // Backwards compatibility: legacy cache without fiveYearTracks
    const legacyPayload = { ...ranked, ok: true, updatedAt: '12/20 16:00', updatedAtMs: Date.now() };
    delete legacyPayload.fiveYearTracks;
    writeCryptoBuzzCache(legacyPayload, mem);
    const tabHtml = renderToStaticMarkup(React.createElement(tabMod.default));
    assert.ok(tabHtml.includes('5年爆發推演'));
    assert.ok(tabHtml.includes('2027–2031 未來 5 年爆發賽道結構推演'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(tabHtml), false, 'nested button found in CryptoBuzzTab');
    assert.equal(tabHtml.includes('NaN'), false);
  } finally {
    globalThis.localStorage = prevStorage;
    await vite.close();
  }
});
