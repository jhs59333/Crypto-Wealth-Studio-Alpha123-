import { decodeEntities, sanitizeHttpUrl } from './live-news.js';
import { BUZZ_BINANCE_LEADERS, rankCryptoBuzz } from '../src/utils/cryptoBuzzEngine.js';

const RSS_FEEDS = [
  { name: '動區動趨', sourceType: 'zh_media', url: 'https://www.blocktempo.com/feed/', maxCount: 6 },
  { name: '鏈新聞', sourceType: 'zh_media', url: 'https://abmedia.io/feed', maxCount: 6 },
  { name: 'Cointelegraph', sourceType: 'global_media', url: 'https://cointelegraph.com/rss', maxCount: 6 },
  { name: 'CoinDesk', sourceType: 'global_media', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', maxCount: 6 },
  {
    name: 'Google 財經加密',
    sourceType: 'zh_media',
    url: 'https://news.google.com/rss/search?q=%E5%8A%A0%E5%AF%86%E8%B2%A8%E5%B9%A3+OR+RWA+OR+AI%E5%B9%A3+OR+DeFi+OR+%E8%BF%B7%E5%9B%A0%E5%B9%A3&hl=zh-TW&gl=TW&ceid=TW:zh-Hant',
    maxCount: 6,
  },
];

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : '';
}

function formatTaipeiTime(ts) {
  const safeTs = Number.isFinite(ts) ? ts : Date.now();
  return new Date(safeTs).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function parseRssFeed(xml, sourceName, sourceType, maxCount = 6) {
  const items = [];
  const blocks = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < blocks.length && items.length < maxCount; i += 1) {
    const b = blocks[i];
    const title = extractTag(b, 'title');
    const url = sanitizeHttpUrl(extractTag(b, 'link'));
    const pubDate = extractTag(b, 'pubDate');
    if (!title) continue;
    const parsedTs = pubDate ? Date.parse(pubDate) : Date.now();
    const publishedTs = Number.isFinite(parsedTs) ? parsedTs : Date.now();
    items.push({
      id: `rss-${sourceName}-${i}-${publishedTs}`,
      source: sourceName,
      sourceType,
      title,
      originalTitle: title,
      url,
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      upvotes: 0,
      comments: 0,
    });
  }
  return items;
}

function hasChinese(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

async function translateHeadlineZhTw(fetchImpl, text) {
  const raw = String(text || '').trim();
  if (!raw || hasChinese(raw)) return raw;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(raw)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return raw;
    const json = await res.json();
    const translated = Array.isArray(json?.[0])
      ? json[0].map((seg) => seg?.[0] || '').join('').trim()
      : '';
    return translated || raw;
  } catch {
    return raw;
  }
}

export async function collectCryptoBuzz({ fetchImpl = fetch, translate = true, nowMs = Date.now() } = {}) {
  const reqOpts = {
    headers: {
      'User-Agent': 'CryptoWealthStudio/17.0 (+https://vercel.app)',
      Accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9',
    },
    signal: AbortSignal.timeout(5500),
  };

  const cgTrendingUrl = 'https://api.coingecko.com/api/v3/search/trending';
  const cgCategoriesUrl = 'https://api.coingecko.com/api/v3/coins/categories?order=market_cap_desc';
  const binanceTickerUrl = `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(
    JSON.stringify(BUZZ_BINANCE_LEADERS)
  )}`;
  const redditUrl = 'https://www.reddit.com/r/CryptoCurrency/hot.json?limit=16';

  const [cgTrendRes, cgCatRes, binanceRes, redditRes, ...rssResults] = await Promise.allSettled([
    fetchImpl(cgTrendingUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG trending ${r.status}`)))),
    fetchImpl(cgCategoriesUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG categories ${r.status}`)))),
    fetchImpl(binanceTickerUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Binance ${r.status}`)))),
    fetchImpl(redditUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Reddit ${r.status}`)))),
    ...RSS_FEEDS.map((f) =>
      fetchImpl(f.url, reqOpts).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${f.name} ${r.status}`))))
    ),
  ]);

  const activeSources = [];

  const cgTrendingCoins =
    cgTrendRes.status === 'fulfilled' && Array.isArray(cgTrendRes.value?.coins)
      ? cgTrendRes.value.coins
      : [];
  const cgTrendingCategories =
    cgTrendRes.status === 'fulfilled' && Array.isArray(cgTrendRes.value?.categories)
      ? cgTrendRes.value.categories
      : [];
  if (cgTrendingCoins.length > 0) activeSources.push('CoinGecko 熱搜');

  const cgCategories =
    cgCatRes.status === 'fulfilled' && Array.isArray(cgCatRes.value)
      ? cgCatRes.value
      : [];
  if (cgCategories.length > 0) activeSources.push('CoinGecko 賽道');

  const binanceTickers =
    binanceRes.status === 'fulfilled' && Array.isArray(binanceRes.value)
      ? binanceRes.value
      : [];
  if (binanceTickers.length > 0) activeSources.push('Binance 行情');

  const discussions = [];

  if (redditRes.status === 'fulfilled') {
    const children = redditRes.value?.data?.children || [];
    let added = 0;
    for (const child of children) {
      const p = child?.data;
      if (!p || p.stickied || !p.title) continue;
      const publishedTs = Number.isFinite(Number(p.created_utc)) ? Number(p.created_utc) * 1000 : nowMs;
      const permalink = p.permalink ? `https://www.reddit.com${p.permalink}` : p.url;
      discussions.push({
        id: `reddit-${p.id || added}`,
        source: 'Reddit r/CryptoCurrency',
        sourceType: 'community',
        title: decodeEntities(p.title),
        originalTitle: decodeEntities(p.title),
        url: sanitizeHttpUrl(permalink),
        publishedTs,
        publishedAt: formatTaipeiTime(publishedTs),
        upvotes: Number(p.score || 0),
        comments: Number(p.num_comments || 0),
      });
      added += 1;
      if (added >= 12) break;
    }
    if (added > 0) activeSources.push('Reddit 社群');
  }

  rssResults.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const meta = RSS_FEEDS[idx];
    const parsed = parseRssFeed(res.value, meta.name, meta.sourceType, meta.maxCount);
    if (parsed.length > 0) {
      discussions.push(...parsed);
      activeSources.push(meta.name);
    }
  });

  // First pass rank to pick the hottest English posts for zh-TW translation
  const rankedInitial = rankCryptoBuzz({
    discussions,
    cgTrendingCoins,
    cgCategories,
    cgTrendingCategories,
    binanceTickers,
    nowMs,
  });

  if (translate && rankedInitial.discussions.length > 0) {
    const targets = rankedInitial.discussions
      .filter((d) => !hasChinese(d.title))
      .slice(0, 10);
    if (targets.length > 0) {
      const translatedList = await Promise.all(
        targets.map((item) => translateHeadlineZhTw(fetchImpl, item.originalTitle))
      );
      targets.forEach((item, idx) => {
        if (translatedList[idx]) {
          item.title = translatedList[idx];
        }
      });
    }
  }

  const hasAnyLiveData =
    rankedInitial.discussions.length > 0 ||
    rankedInitial.trendingCoins.length > 0 ||
    binanceTickers.length > 0;

  return {
    ok: hasAnyLiveData,
    updatedAt: new Date(nowMs).toLocaleString('zh-TW', {
      timeZone: 'Asia/Taipei',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    updatedAtMs: nowMs,
    sources: Array.from(new Set(activeSources)),
    hotNarratives: rankedInitial.hotNarratives,
    trendingCoins: rankedInitial.trendingCoins,
    hotKeywords: rankedInitial.hotKeywords,
    discussions: rankedInitial.discussions,
  };
}

export default async function handler(req, res) {
  const isForce = String(req?.query?.force || '') === '1';
  try {
    const payload = await collectCryptoBuzz({ translate: true });
    res.setHeader(
      'Cache-Control',
      isForce || !payload.ok ? 'no-store' : 'public, s-maxage=120, stale-while-revalidate=240'
    );
    return res.status(200).json(payload);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      updatedAt: formatTaipeiTime(Date.now()),
      updatedAtMs: Date.now(),
      sources: [],
      hotNarratives: [],
      trendingCoins: [],
      hotKeywords: [],
      discussions: [],
      error: err?.message || 'Failed to load crypto buzz',
    });
  }
}
