export const CURRENCY_PREFS_KEY = 'cws_v17_currency_prefs';
export const FX_CACHE_KEY = 'cws_v17_fx_cache';
export const CURRENCY_UPDATED_EVENT = 'cws-currency-updated';

const FX_TTL_MS = 6 * 60 * 60 * 1000;

export function createDefaultCurrencyPrefs() {
  return {
    currency: 'USD',
    usdTwdRate: 32.5,
    autoRate: true,
    rateUpdatedAt: '',
  };
}

export function normalizeCurrencyPrefs(raw) {
  const defaults = createDefaultCurrencyPrefs();
  if (!raw || typeof raw !== 'object') return defaults;
  const currency = raw.currency === 'TWD' ? 'TWD' : 'USD';
  const rateNum = Number(raw.usdTwdRate);
  return {
    currency,
    usdTwdRate: Number.isFinite(rateNum) && rateNum > 10 && rateNum < 100 ? rateNum : defaults.usdTwdRate,
    autoRate: raw.autoRate !== false,
    rateUpdatedAt: typeof raw.rateUpdatedAt === 'string' ? raw.rateUpdatedAt : '',
  };
}

export function readCurrencyPrefs() {
  try {
    const raw = localStorage.getItem(CURRENCY_PREFS_KEY);
    if (raw) {
      return normalizeCurrencyPrefs(JSON.parse(raw));
    }
  } catch {
    // ignore malformed prefs
  }
  return createDefaultCurrencyPrefs();
}

export function saveCurrencyPrefs(patch) {
  const next = normalizeCurrencyPrefs({ ...readCurrencyPrefs(), ...(patch || {}) });
  try {
    localStorage.setItem(CURRENCY_PREFS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CURRENCY_UPDATED_EVENT, { detail: next }));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export async function fetchLiveUsdTwdRate(force = false) {
  const current = readCurrencyPrefs();
  if (!force) {
    try {
      const cachedRaw = localStorage.getItem(FX_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        const rate = Number(cached?.rate);
        const fetchedAtMs = Number(cached?.fetchedAtMs || 0);
        if (
          Number.isFinite(rate) &&
          rate > 10 &&
          rate < 100 &&
          fetchedAtMs > 0 &&
          Date.now() - fetchedAtMs < FX_TTL_MS
        ) {
          return saveCurrencyPrefs({
            usdTwdRate: rate,
            rateUpdatedAt: cached.updatedAt || current.rateUpdatedAt,
          });
        }
      }
    } catch {
      // ignore cache parse errors
    }
  }

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
    const json = await res.json();
    const rate = Number(json?.rates?.TWD);
    if (Number.isFinite(rate) && rate > 10 && rate < 100) {
      const updatedAt = new Date().toISOString();
      const rounded = Number(rate.toFixed(2));
      try {
        localStorage.setItem(
          FX_CACHE_KEY,
          JSON.stringify({ rate: rounded, fetchedAtMs: Date.now(), updatedAt })
        );
      } catch {
        // ignore quota errors
      }
      return saveCurrencyPrefs({ usdTwdRate: rounded, rateUpdatedAt: updatedAt });
    }
  } catch {
    // fallback to existing rate cleanly
  }
  return current;
}

export function formatMoney(usdAmount, prefs, options = {}) {
  const { decimals = 2, signed = false, showUnit = true } = options;
  const val = Number(usdAmount);
  if (!Number.isFinite(val)) return '-';
  const p = prefs || createDefaultCurrencyPrefs();
  const isTwd = p.currency === 'TWD';
  const rate = Number(p.usdTwdRate) > 0 ? Number(p.usdTwdRate) : 32.5;
  const converted = isTwd ? val * rate : val;
  const abs = Math.abs(converted);
  const signStr = val < 0 ? '-' : signed && val > 0 ? '+' : '';

  if (isTwd) {
    const formatted = Math.round(abs).toLocaleString('en-US');
    return `${signStr}NT$${formatted}`;
  }
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${signStr}$${formatted}${showUnit ? ' U' : ''}`;
}
