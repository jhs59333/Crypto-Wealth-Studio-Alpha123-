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

export function classifyFundingRisk(fundingRatePct) {
  if (!Number.isFinite(fundingRatePct)) {
    return { level: 'unknown', label: '數據不足', tone: 'muted' };
  }
  if (fundingRatePct >= 0.03) {
    return { level: 'overheated', label: '過熱防插針', tone: 'negative' };
  }
  if (fundingRatePct < 0) {
    return { level: 'squeeze', label: '空頭擁擠・接針高勝率', tone: 'positive' };
  }
  return { level: 'neutral', label: '中性槓桿', tone: 'info' };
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
  if (frRes.status === 'fulfilled' && frRes.value.ok) {
    try {
      const fj = await frRes.value.json();
      const row = fj?.data?.[0];
      const r = Number(row?.fundingRate);
      if (row && Number.isFinite(r)) {
        fundingRatePct = r * 100;
        nextFundingTime = row?.nextFundingTime
          ? new Date(Number(row.nextFundingTime)).toISOString()
          : '';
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
      const oiUsd = Number(row?.oiUsd);
      const oiCcy = Number(row?.oiCcy);
      if (Number.isFinite(oiUsd) && oiUsd > 0) openInterestUsd = oiUsd;
      if (Number.isFinite(oiCcy) && oiCcy > 0) openInterestCoin = oiCcy;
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
      const ratio =
        rawRatio !== null && rawRatio !== undefined && String(rawRatio).trim() !== ''
          ? Number(rawRatio)
          : NaN;
      if (Number.isFinite(ratio) && ratio > 0) longShortRatio = ratio;
    } catch {
      // gracefully leave longShortRatio as null for smaller caps / empty rubik responses
    }
  }

  if (fundingRatePct === null && openInterestUsd === null && longShortRatio === null) {
    return null;
  }

  const annualizedPct = fundingRatePct !== null ? fundingRatePct * 3 * 365 : null;
  return {
    symbol,
    provider: 'OKX Public Futures',
    fundingRatePct,
    annualizedPct,
    nextFundingTime,
    openInterestUsd,
    openInterestCoin,
    longShortRatio,
    risk: classifyFundingRisk(fundingRatePct),
  };
}

async function fetchBinanceFuturesFallback({ symbol }) {
  const pair = `${symbol}USDT`;
  const [premRes, oiRes] = await Promise.allSettled([
    fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${pair}`, {
      signal: AbortSignal.timeout(4500),
    }),
    fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${pair}`, {
      signal: AbortSignal.timeout(4500),
    }),
  ]);

  let fundingRatePct = null;
  let markPrice = null;
  let nextFundingTime = '';
  if (premRes.status === 'fulfilled' && premRes.value.ok) {
    const pj = await premRes.value.json();
    const r = Number(pj?.lastFundingRate);
    const mp = Number(pj?.markPrice);
    if (Number.isFinite(r)) fundingRatePct = r * 100;
    if (Number.isFinite(mp) && mp > 0) markPrice = mp;
    if (pj?.nextFundingTime) nextFundingTime = new Date(Number(pj.nextFundingTime)).toISOString();
  }

  let openInterestCoin = null;
  let openInterestUsd = null;
  if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
    const oj = await oiRes.value.json();
    const oi = Number(oj?.openInterest);
    if (Number.isFinite(oi) && oi > 0) {
      openInterestCoin = oi;
      if (markPrice) openInterestUsd = oi * markPrice;
    }
  }

  if (fundingRatePct === null && openInterestCoin === null) return null;
  return {
    symbol,
    provider: 'Binance Futures',
    fundingRatePct,
    annualizedPct: fundingRatePct !== null ? fundingRatePct * 3 * 365 : null,
    nextFundingTime,
    openInterestUsd,
    openInterestCoin,
    longShortRatio: null,
    risk: classifyFundingRisk(fundingRatePct),
  };
}

async function fetchCoinDerivatives(item) {
  try {
    const okxData = await fetchOkxDerivativesForCoin(item);
    if (okxData) return okxData;
  } catch {
    // fallback below
  }
  try {
    return await fetchBinanceFuturesFallback(item);
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  const isForce = String(req?.query?.force || '') === '1';
  const scope = String(req?.query?.scope || 'major').trim().toLowerCase() === 'all' ? 'all' : 'major';
  const targetSymbols = scope === 'all' ? ALL_SYMBOLS : MAJOR_SYMBOLS;

  const coins = {};
  const sourceSet = new Set();

  for (let i = 0; i < targetSymbols.length; i += BATCH_SIZE) {
    if (i > 0) {
      await sleep(BATCH_DELAY_MS);
    }
    const batch = targetSymbols.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(batch.map((item) => fetchCoinDerivatives(item)));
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
    isForce || !ok ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=600'
  );

  return res.status(200).json({
    ok,
    scope,
    fetchedAt: new Date().toISOString(),
    sources,
    coins,
  });
}
