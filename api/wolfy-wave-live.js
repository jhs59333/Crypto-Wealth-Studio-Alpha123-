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

function dedupeAndSortCandles(list) {
  const byTs = new Map();
  for (const item of list) {
    if (item) byTs.set(item.ts, item);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

async function fetchTipBlockHeight() {
  try {
    const res = await fetch('https://mempool.space/api/blocks/tip/height', {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const num = Number((await res.text()).trim());
      if (Number.isFinite(num) && num > 800000) {
        return { tipHeight: Math.floor(num), tipProvider: 'mempool.space' };
      }
    }
  } catch {
    // fallback to blockchain.info
  }

  try {
    const res = await fetch('https://blockchain.info/q/getblockcount', {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const num = Number((await res.text()).trim());
      if (Number.isFinite(num) && num > 800000) {
        return { tipHeight: Math.floor(num), tipProvider: 'blockchain.info' };
      }
    }
  } catch {
    // ignore
  }

  return { tipHeight: null, tipProvider: null };
}

async function fetchOkxWeeklyHistory() {
  const res1 = await fetch(
    'https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1W&limit=300',
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
  );
  if (!res1.ok) throw new Error(`OKX HTTP ${res1.status}`);
  const j1 = await res1.json();
  if (j1?.code !== '0' || !Array.isArray(j1?.data) || j1.data.length === 0) {
    throw new Error('OKX empty');
  }

  let parsed = dedupeAndSortCandles(j1.data.map(parseOkxCandle));
  if (parsed.length > 0) {
    const oldestTs = parsed[0].ts;
    try {
      const res2 = await fetch(
        `https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=1W&after=${oldestTs}&limit=300`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
      );
      if (res2.ok) {
        const j2 = await res2.json();
        if (j2?.code === '0' && Array.isArray(j2?.data) && j2.data.length > 0) {
          parsed = dedupeAndSortCandles([...parsed, ...j2.data.map(parseOkxCandle)]);
        }
      }
    } catch {
      // ignore older page failure; still keep page 1
    }
  }

  if (parsed.length === 0) throw new Error('OKX no valid weekly candles');
  return { candles: parsed, candleProvider: 'OKX' };
}

async function fetchBinanceWeeklyHistory() {
  const res = await fetch(
    'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1w&limit=1000',
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5500) }
  );
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Binance empty');
  const parsed = dedupeAndSortCandles(rows.map(parseOkxCandle));
  if (parsed.length === 0) throw new Error('Binance no valid weekly candles');
  return { candles: parsed, candleProvider: 'Binance' };
}

async function fetchWeeklyCandles() {
  try {
    return await fetchOkxWeeklyHistory();
  } catch {
    // fallback to Binance spot weekly klines
  }
  try {
    return await fetchBinanceWeeklyHistory();
  } catch {
    return { candles: [], candleProvider: null };
  }
}

export default async function handler(req, res) {
  const isForce = String(req?.query?.force || '') === '1';

  const [tipMeta, candleMeta] = await Promise.all([
    fetchTipBlockHeight(),
    fetchWeeklyCandles(),
  ]);

  const ok = Boolean(tipMeta.tipHeight || candleMeta.candles.length > 0);
  res.setHeader(
    'Cache-Control',
    !ok || isForce ? 'no-store' : 'public, s-maxage=120, stale-while-revalidate=300'
  );

  return res.status(200).json({
    ok,
    tipHeight: tipMeta.tipHeight,
    tipTimestampMs: Date.now(),
    tipProvider: tipMeta.tipProvider,
    candles: candleMeta.candles,
    candleProvider: candleMeta.candleProvider,
    fetchedAt: new Date().toISOString(),
  });
}
