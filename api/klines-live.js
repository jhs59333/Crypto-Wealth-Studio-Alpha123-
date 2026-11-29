const SUPPORTED_COINS = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];
const BATCH_SIZE = 3;
const BATCH_DELAY_MS = 120;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeBar(rawBar) {
  const s = String(rawBar || '1D').trim().toUpperCase();
  return s === '4H' ? '4H' : '1D';
}

function normalizeLimit(rawLimit) {
  const n = Number(rawLimit);
  if (!Number.isFinite(n)) return 90;
  return Math.max(30, Math.min(200, Math.trunc(n)));
}

function parseCandleTuple(row) {
  if (!Array.isArray(row) || row.length < 6) return null;
  const ts = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  const volume = Number(row[5]);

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

  return {
    ts,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
  };
}

function sortAndDedupeCandles(candles) {
  const byTs = new Map();
  for (const c of candles) {
    if (c) byTs.set(c.ts, c);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

async function fetchOkxCandles(symbol, bar, limit) {
  const url = `https://www.okx.com/api/v5/market/candles?instId=${symbol}-USDT&bar=${bar}&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OKX HTTP ${res.status}`);
  const json = await res.json();
  if (json?.code !== '0' || !Array.isArray(json?.data) || json.data.length === 0) {
    throw new Error(`OKX empty or error code for ${symbol}`);
  }

  const parsed = sortAndDedupeCandles(json.data.map(parseCandleTuple));
  if (parsed.length === 0) throw new Error(`OKX no valid candles for ${symbol}`);

  return {
    symbol,
    provider: 'OKX',
    candles: parsed.slice(-limit),
  };
}

async function fetchBinanceCandles(symbol, bar, limit) {
  const interval = bar === '4H' ? '4h' : '1d';
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}USDT&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json) || json.length === 0) {
    throw new Error(`Binance empty for ${symbol}`);
  }

  const parsed = sortAndDedupeCandles(json.map(parseCandleTuple));
  if (parsed.length === 0) throw new Error(`Binance no valid candles for ${symbol}`);

  return {
    symbol,
    provider: 'Binance',
    candles: parsed.slice(-limit),
  };
}

async function fetchCoinCandles(symbol, bar, limit) {
  try {
    return await fetchOkxCandles(symbol, bar, limit);
  } catch {
    // fallback to Binance spot klines
  }
  try {
    return await fetchBinanceCandles(symbol, bar, limit);
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  const bar = normalizeBar(req?.query?.bar);
  const limit = normalizeLimit(req?.query?.limit);
  const rawSymbol = String(req?.query?.symbol || 'ALL').trim().toUpperCase();
  const isForce = String(req?.query?.force || '') === '1';

  const targetSymbols =
    !rawSymbol || rawSymbol === 'ALL'
      ? SUPPORTED_COINS
      : SUPPORTED_COINS.includes(rawSymbol)
        ? [rawSymbol]
        : [];

  const coins = {};

  for (let i = 0; i < targetSymbols.length; i += BATCH_SIZE) {
    if (i > 0) {
      await sleep(BATCH_DELAY_MS);
    }
    const batch = targetSymbols.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(batch.map((sym) => fetchCoinCandles(sym, bar, limit)));
    for (const item of results) {
      if (item && item.candles.length > 0) {
        coins[item.symbol] = item;
      }
    }
  }

  const ok = Object.keys(coins).length > 0;
  res.setHeader(
    'Cache-Control',
    !ok || isForce ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=600'
  );

  return res.status(200).json({
    ok,
    bar,
    limit,
    fetchedAt: new Date().toISOString(),
    coins,
  });
}
