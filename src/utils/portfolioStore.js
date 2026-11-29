import { CORRIDOR_THRESHOLDS, PORTFOLIO_BASELINE } from '../data/marketSnapshot.js';

export const PORTFOLIO_STORAGE_KEY = 'cws_v17_portfolio_state';
export const PORTFOLIO_UPDATED_EVENT = 'cws-portfolio-updated';

const DEFAULT_RWA_POSITIONS = {
  ONDO: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  HBAR: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  LINK: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
};

const VALID_SYMBOLS = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);
const OKX_SYMBOLS = new Set(['ONDO', 'HBAR', 'LINK']);

export function getDefaultExchangeForSymbol(symbol) {
  return OKX_SYMBOLS.has(String(symbol || '').toUpperCase()) ? 'okx' : 'binance';
}

export function createDefaultDcaWeights() {
  return {
    binance: { BTC: 50, ETH: 35, ADA: 15 },
    okx: { ONDO: 34, HBAR: 33, LINK: 33 },
  };
}

export function createDefaultDeepWaterOrders() {
  const baseOrders = Array.isArray(PORTFOLIO_BASELINE?.deepWaterOrders)
    ? PORTFOLIO_BASELINE.deepWaterOrders
    : [];
  return baseOrders.map((o) => ({
    id: String(o.id),
    symbol: String(o.symbol),
    exchange: o.exchange === 'okx' || o.exchange === 'binance'
      ? o.exchange
      : getDefaultExchangeForSymbol(o.symbol),
    label: String(o.label || o.symbol),
    limitPrice: Number(o.limitPrice) || 0,
    qty: Number(o.qty) || 0,
    note: String(o.note || ''),
  }));
}

export function createDefaultCorridorThresholds() {
  const btc = CORRIDOR_THRESHOLDS?.BTC || {};
  const eth = CORRIDOR_THRESHOLDS?.ETH || {};
  return {
    BTC: {
      low: Number(btc.low ?? 52650),
      high: Number(btc.high ?? 64500),
      lowLabel: String(btc.lowLabel || '$52,650 深水接針'),
      highLabel: String(btc.highLabel || '$64,500 右側止踏空'),
    },
    ETH: {
      low: Number(eth.low ?? 1558),
      high: Number(eth.high ?? 1830),
      lowLabel: String(eth.lowLabel || '$1,558 第一槍接針'),
      highLabel: String(eth.highLabel || '$1,830 右側止踏空'),
    },
  };
}

function normalizeOrders(rawOrders, fallbackOrders) {
  if (!Array.isArray(rawOrders)) return fallbackOrders;
  return rawOrders
    .filter((o) => o && typeof o === 'object' && VALID_SYMBOLS.has(String(o.symbol || '').toUpperCase()))
    .map((o, idx) => {
      const symbol = String(o.symbol).toUpperCase();
      const limitPrice = Number(o.limitPrice);
      const qty = Number(o.qty);
      return {
        id: typeof o.id === 'string' && o.id ? o.id : `order-${symbol.toLowerCase()}-${idx + 1}`,
        symbol,
        exchange:
          o.exchange === 'okx' || o.exchange === 'binance'
            ? o.exchange
            : getDefaultExchangeForSymbol(symbol),
        label: typeof o.label === 'string' && o.label.trim() ? o.label.trim() : `${symbol} 深水限價單`,
        limitPrice: Number.isFinite(limitPrice) && limitPrice > 0 ? limitPrice : 0,
        qty: Number.isFinite(qty) && qty > 0 ? qty : 0,
        note: typeof o.note === 'string' ? o.note : '',
      };
    })
    .filter((o) => o.limitPrice > 0 && o.qty > 0);
}

function normalizeCorridorThresholds(rawCorr, defaults) {
  if (!rawCorr || typeof rawCorr !== 'object') return defaults;
  const out = {};
  for (const sym of ['BTC', 'ETH']) {
    const def = defaults[sym];
    const src = rawCorr[sym];
    if (src && typeof src === 'object') {
      const low = Number(src.low);
      const high = Number(src.high);
      if (Number.isFinite(low) && Number.isFinite(high) && low > 0 && low < high) {
        out[sym] = {
          low,
          high,
          lowLabel:
            typeof src.lowLabel === 'string' && src.lowLabel.trim()
              ? src.lowLabel.trim()
              : `$${low.toLocaleString('en-US')} 深水接針`,
          highLabel:
            typeof src.highLabel === 'string' && src.highLabel.trim()
              ? src.highLabel.trim()
              : `$${high.toLocaleString('en-US')} 右側止踏空`,
        };
        continue;
      }
    }
    out[sym] = def;
  }
  return out;
}

function normalizeDcaWeights(rawWeights, defaults) {
  if (!rawWeights || typeof rawWeights !== 'object') return defaults;
  const result = {};
  for (const ex of ['binance', 'okx']) {
    const defGroup = defaults[ex];
    const srcGroup = rawWeights[ex];
    const nextGroup = {};
    for (const sym of Object.keys(defGroup)) {
      const val = Number(srcGroup?.[sym]);
      nextGroup[sym] = Number.isFinite(val) && val >= 0 ? val : defGroup[sym];
    }
    result[ex] = nextGroup;
  }
  return result;
}

export function createDefaultPortfolioState() {
  const basePos = PORTFOLIO_BASELINE?.positions || {};
  return {
    asOf: PORTFOLIO_BASELINE?.asOf || new Date().toISOString().slice(0, 10).replace(/-/g, '/'),
    binanceAvailableUsdt: Number(PORTFOLIO_BASELINE?.binanceAvailableUsdt ?? 0),
    binanceDailyDca: Number(PORTFOLIO_BASELINE?.binanceDailyDca ?? 6.07),
    okxAvailableUsdt: 0,
    okxDailyDca: Number(PORTFOLIO_BASELINE?.okxDailyDca ?? 6.07),
    positions: {
      BTC: { held: 0, avgPrice: 0, target: null, note: '幣安主流底倉', ...(basePos.BTC || {}) },
      ETH: { held: 0, avgPrice: 0, target: null, note: '幣安主流底倉', ...(basePos.ETH || {}) },
      ADA: { held: 0, avgPrice: 0, target: null, note: '幣安長線底倉', ...(basePos.ADA || {}) },
      ONDO: { ...DEFAULT_RWA_POSITIONS.ONDO, ...(basePos.ONDO || {}) },
      HBAR: { ...DEFAULT_RWA_POSITIONS.HBAR, ...(basePos.HBAR || {}) },
      LINK: { ...DEFAULT_RWA_POSITIONS.LINK, ...(basePos.LINK || {}) },
    },
    realFilledOrderIds: {},
    deepWaterOrders: createDefaultDeepWaterOrders(),
    corridorThresholds: createDefaultCorridorThresholds(),
    dcaWeights: createDefaultDcaWeights(),
    tradeHistory: [],
    netWorthHistory: [],
  };
}

export function normalizePortfolioState(raw) {
  const defaults = createDefaultPortfolioState();
  if (!raw || typeof raw !== 'object') return defaults;
  const mergedPositions = { ...defaults.positions };
  for (const sym of Object.keys(defaults.positions)) {
    const src = raw.positions?.[sym];
    if (src && typeof src === 'object') {
      mergedPositions[sym] = {
        ...defaults.positions[sym],
        held: Number.isFinite(Number(src.held)) ? Math.max(0, Number(src.held)) : defaults.positions[sym].held,
        avgPrice: Number.isFinite(Number(src.avgPrice)) ? Math.max(0, Number(src.avgPrice)) : defaults.positions[sym].avgPrice,
        target: src.target === null || src.target === '' ? null : Number.isFinite(Number(src.target)) ? Number(src.target) : defaults.positions[sym].target,
      };
    }
  }
  return {
    asOf: typeof raw.asOf === 'string' && raw.asOf ? raw.asOf : defaults.asOf,
    binanceAvailableUsdt: Number.isFinite(Number(raw.binanceAvailableUsdt))
      ? Math.max(0, Number(raw.binanceAvailableUsdt))
      : defaults.binanceAvailableUsdt,
    binanceDailyDca: Number.isFinite(Number(raw.binanceDailyDca))
      ? Math.max(0, Number(raw.binanceDailyDca))
      : defaults.binanceDailyDca,
    okxAvailableUsdt: Number.isFinite(Number(raw.okxAvailableUsdt))
      ? Math.max(0, Number(raw.okxAvailableUsdt))
      : defaults.okxAvailableUsdt,
    okxDailyDca: Number.isFinite(Number(raw.okxDailyDca))
      ? Math.max(0, Number(raw.okxDailyDca))
      : defaults.okxDailyDca,
    positions: mergedPositions,
    realFilledOrderIds:
      raw.realFilledOrderIds && typeof raw.realFilledOrderIds === 'object' && !Array.isArray(raw.realFilledOrderIds)
        ? raw.realFilledOrderIds
        : {},
    deepWaterOrders: normalizeOrders(raw.deepWaterOrders, defaults.deepWaterOrders),
    corridorThresholds: normalizeCorridorThresholds(raw.corridorThresholds, defaults.corridorThresholds),
    dcaWeights: normalizeDcaWeights(raw.dcaWeights, defaults.dcaWeights),
    tradeHistory: Array.isArray(raw.tradeHistory)
      ? raw.tradeHistory.filter((t) => t && typeof t === 'object').slice(0, 100)
      : [],
    netWorthHistory: Array.isArray(raw.netWorthHistory)
      ? raw.netWorthHistory
          .filter((n) => n && typeof n === 'object' && typeof n.date === 'string' && Number.isFinite(Number(n.totalUsd)))
          .slice(-90)
      : [],
  };
}

export function readPortfolioState() {
  try {
    const raw = localStorage.getItem(PORTFOLIO_STORAGE_KEY);
    if (raw) {
      return normalizePortfolioState(JSON.parse(raw));
    }
  } catch {
    // ignore malformed stored portfolio
  }
  return createDefaultPortfolioState();
}

export function savePortfolioState(next) {
  const normalized = normalizePortfolioState(next);
  localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(PORTFOLIO_UPDATED_EVENT, { detail: normalized }));
  return normalized;
}

export function resetPortfolioState() {
  const defaults = createDefaultPortfolioState();
  localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(defaults));
  window.dispatchEvent(new CustomEvent(PORTFOLIO_UPDATED_EVENT, { detail: defaults }));
  return defaults;
}
