import { PORTFOLIO_BASELINE } from '../data/marketSnapshot';

export const PORTFOLIO_STORAGE_KEY = 'cws_v17_portfolio_state';
export const PORTFOLIO_UPDATED_EVENT = 'cws-portfolio-updated';

const DEFAULT_RWA_POSITIONS = {
  ONDO: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  HBAR: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  LINK: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
};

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
