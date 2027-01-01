import { decodeEntities, sanitizeHttpUrl } from './live-news.js';
import {
  analyzeBuzzDiscussion,
  BUZZ_BINANCE_LEADERS,
  protectCashtagsForTranslation,
  rankCryptoBuzz,
  restoreCashtagsAfterTranslation,
} from '../src/utils/cryptoBuzzEngine.js';
import { buildWhaleFlowSummary } from '../src/utils/whaleFlowEngine.js';

function toNonNegInt(val) {
  if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) return 0;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function isSafePttUrl(raw) {
  const safe = sanitizeHttpUrl(raw);
  if (!safe) return false;
  try {
    const u = new URL(safe);
    return u.protocol === 'https:' && u.hostname === 'www.ptt.cc' && u.pathname.startsWith('/bbs/DigiCurrency/');
  } catch {
    return false;
  }
}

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

function cleanExcerptText(raw, maxLen = 460) {
  const spaced = String(raw || '')
    .replace(/<br\s*\/?>/gi, ' | ')
    .replace(/<\/p>/gi, ' ');
  return decodeEntities(spaced)
    .replace(/🔴\s*Source:.*$/i, '')
    .replace(/🔗\s*Source:.*$/i, '')
    .replace(/\(Auto match[^)]*\)/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^🔍\s*链上侦探\s*\|\s*/, '')
    .replace(/〈[^〉]+〉這篇文章最早發佈於.*$/u, '')
    .replace(/The post .*? appeared first on.*$/i, '')
    .replace(/BlockBeats\s*消息，.*$/i, '')
    .replace(/深潮\s*TechFlow\s*消息，.*$/i, '')
    .replace(/传送门\s*👉.*$/u, '')
    .replace(/—\s*link(\s*\|\s*AI\s*comment)?/gi, '')
    .replace(/\|\s*AI\s*comment/gi, '')
    .replace(/\[\.\.\.\]|\[…\]|\[&#8230;\]/g, '')
    .replace(/(\s*\|\s*)+/g, ' | ')
    .replace(/^[\s|]+|[\s|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseRssFeed(xml, sourceName, sourceType, maxCount = 6) {
  const items = [];
  const blocks = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < blocks.length && items.length < maxCount; i += 1) {
    const b = blocks[i];
    const title = extractTag(b, 'title');
    const url = sanitizeHttpUrl(extractTag(b, 'link'));
    const pubDate = extractTag(b, 'pubDate');
    const rawDesc = extractTag(b, 'description') || extractTag(b, 'content:encoded');
    const excerpt = cleanExcerptText(rawDesc, 420);
    if (!title) continue;
    const parsedTs = pubDate ? Date.parse(pubDate) : NaN;
    const publishedTs =
      Number.isFinite(parsedTs) && parsedTs > 0 && parsedTs < 8.64e15 ? parsedTs : Date.now();
    items.push({
      id: `rss-${sourceName}-${i}-${publishedTs}`,
      source: sourceName,
      sourceType,
      title,
      originalTitle: title,
      excerpt,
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

let translateRateLimitedUntilMs = 0;

export async function translateTextZhTw(fetchImpl, text) {
  const raw = String(text || '').trim();
  if (!raw || hasChinese(raw)) return raw;
  if (Date.now() < translateRateLimitedUntilMs) return raw;
  const { maskedText, tokens } = protectCashtagsForTranslation(raw);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(maskedText)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(2400) });
    if (res.status === 429) {
      translateRateLimitedUntilMs = Date.now() + 60_000;
      return raw;
    }
    if (!res.ok) return raw;
    const json = await res.json();
    const translated = Array.isArray(json?.[0])
      ? json[0].map((seg) => seg?.[0] || '').join('').trim()
      : '';
    return translated ? restoreCashtagsAfterTranslation(translated, tokens, raw) : raw;
  } catch {
    return raw;
  }
}

export async function translateTitleAndExcerptZhTw(fetchImpl, title, excerpt = '') {
  const rawTitle = String(title || '').trim();
  const rawExcerpt = String(excerpt || '').trim().slice(0, 260);
  const needTitle = Boolean(rawTitle) && !hasChinese(rawTitle);
  const needExcerpt = Boolean(rawExcerpt) && rawExcerpt !== rawTitle && !hasChinese(rawExcerpt);

  const [translatedTitle, translatedExcerpt] = await Promise.all([
    needTitle ? translateTextZhTw(fetchImpl, rawTitle) : Promise.resolve(rawTitle),
    needExcerpt ? translateTextZhTw(fetchImpl, rawExcerpt) : Promise.resolve(rawExcerpt),
  ]);

  return {
    title: translatedTitle || rawTitle,
    excerpt: rawExcerpt === rawTitle ? (translatedTitle || rawTitle) : (translatedExcerpt || rawExcerpt),
  };
}

function stripHtmlTags(raw) {
  return decodeEntities(String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function parsePttPushCount(badge) {
  const clean = String(badge || '').trim();
  if (!clean) return 0;
  if (clean === '爆') return 100;
  if (/^X(\d+|X)$/i.test(clean)) return 0;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/**
 * Parse PTT DigiCurrency board index HTML into authentic community posts.
 * Drops pinned announcements after `<div class="r-list-sep">` and deleted posts.
 */
export function parsePttDigiCurrencyHtml(html, nowMs = Date.now()) {
  const rawHtml = String(html || '');
  const prevMatch = rawHtml.match(/<a[^>]+href="(\/bbs\/DigiCurrency\/index\d+\.html)"[^>]*>[^<]*上頁/i);
  const prevPageHref = prevMatch ? prevMatch[1] : '';

  const sepIdx = rawHtml.indexOf('<div class="r-list-sep">');
  const mainHtml = sepIdx >= 0 ? rawHtml.slice(0, sepIdx) : rawHtml;
  const blocks = mainHtml.split('<div class="r-ent">').slice(1);
  const posts = [];

  for (const block of blocks) {
    const titleMatch = block.match(/<div class="title">[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;
    const hrefRaw = titleMatch[1].trim();
    const title = stripHtmlTags(titleMatch[2]).slice(0, 180);
    if (!title || title.includes('[公告]') || /本文已被刪除/.test(title)) continue;

    const nrecMatch = block.match(/<div class="nrec">([\s\S]*?)<\/div>/i);
    const pushBadge = nrecMatch ? stripHtmlTags(nrecMatch[1]) : '';
    const authorMatch = block.match(/<div class="author">([\s\S]*?)<\/div>/i);
    const author = authorMatch ? stripHtmlTags(authorMatch[1]) : '';
    if (author === '-') continue;

    const candidateUrl = hrefRaw.startsWith('http')
      ? hrefRaw
      : `https://www.ptt.cc${hrefRaw.startsWith('/') ? '' : '/'}${hrefRaw}`;
    const fullUrl = isSafePttUrl(candidateUrl) ? sanitizeHttpUrl(candidateUrl) : '';
    const tsMatch = hrefRaw.match(/M\.(\d+)\.A\./i);
    const publishedTs = tsMatch ? Number(tsMatch[1]) * 1000 : nowMs;
    const postIdMatch = hrefRaw.match(/\/(M\.[^/.]+\.A\.[A-Za-z0-9]+)\.html/i);

    posts.push({
      id: `ptt-${postIdMatch ? postIdMatch[1] : `${publishedTs}-${posts.length}`}`,
      source: 'PTT 數位貨幣板',
      sourceType: 'community',
      title,
      originalTitle: title,
      url: fullUrl,
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      author,
      pushBadge,
      upvotes: parsePttPushCount(pushBadge),
      comments: 0,
    });
  }

  return { posts: posts.reverse(), prevPageHref };
}

/**
 * Parse single PTT DigiCurrency article HTML to extract main OP text & top push replies.
 */
export function parsePttArticleHtml(html) {
  const rawHtml = String(html || '');
  const mainMatch =
    rawHtml.match(/id="main-content"[^>]*>([\s\S]*?)<span class="f2">※ 發信站/i) ||
    rawHtml.match(/id="main-content"[^>]*>([\s\S]*?)<div class="push">/i);
  let excerpt = '';
  if (mainMatch) {
    const withoutMeta = mainMatch[1]
      .replace(/<div class="article-metaline(?:-right)?">[\s\S]*?<\/div>/gi, ' ')
      .replace(/※ 引述[^\n<]*/g, ' ')
      .replace(/--\s*$/g, ' ');
    excerpt = cleanExcerptText(withoutMeta, 420);
  }

  const topReplies = [];
  const pushMatches = rawHtml.matchAll(/<span class="f3 push-content">:\s*([\s\S]*?)<\/span>/gi);
  for (const m of pushMatches) {
    const reply = cleanExcerptText(m[1], 110);
    if (reply.length >= 4 && !topReplies.includes(reply)) {
      topReplies.push(reply);
      if (topReplies.length >= 3) break;
    }
  }
  return { excerpt, topReplies };
}

function parseV2exTopics(items, { maxCount = 6, nowMs = Date.now() } = {}) {
  const list = Array.isArray(items) ? items : [];
  const posts = [];
  for (const item of list) {
    if (!item || !item.id) continue;
    const title = stripHtmlTags(item.title || '').slice(0, 180);
    if (!title || /(招募|招聘|職缺|求職|徵才|內推)/.test(title)) continue;
    const rawTs = Number(item.last_touched || item.created || 0);
    const publishedTs = rawTs > 0 ? rawTs * 1000 : nowMs;
    const url = sanitizeHttpUrl(item.url || `https://www.v2ex.com/t/${item.id}`);
    const comments = toNonNegInt(item.replies);
    const author = String(item.member?.username || '').trim();
    const excerpt = cleanExcerptText(item.content || '', 420);
    posts.push({
      id: `v2ex-${item.id}`,
      source: 'V2EX 幣圈',
      sourceType: 'community',
      title,
      originalTitle: title,
      excerpt,
      url,
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      author,
      pushBadge: '',
      upvotes: 0,
      comments,
    });
    if (posts.length >= maxCount) break;
  }
  return posts;
}

function parseDiscourseTopics(json, { baseUrl, sourceName, idPrefix, maxCount = 6, nowMs = Date.now() } = {}) {
  const topics = Array.isArray(json?.topic_list?.topics) ? json.topic_list.topics : [];
  const usersById = new Map(
    (Array.isArray(json?.users) ? json.users : []).map((u) => [u.id, u.username])
  );
  const posts = [];
  for (const topic of topics) {
    if (!topic || !topic.id || topic.pinned || topic.pinned_globally) continue;
    const title = stripHtmlTags(topic.title || '').slice(0, 180);
    if (!title) continue;
    const slug = String(topic.slug || '').trim();
    const url = sanitizeHttpUrl(slug ? `${baseUrl}/t/${slug}/${topic.id}` : `${baseUrl}/t/${topic.id}`);
    const rawTs = Date.parse(topic.bumped_at || topic.last_posted_at || topic.created_at || '');
    const publishedTs = Number.isFinite(rawTs) ? rawTs : nowMs;
    const opPoster = Array.isArray(topic.posters) ? topic.posters[0] : null;
    const author = opPoster?.user_id ? String(usersById.get(opPoster.user_id) || '') : '';
    const upvotes = toNonNegInt(topic.like_count);
    const comments = Math.max(0, toNonNegInt(topic.posts_count) - 1);
    const excerpt = cleanExcerptText(topic.excerpt || '', 420);
    posts.push({
      id: `${idPrefix}-${topic.id}`,
      source: sourceName,
      sourceType: 'community',
      title,
      originalTitle: title,
      excerpt,
      url,
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      author,
      pushBadge: '',
      upvotes,
      comments,
    });
    if (posts.length >= maxCount) break;
  }
  return posts;
}

const TELEGRAM_CROWD_CHANNELS = [
  { handle: 'WatcherGuru', name: 'TG · WatcherGuru', reachLabel: '642K', maxCount: 4 },
  { handle: 'wublockchainenglish', name: 'TG · 吳說區塊鏈', reachLabel: '201K', maxCount: 4 },
  { handle: 'unfolded', name: 'TG · Unfolded', reachLabel: '115K', maxCount: 4 },
  { handle: 'BWEnews', name: 'TG · 方程式新聞', reachLabel: '73.5K', maxCount: 5 },
  { handle: 'theblockbeats', name: 'TG · 律動社群', reachLabel: '38.6K', maxCount: 5 },
  { handle: 'lookonchainchannel', name: 'TG · Lookonchain', reachLabel: '19.6K', maxCount: 5 },
  { handle: 'ai_9684xtpa', name: 'TG · Ai姨鏈上', reachLabel: '8.3K', maxCount: 5 },
  { handle: 'EmberCN', name: 'TG · 餘燼 EmberCN', reachLabel: '35K', maxCount: 5 },
  { handle: 'whale_alert_io', name: 'TG · Whale Alert', reachLabel: '300K+', maxCount: 5 },
];

function parseCompactCount(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 0;
  const m = s.match(/^([0-9]+(?:\.[0-9]+)?)\s*([KM]?)$/);
  if (!m) return 0;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return 0;
  if (m[2] === 'M') return Math.round(base * 1_000_000);
  if (m[2] === 'K') return Math.round(base * 1_000);
  return Math.round(base);
}

/**
 * Parse public `https://t.me/s/<handle>` HTML into real-time Crypto Twitter / Whale / Asian trader crowd posts.
 */
export function parseTelegramChannelHtml(
  html,
  { handle = '', sourceName = '', reachLabel = '', maxCount = 5, nowMs = Date.now() } = {}
) {
  const blocks = String(html || '').split('tgme_widget_message_wrap').slice(1).reverse();
  const posts = [];

  for (const block of blocks) {
    const postMatch = block.match(/data-post="([^"]+)"/i);
    const dataPost = postMatch ? postMatch[1].trim() : '';
    const textMatch = block.match(/tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!textMatch) continue;

    const excerpt = cleanExcerptText(textMatch[1], 480);
    if (excerpt.length < 12) continue;
    if (/(Channel created|邀請碼|返佣|返傭|註冊連結|廣告合作)/i.test(excerpt)) continue;

    const firstClause = excerpt.split(/\s*\|\s*|(?<=[。！？!?])\s+/)[0]?.trim() || '';
    const title =
      firstClause.length >= 16 && firstClause.length <= 125
        ? firstClause
        : excerpt.slice(0, 120);

    const viewsMatch = block.match(/<span class="tgme_widget_message_views">([^<]+)<\/span>/i);
    const viewsBadge = viewsMatch ? viewsMatch[1].trim() : '';
    const views = parseCompactCount(viewsBadge);
    const timeMatch = block.match(/<time[^>]+datetime="([^"]+)"/i);
    const rawTs = timeMatch ? Date.parse(timeMatch[1]) : NaN;
    const publishedTs = Number.isFinite(rawTs) ? rawTs : nowMs;
    const url = sanitizeHttpUrl(dataPost ? `https://t.me/${dataPost}` : handle ? `https://t.me/s/${handle}` : '');

    posts.push({
      id: `tg-${dataPost ? dataPost.replace('/', '-') : `${handle}-${posts.length}`}`,
      source: sourceName || `TG · ${handle}`,
      sourceType: 'community',
      title,
      originalTitle: title,
      excerpt,
      url,
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      author: handle,
      pushBadge: '',
      views,
      viewsBadge,
      reachLabel,
      upvotes: 0,
      comments: 0,
    });
    if (posts.length >= maxCount) break;
  }

  return posts;
}

export async function collectCryptoBuzz({ fetchImpl = fetch, translate = true, nowMs = Date.now() } = {}) {
  const startedAtMs = Date.now();
  const BUDGET_MS = 7500;
  const baseHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html, application/json, application/rss+xml, application/xml, text/xml;q=0.9',
    'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
  };
  const makeReqOpts = (timeoutMs = 5500) => ({
    headers: baseHeaders,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const cgTrendingUrl = 'https://api.coingecko.com/api/v3/search/trending';
  const cgCategoriesUrl = 'https://api.coingecko.com/api/v3/coins/categories?order=market_cap_desc';
  const binanceTickerUrl = `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(
    JSON.stringify(BUZZ_BINANCE_LEADERS)
  )}`;
  const binanceSquareUrl =
    'https://www.binance.com/bapi/composite/v4/friendly/pgc/feed/news/list?pageIndex=1&pageSize=12&strategy=6&tagId=0&featured=false';
  const pttUrl = 'https://www.ptt.cc/bbs/DigiCurrency/index.html';
  const v2exCryptoUrl = 'https://www.v2ex.com/api/topics/show.json?node_name=crypto';
  const v2exBtcUrl = 'https://www.v2ex.com/api/topics/show.json?node_name=bitcoin';
  const ethResearchUrl = 'https://ethresear.ch/top.json?period=weekly';
  const ethMagiciansUrl = 'https://ethereum-magicians.org/top.json?period=weekly';
  const aaveGovUrl = 'https://governance.aave.com/top.json?period=weekly';
  const hnCryptoUrl =
    'https://hn.algolia.com/api/v1/search_by_date?query=bitcoin+OR+ethereum+OR+crypto+OR+defi+OR+solana&tags=story&hitsPerPage=6';
  const llamaStableUrl = 'https://stablecoins.llama.fi/stablecoins?includePrices=false';

  const [
    cgTrendRes,
    cgCatRes,
    binanceRes,
    squareRes,
    pttRes,
    v2exCryptoRes,
    v2exBtcRes,
    ethResearchRes,
    ethMagiciansRes,
    aaveGovRes,
    hnRes,
    llamaStableRes,
    ...tailResults
  ] = await Promise.allSettled([
    fetchImpl(cgTrendingUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG trending ${r.status}`)))),
    fetchImpl(cgCategoriesUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CG categories ${r.status}`)))),
    fetchImpl(binanceTickerUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Binance ${r.status}`)))),
    fetchImpl(binanceSquareUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Square ${r.status}`)))),
    fetchImpl(pttUrl, makeReqOpts()).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`PTT ${r.status}`)))),
    fetchImpl(v2exCryptoUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`V2EX crypto ${r.status}`)))),
    fetchImpl(v2exBtcUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`V2EX bitcoin ${r.status}`)))),
    fetchImpl(ethResearchUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`EthResearch ${r.status}`)))),
    fetchImpl(ethMagiciansUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`EthMagicians ${r.status}`)))),
    fetchImpl(aaveGovUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`AaveGov ${r.status}`)))),
    fetchImpl(hnCryptoUrl, makeReqOpts()).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HN ${r.status}`)))),
    fetchImpl(llamaStableUrl, makeReqOpts(2800)).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(`DeFiLlama stable ${r.status}`))
    ),
    ...TELEGRAM_CROWD_CHANNELS.map((ch) =>
      fetchImpl(`https://t.me/s/${ch.handle}`, makeReqOpts()).then((r) =>
        r.ok ? r.text() : Promise.reject(new Error(`${ch.name} ${r.status}`))
      )
    ),
    ...RSS_FEEDS.map((f) =>
      fetchImpl(f.url, makeReqOpts()).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${f.name} ${r.status}`))))
    ),
  ]);

  const tgResults = tailResults.slice(0, TELEGRAM_CROWD_CHANNELS.length);
  const rssResults = tailResults.slice(TELEGRAM_CROWD_CHANNELS.length);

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

  // Authentic Mega-Crowd Bridges: Public Telegram CT / Whale / Asian Trader Channels (1.1M+ subs)
  tgResults.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const ch = TELEGRAM_CROWD_CHANNELS[idx];
    const items = parseTelegramChannelHtml(res.value, {
      handle: ch.handle,
      sourceName: ch.name,
      reachLabel: ch.reachLabel,
      maxCount: ch.maxCount,
      nowMs,
    });
    if (items.length > 0) {
      discussions.push(...items);
      activeSources.push(ch.name);
    }
  });

  // Authentic Human Community 1: PTT DigiCurrency Board
  if (pttRes.status === 'fulfilled') {
    const parsedPtt = parsePttDigiCurrencyHtml(pttRes.value, nowMs);
    const combinedPtt = [...parsedPtt.posts];
    if (combinedPtt.length < 10 && parsedPtt.prevPageHref) {
      try {
        const prevRes = await fetchImpl(`https://www.ptt.cc${parsedPtt.prevPageHref}`, makeReqOpts(3000));
        if (prevRes.ok) {
          const prevHtml = await prevRes.text();
          const prevParsed = parsePttDigiCurrencyHtml(prevHtml, nowMs);
          const seenIds = new Set(combinedPtt.map((p) => p.id));
          for (const post of prevParsed.posts) {
            if (!seenIds.has(post.id)) {
              combinedPtt.push(post);
              seenIds.add(post.id);
            }
          }
        }
      } catch {
        // Non-blocking fallback when previous index page times out
      }
    }
    const pttSlice = combinedPtt.slice(0, 10);
    if (pttSlice.length > 0) {
      discussions.push(...pttSlice);
      activeSources.push('PTT 數位貨幣板');
    }
  }

  // Authentic Human Community 2: V2EX Crypto & Bitcoin Nodes
  const v2exPosts = [
    ...(v2exCryptoRes.status === 'fulfilled' ? parseV2exTopics(v2exCryptoRes.value, { maxCount: 4, nowMs }) : []),
    ...(v2exBtcRes.status === 'fulfilled' ? parseV2exTopics(v2exBtcRes.value, { maxCount: 4, nowMs }) : []),
  ];
  if (v2exPosts.length > 0) {
    discussions.push(...v2exPosts);
    activeSources.push('V2EX 幣圈');
  }

  // Authentic Human Community 3: EthResearch / Ethereum Magicians / Aave Governance
  let discourseAdded = 0;
  if (ethResearchRes.status === 'fulfilled') {
    const items = parseDiscourseTopics(ethResearchRes.value, {
      baseUrl: 'https://ethresear.ch',
      sourceName: 'EthResearch',
      idPrefix: 'ethres',
      maxCount: 2,
      nowMs,
    });
    if (items.length > 0) {
      discussions.push(...items);
      discourseAdded += items.length;
      activeSources.push('EthResearch');
    }
  }
  if (ethMagiciansRes.status === 'fulfilled') {
    const items = parseDiscourseTopics(ethMagiciansRes.value, {
      baseUrl: 'https://ethereum-magicians.org',
      sourceName: 'Ethereum Magicians',
      idPrefix: 'ethmag',
      maxCount: 2,
      nowMs,
    });
    if (items.length > 0) {
      discussions.push(...items);
      discourseAdded += items.length;
      activeSources.push('Ethereum Magicians');
    }
  }
  if (aaveGovRes.status === 'fulfilled') {
    const items = parseDiscourseTopics(aaveGovRes.value, {
      baseUrl: 'https://governance.aave.com',
      sourceName: 'Aave 治理',
      idPrefix: 'aavegov',
      maxCount: 2,
      nowMs,
    });
    if (items.length > 0) {
      discussions.push(...items);
      discourseAdded += items.length;
      activeSources.push('Aave 治理');
    }
  }
  void discourseAdded;

  // Official Exchange Digest (reclassified to global_media): Binance Fast News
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
      const excerpt = cleanExcerptText(post.aiSummary || post.subTitle || '', 420);
      discussions.push({
        id: `square-${post.id || added}`,
        source: 'Binance 快訊',
        sourceType: 'global_media',
        title: rawTitle,
        originalTitle: rawTitle,
        excerpt,
        url: postUrl,
        publishedTs,
        publishedAt: formatTaipeiTime(publishedTs),
        upvotes: toNonNegInt(post.likeCount || post.totalReactionCount || post.reactionCount),
        comments: toNonNegInt(post.commentCount || post.replyCount),
      });
      added += 1;
      if (added >= 8) break;
    }
    if (added > 0) activeSources.push('Binance 快訊');
  }

  // Authentic Human Community 4: Hacker News Web3 / Crypto Stories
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
        upvotes: toNonNegInt(hit.points),
        comments: toNonNegInt(hit.num_comments),
      });
      added += 1;
      if (added >= 3) break;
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

  // First pass rank to pick top discussions for PTT body enrichment & zh-TW translation
  const rankedInitial = rankCryptoBuzz({
    discussions,
    cgTrendingCoins,
    cgCategories,
    cgTrendingCategories,
    binanceTickers,
    nowMs,
  });

  // Enrich top 4 PTT DigiCurrency posts with real OP body & top push comments
  const pttTargets = rankedInitial.discussions
    .filter((d) => d.source === 'PTT 數位貨幣板' && isSafePttUrl(d.url) && !d.excerpt)
    .slice(0, 4);
  if (pttTargets.length > 0 && Date.now() - startedAtMs < BUDGET_MS - 1800) {
    const pttBodies = await Promise.allSettled(
      pttTargets.map((item) =>
        fetchImpl(item.url, makeReqOpts(2200)).then((r) =>
          r.ok ? r.text() : ''
        )
      )
    );
    pttBodies.forEach((res, idx) => {
      if (res.status !== 'fulfilled' || !res.value) return;
      const item = pttTargets[idx];
      const parsedBody = parsePttArticleHtml(res.value);
      if (parsedBody.excerpt || parsedBody.topReplies.length > 0) {
        item.excerpt = parsedBody.excerpt;
        item.topReplies = parsedBody.topReplies;
        item.analysis = analyzeBuzzDiscussion(item);
      }
    });
  }

  if (translate && rankedInitial.discussions.length > 0 && Date.now() - startedAtMs < BUDGET_MS - 1800) {
    const targets = rankedInitial.discussions
      .filter((d) => !hasChinese(d.title) || (d.excerpt && !hasChinese(d.excerpt)))
      .slice(0, 10);
    if (targets.length > 0) {
      const translatedList = await Promise.all(
        targets.map((item) =>
          translateTitleAndExcerptZhTw(fetchImpl, item.originalTitle || item.title, item.excerpt)
        )
      );
      targets.forEach((item, idx) => {
        const tr = translatedList[idx];
        if (!tr) return;
        if (tr.title) item.title = tr.title;
        if (tr.excerpt) item.excerpt = tr.excerpt;
        item.analysis = analyzeBuzzDiscussion(item);
      });
    }
  }

  const llamaStablecoins =
    llamaStableRes.status === 'fulfilled' && Array.isArray(llamaStableRes.value?.peggedAssets)
      ? llamaStableRes.value.peggedAssets
      : null;
  if (llamaStablecoins && llamaStablecoins.length > 0) {
    activeSources.push('DeFiLlama 穩定幣');
  }

  const whaleFlow = buildWhaleFlowSummary({
    discussions: rankedInitial.discussions,
    stablecoins: llamaStablecoins,
    nowMs,
  });

  const hasAnyLiveData =
    rankedInitial.discussions.length > 0 ||
    rankedInitial.trendingCoins.length > 0 ||
    rankedInitial.breakoutCategories.length > 0 ||
    binanceTickers.length > 0 ||
    whaleFlow.events.length > 0 ||
    Boolean(whaleFlow.stablecoinFlow?.totalCirculatingUsd);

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
    fiveYearTracks: rankedInitial.fiveYearTracks,
    breakoutCategories: rankedInitial.breakoutCategories,
    trendingCoins: rankedInitial.trendingCoins,
    hotKeywords: rankedInitial.hotKeywords,
    discussions: rankedInitial.discussions,
    whaleFlow,
  };
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');

  const method = req?.method ? String(req.method).toUpperCase() : 'GET';
  if (method === 'OPTIONS') {
    res.setHeader('Cache-Control', 'no-store');
    return typeof res.end === 'function' ? res.status(204).end() : res.status(204).json({});
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const isForce = String(req?.query?.force || '') === '1';
  try {
    const payload = await collectCryptoBuzz({ translate: true });
    res.setHeader(
      'Cache-Control',
      isForce || !payload.ok
        ? 'no-store'
        : 'public, max-age=0, s-maxage=120, stale-while-revalidate=240'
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
      fiveYearTracks: [],
      breakoutCategories: [],
      trendingCoins: [],
      hotKeywords: [],
      discussions: [],
      whaleFlow: buildWhaleFlowSummary({ discussions: [], stablecoins: null, nowMs: Date.now() }),
      error: err?.message || 'Failed to load crypto buzz',
    });
  }
}
