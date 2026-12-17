import { decodeEntities, sanitizeHttpUrl } from './live-news.js';
import { BUZZ_BINANCE_LEADERS, rankCryptoBuzz } from '../src/utils/cryptoBuzzEngine.js';

const RSS_FEEDS = [
  { name: 'PANews', sourceType: 'zh_media', url: 'https://www.panewslab.com/rss.xml', maxCount: 6 },
  { name: '動區動趨', sourceType: 'zh_media', url: 'https://www.blocktempo.com/feed/', maxCount: 6 },
  { name: '鏈新聞', sourceType: 'zh_media', url: 'https://abmedia.io/feed', maxCount: 6 },
  { name: 'Decrypt', sourceType: 'global_media', url: 'https://decrypt.co/feed', maxCount: 6 },
  { name: 'Cointelegraph', sourceType: 'global_media', url: 'https://cointelegraph.com/rss', maxCount: 6 },
  { name: 'CoinDesk', sourceType: 'global_media', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', maxCount: 6 },
  {
    name: 'Google 財經加密',
    sourceType: 'zh_media',
    url: 'https://news.google.com/rss/search?q=%E5%8A%A0%E5%AF%86%E8%B2%A8%E5%B9%A3+OR+RWA+OR+AI%E5%B9%A3+OR+DeFi+OR+%E8%BF%B7%E5%9B%A0%E5%B9%A3&hl=zh-TW&gl=TW&ceid=TW:zh-Hant',
    maxCount: 5,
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
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(2200) });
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
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9',
      'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(5500),
  };

  const cgTrendingUrl = 'https://api.coingecko.com/api/v3/search/trending';
  const cgCategoriesUrl = 'https://api.coingecko.com/api/v3/coins/categories?order=market_cap_desc';
  const binanceTickerUrl = `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(
    JSON.stringify(BUZZ_BINANCE_LEADERS)
  )}`;
  const binanceSquareUrl =
    'https://www.binance.com/bapi/composite/v4/friendly/pgc/feed/news/list?pageIndex=1&pageSize=12&strategy=6&tagId=0&featured=false';
  const hnCryptoUrl =
    'https://hn.algolia.com/api/v1/search_by_date?query=bitcoin+OR+ethereum+OR+crypto+OR+defi+OR+solana&tags=story&hitsPerPage=8';

  const [cgTrendRes, cgCatRes, binanceRes, squareRes, hnRes, ...rssResults] = await Promise.allSettled([
    fetchImpl(cgTrendingUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG trending ${r.status}`)))),
    fetchImpl(cgCategoriesUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG categories ${r.status}`)))),
    fetchImpl(binanceTickerUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Binance ${r.status}`)))),
    fetchImpl(binanceSquareUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Square ${r.status}`)))),
    fetchImpl(hnCryptoUrl, reqOpts).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HN ${r.status}`)))),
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
  if (cgTrendingCoins.length > 0 || cgTrendingCategories.length > 0) {
    activeSources.push('CoinGecko 熱搜');
  }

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

  // Community Source 1: Binance Square Live Feed
  if (squareRes.status === 'fulfilled') {
    const vos = Array.isArray(squareRes.value?.data?.vos) ? squareRes.value.data.vos : [];
    let added = 0;
    for (const post of vos) {
      if (!post) continue;
      const rawTitle = decodeEntities(post.title || post.subTitle || '').slice(0, 160);
      if (!rawTitle) continue;
      const rawTs = Number(post.date || post.createTime || 0);
      const publishedTs =
        rawTs > 1e12 ? rawTs : rawTs > 1e8 ? rawTs * 1000 : nowMs;
      const postUrl = sanitizeHttpUrl(post.webLink || post.shareLink || '');
      discussions.push({
        id: `square-${post.id || added}`,
        source: 'Binance 廣場',
        sourceType: 'community',
        title: rawTitle,
        originalTitle: rawTitle,
        url: postUrl,
        publishedTs,
        publishedAt: formatTaipeiTime(publishedTs),
        upvotes: Number(post.likeCount || post.totalReactionCount || post.reactionCount || 0),
        comments: Number(post.commentCount || post.replyCount || 0),
      });
      added += 1;
      if (added >= 10) break;
    }
    if (added > 0) activeSources.push('Binance 廣場');
  }

  // Community Source 2: Hacker News Web3 / Crypto Stories
  if (hnRes.status === 'fulfilled') {
    const hits = Array.isArray(hnRes.value?.hits) ? hnRes.value.hits : [];
    let added = 0;
    for (const hit of hits) {
      const rawTitle = decodeEntities(hit?.title || '');
      if (!rawTitle) continue;
      const rawTs = Number(hit.created_at_i || 0);
      const publishedTs = rawTs > 0 ? rawTs * 1000 : nowMs;
      const url = sanitizeHttpUrl(
        hit.url || (hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : '')
      );
      discussions.push({
        id: `hn-${hit.objectID || added}`,
        source: 'Hacker News Web3',
        sourceType: 'community',
        title: rawTitle,
        originalTitle: rawTitle,
        url,
        publishedTs,
        publishedAt: formatTaipeiTime(publishedTs),
        upvotes: Number(hit.points || 0),
        comments: Number(hit.num_comments || 0),
      });
      added += 1;
      if (added >= 6) break;
    }
    if (added > 0) activeSources.push('HN 社群');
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
      .slice(0, 8);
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
    rankedInitial.breakoutCategories.length > 0 ||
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
    breakoutCategories: rankedInitial.breakoutCategories,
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
      breakoutCategories: [],
      trendingCoins: [],
      hotKeywords: [],
      discussions: [],
      error: err?.message || 'Failed to load crypto buzz',
    });
  }
}
