import { CST_OFFSET_MS } from './dualInvestEngine.js';

export const DUAL_TWAP_CACHE_KEY = 'cws_v17_dual_twap_cache';

export function readDualTwapCache() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DUAL_TWAP_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeDualTwapCache(nextMap) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DUAL_TWAP_CACHE_KEY, JSON.stringify(nextMap));
  } catch {
    // ignore storage errors
  }
}

/**
 * Fetch 15:30–16:00 CST 30-minute TWAP settlement price for BTC/ETH on a given date (`YYYY-MM-DD`).
 * Tries `/api/klines-live?mode=twap` first (with content-type JSON check) and falls back to
 * Binance Spot 1m klines directly in local dev or degraded proxy environments.
 */
export async function fetchSettlementTwapPrice(symbol, settlementDate) {
  try {
    const res = await fetch(
      `/api/klines-live?mode=twap&symbol=${encodeURIComponent(symbol)}&settlementDate=${encodeURIComponent(settlementDate)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json();
      if (json?.ok && Number.isFinite(Number(json.twapPrice))) {
        return json;
      }
    }
  } catch {
    // fallback to direct Binance 1m klines
  }

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(settlementDate || ''));
  if (!m) return null;
  const startMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 15, 30, 0, 0) - CST_OFFSET_MS;
  const endMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 16, 0, 0, 0) - CST_OFFSET_MS;
  if (Date.now() < endMs) return null;

  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}USDT&interval=1m&startTime=${startMs}&endTime=${endMs - 1}&limit=35`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    let sumClose = 0;
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let count = 0;
    for (const r of rows) {
      const ts = Number(r[0]);
      const h = Number(r[2]);
      const l = Number(r[3]);
      const c = Number(r[4]);
      if (ts >= startMs && ts < endMs && Number.isFinite(c) && c > 0) {
        sumClose += c;
        if (Number.isFinite(l) && l < minPrice) minPrice = l;
        if (Number.isFinite(h) && h > maxPrice) maxPrice = h;
        count += 1;
      }
    }
    if (count === 0) return null;
    return {
      ok: true,
      mode: 'twap',
      symbol,
      settlementDate,
      windowLabel: '15:30–16:00 CST',
      twapPrice: sumClose / count,
      minPrice: Number.isFinite(minPrice) ? minPrice : sumClose / count,
      maxPrice: Number.isFinite(maxPrice) ? maxPrice : sumClose / count,
      candleCount: count,
      provider: 'Binance Direct',
    };
  } catch {
    return null;
  }
}
