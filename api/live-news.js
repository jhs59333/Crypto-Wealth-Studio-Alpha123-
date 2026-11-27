function decodeEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : '';
}

function parseRssItems(xml, sourceName, defaultCategory = 'crypto') {
  const items = [];
  const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < itemMatches.length && items.length < 6; i += 1) {
    const block = itemMatches[i];
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    if (!title) continue;
    const ts = pubDate ? Date.parse(pubDate) : Date.now();
    items.push({
      id: `rss-${sourceName.toLowerCase().replace(/\s+/g, '-')}-${i}-${ts || i}`,
      category: defaultCategory,
      categoryLabel: '🌐 每小時即時快訊',
      source: sourceName,
      publishedTs: Number.isFinite(ts) ? ts : Date.now(),
      publishedAt: new Date(Number.isFinite(ts) ? ts : Date.now()).toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      tickers: ['$BTC', '$ETH'],
      sentiment: '中性警戒',
      title,
      transmission: '免金鑰公開 RSS 每小時自動抓取最新頭條；點擊標題可開啟原文並對照中文精選判讀。',
      url: link || '',
    });
  }
  return items;
}

async function fetchRssFeed(url, sourceName, category = 'crypto') {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'CryptoWealthStudio/17.0',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`${sourceName} HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssItems(xml, sourceName, category);
}

async function fetchOkxAnnouncements() {
  const res = await fetch('https://www.okx.com/api/v5/support/announcements?page=1', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OKX HTTP ${res.status}`);
  const json = await res.json();
  const details = json?.data?.[0]?.details || [];
  return details.slice(0, 3).map((d, i) => {
    const ts = Number(d.pTime || Date.now());
    return {
      id: `okx-ann-${ts}-${i}`,
      category: 'crypto',
      categoryLabel: '📢 交易所公告',
      source: 'OKX Official',
      publishedTs: Number.isFinite(ts) ? ts : Date.now(),
      publishedAt: new Date(Number.isFinite(ts) ? ts : Date.now()).toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      tickers: ['$OKX', '$CRYPTO'],
      sentiment: '中性警戒',
      title: d.title || '',
      transmission: 'OKX 官方最新公告即時同步，協助追蹤新幣上線與平台規則異動。',
      url: d.url || '',
    };
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  const tasks = await Promise.allSettled([
    fetchRssFeed('https://www.coindesk.com/arc/outboundfeeds/rss/', 'CoinDesk'),
    fetchRssFeed('https://cointelegraph.com/rss', 'Cointelegraph'),
    fetchOkxAnnouncements(),
  ]);

  const combined = [];
  const activeSources = [];

  if (tasks[0].status === 'fulfilled' && tasks[0].value.length > 0) {
    combined.push(...tasks[0].value.slice(0, 3));
    activeSources.push('CoinDesk');
  }
  if (tasks[1].status === 'fulfilled' && tasks[1].value.length > 0) {
    combined.push(...tasks[1].value.slice(0, 3));
    activeSources.push('Cointelegraph');
  }
  if (tasks[2].status === 'fulfilled' && tasks[2].value.length > 0) {
    combined.push(...tasks[2].value.slice(0, 2));
    activeSources.push('OKX');
  }

  combined.sort((a, b) => (b.publishedTs || 0) - (a.publishedTs || 0));

  return res.status(200).json({
    fetchedAt: new Date().toISOString(),
    sources: activeSources,
    items: combined.slice(0, 8),
  });
}
