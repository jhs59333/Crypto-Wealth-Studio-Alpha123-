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

const TRADING_COMPETITION_RE = /trading\s+competition|交易競賽|交易大賽/i;

const ALPHA_LISTING_RE =
  /(?:binance\s*alpha|幣安\s*alpha)[\s\S]*(?:will\s+list|lists|will\s+feature|features|launch|adds|introduce|will\s+be\s+the\s+first|上線|將上線|首發|推出|交易競賽|trading\s+competition)/i;

const EARLY_PREVIEW_RE =
  /will\s+be\s+the\s+first\s+platform|will\s+feature|will\s+list|will\s+launch|upcoming|pre-tge|即將上線|將於|首發|明日|預告/i;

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
  'FCFS',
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
  if (!s || /[\s\u0000-\u001f\u007f]/.test(s)) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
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
  const dollarMatch = String(text || '').match(/\$([A-Z0-9]{2,12})\b/);
  if (dollarMatch && !NON_TICKER_PARENS.has(dollarMatch[1])) {
    return dollarMatch[1];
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

function toTaipeiDateKey(tsMs) {
  const safeTs = Number.isFinite(Number(tsMs)) && Number(tsMs) > 0 ? Number(tsMs) : Date.now();
  return new Date(safeTs).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

/**
 * Extracts structured early-warning fields from title/summary & schedule timestamps.
 */
export function extractAlphaEventDetails(
  text,
  { publishedTs = Date.now(), scheduledTimeMs = null, nowMs = Date.now() } = {}
) {
  const str = String(text || '');
  let pointsThreshold = null;

  const thresholdPatterns = [
    /(\d{2,3})\s*[-–]?\s*(?:alpha\s*)?points?\b/i,
    /threshold\s*(?:of|:)?\s*(\d{2,3})\b/i,
    /(?:門檻|需要|達|滿)\s*(\d{2,3})\s*(?:alpha\s*)?(?:分|積分)/i,
    /(\d{2,3})\s*(?:alpha\s*)?(?:積分|分)/i,
  ];
  for (const re of thresholdPatterns) {
    const m = str.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isInteger(val) && val >= 80 && val <= 450) {
        pointsThreshold = val;
        break;
      }
    }
  }

  const cleanSched =
    Number.isFinite(Number(scheduledTimeMs)) && Number(scheduledTimeMs) > 0
      ? Number(scheduledTimeMs)
      : null;
  const cleanPub =
    Number.isFinite(Number(publishedTs)) && Number(publishedTs) > 0
      ? Number(publishedTs)
      : nowMs;

  const isFutureScheduled = cleanSched !== null && cleanSched > nowMs;
  const isEarlyPreview = Boolean(isFutureScheduled || EARLY_PREVIEW_RE.test(str));

  const targetTs = cleanSched || cleanPub;
  const isTodayCst = toTaipeiDateKey(targetTs) === toTaipeiDateKey(nowMs);

  let timingStage = 'recent';
  if (isFutureScheduled || (isEarlyPreview && cleanPub >= nowMs - 36 * 3600 * 1000)) {
    timingStage = 'upcoming_early';
  } else if (isTodayCst) {
    timingStage = 'today_active';
  }

  return {
    pointsThreshold,
    scheduledTimeMs: cleanSched,
    scheduledAt: cleanSched ? formatTaipeiTime(cleanSched) : '',
    isEarlyPreview,
    isTodayCst,
    timingStage,
  };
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

  const tokenHint =
    String(rawItem?.tokenHint || '').trim().toUpperCase() ||
    extractTokenHint(title) ||
    extractTokenHint(summary);

  // Separate trading competitions from actual airdrop/TGE launches so users don't mistake old competitions for today's airdrop
  if (TRADING_COMPETITION_RE.test(title) && !hasAirdropSignal) {
    return {
      matched: true,
      category: 'trading_competition',
      categoryLabel: '🏆 Alpha 交易競賽',
      priority: 'low',
      isAirdropConfirmed: false,
      tokenHint,
    };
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
    tokenHint,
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
    const bucketTs = item.scheduledTimeMs || item.publishedTs || Date.now();
    const dayBucket = toTaipeiDateKey(bucketTs);
    return `tok:${cls.tokenHint}:${cls.category}:${dayBucket}`;
  }
  const normTitle = decodeXmlEntities(item.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')
    .slice(0, 48);
  return `title:${normTitle}`;
}

export function normalizeAndFilterAnnouncements(
  rawItems,
  { includeListings = true, nowMs = Date.now() } = {}
) {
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

    const tsNum = Number(raw.publishedTs || raw.releaseDate || nowMs);
    const publishedTs = Number.isFinite(tsNum) && tsNum > 0 ? tsNum : nowMs;
    const details = extractAlphaEventDetails(`${title} ${raw.summary || ''}`, {
      publishedTs,
      scheduledTimeMs: raw.scheduledTimeMs,
      nowMs,
    });
    const id = buildDeterministicId(raw);
    const sourceTier = raw.sourceTier === 'official' ? 'official' : 'news';
    const item = {
      id,
      title,
      summary: decodeXmlEntities(raw.summary || '').slice(0, 220),
      url:
        sanitizeHttpUrl(raw.url) ||
        (raw.code && !String(raw.code).startsWith('news-') && !String(raw.code).startsWith('alpha-token-')
          ? `${ALPHA_ANNOUNCEMENT_URL_BASE}${String(raw.code).trim()}`
          : 'https://www.binance.com/en/alpha'),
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
      pointsThreshold: details.pointsThreshold,
      scheduledTimeMs: details.scheduledTimeMs,
      scheduledAt: details.scheduledAt,
      isEarlyPreview: details.isEarlyPreview,
      isTodayCst: details.isTodayCst,
      timingStage: details.timingStage,
    };

    const existingById = byId.get(id);
    if (existingById && existingById.sourceTier === 'official' && item.sourceTier !== 'official') {
      continue;
    }

    const fp = buildDedupFingerprint(item, cls);
    const existingByFp = byFingerprint.get(fp);
    if (existingByFp) {
      if (existingByFp.sourceTier === 'official' && item.sourceTier !== 'official') {
        continue;
      }
      if (
        existingByFp.sourceTier === item.sourceTier &&
        (existingByFp.pointsThreshold || 0) >= (item.pointsThreshold || 0) &&
        existingByFp.publishedTs >= item.publishedTs
      ) {
        continue;
      }
      if (existingByFp.sourceTier === item.sourceTier) {
        if (item.pointsThreshold === null && existingByFp.pointsThreshold !== null) {
          item.pointsThreshold = existingByFp.pointsThreshold;
        }
        if (item.scheduledTimeMs === null && existingByFp.scheduledTimeMs !== null) {
          item.scheduledTimeMs = existingByFp.scheduledTimeMs;
          item.scheduledAt = existingByFp.scheduledAt;
        }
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

/**
 * Summarizes whether there is an upcoming/today Alpha airdrop right now (ignoring trading competitions).
 */
export function buildTodayAlphaForecast(items = [], nowMs = Date.now()) {
  const safeItems = (Array.isArray(items) ? items : []).filter(
    (it) => it && it.category !== 'trading_competition'
  );
  const todayDateCst = toTaipeiDateKey(nowMs);

  const enriched = safeItems.map((it) => {
    const details = extractAlphaEventDetails(`${it.title || ''} ${it.summary || ''}`, {
      publishedTs: it.publishedTs || nowMs,
      scheduledTimeMs: it.scheduledTimeMs,
      nowMs,
    });
    return {
      ...it,
      pointsThreshold: it.pointsThreshold ?? details.pointsThreshold,
      scheduledTimeMs: it.scheduledTimeMs ?? details.scheduledTimeMs,
      scheduledAt: it.scheduledAt || details.scheduledAt,
      isEarlyPreview: it.isEarlyPreview ?? details.isEarlyPreview,
      isTodayCst: details.isTodayCst,
      timingStage: details.timingStage,
    };
  });

  const upcomingItems = enriched
    .filter((it) => it.timingStage === 'upcoming_early')
    .sort((a, b) => (a.scheduledTimeMs || a.publishedTs || 0) - (b.scheduledTimeMs || b.publishedTs || 0));

  const upcomingIds = new Set(upcomingItems.map((it) => it.id));
  const todayItems = enriched
    .filter((it) => it.isTodayCst && !upcomingIds.has(it.id))
    .sort((a, b) => (b.publishedTs || 0) - (a.publishedTs || 0));

  const activeIds = new Set([...upcomingIds, ...todayItems.map((it) => it.id)]);
  const cutoff7d = nowMs - 7 * 24 * 3600 * 1000;
  const recentAirdrops = enriched
    .filter(
      (it) =>
        it.isAirdropConfirmed &&
        !activeIds.has(it.id) &&
        (it.scheduledTimeMs || it.publishedTs || 0) >= cutoff7d
    )
    .slice(0, 3);

  let statusCode = 'NO_AIRDROP_TODAY';
  let statusLabel = '今日暫無官方空投預告';
  let headline = `${todayDateCst} 截至目前尚未偵測到今日新增 Binance Alpha 空投／TGE 官方公告`;

  if (upcomingItems.length > 0) {
    statusCode = 'UPCOMING_CONFIRMED';
    statusLabel = `🚨 提早預告：${upcomingItems.length} 檔即將開領 / 上線`;
    const tokens = upcomingItems.map((it) => (it.tokenHint ? `$${it.tokenHint}` : '新代幣')).join('、');
    headline = `已提早鎖定 ${upcomingItems.length} 檔即將啟動 Alpha 活動（${tokens}）`;
  } else if (todayItems.length > 0) {
    statusCode = 'TODAY_LIVE';
    statusLabel = `🔥 今日有 ${todayItems.length} 則 Alpha 空投 / 上線動態`;
    const tokens = todayItems.map((it) => (it.tokenHint ? `$${it.tokenHint}` : '新動態')).join('、');
    headline = `今日 (${todayDateCst}) 偵測到 Binance Alpha 新動態（${tokens}）`;
  }

  return {
    checkedAt: new Date(nowMs).toISOString(),
    checkedAtCst: formatTaipeiTime(nowMs),
    todayDateCst,
    statusCode,
    statusLabel,
    headline,
    hasAirdropTodayOrUpcoming: upcomingItems.length > 0 || todayItems.length > 0,
    upcomingItems,
    todayItems,
    recentAirdrops,
  };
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
        url: `${ALPHA_ANNOUNCEMENT_URL_BASE}${encodeURIComponent(String(art.code).trim())}`,
        publishedTs: Number(art.releaseDate || Date.now()),
      });
    }
  }
  return rawList;
}

async function fetchBinanceNewsFeed(lang, pages, fetchImpl, timeoutMs) {
  const rawList = [];
  let hadOkResponse = false;
  await Promise.allSettled(
    pages.map(async (page) => {
      const url = `https://www.binance.com/bapi/composite/v4/friendly/pgc/feed/news/list?pageIndex=${page}&pageSize=20&strategy=6&tagId=0&featured=false`;
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json',
          lang,
          clienttype: 'web',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Binance News HTTP ${res.status}`);
      const json = await res.json();
      const vos = json?.data?.vos;
      if (!Array.isArray(vos)) return;
      hadOkResponse = true;
      for (const vo of vos) {
        if (!vo?.title) continue;
        const rawDate = Number(vo.date || vo.createTime || 0);
        const publishedTs =
          rawDate > 0 ? (rawDate < 1e12 ? rawDate * 1000 : rawDate) : Date.now();
        rawList.push({
          source: `Binance News 快訊 (${lang})`,
          sourceTier: 'official',
          code: vo.id ? `news-${vo.id}` : '',
          title: String(vo.title),
          summary: String(vo.subTitle || '').slice(0, 320),
          url: sanitizeHttpUrl(vo.webLink) || (vo.id ? `https://www.binance.com/en/square/post/${encodeURIComponent(String(vo.id))}` : ''),
          publishedTs,
        });
      }
    })
  );
  if (!hadOkResponse && rawList.length === 0) {
    return null;
  }
  return rawList;
}

async function fetchBinanceAlphaTokenSchedule(fetchImpl, timeoutMs, nowMs = Date.now()) {
  const url =
    'https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list';
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Binance Alpha Token List HTTP ${res.status}`);
  const json = await res.json();
  const rows = json?.data;
  if (!Array.isArray(rows)) return null;

  const cutoff72h = nowMs - 72 * 3600 * 1000;
  const rawList = [];
  for (const t of rows) {
    if (!t || !t.symbol || t.fullyDelisted) continue;
    const listingTime = Number(t.listingTime || 0);
    const isUpcoming = Number.isFinite(listingTime) && listingTime > nowMs;
    const isRecentAirdropOrTge =
      (t.onlineAirdrop === true || t.onlineTge === true) &&
      Number.isFinite(listingTime) &&
      listingTime >= cutoff72h;

    if (!isUpcoming && !isRecentAirdropOrTge) continue;

    const tagParts = [];
    if (t.onlineAirdrop) tagParts.push('Airdrop');
    if (t.onlineTge) tagParts.push('Exclusive TGE');
    if (isUpcoming && tagParts.length === 0) tagParts.push('即將上線');
    const eventDesc = tagParts.join(' & ');
    const schedLabel = listingTime > 0 ? formatTaipeiTime(listingTime) : '';
    const titlePrefix = isUpcoming ? 'Binance Alpha Upcoming' : 'Binance Alpha';

    rawList.push({
      source: 'Binance Alpha 官方代幣清單',
      sourceTier: 'official',
      tokenHint: String(t.symbol).toUpperCase(),
      code: `alpha-token-${t.alphaId || t.symbol}-${listingTime || 'live'}`,
      title: `${titlePrefix} ${eventDesc}: ${t.name || t.symbol} (${String(t.symbol).toUpperCase()})${
        schedLabel ? ` · 排程 ${schedLabel} CST` : ''
      }`,
      summary: `Binance Alpha 官方清單偵測 ${t.symbol}（${eventDesc}，鏈 ${t.chainName || t.chainId || 'BSC'}，交易倍數 ${t.mulPoint || 1}x）`,
      url: 'https://www.binance.com/en/alpha',
      publishedTs: isUpcoming ? nowMs : listingTime,
      scheduledTimeMs: listingTime > 0 ? listingTime : null,
    });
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
 * Fetches multi-source Binance Alpha announcements in parallel
 * (Binance News Flash + Alpha Token Schedule + CMS + RSS fallbacks).
 */
export async function fetchBinanceAlphaAnnouncements({
  fetchImpl = fetch,
  includeListings = true,
  timeoutMs = 5500,
  nowMs = Date.now(),
} = {}) {
  const safeTimeoutMs =
    Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Math.trunc(Number(timeoutMs))
      : 5500;
  const compositeEndpoint =
    'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query';
  const apexEndpoint =
    'https://www.binance.com/bapi/apex/v1/public/apex/cms/article/list/query';

  const enQuery = encodeURIComponent(
    '"Binance Alpha" (airdrop OR "Alpha Points" OR "Alpha Box" OR TGE OR list) when:7d'
  );
  const zhQuery = encodeURIComponent('"幣安 Alpha" (空投 OR 公告 OR 積分 OR TGE OR 上線) when:7d');

  const sourceDescriptors = [
    ...BINANCE_CMS_CATALOGS.map((cid) => ({
      label: `Binance官方(${cid})`,
      isOfficial: true,
      run: () => fetchBinanceCmsCatalog(compositeEndpoint, cid, fetchImpl, safeTimeoutMs),
    })),
    ...[48, 128].map((cid) => ({
      label: `BinanceApex(${cid})`,
      isOfficial: true,
      run: () => fetchBinanceCmsCatalog(apexEndpoint, cid, fetchImpl, safeTimeoutMs),
    })),
    {
      label: 'BinanceNews快訊(EN)',
      isOfficial: true,
      run: () => fetchBinanceNewsFeed('en', [1, 2, 3], fetchImpl, safeTimeoutMs),
    },
    {
      label: 'BinanceNews快訊(ZH)',
      isOfficial: true,
      run: () => fetchBinanceNewsFeed('zh-TC', [1, 2], fetchImpl, safeTimeoutMs),
    },
    {
      label: 'Alpha官方代幣清單',
      isOfficial: true,
      run: () => fetchBinanceAlphaTokenSchedule(fetchImpl, safeTimeoutMs, nowMs),
    },
    {
      label: 'GoogleNews(EN)',
      isOfficial: false,
      run: () =>
        fetchRssSource(
          `https://news.google.com/rss/search?q=${enQuery}&hl=en-US&gl=US&ceid=US:en`,
          'Google News (EN)',
          fetchImpl,
          safeTimeoutMs,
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
          safeTimeoutMs,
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
          safeTimeoutMs,
          15
        ),
    },
    {
      label: '鏈新聞',
      isOfficial: false,
      run: () =>
        fetchRssSource('https://abmedia.io/feed', '鏈新聞 ABMedia', fetchImpl, safeTimeoutMs, 15),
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

  const items = normalizeAndFilterAnnouncements(rawCollected, { includeListings, nowMs });
  const forecast = buildTodayAlphaForecast(items, nowMs);

  return {
    ok: activeSources.length > 0,
    fetchedAt: new Date(nowMs).toISOString(),
    sources: activeSources,
    officialAvailable,
    items,
    forecast,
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
    const earlyTag = it.timingStage === 'upcoming_early' || it.isEarlyPreview ? '🚨 搶先預告｜' : '';
    const ptsText = it.pointsThreshold ? `｜門檻 ≥ ${it.pointsThreshold} 分` : '';
    const schedText = it.scheduledAt ? `｜預計時間：${it.scheduledAt} (UTC+8)` : '';
    return {
      title: `${earlyTag}${it.categoryLabel || '🪂 幣安 Alpha 空投公告'}：${tokenPrefix}${it.title}`.slice(
        0,
        220
      ),
      body: `發布時間：${it.publishedAt || '剛剛'} (UTC+8)${ptsText}${schedText}｜來源：${it.source}${
        it.url ? `\n公告連結：${it.url}` : ''
      }`.slice(0, 1800),
      url: it.url || '',
    };
  }

  const lines = list.slice(0, 5).map((it) => {
    const tk = it.tokenHint ? `[${it.tokenHint}] ` : '';
    const pts = it.pointsThreshold ? ` (≥${it.pointsThreshold}分)` : '';
    return `• ${it.categoryLabel}｜${tk}${it.title}${pts} (${it.scheduledAt || it.publishedAt})${
      it.url ? ` ${it.url}` : ''
    }`;
  });
  return {
    title: `🚨 偵測到 ${list.length} 則幣安 Alpha 空投／搶先預告`,
    body: lines.join('\n').slice(0, 1800),
    url: list[0]?.url || '',
  };
}

/**
 * Formats scheduled daily early briefing (09:30 CST / 15:00 CST) explicitly answering
 * whether today has an upcoming/live Alpha airdrop or none yet.
 */
export function formatAlphaDailyBriefNotification(
  forecast,
  { slotLabel = '今日空投預報', sources = [], officialAvailable = true } = {}
) {
  const fc = forecast || buildTodayAlphaForecast([]);
  const lines = [];

  let emoji = '📭';
  let titleVerdict = '今日暫無官方空投預告';
  if (fc.statusCode === 'UPCOMING_CONFIRMED') {
    emoji = '🚨';
    titleVerdict = `提早鎖定 ${fc.upcomingItems.length} 檔即將空投/上線`;
  } else if (fc.statusCode === 'TODAY_LIVE') {
    emoji = '🔥';
    titleVerdict = `今日有 ${fc.todayItems.length} 則 Alpha 新空投動態`;
  }

  const title = `${emoji} Alpha ${slotLabel} (${fc.todayDateCst})｜${titleVerdict}`;

  if (fc.upcomingItems.length > 0) {
    lines.push('【搶先預告／即將開領】');
    for (const it of fc.upcomingItems.slice(0, 5)) {
      const tk = it.tokenHint ? `[${it.tokenHint}] ` : '';
      const pts = it.pointsThreshold ? `｜門檻 ≥ ${it.pointsThreshold} 分` : '';
      const timeStr = it.scheduledAt || it.publishedAt || '待公布';
      lines.push(`• ${tk}${it.title}${pts}（排程：${timeStr} CST）`);
    }
  }

  if (fc.todayItems.length > 0) {
    lines.push('【今日即時動態】');
    for (const it of fc.todayItems.slice(0, 5)) {
      const tk = it.tokenHint ? `[${it.tokenHint}] ` : '';
      const pts = it.pointsThreshold ? `｜門檻 ≥ ${it.pointsThreshold} 分` : '';
      lines.push(`• ${tk}${it.title}${pts}（${it.publishedAt} CST）`);
    }
  }

  if (!fc.hasAirdropTodayOrUpcoming) {
    lines.push('• 目前 Binance CMS / Binance News 快訊 / Alpha 官方代幣清單均尚未發布今日突襲或預告空投。');
    if (fc.recentAirdrops.length > 0) {
      const latest = fc.recentAirdrops[0];
      const tk = latest.tokenHint ? `[${latest.tokenHint}] ` : '';
      lines.push(`• 最近一期歷史空投：${tk}${latest.title}（${latest.scheduledAt || latest.publishedAt} CST）`);
    }
  }

  lines.push('• 自動盯盤：GitHub Actions 每 5 分鐘巡檢，一出現新預告／突襲將第一時間單筆急推到 TG。');
  if (sources.length > 0) {
    lines.push(
      `• 掃描來源：${officialAvailable ? 'Binance 官方直連正常' : 'RSS 備援'}（${sources.slice(0, 5).join('、')}）`
    );
  }

  return {
    title,
    body: lines.join('\n').slice(0, 1800),
    url: fc.upcomingItems[0]?.url || fc.todayItems[0]?.url || 'https://www.binance.com/en/alpha',
  };
}
