/**
 * Binance Alpha Official Airdrop & Launch Announcement Core Engine
 * Pure ESM, zero browser dependencies. Shared across Vercel Serverless API,
 * Vite frontend monitor, CLI 24/7 watcher, GitHub Actions, and Node tests.
 */

export const BINANCE_CMS_CATALOGS = [48, 128, 93, 49];
export const ALPHA_ANNOUNCEMENT_URL_BASE =
  'https://www.binance.com/en/support/announcement/detail/';

const ALPHA_CONTEXT_RE =
  /binance\s*alpha|幣安\s*alpha|alpha\s*points|alpha\s*積分|alpha\s*box|alpha\s*空投|alpha\s*airdrop|alpha\s*tge|alpha\s*booster/i;

const CONFIRMED_AIRDROP_RE =
  /airdrop|空投|alpha\s*points|alpha\s*積分|alpha\s*box|領取|claim|exclusive\s*tge|獨家\s*tge|pre-tge|booster|先到先得|first-come|積分門檻/i;

const ALPHA_LISTING_RE =
  /(?:binance\s*alpha|幣安\s*alpha)[\s\S]*(?:will\s+list|lists|will\s+feature|features|launch|adds|introduce|上線|將上線|首發|推出|交易競賽|trading\s+competition)/i;

const NOISE_EXCLUSION_RE =
  /delist|下架|tick\s*size|最小變動價位|調整.*槓桿|leverage\s*&?\s*margin|funding\s*rate|wallet\s*maintenance|錢包維護|scheduled\s*system\s*upgrade/i;

const NON_TICKER_PARENS = new Set([
  'UTC',
  'USD',
  'USDT',
  'USDC',
  'TGE',
  'API',
  'APR',
  'APY',
  'CST',
  'FAQ',
  'NEW',
  'LIVE',
]);

export function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rdquo;/g, '”')
    .replace(/&ldquo;/g, '“')
    .replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function extractXmlTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

export function parseRssXml(xml, sourceName, maxCount = 15) {
  const items = [];
  const itemMatches = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < itemMatches.length && items.length < maxCount; i += 1) {
    const block = itemMatches[i];
    const title = extractXmlTag(block, 'title');
    const link = sanitizeHttpUrl(extractXmlTag(block, 'link'));
    const pubDate = extractXmlTag(block, 'pubDate');
    const description = extractXmlTag(block, 'description');
    if (!title) continue;
    const parsedTs = pubDate ? Date.parse(pubDate) : Date.now();
    const publishedTs = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();
    items.push({
      source: sourceName,
      sourceTier: /binance/i.test(sourceName) ? 'official' : 'news',
      title,
      summary: description.slice(0, 280),
      url: link,
      publishedTs,
      code: '',
    });
  }
  return items;
}

function extractTokenHint(text) {
  const matches = String(text || '').matchAll(/\(([A-Z0-9]{2,12})\)/g);
  for (const m of matches) {
    const cand = m[1];
    if (cand && !NON_TICKER_PARENS.has(cand)) {
      return cand;
    }
  }
  return '';
}

function hashSlug(input) {
  let h = 2166136261;
  const s = String(input || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function formatTaipeiTime(tsMs) {
  const safeTs = Number.isFinite(Number(tsMs)) && Number(tsMs) > 0 ? Number(tsMs) : Date.now();
  return new Date(safeTs).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Classifies whether a raw announcement is relevant to Binance Alpha airdrops/TGEs/listings.
 */
export function classifyAlphaAirdropAnnouncement(rawItem) {
  const title = decodeXmlEntities(rawItem?.title || '');
  const summary = decodeXmlEntities(rawItem?.summary || rawItem?.body || '');
  const text = `${title} ${summary}`.trim();
  if (!text) return null;

  const hasAlphaContext = ALPHA_CONTEXT_RE.test(text);
  const hasAirdropSignal = CONFIRMED_AIRDROP_RE.test(text);
  const hasListingSignal = ALPHA_LISTING_RE.test(text);

  if (!hasAlphaContext) return null;

  // Reject clear operational/delisting noise unless direct Alpha airdrop/claim/TGE wording is present
  if (NOISE_EXCLUSION_RE.test(title) && !hasAirdropSignal) {
    return null;
  }

  if (!hasAirdropSignal && !hasListingSignal) {
    return null;
  }

  let category = 'alpha_listing';
  let categoryLabel = '🆕 Alpha 上線預告';
  let isAirdropConfirmed = false;
  let priority = 'medium';

  if (hasAirdropSignal) {
    isAirdropConfirmed = true;
    priority = 'high';
    if (/alpha\s*box/i.test(text)) {
      category = 'alpha_box';
      categoryLabel = '🎁 Alpha Box 空投';
    } else if (/exclusive\s*tge|獨家\s*tge|pre-tge|booster/i.test(text)) {
      category = 'tge';
      categoryLabel = '🚀 Alpha 獨家 TGE';
    } else {
      category = 'airdrop';
      categoryLabel = '🪂 Alpha 空投公告';
    }
  }

  return {
    matched: true,
    category,
    categoryLabel,
    priority,
    isAirdropConfirmed,
    tokenHint: extractTokenHint(title) || extractTokenHint(summary),
  };
}

function buildDeterministicId(rawItem) {
  const code = String(rawItem?.code || '').trim();
  if (code) return `binance-cms-${code}`;
  const url = String(rawItem?.url || '').trim().toLowerCase().replace(/[?#].*$/, '');
  if (url) {
    const cleanSlug = url.replace(/[^a-z0-9]+/g, '-').slice(-48);
    return `alpha-rss-${cleanSlug}-${hashSlug(url)}`;
  }
  const titleKey = decodeXmlEntities(rawItem?.title || '').toLowerCase().replace(/\s+/g, ' ');
  return `alpha-rss-${hashSlug(titleKey)}`;
}

function buildDedupFingerprint(item, cls) {
  if (cls.tokenHint) {
    const dayBucket = new Date(item.publishedTs || Date.now()).toISOString().slice(0, 10);
    return `tok:${cls.tokenHint}:${cls.category}:${dayBucket}`;
  }
  const normTitle = decodeXmlEntities(item.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')
    .slice(0, 48);
  return `title:${normTitle}`;
}

export function normalizeAndFilterAnnouncements(rawItems, { includeListings = true } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  const byId = new Map();
  const byFingerprint = new Map();

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const title = decodeXmlEntities(raw.title || '');
    if (!title) continue;
    const cls = classifyAlphaAirdropAnnouncement({ ...raw, title });
    if (!cls) continue;
    if (!includeListings && !cls.isAirdropConfirmed) continue;

    const tsNum = Number(raw.publishedTs || raw.releaseDate || Date.now());
    const publishedTs = Number.isFinite(tsNum) && tsNum > 0 ? tsNum : Date.now();
    const id = buildDeterministicId(raw);
    const sourceTier = raw.sourceTier === 'official' ? 'official' : 'news';
    const item = {
      id,
      title,
      summary: decodeXmlEntities(raw.summary || '').slice(0, 220),
      url:
        sanitizeHttpUrl(raw.url) ||
        (raw.code ? `${ALPHA_ANNOUNCEMENT_URL_BASE}${String(raw.code).trim()}` : ''),
      publishedTs,
      publishedAt: formatTaipeiTime(publishedTs),
      source: String(raw.source || (sourceTier === 'official' ? 'Binance 官方公告' : '加密新聞')),
      sourceTier,
      catalogId: raw.catalogId ? Number(raw.catalogId) : null,
      category: cls.category,
      categoryLabel: cls.categoryLabel,
      priority: cls.priority,
      isAirdropConfirmed: cls.isAirdropConfirmed,
      tokenHint: cls.tokenHint,
    };

    const existingById = byId.get(id);
    if (existingById && existingById.sourceTier === 'official' && item.sourceTier !== 'official') {
      continue;
    }

    const fp = buildDedupFingerprint(item, cls);
    const existingByFp = byFingerprint.get(fp);
    if (existingByFp) {
      // Prefer official Binance CMS over secondary news; otherwise prefer newer item
      if (existingByFp.sourceTier === 'official' && item.sourceTier !== 'official') {
        continue;
      }
      if (
        existingByFp.sourceTier === item.sourceTier &&
        existingByFp.publishedTs >= item.publishedTs
      ) {
        continue;
      }
      byId.delete(existingByFp.id);
    }

    byId.set(id, item);
    byFingerprint.set(fp, item);
  }

  return [...byId.values()].sort((a, b) => {
    const dt = (b.publishedTs || 0) - (a.publishedTs || 0);
    if (dt !== 0) return dt;
    if (a.sourceTier === b.sourceTier) return 0;
    return a.sourceTier === 'official' ? -1 : 1;
  });
}

async function fetchBinanceCmsCatalog(endpointBase, catalogId, fetchImpl, timeoutMs) {
  const url = `${endpointBase}?type=1&catalogId=${catalogId}&pageNo=1&pageSize=20`;
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Origin: 'https://www.binance.com',
      Referer: 'https://www.binance.com/en/support/announcement',
      Accept: 'application/json',
      'Accept-Language': 'zh-TC,zh;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Binance CMS HTTP ${res.status}`);
  const json = await res.json();
  if (json?.code !== '000000') {
    throw new Error(`Binance CMS code ${json?.code || 'unknown'}`);
  }
  const catalogs = json?.data?.catalogs || [];
  const rawList = [];
  for (const cat of catalogs) {
    const articles = Array.isArray(cat?.articles) ? cat.articles : [];
    for (const art of articles) {
      if (!art?.title || !art?.code) continue;
      rawList.push({
        source: `Binance 官方 (${cat.catalogName || `Catalog ${catalogId}`})`,
        sourceTier: 'official',
        catalogId: cat.catalogId || catalogId,
        code: String(art.code),
        title: String(art.title),
        summary: '',
        url: `${ALPHA_ANNOUNCEMENT_URL_BASE}${String(art.code)}`,
        publishedTs: Number(art.releaseDate || Date.now()),
      });
    }
  }
  return rawList;
}

async function fetchRssSource(url, sourceName, fetchImpl, timeoutMs, maxCount = 15) {
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${sourceName} HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssXml(xml, sourceName, maxCount);
}

/**
 * Fetches multi-source Binance Alpha announcements in parallel (Binance CMS + RSS fallbacks).
 */
export async function fetchBinanceAlphaAnnouncements({
  fetchImpl = fetch,
  includeListings = true,
  timeoutMs = 5500,
} = {}) {
  const compositeEndpoint =
    'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query';
  const apexEndpoint =
    'https://www.binance.com/bapi/apex/v1/public/apex/cms/article/list/query';

  const enQuery = encodeURIComponent('"Binance Alpha" (airdrop OR "Alpha Points" OR "Alpha Box" OR TGE OR list)');
  const zhQuery = encodeURIComponent('"幣安 Alpha" (空投 OR 公告 OR 積分 OR TGE OR 上線)');

  const sourceDescriptors = [
    ...BINANCE_CMS_CATALOGS.map((cid) => ({
      label: `Binance官方(${cid})`,
      isOfficial: true,
      run: () => fetchBinanceCmsCatalog(compositeEndpoint, cid, fetchImpl, timeoutMs),
    })),
    ...[48, 128].map((cid) => ({
      label: `BinanceApex(${cid})`,
      isOfficial: true,
      run: () => fetchBinanceCmsCatalog(apexEndpoint, cid, fetchImpl, timeoutMs),
    })),
    {
      label: 'GoogleNews(EN)',
      isOfficial: false,
      run: () =>
        fetchRssSource(
          `https://news.google.com/rss/search?q=${enQuery}&hl=en-US&gl=US&ceid=US:en`,
          'Google News (EN)',
          fetchImpl,
          timeoutMs,
          15
        ),
    },
    {
      label: 'GoogleNews(ZH)',
      isOfficial: false,
      run: () =>
        fetchRssSource(
          `https://news.google.com/rss/search?q=${zhQuery}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`,
          'Google 新聞 (繁中)',
          fetchImpl,
          timeoutMs,
          15
        ),
    },
    {
      label: '動區動趨',
      isOfficial: false,
      run: () =>
        fetchRssSource(
          'https://www.blocktempo.com/feed/',
          '動區動趨 BlockTempo',
          fetchImpl,
          timeoutMs,
          15
        ),
    },
    {
      label: '鏈新聞',
      isOfficial: false,
      run: () =>
        fetchRssSource('https://abmedia.io/feed', '鏈新聞 ABMedia', fetchImpl, timeoutMs, 15),
    },
  ];

  const settled = await Promise.allSettled(sourceDescriptors.map((s) => s.run()));
  const rawCollected = [];
  const activeSources = [];
  let officialAvailable = false;

  settled.forEach((res, idx) => {
    const desc = sourceDescriptors[idx];
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      activeSources.push(desc.label);
      if (desc.isOfficial) officialAvailable = true;
      rawCollected.push(...res.value);
    }
  });

  const items = normalizeAndFilterAnnouncements(rawCollected, { includeListings });

  return {
    ok: activeSources.length > 0,
    fetchedAt: new Date().toISOString(),
    sources: activeSources,
    officialAvailable,
    items,
    totalScanned: rawCollected.length,
  };
}

/**
 * Compares newly fetched announcements against previously seen IDs.
 * On first run (isFirstRun = true), seeds without firing notifications to prevent flooding.
 */
export function detectNewAlphaAnnouncements(
  items = [],
  prevSeenIds = [],
  { onlyConfirmedAirdrops = false, isFirstRun = false } = {}
) {
  const safeItems = Array.isArray(items) ? items : [];
  const prevSet = new Set(Array.isArray(prevSeenIds) ? prevSeenIds.filter(Boolean) : []);
  const nextSeenSet = new Set(prevSet);

  for (const item of safeItems) {
    if (item?.id) nextSeenSet.add(item.id);
  }

  const nextSeenIds = [...nextSeenSet].slice(-300);

  if (isFirstRun) {
    return {
      newItems: [],
      nextSeenIds,
    };
  }

  const newItems = safeItems.filter((item) => {
    if (!item?.id || prevSet.has(item.id)) return false;
    if (onlyConfirmedAirdrops && !item.isAirdropConfirmed) return false;
    return true;
  });

  return {
    newItems,
    nextSeenIds,
  };
}

/**
 * Formats crisp Traditional Chinese multi-channel notification title/body/url.
 */
export function formatAlphaAirdropNotification(newItems = []) {
  const list = Array.isArray(newItems) ? newItems : [];
  if (list.length === 0) {
    return { title: '', body: '', url: '' };
  }

  if (list.length === 1) {
    const it = list[0];
    const tokenPrefix = it.tokenHint ? `[${it.tokenHint}] ` : '';
    return {
      title: `${it.categoryLabel || '🪂 幣安 Alpha 空投公告'}：${tokenPrefix}${it.title}`.slice(
        0,
        220
      ),
      body: `發布時間：${it.publishedAt || '剛剛'} (UTC+8)｜來源：${it.source}${
        it.url ? `\n公告連結：${it.url}` : ''
      }`.slice(0, 1800),
      url: it.url || '',
    };
  }

  const lines = list.slice(0, 5).map((it) => {
    const tk = it.tokenHint ? `[${it.tokenHint}] ` : '';
    return `• ${it.categoryLabel}｜${tk}${it.title} (${it.publishedAt})${
      it.url ? ` ${it.url}` : ''
    }`;
  });
  return {
    title: `🪂 偵測到 ${list.length} 則幣安 Alpha 空投／新上線公告`,
    body: lines.join('\n').slice(0, 1800),
    url: list[0]?.url || '',
  };
}
