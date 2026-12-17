import {
  protectCashtagsForTranslation,
  restoreCashtagsAfterTranslation,
} from '../src/utils/cryptoBuzzEngine.js';

export function decodeEntities(str) {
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

export function sanitizeHttpUrl(raw) {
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

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : '';
}

function hasChinese(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

async function translateToZhTw(text) {
  const raw = String(text || '').trim();
  if (!raw || hasChinese(raw)) return raw;
  const { maskedText, tokens } = protectCashtagsForTranslation(raw);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(maskedText)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return raw;
    const json = await res.json();
    const parts = Array.isArray(json?.[0]) ? json[0].map((seg) => seg?.[0] || '').join('') : '';
    const translated = parts.trim();
    return translated ? restoreCashtagsAfterTranslation(translated, tokens, raw) : raw;
  } catch {
    return raw;
  }
}

function classifyNews(title) {
  const t = String(title || '');
  if (/聯準會|Fed|FOMC|利率|降息|升息|通膨|CPI|PCE|非農|美債|殖利率|美元|原油|油價|黃金|關稅/i.test(t)) {
    return { category: 'macro', categoryLabel: '🏦 總經央行' };
  }
  if (/美股|那斯達克|納斯達克|標普|S&P|Nasdaq|輝達|NVIDIA|蘋果|微軟|特斯拉|AI股|半導體|道瓊/i.test(t)) {
    return { category: 'tech', categoryLabel: '📈 美股科技' };
  }
  return { category: 'crypto', categoryLabel: '🪙 加密快訊' };
}

function detectSentiment(title) {
  const t = String(title || '');
  if (/大漲|飆|反彈|創新高|流入|買盤|突破|通過|利多|回溫|強彈/i.test(t)) return '偏多';
  if (/暴跌|重挫|失血|流出|跌破|遇襲|升溫|警告|風險|清算|凍結|駭/i.test(t)) return '偏空';
  return '中性警戒';
}

function detectTickers(title) {
  const t = String(title || '');
  const found = [];
  if (/比特幣|BTC|Bitcoin/i.test(t)) found.push('$BTC');
  if (/以太幣|以太坊|ETH|Ethereum/i.test(t)) found.push('$ETH');
  if (/ETF|IBIT|ETHA/i.test(t)) found.push('$ETF');
  if (/美股|標普|S&P|SPX/i.test(t)) found.push('$SPX');
  if (/那斯達克|Nasdaq|NDX/i.test(t)) found.push('$NDX');
  if (/聯準會|Fed|利率|美債|US10Y/i.test(t)) found.push('$US10Y');
  if (/油價|原油|Brent/i.test(t)) found.push('$OIL');
  if (/幣安|Binance|Alpha/i.test(t)) found.push('$BNB');
  return found.length > 0 ? found.slice(0, 3) : ['$CRYPTO'];
}

function parseRssItems(xml, sourceName, maxCount = 4) {
  const items = [];
  const itemMatches = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < itemMatches.length && items.length < maxCount; i += 1) {
    const block = itemMatches[i];
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    if (!title) continue;
    const parsedTs = pubDate ? Date.parse(pubDate) : NaN;
    const safeTs =
      Number.isFinite(parsedTs) && parsedTs > 0 && parsedTs < 8.64e15 ? parsedTs : Date.now();
    items.push({
      id: `rss-${sourceName.toLowerCase().replace(/[^a-z0-9]/g, '')}-${i}-${safeTs || i}`,
      source: sourceName,
      publishedTs: safeTs,
      publishedAt: new Date(safeTs).toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      rawTitle: title,
      url: sanitizeHttpUrl(link),
    });
  }
  return items;
}

async function fetchRssFeed(url, sourceName, maxCount = 4) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw new Error(`${sourceName} HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssItems(xml, sourceName, maxCount);
}

async function fetchOkxAnnouncements() {
  const res = await fetch('https://www.okx.com/api/v5/support/announcements?page=1', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OKX HTTP ${res.status}`);
  const json = await res.json();
  const details = Array.isArray(json?.data?.[0]?.details) ? json.data[0].details : [];
  return details
    .filter((d) => d && typeof d === 'object' && d.title)
    .slice(0, 2)
    .map((d, i) => {
      const rawTs = Number(d.pTime);
      const safeTs =
        Number.isFinite(rawTs) && rawTs > 0 && rawTs < 8.64e15 ? rawTs : Date.now();
      return {
        id: `okx-ann-${safeTs}-${i}`,
        source: 'OKX 官方公告',
        publishedTs: safeTs,
        publishedAt: new Date(safeTs).toLocaleString('zh-TW', {
          timeZone: 'Asia/Taipei',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
        rawTitle: decodeEntities(d.title || ''),
        url: sanitizeHttpUrl(d.url),
      };
    });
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
    const googleZhQuery = encodeURIComponent('比特幣 OR 以太幣 OR 聯準會 OR 美股');
    const tasks = await Promise.allSettled([
      fetchRssFeed('https://www.blocktempo.com/feed/', '動區動趨 BlockTempo', 4),
      fetchRssFeed('https://abmedia.io/feed', '鏈新聞 ABMedia', 3),
      fetchRssFeed(
        `https://news.google.com/rss/search?q=${googleZhQuery}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`,
        'Google 新聞財經',
        3
      ),
      fetchRssFeed('https://www.coindesk.com/arc/outboundfeeds/rss/', 'CoinDesk (譯)', 2),
      fetchOkxAnnouncements(),
    ]);

    const rawCombined = [];
    const activeSources = [];
    const labels = ['動區動趨', '鏈新聞', 'Google財經', 'CoinDesk', 'OKX公告'];

    tasks.forEach((t, idx) => {
      if (t.status === 'fulfilled' && Array.isArray(t.value) && t.value.length > 0) {
        rawCombined.push(...t.value);
        activeSources.push(labels[idx]);
      }
    });

    rawCombined.sort((a, b) => (b.publishedTs || 0) - (a.publishedTs || 0));
    const topRaw = rawCombined.slice(0, 8);

    const translatedItems = await Promise.all(
      topRaw.map(async (item) => {
        const zhTitle = await translateToZhTw(item.rawTitle);
        const cls = classifyNews(zhTitle);
        return {
          id: item.id,
          category: cls.category,
          categoryLabel: cls.categoryLabel,
          source: item.source,
          publishedTs: item.publishedTs,
          publishedAt: item.publishedAt,
          tickers: detectTickers(zhTitle),
          sentiment: detectSentiment(zhTitle),
          title: zhTitle,
          transmission: '每 3 分鐘自動彙整繁體中文財經／加密快訊（英文來源已自動中文化）；點擊標題可開啟原文。',
          url: item.url,
        };
      })
    );

    res.setHeader(
      'Cache-Control',
      isForce || translatedItems.length === 0
        ? 'no-store'
        : 'public, max-age=0, s-maxage=60, stale-while-revalidate=120'
    );

    return res.status(200).json({
      fetchedAt: new Date().toISOString(),
      sources: activeSources,
      items: translatedItems,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      fetchedAt: new Date().toISOString(),
      sources: [],
      items: [],
      error: err?.message || 'Failed to fetch live news',
    });
  }
}
