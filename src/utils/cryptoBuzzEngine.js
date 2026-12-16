/**
 * Pure Trend, Narrative Heat & Community Discussion Engine for 「B圈熱點 × 熱門賽道」.
 * Zero browser-only dependencies so both Vercel Serverless (api/crypto-buzz.js)
 * and the React UI (src/components/CryptoBuzzTab.jsx) share the exact same logic.
 */

export const BUZZ_CACHE_KEY = 'cws_v17_crypto_buzz_cache';
export const BUZZ_CACHE_TTL_MS = 3 * 60 * 1000;

export const BUZZ_NARRATIVES = [
  {
    id: 'ai_agents',
    name: 'AI × Agents 算力',
    shortName: 'AI Agents',
    description: '去中心化算力、AI Agent 框架與鏈上自主經濟',
    keywords: [
      'ai agent', 'agents', 'artificial intelligence', 'virtuals', 'tao', 'bittensor',
      'render', 'fet', 'asi', 'near', 'icp', 'wld', 'gpu', 'compute', 'ai代理', '算力', '人工智能', '人工智慧',
    ],
    cgMatchers: ['artificial intelligence', 'ai agent', 'depin'],
    binanceLeaders: ['TAOUSDT', 'NEARUSDT', 'FETUSDT', 'RENDERUSDT', 'WLDUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'rwa',
    name: 'RWA 實體資產代幣化',
    shortName: 'RWA',
    description: '美債代幣化、機構結算網路與跨鏈預言機（對齊 OKX 鐵三角）',
    keywords: [
      'rwa', 'real world asset', 'ondo', 'blackrock', 'buidl', 'treasury', 'tokenization',
      'tokenized', 'chainlink', 'link', 'hbar', 'hedera', 'om', 'mantra', '實體資產', '代幣化', '國債上鏈', '貝萊德',
    ],
    cgMatchers: ['real world assets', 'rwa'],
    binanceLeaders: ['ONDOUSDT', 'LINKUSDT', 'HBARUSDT'],
    linkedPortfolio: ['ONDO', 'HBAR', 'LINK'],
  },
  {
    id: 'meme',
    name: 'Meme 迷因文化',
    shortName: 'Meme',
    description: '高週轉社群共識、Pump/Launchpad 熱潮與迷因龍頭輪動',
    keywords: [
      'meme', 'memecoin', 'doge', 'pepe', 'shib', 'wif', 'bonk', 'floki', 'pump.fun',
      'pengu', 'trump', 'popcat', 'fartcoin', '迷因', '土狗', '迷因幣',
    ],
    cgMatchers: ['meme'],
    binanceLeaders: ['DOGEUSDT', 'PEPEUSDT', 'WIFUSDT', 'BONKUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'btc_etf',
    name: 'BTC 生態 × 現貨 ETF',
    shortName: 'BTC × ETF',
    description: '比特幣機構 ETF 資金流、主權儲備、BTCFi 與微策略加倉動態',
    keywords: [
      'bitcoin', 'btc', 'etf', 'ibit', 'fbtc', 'saylor', 'microstrategy', 'strategy',
      'btcfi', 'runes', 'ordinals', 'babylon', 'halving', '比特幣', '減半', '現貨etf', '微策略', 'reserve',
    ],
    cgMatchers: ['bitcoin ecosystem', 'brc-20', 'bitcoin layer'],
    binanceLeaders: ['BTCUSDT', 'STXUSDT'],
    linkedPortfolio: ['BTC'],
  },
  {
    id: 'l1_infra',
    name: 'Layer 1 公鏈之爭',
    shortName: 'Layer 1',
    description: 'ETH、SOL、SUI、ADA 與新世代高性能單片／模組化公鏈對決',
    keywords: [
      'ethereum', 'eth', 'solana', 'sol', 'sui', 'cardano', 'ada', 'avax', 'ton', 'apt', 'sei',
      'monad', 'berachain', 'hyperliquid', 'hype', 'layer 1', 'layer-1', 'l1', '以太坊', '以太幣', '公鏈',
    ],
    cgMatchers: ['layer 1', 'smart contract platform'],
    binanceLeaders: ['ETHUSDT', 'SOLUSDT', 'SUIUSDT', 'ADAUSDT', 'AVAXUSDT'],
    linkedPortfolio: ['ETH', 'ADA'],
  },
  {
    id: 'defi_perp',
    name: 'DeFi × 永續 DEX',
    shortName: 'DeFi / Perp',
    description: '鏈上永續合約 DEX、收益協議、Restaking 與回購飛輪',
    keywords: [
      'defi', 'dex', 'perp', 'perpetual', 'aave', 'uniswap', 'uni', 'ena', 'ethena',
      'pendle', 'eigen', 'lido', 'hyperliquid', 'aster', 'gmx', 'yield', 'tvl', 'restaking',
      '去中心化金融', '永續合約', '再質押', '鎖倉',
    ],
    cgMatchers: ['decentralized finance', 'defi', 'derivatives', 'restaking'],
    binanceLeaders: ['AAVEUSDT', 'UNIUSDT', 'ENAUSDT', 'PENDLEUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'stablecoin_payfi',
    name: '穩定幣 × PayFi',
    shortName: 'Stable / PayFi',
    description: 'USDT/USDC 擴張、合規穩定幣立法、RWA 支付與跨境結算',
    keywords: [
      'stablecoin', 'usdt', 'usdc', 'usde', 'pyusd', 'rlusd', 'circle', 'tether', 'payfi',
      'payment', 'xrp', 'xlm', 'circle ipo', '穩定幣', '跨境支付', '法幣',
    ],
    cgMatchers: ['stablecoins', 'payments'],
    binanceLeaders: ['XRPUSDT', 'XLMUSDT', 'ENAUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'l2_zk',
    name: 'Layer 2 × ZK Rollup',
    shortName: 'Layer 2 / ZK',
    description: 'OP Stack、Arbitrum、Base、Starknet 與零知識證明擴容',
    keywords: [
      'layer 2', 'layer-2', 'l2', 'rollup', 'arbitrum', 'arb', 'optimism', 'op', 'base',
      'zksync', 'zk', 'starknet', 'strk', 'megaeth', '二層', '擴容', '零知識',
    ],
    cgMatchers: ['layer 2', 'zero knowledge', 'rollup'],
    binanceLeaders: ['ARBUSDT', 'OPUSDT', 'STRKUSDT', 'ZKUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'depin',
    name: 'DePIN 實體基建',
    shortName: 'DePIN',
    description: '去中心化網路、無線熱點、儲存與硬體感測激勵網路',
    keywords: [
      'depin', 'helium', 'hnt', 'filecoin', 'fil', 'arweave', 'ar', 'iotx', 'grass', 'render',
      '實體基礎設施', '去中心化儲存', '節點挖礦',
    ],
    cgMatchers: ['depin', 'storage', 'iot'],
    binanceLeaders: ['FILUSDT', 'ARUSDT', 'RENDERUSDT', 'HBARUSDT'],
    linkedPortfolio: ['HBAR'],
  },
  {
    id: 'macro_policy',
    name: '監管 × 總經敘事',
    shortName: 'Macro / Policy',
    description: 'Fed 利率、SEC/CFTC 監管法案、主權基金與全球流動性轉向',
    keywords: [
      'fed', 'fomc', 'cpi', 'sec', 'cftc', 'trump', 'tariff', 'rate cut', 'boj', 'liquidity',
      'treasury', 'regulation', 'genius act', 'bill', '降息', '聯準會', '監管', '法案', '總經', '流動性', '日本央行',
    ],
    cgMatchers: ['made in usa', 'governance'],
    binanceLeaders: ['BTCUSDT', 'ETHUSDT', 'XRPUSDT'],
    linkedPortfolio: ['BTC', 'ETH'],
  },
];

export const BUZZ_BINANCE_LEADERS = Array.from(
  new Set(BUZZ_NARRATIVES.flatMap((n) => n.binanceLeaders))
);

const STOP_KEYWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after', 'before',
  'about', 'your', 'just', 'will', 'what', 'when', 'why', 'how', 'crypto', 'market', 'markets',
  'price', 'coin', 'coins', 'token', 'tokens', 'news', 'today', '2026', '2025', 'usd', 'usdt',
  'says', 'said', 'could', 'would', 'should', 'still', 'more', 'most', 'than', 'amid', 'new',
]);

const KNOWN_TICKER_PATTERNS = [
  { regex: /\bBTC\b|比特幣|bitcoin/i, ticker: 'BTC' },
  { regex: /\bETH\b|以太幣|以太坊|ethereum/i, ticker: 'ETH' },
  { regex: /\bSOL\b|solana/i, ticker: 'SOL' },
  { regex: /\bONDO\b/i, ticker: 'ONDO' },
  { regex: /\bHBAR\b|hedera/i, ticker: 'HBAR' },
  { regex: /\bLINK\b|chainlink/i, ticker: 'LINK' },
  { regex: /\bADA\b|cardano/i, ticker: 'ADA' },
  { regex: /\bXRP\b|ripple/i, ticker: 'XRP' },
  { regex: /\bBNB\b|binance alpha|幣安/i, ticker: 'BNB' },
  { regex: /\bSUI\b/i, ticker: 'SUI' },
  { regex: /\bDOGE\b/i, ticker: 'DOGE' },
  { regex: /\bPEPE\b/i, ticker: 'PEPE' },
  { regex: /\bTAO\b|bittensor/i, ticker: 'TAO' },
  { regex: /\bAAVE\b/i, ticker: 'AAVE' },
  { regex: /\bENA\b|ethena/i, ticker: 'ENA' },
  { regex: /\bARB\b|arbitrum/i, ticker: 'ARB' },
  { regex: /\bHYPE\b|hyperliquid/i, ticker: 'HYPE' },
];

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeyword(haystackLower, kw) {
  const k = String(kw || '').toLowerCase();
  if (!k) return false;
  if (/^[a-z0-9.+-]{1,4}$/.test(k)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(k)}([^a-z0-9]|$)`, 'i');
    return re.test(haystackLower);
  }
  return haystackLower.includes(k);
}

/**
 * Classify a discussion or news title into matched narratives, sentiment, and tickers.
 */
export function classifyBuzzText(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  const narrativeIds = [];
  for (const n of BUZZ_NARRATIVES) {
    if (n.keywords.some((kw) => matchKeyword(lower, kw))) {
      narrativeIds.push(n.id);
    }
  }
  if (narrativeIds.length === 0) {
    narrativeIds.push('macro_policy');
  }

  let sentiment = '觀點交鋒';
  const bullishRe =
    /surge|rally|soar|breakout|inflow|approve|adoption|bull|ath|pump|gain|launch|partnership|飆|大漲|突破|流入|利多|看漲|回暖|反彈|通過|創新高|採用/i;
  const bearishRe =
    /crash|plunge|hack|exploit|drain|outflow|liquidat|fear|drop|dump|ban|lawsuit|collapse|secues|暴跌|重挫|駭客|流出|清算|恐慌|下跌|警告|風險|崩/i;
  const isBull = bullishRe.test(raw);
  const isBear = bearishRe.test(raw);
  if (isBull && !isBear) sentiment = '熱議偏多';
  else if (isBear && !isBull) sentiment = '警覺偏空';

  const tickers = [];
  for (const rule of KNOWN_TICKER_PATTERNS) {
    if (rule.regex.test(raw) && !tickers.includes(rule.ticker)) {
      tickers.push(rule.ticker);
    }
    if (tickers.length >= 4) break;
  }

  return {
    narrativeIds: narrativeIds.slice(0, 3),
    sentiment,
    tickers: tickers.length > 0 ? tickers : ['CRYPTO'],
  };
}

/**
 * Compute fallback sector stats (24h avg change & quote volume) from Binance 24hr tickers
 * so sector heat & momentum remain accurate even if CoinGecko rate-limits (HTTP 429).
 */
export function computeFallbackSectorStatsFromBinanceTickers(tickers) {
  const map = new Map();
  if (Array.isArray(tickers)) {
    for (const t of tickers) {
      if (t?.symbol) {
        map.set(String(t.symbol).toUpperCase(), {
          changePct: Number(t.priceChangePercent),
          quoteVolume: Number(t.quoteVolume),
        });
      }
    }
  }

  const result = {};
  for (const n of BUZZ_NARRATIVES) {
    const valid = n.binanceLeaders
      .map((sym) => map.get(sym))
      .filter((x) => x && Number.isFinite(x.changePct));
    if (valid.length === 0) {
      result[n.id] = { avgChange24h: null, totalQuoteVolUsd: 0, source: 'none' };
    } else {
      const avgChange24h = valid.reduce((s, x) => s + x.changePct, 0) / valid.length;
      const totalQuoteVolUsd = valid.reduce(
        (s, x) => s + (Number.isFinite(x.quoteVolume) ? x.quoteVolume : 0),
        0
      );
      result[n.id] = {
        avgChange24h: Number(avgChange24h.toFixed(2)),
        totalQuoteVolUsd: Number(totalQuoteVolUsd.toFixed(0)),
        source: 'binance_leaders',
      };
    }
  }
  return result;
}

/**
 * Map CoinGecko categories & trending categories onto curated CWS narratives.
 */
export function mapCoinGeckoCategoriesToNarratives(cgCategories = [], cgTrendingCategories = []) {
  const list = Array.isArray(cgCategories) ? cgCategories : [];
  const trendingNames = new Set(
    (Array.isArray(cgTrendingCategories) ? cgTrendingCategories : []).map((c) =>
      String(c?.name || c?.slug || '').toLowerCase()
    )
  );

  const out = {};
  for (const n of BUZZ_NARRATIVES) {
    const matched = list.filter((cat) => {
      const nameLower = String(cat?.name || cat?.id || '').toLowerCase();
      return n.cgMatchers.some((m) => nameLower.includes(m));
    });
    const isCgTrending = n.cgMatchers.some((m) =>
      Array.from(trendingNames).some((tn) => tn.includes(m))
    );

    if (matched.length > 0) {
      const validChg = matched
        .map((c) => Number(c.market_cap_change_24h))
        .filter((v) => Number.isFinite(v));
      const avgChange24h =
        validChg.length > 0 ? validChg.reduce((s, v) => s + v, 0) / validChg.length : null;
      const marketCapUsd = matched.reduce(
        (s, c) => s + (Number.isFinite(Number(c.market_cap)) ? Number(c.market_cap) : 0),
        0
      );
      const volume24hUsd = matched.reduce(
        (s, c) => s + (Number.isFinite(Number(c.volume_24h)) ? Number(c.volume_24h) : 0),
        0
      );
      out[n.id] = {
        avgChange24h: avgChange24h !== null ? Number(avgChange24h.toFixed(2)) : null,
        marketCapUsd,
        volume24hUsd,
        isCgTrending,
        source: 'coingecko',
      };
    } else {
      out[n.id] = {
        avgChange24h: null,
        marketCapUsd: 0,
        volume24hUsd: 0,
        isCgTrending,
        source: 'none',
      };
    }
  }
  return out;
}

function extractHotKeywords(discussions = [], trendingCoins = []) {
  const counts = new Map();
  const bump = (token, weight = 1) => {
    const k = String(token || '').trim();
    if (!k || k.length < 2) return;
    counts.set(k, (counts.get(k) || 0) + weight);
  };

  for (const c of trendingCoins) {
    if (c?.symbol) bump(`$${String(c.symbol).toUpperCase()}`, 3);
  }
  for (const d of discussions) {
    for (const tk of d.tickers || []) {
      if (tk && tk !== 'CRYPTO') bump(`$${tk}`, 2);
    }
    const text = `${d.originalTitle || ''} ${d.title || ''}`;
    const enWords = text.match(/\b[A-Za-z][A-Za-z0-9.-]{2,14}\b/g) || [];
    for (const w of enWords) {
      const low = w.toLowerCase();
      if (STOP_KEYWORDS.has(low)) continue;
      if (/^[A-Z]{2,6}$/.test(w)) {
        bump(w, 2);
      } else {
        for (const n of BUZZ_NARRATIVES) {
          if (n.keywords.some((kw) => kw.toLowerCase() === low)) {
            bump(w.toUpperCase(), 2);
            break;
          }
        }
      }
    }
    for (const n of BUZZ_NARRATIVES) {
      for (const kw of n.keywords) {
        if (/[\u4e00-\u9fff]/.test(kw) && text.includes(kw)) {
          bump(kw, 2);
        }
      }
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([keyword, score]) => ({ keyword, score }));
}

/**
 * Normalize & rank all Crypto Buzz signals into structured narratives, trending coins,
 * hot keywords, and deduplicated community + media discussions.
 */
export function rankCryptoBuzz({
  discussions = [],
  cgTrendingCoins = [],
  cgCategories = [],
  cgTrendingCategories = [],
  binanceTickers = [],
  nowMs = Date.now(),
} = {}) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const cleanDiscussions = [];

  for (const raw of discussions) {
    if (!raw) continue;
    const title = String(raw.title || raw.originalTitle || '').trim();
    const originalTitle = String(raw.originalTitle || title).trim();
    if (!title) continue;
    const url = String(raw.url || '').trim();
    const titleKey = originalTitle.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '').slice(0, 48);
    if (url && seenUrls.has(url)) continue;
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (url) seenUrls.add(url);
    if (titleKey) seenTitles.add(titleKey);

    const cls = classifyBuzzText(`${title} ${originalTitle}`);
    const publishedTs = Number(raw.publishedTs);
    const ageHours = Number.isFinite(publishedTs)
      ? Math.max(0.1, (nowMs - publishedTs) / 3600_000)
      : 12;
    const score = Math.max(0, Number(raw.upvotes || raw.score || 0));
    const comments = Math.max(0, Number(raw.comments || 0));
    const communityBoost = raw.sourceType === 'community' ? 14 : raw.sourceType === 'zh_media' ? 8 : 5;
    const engagementBoost = Math.min(45, Math.sqrt(score + comments * 2) * 3);
    const recencyBoost = Math.max(0, 35 - ageHours * 1.4);
    const hotScore = Math.round(communityBoost + engagementBoost + recencyBoost);

    cleanDiscussions.push({
      id: raw.id || `buzz-${cleanDiscussions.length}`,
      source: raw.source || 'Crypto Feed',
      sourceType: raw.sourceType || 'global_media',
      title,
      originalTitle,
      url,
      publishedTs: Number.isFinite(publishedTs) ? publishedTs : nowMs,
      publishedAt: raw.publishedAt || '',
      upvotes: score,
      comments,
      hotScore,
      narrativeIds: cls.narrativeIds,
      sentiment: cls.sentiment,
      tickers: cls.tickers,
    });
  }

  cleanDiscussions.sort((a, b) => {
    if (b.hotScore !== a.hotScore) return b.hotScore - a.hotScore;
    return b.publishedTs - a.publishedTs;
  });

  // Normalize Trending Coins from CoinGecko (graceful when empty)
  const normalizedCoins = (Array.isArray(cgTrendingCoins) ? cgTrendingCoins : [])
    .slice(0, 12)
    .map((entry, idx) => {
      const item = entry?.item || entry || {};
      const symbol = String(item.symbol || '').toUpperCase();
      const name = String(item.name || symbol).trim();
      const change24h = Number(
        item?.data?.price_change_percentage_24h?.usd ?? item?.priceChange24h ?? NaN
      );
      const cls = classifyBuzzText(`${symbol} ${name}`);
      return {
        id: String(item.id || symbol || `coin-${idx}`),
        rank: Number(item.score ?? idx) + 1,
        symbol,
        name,
        marketCapRank: Number.isFinite(Number(item.market_cap_rank)) ? Number(item.market_cap_rank) : null,
        priceUsd: Number.isFinite(Number(item?.data?.price)) ? Number(item.data.price) : null,
        change24h: Number.isFinite(change24h) ? Number(change24h.toFixed(2)) : null,
        thumb: String(item.small || item.thumb || ''),
        narrativeIds: cls.narrativeIds,
      };
    })
    .filter((c) => c.symbol);

  const cgStats = mapCoinGeckoCategoriesToNarratives(cgCategories, cgTrendingCategories);
  const bnStats = computeFallbackSectorStatsFromBinanceTickers(binanceTickers);

  const hotNarratives = BUZZ_NARRATIVES.map((n) => {
    const matchedPosts = cleanDiscussions.filter((d) => d.narrativeIds.includes(n.id));
    const matchedCoins = normalizedCoins.filter((c) => c.narrativeIds.includes(n.id));
    const cg = cgStats[n.id];
    const bn = bnStats[n.id];

    const change24hPct =
      cg?.avgChange24h !== null && cg?.avgChange24h !== undefined
        ? cg.avgChange24h
        : bn?.avgChange24h ?? null;
    const changeSource =
      cg?.avgChange24h !== null && cg?.avgChange24h !== undefined
        ? 'CoinGecko 賽道'
        : bn?.avgChange24h !== null && bn?.avgChange24h !== undefined
        ? 'Binance 領頭幣'
        : '輿情熱度推算';

    const engagementSum = matchedPosts.reduce(
      (s, p) => s + Math.min(200, p.upvotes + p.comments * 2),
      0
    );
    const mentionScore = matchedPosts.length * 14 + Math.min(24, engagementSum * 0.12);
    const coinTrendScore = matchedCoins.length * 12 + (cg?.isCgTrending ? 16 : 0);
    const momentumScore =
      change24hPct !== null ? Math.max(-8, Math.min(24, change24hPct * 2.5 + 8)) : 6;
    const rawBuzz = mentionScore + coinTrendScore + momentumScore;
    const buzzScore = Math.max(8, Math.min(100, Math.round(rawBuzz)));

    const bullCount = matchedPosts.filter((p) => p.sentiment === '熱議偏多').length;
    const bearCount = matchedPosts.filter((p) => p.sentiment === '警覺偏空').length;
    const sentiment =
      bullCount > bearCount ? '熱議偏多' : bearCount > bullCount ? '警覺偏空' : '觀點交鋒';

    const tickerCounts = new Map();
    for (const p of matchedPosts) {
      for (const tk of p.tickers || []) {
        if (tk && tk !== 'CRYPTO') tickerCounts.set(tk, (tickerCounts.get(tk) || 0) + 1);
      }
    }
    const fallbackLeaders = n.binanceLeaders.map((s) => s.replace(/USDT$/, ''));
    const topTokens = Array.from(
      new Set([
        ...Array.from(tickerCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([tk]) => tk),
        ...matchedCoins.map((c) => c.symbol),
        ...fallbackLeaders,
      ])
    ).slice(0, 5);

    return {
      id: n.id,
      name: n.name,
      shortName: n.shortName,
      description: n.description,
      buzzScore,
      change24hPct,
      changeSource,
      mentionsCount: matchedPosts.length,
      trendingHits: matchedCoins.length + (cg?.isCgTrending ? 1 : 0),
      sentiment,
      topTokens,
      linkedPortfolio: n.linkedPortfolio,
      volume24hUsd: cg?.volume24hUsd || bn?.totalQuoteVolUsd || 0,
    };
  }).sort((a, b) => {
    if (b.buzzScore !== a.buzzScore) return b.buzzScore - a.buzzScore;
    return (b.change24hPct ?? -999) - (a.change24hPct ?? -999);
  });

  const hotKeywords = extractHotKeywords(cleanDiscussions, normalizedCoins);

  return {
    hotNarratives,
    trendingCoins: normalizedCoins.slice(0, 10),
    hotKeywords,
    discussions: cleanDiscussions.slice(0, 36),
  };
}

export function readCryptoBuzzCache(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    if (!storage) return null;
    const raw = storage.getItem(BUZZ_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.hotNarratives)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCryptoBuzzCache(
  payload,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  try {
    if (!storage || !payload || typeof payload !== 'object') return;
    storage.setItem(BUZZ_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}
