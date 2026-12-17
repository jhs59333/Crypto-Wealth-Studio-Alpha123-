function parseOkxCandle(row) {
  if (!Array.isArray(row) || row.length < 5) return null;
  const ts = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  if (
    !Number.isFinite(ts) ||
    ts <= 0 ||
    !Number.isFinite(open) ||
    open <= 0 ||
    !Number.isFinite(high) ||
    high <= 0 ||
    !Number.isFinite(low) ||
    low <= 0 ||
    !Number.isFinite(close) ||
    close <= 0
  ) {
    return null;
  }
  return { ts, open, high, low, close };
}

function parseBitstampOhlc(row) {
  if (!row || typeof row !== 'object') return null;
  const ts = Number(row.timestamp) * 1000;
  const open = Number(row.open);
  const high = Number(row.high);
  const low = Number(row.low);
  const close = Number(row.close);
  if (
    !Number.isFinite(ts) ||
    ts <= 0 ||
    !Number.isFinite(open) ||
    open <= 0 ||
    !Number.isFinite(high) ||
    high <= 0 ||
    !Number.isFinite(low) ||
    low <= 0 ||
    !Number.isFinite(close) ||
    close <= 0
  ) {
    return null;
  }
  return { ts, open, high, low, close };
}

// Coinbase Exchange candles format: [timeSec, low, high, open, close, volume]
function parseCoinbaseCandle(row) {
  if (!Array.isArray(row) || row.length < 5) return null;
  const ts = Number(row[0]) * 1000;
  const low = Number(row[1]);
  const high = Number(row[2]);
  const open = Number(row[3]);
  const close = Number(row[4]);
  if (
    !Number.isFinite(ts) ||
    ts <= 0 ||
    !Number.isFinite(open) ||
    open <= 0 ||
    !Number.isFinite(high) ||
    high <= 0 ||
    !Number.isFinite(low) ||
    low <= 0 ||
    !Number.isFinite(close) ||
    close <= 0
  ) {
    return null;
  }
  return { ts, open, high, low, close };
}

function dedupeAndSortCandles(list) {
  const byTs = new Map();
  for (const item of list) {
    if (item) byTs.set(item.ts, item);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

async function fetchTipBlockHeight() {
  // Primary: mempool.space latest blocks array (gives exact height + block timestamp)
  try {
    const res = await fetch('https://mempool.space/api/blocks', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const blocks = await res.json();
      const top = Array.isArray(blocks) ? blocks[0] : null;
      const num = Number(top?.height);
      const blockTsSec = Number(top?.timestamp);
      if (Number.isFinite(num) && num > 800000) {
        return {
          tipHeight: Math.floor(num),
          tipTimestampMs:
            Number.isFinite(blockTsSec) && blockTsSec > 0 && blockTsSec < 8.64e12
              ? blockTsSec * 1000
              : Date.now(),
          tipProvider: 'mempool.space',
        };
      }
    }
  } catch {
    // fallback to blockstream blocks array
  }

  // Secondary: blockstream.info latest blocks array
  try {
    const res = await fetch('https://blockstream.info/api/blocks', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const blocks = await res.json();
      const top = Array.isArray(blocks) ? blocks[0] : null;
      const num = Number(top?.height);
      const blockTsSec = Number(top?.timestamp);
      if (Number.isFinite(num) && num > 800000) {
        return {
          tipHeight: Math.floor(num),
          tipTimestampMs:
            Number.isFinite(blockTsSec) && blockTsSec > 0 && blockTsSec < 8.64e12
              ? blockTsSec * 1000
              : Date.now(),
          tipProvider: 'blockstream.info',
        };
      }
    }
  } catch {
    // fallback to plain height endpoints
  }

  // Tertiary text endpoints
  const textProviders = [
    { url: 'https://mempool.space/api/blocks/tip/height', name: 'mempool.space' },
    { url: 'https://blockstream.info/api/blocks/tip/height', name: 'blockstream.info' },
    { url: 'https://blockchain.info/q/getblockcount', name: 'blockchain.info' },
  ];
  for (const tp of textProviders) {
    try {
      const res = await fetch(tp.url, {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const num = Number((await res.text()).trim());
        if (Number.isFinite(num) && num > 800000) {
          return {
            tipHeight: Math.floor(num),
            tipTimestampMs: Date.now(),
            tipProvider: tp.name,
          };
        }
      }
    } catch {
      // try next provider
    }
  }

  return { tipHeight: null, tipTimestampMs: Date.now(), tipProvider: null };
}

async function fetchBitstampDailyHistory() {
  const startSec = 1356998400; // 2013-01-01T00:00:00Z
  const nowSec = Math.floor(Date.now() / 1000);
  const chunkSpanSec = 1000 * 86400; // 1000 days per request
  const chunks = [];
  for (let s = startSec; s < nowSec; s += chunkSpanSec) {
    const e = Math.min(nowSec, s + chunkSpanSec - 1);
    chunks.push({ start: s, end: e });
  }

  const results = await Promise.allSettled(
    chunks.map(async ({ start, end }) => {
      const url = `https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=${start}&end=${end}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`Bitstamp HTTP ${res.status}`);
      const json = await res.json();
      const rows = json?.data?.ohlc;
      if (!Array.isArray(rows)) return [];
      return rows.map(parseBitstampOhlc).filter(Boolean);
    })
  );

  const collected = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      collected.push(...r.value);
    }
  }

  const parsed = dedupeAndSortCandles(collected);
  if (parsed.length < 200) {
    throw new Error(`Bitstamp insufficient daily candles (${parsed.length})`);
  }
  return { candles: parsed, candleProvider: 'Bitstamp', candleGranularity: '1d' };
}

async function fetchCoinbaseDailyHistory() {
  const startSec = Math.floor(Date.parse('2015-07-20T00:00:00Z') / 1000);
  const nowSec = Math.floor(Date.now() / 1000);
  const chunkSpanSec = 300 * 86400; // Coinbase max 300 candles per call
  const slices = [];
  for (let s = startSec; s < nowSec; s += chunkSpanSec) {
    const e = Math.min(nowSec, s + chunkSpanSec);
    slices.push({
      startIso: new Date(s * 1000).toISOString(),
      endIso: new Date(e * 1000).toISOString(),
    });
  }

  const collected = [];
  const batchSize = 6;
  for (let i = 0; i < slices.length; i += batchSize) {
    const batch = slices.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(async ({ startIso, endIso }) => {
        const url = `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`;
        const res = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'crypto-wealth-studio/1.0' },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) throw new Error(`Coinbase HTTP ${res.status}`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return [];
        return rows.map(parseCoinbaseCandle).filter(Boolean);
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        collected.push(...r.value);
      }
    }
  }

  const parsed = dedupeAndSortCandles(collected);
  if (parsed.length < 100) {
    throw new Error(`Coinbase insufficient daily candles (${parsed.length})`);
  }
  return { candles: parsed, candleProvider: 'Coinbase', candleGranularity: '1d' };
}

async function fetchOkxWeeklyHistory() {
  const res1 = await fetch(
    'https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1Wutc&limit=300',
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
  );
  if (!res1.ok) throw new Error(`OKX HTTP ${res1.status}`);
  const j1 = await res1.json();
  if (j1?.code !== '0' || !Array.isArray(j1?.data) || j1.data.length === 0) {
    throw new Error('OKX empty');
  }

  let parsed = dedupeAndSortCandles(j1.data.map(parseOkxCandle));
  for (let page = 0; page < 4 && parsed.length > 0; page += 1) {
    const oldestTs = parsed[0].ts;
    try {
      const res2 = await fetch(
        `https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=1Wutc&after=${oldestTs}&limit=100`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
      );
      if (!res2.ok) break;
      const j2 = await res2.json();
      if (j2?.code !== '0' || !Array.isArray(j2?.data) || j2.data.length === 0) break;
      const beforeCount = parsed.length;
      parsed = dedupeAndSortCandles([...parsed, ...j2.data.map(parseOkxCandle)]);
      if (parsed.length === beforeCount) break;
    } catch {
      break;
    }
  }

  if (parsed.length === 0) throw new Error('OKX no valid weekly candles');
  return { candles: parsed, candleProvider: 'OKX', candleGranularity: '1w' };
}

async function fetchHistoricalDailyCandles() {
  try {
    return await fetchBitstampDailyHistory();
  } catch {
    // fallback to Coinbase Exchange daily BTC-USD
  }
  try {
    return await fetchCoinbaseDailyHistory();
  } catch {
    // fallback to OKX weekly UTC candles
  }
  try {
    return await fetchOkxWeeklyHistory();
  } catch {
    return { candles: [], candleProvider: null, candleGranularity: null };
  }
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
    const [tipMeta, candleMeta] = await Promise.all([
      fetchTipBlockHeight(),
      fetchHistoricalDailyCandles(),
    ]);

    const hasTip = Boolean(tipMeta.tipHeight);
    const hasCandles = candleMeta.candles.length > 0;
    const ok = Boolean(hasTip || hasCandles);
    const partial = Boolean(!hasTip || !hasCandles);

    res.setHeader(
      'Cache-Control',
      !ok || partial || isForce
        ? 'no-store'
        : 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'
    );

    return res.status(200).json({
      ok,
      partial,
      tipHeight: tipMeta.tipHeight,
      tipTimestampMs: tipMeta.tipTimestampMs || Date.now(),
      tipProvider: tipMeta.tipProvider,
      candles: candleMeta.candles,
      candleProvider: candleMeta.candleProvider,
      candleGranularity: candleMeta.candleGranularity,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      partial: true,
      tipHeight: null,
      tipTimestampMs: Date.now(),
      tipProvider: null,
      candles: [],
      candleProvider: null,
      candleGranularity: null,
      fetchedAt: new Date().toISOString(),
      error: err?.message || 'Failed to fetch wolfy wave data',
    });
  }
}
