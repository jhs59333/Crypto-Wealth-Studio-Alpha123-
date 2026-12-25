const SUPPORTED_COINS = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];
const DUAL_COINS = ['BTC', 'ETH'];
const BATCH_SIZE = 3;
const BATCH_DELAY_MS = 120;
const CST_OFFSET_MS = 8 * 3600 * 1000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeBar(rawBar) {
  const s = String(rawBar || '1D').trim().toUpperCase();
  if (s === '4H') return '4H';
  if (s === '1H') return '1H';
  if (s === '1W') return '1W';
  if (s === '1M') return '1m';
  return '1D';
}

function toBinanceInterval(bar) {
  if (bar === '4H') return '4h';
  if (bar === '1H') return '1h';
  if (bar === '1W') return '1w';
  if (bar === '1m' || bar === '1M') return '1m';
  return '1d';
}

function normalizeLimit(rawLimit) {
  const n = Number(rawLimit);
  if (!Number.isFinite(n)) return 90;
  return Math.max(20, Math.min(200, Math.trunc(n)));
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

async function fetchOkxCandles(symbol, bar, limit, queryExtra = '') {
  const okxBar = bar === '1M' ? '1m' : bar === '1W' ? '1Wutc' : bar;
  const url = `https://www.okx.com/api/v5/market/candles?instId=${symbol}-USDT&bar=${okxBar}&limit=${limit}${queryExtra}`;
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

async function fetchOkxHistoryCandles(symbol, bar, limit, queryExtra = '') {
  const okxBar = bar === '1M' ? '1m' : bar === '1W' ? '1Wutc' : bar;
  const url = `https://www.okx.com/api/v5/market/history-candles?instId=${symbol}-USDT&bar=${okxBar}&limit=${limit}${queryExtra}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OKX history HTTP ${res.status}`);
  const json = await res.json();
  if (json?.code !== '0' || !Array.isArray(json?.data) || json.data.length === 0) {
    throw new Error(`OKX history empty for ${symbol}`);
  }
  const parsed = sortAndDedupeCandles(json.data.map(parseCandleTuple));
  if (parsed.length === 0) throw new Error(`OKX history no valid candles for ${symbol}`);
  return {
    symbol,
    provider: 'OKX',
    candles: parsed.slice(-limit),
  };
}

const BINANCE_KLINES_ENDPOINTS = [
  'https://data-api.binance.vision/api/v3/klines',
  'https://api.binance.com/api/v3/klines',
];

async function fetchBinanceCandles(symbol, bar, limit, queryExtra = '') {
  const interval = toBinanceInterval(bar);
  let lastError = null;

  for (const endpoint of BINANCE_KLINES_ENDPOINTS) {
    try {
      const url = `${endpoint}?symbol=${symbol}USDT&interval=${interval}&limit=${limit}${queryExtra}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        lastError = new Error(`Binance HTTP ${res.status}`);
        continue;
      }
      const json = await res.json();
      if (!Array.isArray(json) || json.length === 0) {
        lastError = new Error(`Binance empty for ${symbol}`);
        continue;
      }

      const parsed = sortAndDedupeCandles(json.map(parseCandleTuple));
      if (parsed.length === 0) {
        lastError = new Error(`Binance no valid candles for ${symbol}`);
        continue;
      }

      return {
        symbol,
        provider: 'Binance',
        candles: parsed.slice(-limit),
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error(`Binance failed for ${symbol}`);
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

function parseSettlementWindow(settlementDate) {
  const raw = String(settlementDate || '').trim();
  const match = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(raw);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    y < 2020 ||
    y > 2099 ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31
  ) {
    return null;
  }
  const checkDate = new Date(Date.UTC(y, m - 1, d));
  if (
    checkDate.getUTCFullYear() !== y ||
    checkDate.getUTCMonth() !== m - 1 ||
    checkDate.getUTCDate() !== d
  ) {
    return null;
  }
  const startMs = Date.UTC(y, m - 1, d, 15, 30, 0, 0) - CST_OFFSET_MS;
  const endMs = Date.UTC(y, m - 1, d, 16, 0, 0, 0) - CST_OFFSET_MS;
  return {
    settlementDate: `${match[1]}-${match[2]}-${match[3]}`,
    startMs,
    endMs,
  };
}

async function handleDualMode(req, res, isForce) {
  const specs = [
    { symbol: 'BTC', bar: '1H', limit: 72 },
    { symbol: 'BTC', bar: '4H', limit: 60 },
    { symbol: 'BTC', bar: '1D', limit: 30 },
    { symbol: 'ETH', bar: '1H', limit: 72 },
    { symbol: 'ETH', bar: '4H', limit: 60 },
    { symbol: 'ETH', bar: '1D', limit: 30 },
  ];

  const startedAtMs = Date.now();
  const BUDGET_MS = 7500;
  const coins = { BTC: {}, ETH: {} };
  for (let i = 0; i < specs.length; i += BATCH_SIZE) {
    if (Date.now() - startedAtMs > BUDGET_MS) break;
    if (i > 0) await sleep(BATCH_DELAY_MS);
    const batch = specs.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (item) => {
        const data = await fetchCoinCandles(item.symbol, item.bar, item.limit);
        return { ...item, data };
      })
    );
    for (const r of results) {
      if (r.data && r.data.candles.length > 0) {
        coins[r.symbol][r.bar] = r.data;
      }
    }
  }

  const ok =
    Object.keys(coins.BTC).length > 0 || Object.keys(coins.ETH).length > 0;
  res.setHeader(
    'Cache-Control',
    !ok || isForce ? 'no-store' : 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'
  );
  return res.status(200).json({
    ok,
    mode: 'dual',
    fetchedAt: new Date().toISOString(),
    coins,
  });
}

async function handleTwapMode(req, res, isForce) {
  const sym = String(req?.query?.symbol || '').trim().toUpperCase();
  const win = parseSettlementWindow(req?.query?.settlementDate);

  if (!DUAL_COINS.includes(sym) || !win) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({
      ok: false,
      mode: 'twap',
      error: 'Invalid symbol (BTC/ETH) or settlementDate (YYYY-MM-DD)',
    });
  }

  if (Date.now() < win.endMs) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      mode: 'twap',
      symbol: sym,
      settlementDate: win.settlementDate,
      pending: true,
      windowLabel: '15:30–16:00 CST',
      fetchedAt: new Date().toISOString(),
    });
  }

  const extraOkx = `&after=${win.endMs + 60000}`;
  let source = null;
  let windowCandles = [];

  const filterWindow = (list) =>
    (Array.isArray(list) ? list : []).filter((c) => c.ts >= win.startMs && c.ts < win.endMs);

  try {
    const res1 = await fetchOkxCandles(sym, '1m', 60, extraOkx);
    const filtered = filterWindow(res1.candles);
    if (filtered.length >= 10) {
      source = res1.provider;
      windowCandles = filtered;
    }
  } catch {
    // try OKX history-candles
  }

  if (windowCandles.length < 10) {
    try {
      const resHist = await fetchOkxHistoryCandles(sym, '1m', 60, extraOkx);
      const filtered = filterWindow(resHist.candles);
      if (filtered.length >= 10) {
        source = `${resHist.provider} History`;
        windowCandles = filtered;
      }
    } catch {
      // try Binance spot 1m klines
    }
  }

  if (windowCandles.length < 10) {
    try {
      const resBin = await fetchBinanceCandles(
        sym,
        '1m',
        35,
        `&startTime=${win.startMs}&endTime=${win.endMs - 1}`
      );
      const filtered = filterWindow(resBin.candles);
      if (filtered.length > 0) {
        source = resBin.provider;
        windowCandles = filtered;
      }
    } catch {
      // ignore
    }
  }

  if (windowCandles.length === 0) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      mode: 'twap',
      symbol: sym,
      settlementDate: win.settlementDate,
      windowLabel: '15:30–16:00 CST',
      candleCount: 0,
      fetchedAt: new Date().toISOString(),
    });
  }

  let sumClose = 0;
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of windowCandles) {
    sumClose += c.close;
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }
  const twapPrice = sumClose / windowCandles.length;

  res.setHeader(
    'Cache-Control',
    isForce ? 'no-store' : 'public, max-age=0, s-maxage=3600, stale-while-revalidate=7200'
  );
  return res.status(200).json({
    ok: true,
    mode: 'twap',
    symbol: sym,
    settlementDate: win.settlementDate,
    windowLabel: '15:30–16:00 CST',
    twapPrice,
    minPrice,
    maxPrice,
    candleCount: windowCandles.length,
    provider: source || 'Unknown',
    fetchedAt: new Date().toISOString(),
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

  const mode = String(req?.query?.mode || '').trim().toLowerCase();
  const isForce = String(req?.query?.force || '') === '1';

  try {
    if (mode === 'dual') {
      return await handleDualMode(req, res, isForce);
    }
    if (mode === 'twap') {
      return await handleTwapMode(req, res, isForce);
    }

    const bar = normalizeBar(req?.query?.bar);
    const limit = normalizeLimit(req?.query?.limit);
    const rawSymbol = String(req?.query?.symbol || 'ALL').trim().toUpperCase();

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
      !ok || isForce ? 'no-store' : 'public, max-age=0, s-maxage=30, stale-while-revalidate=60'
    );

    return res.status(200).json({
      ok,
      bar,
      limit,
      fetchedAt: new Date().toISOString(),
      coins,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      mode: mode || 'spot',
      fetchedAt: new Date().toISOString(),
      coins: {},
      error: err?.message || 'Failed to fetch klines',
    });
  }
}
