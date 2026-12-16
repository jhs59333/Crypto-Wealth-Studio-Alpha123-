export const FORCE_REALTIME_SYNC_EVENT = 'cws-force-realtime-sync';
export const MACRO_LIVE_UPDATED_EVENT = 'cws-macro-live-updated';

/**
 * Safe visibility check across browser & Node SSR environments.
 */
export function isPageVisible() {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

export function broadcastForceRealtimeSync(reason = 'manual') {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(FORCE_REALTIME_SYNC_EVENT, {
        detail: { ts: Date.now(), reason },
      })
    );
  } catch {
    // ignore environments without CustomEvent dispatch
  }
}

export function broadcastMacroLiveUpdated(payload) {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(MACRO_LIVE_UPDATED_EVENT, {
        detail: payload ?? null,
      })
    );
  } catch {
    // ignore environments without CustomEvent dispatch
  }
}

/**
 * Purely merges a 1-second live spot price into the latest candle's close/high/low
 * without mutating the source array.
 */
export function mergeLivePriceIntoLatestCandle(candles, livePrice) {
  if (!Array.isArray(candles) || candles.length === 0) return candles;
  const price = Number(livePrice);
  if (!Number.isFinite(price) || price <= 0) return candles;

  const lastIdx = candles.length - 1;
  const last = candles[lastIdx];
  if (!last || !Number.isFinite(Number(last.close))) return candles;

  const prevHigh = Number.isFinite(Number(last.high)) ? Number(last.high) : price;
  const prevLow = Number.isFinite(Number(last.low)) ? Number(last.low) : price;

  if (last.close === price && prevHigh >= price && prevLow <= price) {
    return candles;
  }

  const next = candles.slice();
  next[lastIdx] = {
    ...last,
    close: price,
    high: Math.max(prevHigh, price),
    low: Math.min(prevLow, price),
  };
  return next;
}
