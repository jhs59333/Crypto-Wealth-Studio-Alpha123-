export const BINANCE_FUTURES_SYMBOLS = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];
export const DERIV_ALL_CACHE_KEY = 'cws_v17_derivatives_all_cache';
export const DERIV_ALL_AT_KEY = 'cws_v17_derivatives_all_at';

const SYMBOL_SET = new Set(BINANCE_FUTURES_SYMBOLS);

// Binance USDS-M Futures 2026+ Market Data routed path (/market/stream)
export const BINANCE_MARK_PRICE_WS_URL =
  'wss://fstream.binance.com/market/stream?streams=' +
  BINANCE_FUTURES_SYMBOLS.map((sym) => `${sym.toLowerCase()}usdt@markPrice@1s`).join('/');

/**
 * Coerce raw API/DOM values to a finite number, returning null for null/undefined/empty strings
 * instead of JavaScript's default `Number(null) === 0`.
 */
export function toFiniteNumberOrNull(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  if (typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function classifyFundingRisk(fundingRatePct) {
  const rate = toFiniteNumberOrNull(fundingRatePct);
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

export function computeAnnualizedFundingPct(fundingRatePct, fundingIntervalHours = 8) {
  const rate = toFiniteNumberOrNull(fundingRatePct);
  if (rate === null) return null;
  const rawInterval = toFiniteNumberOrNull(fundingIntervalHours);
  const interval = rawInterval !== null && rawInterval > 0 ? rawInterval : 8;
  return rate * (24 / interval) * 365;
}

/**
 * Parse a Binance Futures `@markPrice@1s` WebSocket frame (combined or raw)
 * into a normalized update for our tracked 6 symbols.
 */
export function parseBinanceMarkPriceWsMessage(rawMessage) {
  if (!rawMessage) return null;
  let parsed = rawMessage;
  if (typeof rawMessage === 'string') {
    try {
      parsed = JSON.parse(rawMessage);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const payload = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (payload?.e !== 'markPriceUpdate' || typeof payload?.s !== 'string') {
    return null;
  }

  const pair = payload.s.toUpperCase();
  if (!pair.endsWith('USDT')) return null;
  const symbol = pair.slice(0, -4);
  if (!SYMBOL_SET.has(symbol)) return null;

  const rawRate = toFiniteNumberOrNull(payload.r);
  const fundingRatePct = rawRate !== null ? rawRate * 100 : null;
  const markPrice = toFiniteNumberOrNull(payload.p);
  const indexPrice = toFiniteNumberOrNull(payload.i);
  const nextFundingTimeMs = toFiniteNumberOrNull(payload.T);
  const eventTimeMs = toFiniteNumberOrNull(payload.E) ?? Date.now();

  if (fundingRatePct === null && markPrice === null) {
    return null;
  }

  return {
    symbol,
    pair,
    fundingRatePct,
    markPrice: markPrice !== null && markPrice > 0 ? markPrice : null,
    indexPrice: indexPrice !== null && indexPrice > 0 ? indexPrice : null,
    nextFundingTimeMs: nextFundingTimeMs !== null && nextFundingTimeMs > 0 ? nextFundingTimeMs : null,
    nextFundingTime:
      nextFundingTimeMs !== null && nextFundingTimeMs > 0
        ? new Date(nextFundingTimeMs).toISOString()
        : '',
    eventTimeMs,
  };
}

/**
 * Purely merge a 1-second WebSocket markPrice update into an existing coin telemetry record
 * while preserving REST-populated OI coin quantity, Long/Short ratio, and funding interval hours.
 */
export function mergeWsMarkPriceIntoCoin(existingCoin, wsUpdate, intervalHoursMap = {}) {
  if (!wsUpdate || !wsUpdate.symbol) return existingCoin || null;
  const base = existingCoin && typeof existingCoin === 'object' ? existingCoin : {};
  const symbol = wsUpdate.symbol;

  const mappedInterval = toFiniteNumberOrNull(intervalHoursMap?.[symbol]);
  const existingInterval = toFiniteNumberOrNull(base.fundingIntervalHours);
  const fundingIntervalHours =
    mappedInterval !== null && mappedInterval > 0
      ? mappedInterval
      : existingInterval !== null && existingInterval > 0
      ? existingInterval
      : 8;

  const fundingRatePct =
    wsUpdate.fundingRatePct !== null && wsUpdate.fundingRatePct !== undefined
      ? wsUpdate.fundingRatePct
      : toFiniteNumberOrNull(base.fundingRatePct);

  const markPrice =
    wsUpdate.markPrice !== null && wsUpdate.markPrice > 0
      ? wsUpdate.markPrice
      : toFiniteNumberOrNull(base.markPrice);

  const openInterestCoin = toFiniteNumberOrNull(base.openInterestCoin);
  let openInterestUsd = toFiniteNumberOrNull(base.openInterestUsd);
  if (openInterestCoin !== null && openInterestCoin > 0 && markPrice !== null && markPrice > 0) {
    openInterestUsd = openInterestCoin * markPrice;
  }

  const nextFundingTimeMs =
    wsUpdate.nextFundingTimeMs !== null && wsUpdate.nextFundingTimeMs > 0
      ? wsUpdate.nextFundingTimeMs
      : toFiniteNumberOrNull(base.nextFundingTimeMs);

  const nextFundingTime =
    wsUpdate.nextFundingTime ||
    base.nextFundingTime ||
    (nextFundingTimeMs !== null ? new Date(nextFundingTimeMs).toISOString() : '');

  return {
    ...base,
    symbol,
    provider: 'Binance Futures WS',
    fundingRatePct,
    fundingIntervalHours,
    annualizedPct: computeAnnualizedFundingPct(fundingRatePct, fundingIntervalHours),
    markPrice,
    indexPrice: wsUpdate.indexPrice ?? toFiniteNumberOrNull(base.indexPrice),
    nextFundingTimeMs,
    nextFundingTime,
    openInterestCoin,
    openInterestUsd,
    longShortRatio: toFiniteNumberOrNull(base.longShortRatio),
    updatedAtMs: wsUpdate.eventTimeMs ?? Date.now(),
    risk: classifyFundingRisk(fundingRatePct),
  };
}

export function formatFundingCountdown(nextFundingTimeMs, nowMs = Date.now()) {
  const target = toFiniteNumberOrNull(nextFundingTimeMs);
  const current = toFiniteNumberOrNull(nowMs);
  if (target === null || target <= 0 || current === null) return '—';
  const diffSec = Math.max(0, Math.floor((target - current) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function fmtClockWithSeconds(tsMs) {
  const ms = toFiniteNumberOrNull(tsMs);
  if (ms === null || ms <= 0) return '';
  return new Date(ms).toLocaleTimeString('zh-TW', {
    timeZone: 'Asia/Taipei',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export async function fetchBinanceFuturesDirectSnapshot() {
  const [premRes, infoRes] = await Promise.allSettled([
    fetch('https://fapi.binance.com/fapi/v1/premiumIndex', {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    }),
    fetch('https://fapi.binance.com/fapi/v1/fundingInfo', {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    }),
  ]);

  if (premRes.status !== 'fulfilled' || !premRes.value.ok) {
    throw new Error('Binance Futures premiumIndex unavailable');
  }

  const premRows = await premRes.value.json();
  if (!Array.isArray(premRows) || premRows.length === 0) {
    throw new Error('Empty Binance Futures premiumIndex payload');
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
          const iv = toFiniteNumberOrNull(row?.fundingIntervalHours);
          if (row?.symbol && iv !== null && iv > 0) {
            intervalByPair[String(row.symbol).toUpperCase()] = iv;
          }
        }
      }
    } catch {
      // fallback to default 8H interval
    }
  }

  const coins = {};
  const intervalMap = {};

  await Promise.all(
    BINANCE_FUTURES_SYMBOLS.map(async (symbol) => {
      const pair = `${symbol}USDT`;
      const pRow = premByPair[pair];
      if (!pRow) return;

      const rawRate = toFiniteNumberOrNull(pRow.lastFundingRate);
      const fundingRatePct = rawRate !== null ? rawRate * 100 : null;
      const markPrice = toFiniteNumberOrNull(pRow.markPrice);
      const indexPrice = toFiniteNumberOrNull(pRow.indexPrice);
      const nextFundingTimeMs = toFiniteNumberOrNull(pRow.nextFundingTime);
      const fundingIntervalHours = intervalByPair[pair] ?? 8;
      intervalMap[symbol] = fundingIntervalHours;

      const [oiRes, lsRes] = await Promise.allSettled([
        fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${pair}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(4500),
        }),
        fetch(
          `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${pair}&period=5m&limit=1`,
          {
            cache: 'no-store',
            signal: AbortSignal.timeout(4500),
          }
        ),
      ]);

      let openInterestCoin = null;
      let openInterestUsd = null;
      if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
        try {
          const oj = await oiRes.value.json();
          const oi = toFiniteNumberOrNull(oj?.openInterest);
          if (oi !== null && oi > 0) {
            openInterestCoin = oi;
            if (markPrice !== null && markPrice > 0) {
              openInterestUsd = oi * markPrice;
            }
          }
        } catch {
          // ignore OI parse failure
        }
      }

      let longShortRatio = null;
      if (lsRes.status === 'fulfilled' && lsRes.value.ok) {
        try {
          const lj = await lsRes.value.json();
          const first = Array.isArray(lj) ? lj[0] : null;
          const ratio = toFiniteNumberOrNull(first?.longShortRatio);
          if (ratio !== null && ratio > 0) {
            longShortRatio = ratio;
          }
        } catch {
          // ignore L/S parse failure
        }
      }

      if (fundingRatePct !== null || openInterestUsd !== null) {
        coins[symbol] = {
          symbol,
          provider: 'Binance Futures',
          fundingRatePct,
          fundingIntervalHours,
          annualizedPct: computeAnnualizedFundingPct(fundingRatePct, fundingIntervalHours),
          markPrice,
          indexPrice,
          nextFundingTimeMs,
          nextFundingTime: nextFundingTimeMs ? new Date(nextFundingTimeMs).toISOString() : '',
          openInterestCoin,
          openInterestUsd,
          longShortRatio,
          updatedAtMs: Date.now(),
          risk: classifyFundingRisk(fundingRatePct),
        };
      }
    })
  );

  if (Object.keys(coins).length === 0) {
    throw new Error('No Binance Futures symbols resolved');
  }

  return {
    ok: true,
    scope: 'all',
    fetchedAt: new Date().toISOString(),
    sources: ['Binance Futures'],
    intervalMap,
    coins,
  };
}

export async function fetchOkxDirectFallbackSnapshot() {
  const coins = {};
  await Promise.all(
    BINANCE_FUTURES_SYMBOLS.map(async (symbol) => {
      const instId = `${symbol}-USDT-SWAP`;
      try {
        const [frRes, oiRes] = await Promise.allSettled([
          fetch(`https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(4500),
          }),
          fetch(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(4500),
          }),
        ]);
        let fundingRatePct = null;
        let nextFundingTimeMs = null;
        let openInterestUsd = null;
        if (frRes.status === 'fulfilled' && frRes.value.ok) {
          const fj = await frRes.value.json();
          const row = fj?.data?.[0];
          const r = toFiniteNumberOrNull(row?.fundingRate);
          if (r !== null) fundingRatePct = r * 100;
          const nft = toFiniteNumberOrNull(row?.nextFundingTime);
          if (nft !== null && nft > 0) nextFundingTimeMs = nft;
        }
        if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
          const oj = await oiRes.value.json();
          const oi = toFiniteNumberOrNull(oj?.data?.[0]?.oiUsd);
          if (oi !== null && oi > 0) openInterestUsd = oi;
        }
        if (fundingRatePct !== null || openInterestUsd !== null) {
          coins[symbol] = {
            symbol,
            provider: 'OKX Public Direct',
            fundingRatePct,
            fundingIntervalHours: 8,
            annualizedPct: computeAnnualizedFundingPct(fundingRatePct, 8),
            nextFundingTimeMs,
            nextFundingTime: nextFundingTimeMs ? new Date(nextFundingTimeMs).toISOString() : '',
            openInterestUsd,
            longShortRatio: null,
            updatedAtMs: Date.now(),
            risk: classifyFundingRisk(fundingRatePct),
          };
        }
      } catch {
        // ignore coin failure
      }
    })
  );

  if (Object.keys(coins).length === 0) {
    throw new Error('Empty OKX fallback derivatives payload');
  }

  return {
    ok: true,
    scope: 'all',
    fetchedAt: new Date().toISOString(),
    sources: ['OKX Public Direct'],
    intervalMap: {},
    coins,
  };
}
