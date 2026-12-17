const MAJOR_SYMBOLS = [
  { symbol: 'BTC', instId: 'BTC-USDT-SWAP', ccy: 'BTC' },
  { symbol: 'ETH', instId: 'ETH-USDT-SWAP', ccy: 'ETH' },
];

const ALL_SYMBOLS = [
  ...MAJOR_SYMBOLS,
  { symbol: 'ADA', instId: 'ADA-USDT-SWAP', ccy: 'ADA' },
  { symbol: 'ONDO', instId: 'ONDO-USDT-SWAP', ccy: 'ONDO' },
  { symbol: 'HBAR', instId: 'HBAR-USDT-SWAP', ccy: 'HBAR' },
  { symbol: 'LINK', instId: 'LINK-USDT-SWAP', ccy: 'LINK' },
];

const BATCH_SIZE = 3;
const BATCH_DELAY_MS = 150;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toFiniteOrNull(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function safeIsoFromMs(ms) {
  const n = toFiniteOrNull(ms);
  if (n === null || n <= 0 || n >= 8.64e15) return '';
  return new Date(n).toISOString();
}

function computeAnnualizedPct(fundingRatePct, fundingIntervalHours = 8) {
  if (!Number.isFinite(fundingRatePct)) return null;
  const interval =
    Number.isFinite(fundingIntervalHours) && fundingIntervalHours > 0
      ? fundingIntervalHours
      : 8;
  return fundingRatePct * (24 / interval) * 365;
}

export function classifyFundingRisk(fundingRatePct) {
  const rate = toFiniteOrNull(fundingRatePct);
  if (rate === null) {
    return { level: 'unknown', label: '數據不足', tone: 'muted' };
  }
  if (rate >= 0.03) {
    return { level: 'overheated', label: '過熱防插針', tone: 'negative' };
  }
  if (rate < 0) {
    return { level: 'squeeze', label: '空頭擁擠・接針高勝率', tone: 'positive' };
  }
  return { level: 'neutral', label: '中性槓桿', tone: 'info' };
}

async function fetchBinanceFuturesAll(targetSymbols) {
  const coins = {};
  try {
    const [premRes, infoRes] = await Promise.allSettled([
      fetch('https://fapi.binance.com/fapi/v1/premiumIndex', {
        signal: AbortSignal.timeout(4500),
      }),
      fetch('https://fapi.binance.com/fapi/v1/fundingInfo', {
        signal: AbortSignal.timeout(4500),
      }),
    ]);

    if (premRes.status !== 'fulfilled' || !premRes.value.ok) {
      return coins;
    }

    const premRows = await premRes.value.json();
    if (!Array.isArray(premRows) || premRows.length === 0) {
      return coins;
    }

    const premByPair = {};
    for (const row of premRows) {
      if (row?.symbol) premByPair[String(row.symbol).toUpperCase()] = row;
    }

    const intervalByPair = {};
    if (infoRes.status === 'fulfilled' && infoRes.value.ok) {
      try {
        const infoRows = await infoRes.value.json();
        if (Array.isArray(infoRows)) {
          for (const row of infoRows) {
            const iv = toFiniteOrNull(row?.fundingIntervalHours);
            if (row?.symbol && iv !== null && iv > 0) {
              intervalByPair[String(row.symbol).toUpperCase()] = iv;
            }
          }
        }
      } catch {
        // default to 8H
      }
    }

    await Promise.all(
      targetSymbols.map(async ({ symbol }) => {
        const pair = `${symbol}USDT`;
        const pRow = premByPair[pair];
        if (!pRow) return;

        const rawRate = toFiniteOrNull(pRow.lastFundingRate);
        const fundingRatePct = rawRate !== null ? rawRate * 100 : null;
        const markPrice = toFiniteOrNull(pRow.markPrice);
        const indexPrice = toFiniteOrNull(pRow.indexPrice);
        const rawNextFundingMs = toFiniteOrNull(pRow.nextFundingTime);
        const nextFundingTimeMs =
          rawNextFundingMs !== null && rawNextFundingMs > 0 && rawNextFundingMs < 8.64e15
            ? rawNextFundingMs
            : null;
        const fundingIntervalHours = intervalByPair[pair] ?? 8;

        const [oiRes, lsRes] = await Promise.allSettled([
          fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${pair}`, {
            signal: AbortSignal.timeout(4000),
          }),
          fetch(
            `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${pair}&period=5m&limit=1`,
            { signal: AbortSignal.timeout(4000) }
          ),
        ]);

        let openInterestCoin = null;
        let openInterestUsd = null;
        if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
          try {
            const oj = await oiRes.value.json();
            const oi = toFiniteOrNull(oj?.openInterest);
            if (oi !== null && oi > 0) {
              openInterestCoin = oi;
              if (markPrice !== null && markPrice > 0) {
                openInterestUsd = oi * markPrice;
              }
            }
          } catch {
            // ignore OI JSON error
          }
        }

        let longShortRatio = null;
        if (lsRes.status === 'fulfilled' && lsRes.value.ok) {
          try {
            const lj = await lsRes.value.json();
            const ratio = toFiniteOrNull(Array.isArray(lj) ? lj[0]?.longShortRatio : null);
            if (ratio !== null && ratio > 0) {
              longShortRatio = ratio;
            }
          } catch {
            // ignore L/S JSON error
          }
        }

        if (fundingRatePct === null && openInterestCoin === null) return;
        coins[symbol] = {
          symbol,
          provider: 'Binance Futures',
          fundingRatePct,
          fundingIntervalHours,
          annualizedPct: computeAnnualizedPct(fundingRatePct, fundingIntervalHours),
          markPrice,
          indexPrice,
          nextFundingTimeMs,
          nextFundingTime: safeIsoFromMs(nextFundingTimeMs),
          openInterestUsd,
          openInterestCoin,
          longShortRatio,
          updatedAtMs: Date.now(),
          risk: classifyFundingRisk(fundingRatePct),
        };
      })
    );
  } catch {
    // return whatever succeeded; caller falls back to OKX
  }
  return coins;
}

async function fetchOkxDerivativesForCoin({ symbol, instId, ccy }) {
  const [frRes, oiRes, lsRes] = await Promise.allSettled([
    fetch(`https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }),
    fetch(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }),
    fetch(
      `https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${ccy}&period=5m`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
    ),
  ]);

  let fundingRatePct = null;
  let nextFundingTime = '';
  let nextFundingTimeMs = null;
  if (frRes.status === 'fulfilled' && frRes.value.ok) {
    try {
      const fj = await frRes.value.json();
      const row = fj?.data?.[0];
      const r = toFiniteOrNull(row?.fundingRate);
      if (row && r !== null) {
        fundingRatePct = r * 100;
        const nft = toFiniteOrNull(row?.nextFundingTime);
        if (nft !== null && nft > 0 && nft < 8.64e15) {
          nextFundingTimeMs = nft;
          nextFundingTime = safeIsoFromMs(nft);
        }
      }
    } catch {
      // ignore malformed funding JSON
    }
  }

  let openInterestUsd = null;
  let openInterestCoin = null;
  if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
    try {
      const oj = await oiRes.value.json();
      const row = oj?.data?.[0];
      const oiUsd = toFiniteOrNull(row?.oiUsd);
      const oiCcy = toFiniteOrNull(row?.oiCcy);
      if (oiUsd !== null && oiUsd > 0) openInterestUsd = oiUsd;
      if (oiCcy !== null && oiCcy > 0) openInterestCoin = oiCcy;
    } catch {
      // ignore malformed OI JSON
    }
  }

  let longShortRatio = null;
  if (lsRes.status === 'fulfilled' && lsRes.value.ok) {
    try {
      const lj = await lsRes.value.json();
      const first = Array.isArray(lj?.data) ? lj.data[0] : null;
      const rawRatio = Array.isArray(first) ? first[1] : first?.longShortRatio;
      const ratio = toFiniteOrNull(rawRatio);
      if (ratio !== null && ratio > 0) longShortRatio = ratio;
    } catch {
      // gracefully leave longShortRatio as null for smaller caps / empty rubik responses
    }
  }

  if (
    fundingRatePct === null &&
    openInterestUsd === null &&
    openInterestCoin === null &&
    longShortRatio === null
  ) {
    return null;
  }

  return {
    symbol,
    provider: 'OKX Public Futures',
    fundingRatePct,
    fundingIntervalHours: 8,
    annualizedPct: computeAnnualizedPct(fundingRatePct, 8),
    nextFundingTimeMs,
    nextFundingTime,
    openInterestUsd,
    openInterestCoin,
    longShortRatio,
    updatedAtMs: Date.now(),
    risk: classifyFundingRisk(fundingRatePct),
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
  const scope = String(req?.query?.scope || 'major').trim().toLowerCase() === 'all' ? 'all' : 'major';
  const targetSymbols = scope === 'all' ? ALL_SYMBOLS : MAJOR_SYMBOLS;

  try {
    const coins = {};
    const sourceSet = new Set();

    // Primary source: Binance USDⓈ-M Futures (matches user's Binance trading desk)
    const binanceCoins = await fetchBinanceFuturesAll(targetSymbols);
    for (const [sym, data] of Object.entries(binanceCoins)) {
      coins[sym] = data;
      sourceSet.add(data.provider);
    }

    // Fallback for any missing symbol (e.g. Vercel geo-restriction on fapi.binance.com)
    const missingSymbols = targetSymbols.filter((item) => !coins[item.symbol]);
    for (let i = 0; i < missingSymbols.length; i += BATCH_SIZE) {
      if (i > 0) {
        await sleep(BATCH_DELAY_MS);
      }
      const batch = missingSymbols.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(batch.map((item) => fetchOkxDerivativesForCoin(item)));
      for (const data of results) {
        if (data) {
          coins[data.symbol] = data;
          sourceSet.add(data.provider);
        }
      }
    }

    const sources = [...sourceSet];
    const ok = Object.keys(coins).length > 0;
    res.setHeader(
      'Cache-Control',
      isForce || !ok
        ? 'no-store'
        : 'public, max-age=0, s-maxage=15, stale-while-revalidate=30'
    );

    return res.status(200).json({
      ok,
      scope,
      fetchedAt: new Date().toISOString(),
      sources,
      coins,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      scope,
      fetchedAt: new Date().toISOString(),
      sources: [],
      coins: {},
      error: err?.message || 'Failed to fetch derivatives data',
    });
  }
}
