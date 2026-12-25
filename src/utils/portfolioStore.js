import {
  COINS_CONFIG,
  CORRIDOR_THRESHOLDS,
  PORTFOLIO_BASELINE,
  SETTLED_DUAL_SEED_RECORDS,
  SPOT_FILL_SEED_RECORDS,
} from '../data/marketSnapshot.js';
import { computeGapAdjustedDcaWeights } from './rebalanceDcaHelper.js';

export const PORTFOLIO_STORAGE_KEY = 'cws_v17_portfolio_state';
export const PORTFOLIO_UPDATED_EVENT = 'cws-portfolio-updated';

const DEFAULT_RWA_POSITIONS = {
  ONDO: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  HBAR: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
  LINK: { held: 0, avgPrice: 0, target: null, note: 'OKX RWA 鐵三角' },
};

const VALID_SYMBOLS = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);
const OKX_SYMBOLS = new Set(['ONDO', 'HBAR', 'LINK']);
const DEFAULT_TARGET_ALLOCATION = { BTC: 40, ETH: 25, ADA: 10, ONDO: 9, HBAR: 8, LINK: 8 };
const TRADE_HISTORY_CAP = 1000;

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

function normalizeTakeProfitPlans(rawPlans) {
  if (!rawPlans || typeof rawPlans !== 'object' || Array.isArray(rawPlans)) return {};
  const out = {};
  for (const key of Object.keys(rawPlans)) {
    const sym = String(key || '').toUpperCase();
    if (!VALID_SYMBOLS.has(sym) || !Array.isArray(rawPlans[key])) continue;
    const items = rawPlans[key]
      .filter((p) => p && typeof p === 'object')
      .map((p, idx) => {
        const targetPrice = Number(p.targetPrice);
        const sellPct = Number(p.sellPct);
        return {
          id: typeof p.id === 'string' && p.id ? p.id : `tp-${sym.toLowerCase()}-${idx + 1}`,
          label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : `止盈 #${idx + 1}`,
          targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
          sellPct: Number.isFinite(sellPct) && sellPct > 0 ? sellPct : 0,
          ...(p.status === 'executed' ? { status: 'executed' } : { status: 'pending' }),
          ...(typeof p.executedAt === 'string' && p.executedAt ? { executedAt: p.executedAt } : {}),
          ...(Number.isFinite(Number(p.planBaseHeld)) && Number(p.planBaseHeld) > 0
            ? { planBaseHeld: Number(p.planBaseHeld) }
            : {}),
        };
      })
      .filter((p) => p.targetPrice > 0 && p.sellPct > 0);
    if (items.length > 0) {
      out[sym] = items;
    }
  }
  return out;
}

function normalizeTargetAllocation(rawAlloc) {
  const defaults = { ...DEFAULT_TARGET_ALLOCATION };
  if (!rawAlloc || typeof rawAlloc !== 'object' || Array.isArray(rawAlloc)) return defaults;
  const out = {};
  for (const sym of Object.keys(defaults)) {
    const val = Number(rawAlloc[sym]);
    out[sym] = Number.isFinite(val) && val >= 0 ? val : defaults[sym];
  }
  return out;
}

function buildSeedSettlementDefaults() {
  const seeds = Array.isArray(SETTLED_DUAL_SEED_RECORDS) ? SETTLED_DUAL_SEED_RECORDS : [];
  const spotSeeds = Array.isArray(SPOT_FILL_SEED_RECORDS) ? SPOT_FILL_SEED_RECORDS : [];
  const appliedSeedSettlementIds = {};
  const seedTradeHistory = [];

  for (const seed of spotSeeds) {
    if (!seed?.id) continue;
    appliedSeedSettlementIds[seed.id] = true;
    seedTradeHistory.push({
      id: `spot-fill-${seed.id}`,
      seedFillId: seed.id,
      type: 'order-fill',
      timestamp: seed.filledAt || new Date().toISOString(),
      dateKey: seed.dateKey || '2026-12-06',
      exchange: seed.exchange || 'binance',
      totalCostUsd: Number(seed.costUsd || 0),
      items: [
        {
          symbol: seed.symbol,
          qty: Number(seed.qty || 0),
          price: Number(seed.price || 0),
          cost: Number(seed.costUsd || 0),
        },
      ],
      note: seed.note || `現貨成交：${seed.symbol}`,
    });
  }

  for (const seed of seeds) {
    if (!seed?.id) continue;
    appliedSeedSettlementIds[seed.id] = true;
    seedTradeHistory.push({
      id: `dual-fill-${seed.id}`,
      dualInvestRecordId: seed.id,
      type: 'order-fill',
      timestamp: seed.settledAt || new Date().toISOString(),
      dateKey: seed.dateKey || '2026-12-04',
      exchange: 'binance',
      totalCostUsd: Number(seed.principalUsd || 0),
      items: [
        {
          symbol: seed.symbol,
          qty: Number(seed.acquiredQty || 0),
          price: Number(seed.effectiveEntryPrice || seed.targetPrice || 0),
          cost: Number(seed.principalUsd || 0),
        },
      ],
      note: seed.note || `每日 16:00 雙幣低買行權接幣：${seed.symbol}`,
    });
  }

  return { appliedSeedSettlementIds, seedTradeHistory };
}

export function reconcileSpotFillSeeds(portfolio) {
  const spotSeeds = Array.isArray(SPOT_FILL_SEED_RECORDS) ? SPOT_FILL_SEED_RECORDS : [];
  if (spotSeeds.length === 0 || !portfolio || typeof portfolio !== 'object') {
    return { portfolio, changed: false };
  }

  let nextPortfolio = {
    ...portfolio,
    appliedSeedSettlementIds:
      portfolio.appliedSeedSettlementIds &&
      typeof portfolio.appliedSeedSettlementIds === 'object' &&
      !Array.isArray(portfolio.appliedSeedSettlementIds)
        ? { ...portfolio.appliedSeedSettlementIds }
        : {},
  };
  let changed = false;

  for (const seed of spotSeeds) {
    if (!seed?.id) continue;
    const sym = String(seed.symbol || '').toUpperCase();
    const alreadyInAppliedMap = nextPortfolio.appliedSeedSettlementIds[seed.id] === true;
    const alreadyInTradeHistory =
      Array.isArray(nextPortfolio.tradeHistory) &&
      nextPortfolio.tradeHistory.some(
        (t) => t && (t.seedFillId === seed.id || (seed.orderIdToRemove && t.orderId === seed.orderIdToRemove))
      );

    if (alreadyInAppliedMap || alreadyInTradeHistory) {
      if (!alreadyInAppliedMap) {
        nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
        changed = true;
      }
      continue;
    }

    const skipThreshold = sym === 'BTC' ? 0.0195 : Infinity;
    const prevPos = nextPortfolio.positions?.[sym] || { held: 0, avgPrice: 0, target: null, note: '' };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
    const alreadyOrderFilled = Boolean(
      seed.orderIdToRemove && nextPortfolio.realFilledOrderIds?.[seed.orderIdToRemove]
    );

    if (prevHeld >= skipThreshold || alreadyOrderFilled) {
      nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
      if (
        seed.orderIdToRemove &&
        !alreadyOrderFilled &&
        Array.isArray(nextPortfolio.deepWaterOrders) &&
        nextPortfolio.deepWaterOrders.some((o) => o && o.id === seed.orderIdToRemove)
      ) {
        nextPortfolio.deepWaterOrders = nextPortfolio.deepWaterOrders.filter(
          (o) => o && o.id !== seed.orderIdToRemove
        );
      }
      changed = true;
      continue;
    }

    const ex = seed.exchange === 'okx' ? 'okx' : 'binance';
    const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
    const prevCash = Math.max(0, Number(nextPortfolio[cashField] || 0));
    const costUsd = Math.max(0, Number(seed.costUsd || 0));
    const exactCostUsd = Math.max(0, Number(seed.exactCostUsd || costUsd));
    const addQty = Math.max(0, Number(seed.qty || 0));
    const nextCash = Math.max(0, Number((prevCash - costUsd).toFixed(2)));
    const nextHeld = Number((prevHeld + addQty).toFixed(8));
    const nextAvg = nextHeld > 0 ? Number(((prevHeld * prevAvg + exactCostUsd) / nextHeld).toFixed(2)) : Number(seed.price || 0);

    const historyItem = {
      id: `spot-fill-${seed.id}`,
      seedFillId: seed.id,
      type: 'order-fill',
      timestamp: seed.filledAt || new Date().toISOString(),
      dateKey: seed.dateKey || '2026-12-06',
      exchange: ex,
      totalCostUsd: Number(costUsd.toFixed(2)),
      prevCash,
      items: [
        {
          symbol: sym,
          qty: addQty,
          price: Number(seed.price || 0),
          cost: Number(costUsd.toFixed(2)),
          prevHeld,
          prevAvgPrice: prevAvg,
        },
      ],
      note: seed.note || `現貨成交：${sym}`,
    };

    const seedAsOf = String(seed.dateKey || '2026-12-06').replace(/-/g, '/');
    const curAsOfNorm = String(nextPortfolio.asOf || '').replace(/\//g, '-');
    const nextAsOf = curAsOfNorm < String(seed.dateKey || '') ? seedAsOf : nextPortfolio.asOf;

    nextPortfolio = {
      ...nextPortfolio,
      asOf: nextAsOf,
      [cashField]: nextCash,
      positions: {
        ...(nextPortfolio.positions || {}),
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: nextAvg,
        },
      },
      deepWaterOrders: seed.orderIdToRemove
        ? (Array.isArray(nextPortfolio.deepWaterOrders) ? nextPortfolio.deepWaterOrders : []).filter(
            (o) => o && o.id !== seed.orderIdToRemove
          )
        : nextPortfolio.deepWaterOrders,
      tradeHistory: [
        historyItem,
        ...(Array.isArray(nextPortfolio.tradeHistory) ? nextPortfolio.tradeHistory : []),
      ].slice(0, TRADE_HISTORY_CAP),
    };
    nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
    changed = true;
  }

  return changed ? { portfolio: nextPortfolio, changed: true } : { portfolio, changed: false };
}

export function createDefaultPortfolioState() {
  const basePos = PORTFOLIO_BASELINE?.positions || {};
  const { appliedSeedSettlementIds, seedTradeHistory } = buildSeedSettlementDefaults();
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
    appliedSeedSettlementIds,
    deepWaterOrders: createDefaultDeepWaterOrders(),
    corridorThresholds: createDefaultCorridorThresholds(),
    dcaWeights: createDefaultDcaWeights(),
    gapAwareDca: false,
    takeProfitPlans: {},
    targetAllocation: { ...DEFAULT_TARGET_ALLOCATION },
    realizedPnlTotal: 0,
    tradeHistory: seedTradeHistory,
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
  const rawRealized = Number(raw.realizedPnlTotal);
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
    appliedSeedSettlementIds:
      raw.appliedSeedSettlementIds &&
      typeof raw.appliedSeedSettlementIds === 'object' &&
      !Array.isArray(raw.appliedSeedSettlementIds)
        ? raw.appliedSeedSettlementIds
        : {},
    deepWaterOrders: normalizeOrders(raw.deepWaterOrders, defaults.deepWaterOrders),
    corridorThresholds: normalizeCorridorThresholds(raw.corridorThresholds, defaults.corridorThresholds),
    dcaWeights: normalizeDcaWeights(raw.dcaWeights, defaults.dcaWeights),
    gapAwareDca: Boolean(raw.gapAwareDca),
    takeProfitPlans: normalizeTakeProfitPlans(raw.takeProfitPlans),
    targetAllocation: normalizeTargetAllocation(raw.targetAllocation),
    realizedPnlTotal: Number.isFinite(rawRealized) ? rawRealized : defaults.realizedPnlTotal,
    tradeHistory: Array.isArray(raw.tradeHistory)
      ? raw.tradeHistory.filter((t) => t && typeof t === 'object').slice(0, TRADE_HISTORY_CAP)
      : [],
    netWorthHistory: Array.isArray(raw.netWorthHistory)
      ? raw.netWorthHistory
          .filter((n) => n && typeof n === 'object' && typeof n.date === 'string' && Number.isFinite(Number(n.totalUsd)))
          .slice(-90)
      : [],
  };
}

function resolveDateKey(dateKey) {
  if (typeof dateKey === 'string' && dateKey.trim()) {
    return dateKey.trim().replace(/\//g, '-');
  }
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

export function buildDailyDcaPreview(portfolio, prices, options = {}) {
  const safe = portfolio && typeof portfolio === 'object' ? portfolio : createDefaultPortfolioState();
  const staticWeights = safe.dcaWeights || createDefaultDcaWeights();
  const gapAware =
    options?.gapAware !== undefined ? Boolean(options.gapAware) : Boolean(safe.gapAwareDca);
  const fallbackMap = {};
  for (const c of COINS_CONFIG) {
    fallbackMap[c.symbol] = c.fallbackPrice;
  }
  const getLivePrice = (sym) => {
    const p = Number(prices?.[sym]?.price);
    return Number.isFinite(p) && p > 0 ? p : Number(fallbackMap[sym] || 0);
  };

  let effectiveWeights = {
    binance: { ...(staticWeights.binance || {}) },
    okx: { ...(staticWeights.okx || {}) },
  };
  const pausedExchanges = [];
  const zeroedSymbols = [];

  if (gapAware) {
    const binanceSyms = ['BTC', 'ETH', 'ADA'];
    const okxSyms = ['ONDO', 'HBAR', 'LINK'];
    const allSyms = [...binanceSyms, ...okxSyms];
    const currentUsdBySym = {};
    let totalSpotUsd = 0;
    for (const sym of allSyms) {
      const held = Math.max(0, Number(safe.positions?.[sym]?.held || 0));
      const px = getLivePrice(sym);
      const val = held * px;
      currentUsdBySym[sym] = val;
      totalSpotUsd += val;
    }

    const gapUsdMap = {};
    const gapRows = allSyms.map((sym) => {
      const pos = safe.positions?.[sym] || {};
      const held = Math.max(0, Number(pos.held || 0));
      const px = getLivePrice(sym);
      const targetQty = Number(pos.target);
      if (Number.isFinite(targetQty) && targetQty > 0) {
        const gapUsd = held >= targetQty * 0.9999 ? 0 : Math.max(0, (targetQty - held) * px);
        gapUsdMap[sym] = gapUsd;
        return { symbol: sym, currentUsd: held * px, targetUsd: targetQty * px };
      }
      const targetPct = Math.max(0, Number(safe.targetAllocation?.[sym] ?? DEFAULT_TARGET_ALLOCATION[sym] ?? 0));
      if (totalSpotUsd > 0) {
        const targetUsd = totalSpotUsd * (targetPct / 100);
        const gapUsd = Math.max(0, targetUsd - currentUsdBySym[sym]);
        gapUsdMap[sym] = gapUsd;
        return { symbol: sym, currentUsd: currentUsdBySym[sym], targetUsd };
      }
      gapUsdMap[sym] = targetPct;
      return { symbol: sym, currentPct: 0, targetPct };
    });

    const adj = computeGapAdjustedDcaWeights({
      rows: gapRows,
      currentWeights: staticWeights,
      totalWeight: 100,
    });

    const binanceGapSum = binanceSyms.reduce((s, sym) => s + Math.max(0, Number(gapUsdMap[sym] || 0)), 0);
    const okxGapSum = okxSyms.reduce((s, sym) => s + Math.max(0, Number(gapUsdMap[sym] || 0)), 0);

    if (binanceGapSum > 0) {
      effectiveWeights.binance = { ...adj.exchangeWeights.binance };
    } else {
      effectiveWeights.binance = { BTC: 0, ETH: 0, ADA: 0 };
      pausedExchanges.push('Binance');
    }

    if (okxGapSum > 0) {
      effectiveWeights.okx = { ...adj.exchangeWeights.okx };
    } else {
      effectiveWeights.okx = { ONDO: 0, HBAR: 0, LINK: 0 };
      pausedExchanges.push('OKX');
    }

    for (const sym of binanceSyms) {
      if (Number(staticWeights.binance?.[sym] || 0) > 0 && Number(effectiveWeights.binance?.[sym] || 0) <= 0) {
        zeroedSymbols.push(sym);
      }
    }
    for (const sym of okxSyms) {
      if (Number(staticWeights.okx?.[sym] || 0) > 0 && Number(effectiveWeights.okx?.[sym] || 0) <= 0) {
        zeroedSymbols.push(sym);
      }
    }
  }

  const binancePlan = ['BTC', 'ETH', 'ADA']
    .map((sym) => ({ sym, w: Number(effectiveWeights.binance?.[sym] || 0), price: getLivePrice(sym) }))
    .filter((x) => x.w > 0 && x.price > 0);
  const okxPlan = ['ONDO', 'HBAR', 'LINK']
    .map((sym) => ({ sym, w: Number(effectiveWeights.okx?.[sym] || 0), price: getLivePrice(sym) }))
    .filter((x) => x.w > 0 && x.price > 0);

  const bTotalW = binancePlan.reduce((s, x) => s + x.w, 0);
  const oTotalW = okxPlan.reduce((s, x) => s + x.w, 0);
  const openLockedUsd = Math.max(0, Number(options?.openLockedUsd || 0));
  const freeBinanceUsdt = Math.max(0, Number(safe.binanceAvailableUsdt || 0) - openLockedUsd);
  const bBudget = Math.min(freeBinanceUsdt, Number(safe.binanceDailyDca || 0));
  const oBudget = Math.min(Number(safe.okxAvailableUsdt || 0), Number(safe.okxDailyDca || 0));

  const lines = [];
  if (bBudget > 0 && bTotalW > 0) {
    lines.push(
      `• 幣安組扣 $${bBudget.toFixed(2)} U（${gapAware ? '缺口動態' : '依權重'}買入 ${binancePlan.map((x) => `${x.sym} ${x.w}%`).join(' / ')}）`
    );
  } else if (pausedExchanges.includes('Binance')) {
    lines.push('• 幣安組各幣已達標，暫停扣款保留 USDT 乾粉');
  }
  if (oBudget > 0 && oTotalW > 0) {
    lines.push(
      `• OKX 組扣 $${oBudget.toFixed(2)} U（${gapAware ? '缺口動態' : '依權重'}買入 ${okxPlan.map((x) => `${x.sym} ${x.w}%`).join(' / ')}）`
    );
  } else if (pausedExchanges.includes('OKX')) {
    lines.push('• OKX 組各幣已達標，暫停扣款保留 USDT 乾粉');
  }

  return {
    gapAwareMode: gapAware,
    effectiveWeights,
    pausedExchanges,
    zeroedSymbols,
    binancePlan,
    okxPlan,
    bTotalW,
    oTotalW,
    bBudget: bTotalW > 0 ? bBudget : 0,
    oBudget: oTotalW > 0 ? oBudget : 0,
    lines,
    executable: (bBudget > 0 && bTotalW > 0) || (oBudget > 0 && oTotalW > 0),
  };
}

export function executeDailyDca(prevPortfolio, prices, dateKey, options = {}) {
  const prev = prevPortfolio && typeof prevPortfolio === 'object' ? prevPortfolio : createDefaultPortfolioState();
  const preview = buildDailyDcaPreview(prev, prices, options);
  if (!preview.executable) {
    return { portfolio: prevPortfolio, record: null, changed: false };
  }

  const resolvedDateKey = resolveDateKey(dateKey);
  const todayStr = resolvedDateKey.replace(/-/g, '/');
  const nextPositions = { ...(prev.positions || {}) };
  const items = [];

  const applySlice = (list, totalW, budget, exchange) => {
    if (budget <= 0 || totalW <= 0) return 0;
    let spent = 0;
    for (const sl of list) {
      const allocUsd = (budget * sl.w) / totalW;
      const qtyBought = allocUsd / sl.price;
      if (!Number.isFinite(qtyBought) || qtyBought <= 0) continue;
      const pos = nextPositions[sl.sym] || { held: 0, avgPrice: 0, target: null, note: '' };
      const prevHeld = Number(pos.held || 0);
      const prevAvgPrice = Number(pos.avgPrice || 0);
      const nextHeld = Number((prevHeld + qtyBought).toFixed(8));
      const nextAvg = nextHeld > 0 ? (prevHeld * prevAvgPrice + allocUsd) / nextHeld : sl.price;
      nextPositions[sl.sym] = {
        ...pos,
        held: nextHeld,
        avgPrice: Number(nextAvg.toFixed(4)),
      };
      items.push({
        symbol: sl.sym,
        exchange,
        qty: Number(qtyBought.toFixed(8)),
        price: sl.price,
        cost: Number(allocUsd.toFixed(2)),
        prevHeld,
        prevAvgPrice,
      });
      spent += allocUsd;
    }
    return Number(spent.toFixed(2));
  };

  const bSpent = applySlice(preview.binancePlan, preview.bTotalW, preview.bBudget, 'binance');
  const oSpent = applySlice(preview.okxPlan, preview.oTotalW, preview.oBudget, 'okx');
  if (items.length === 0) {
    return { portfolio: prevPortfolio, record: null, changed: false };
  }

  const record = {
    id: `dca-${Date.now()}`,
    type: 'dca',
    timestamp: new Date().toISOString(),
    dateKey: resolvedDateKey,
    exchange: 'dual',
    totalCostUsd: Number((bSpent + oSpent).toFixed(2)),
    prevBinanceCash: Number(prev.binanceAvailableUsdt || 0),
    prevOkxCash: Number(prev.okxAvailableUsdt || 0),
    bSpent,
    oSpent,
    items,
    note: `雙線定投執行${preview.gapAwareMode ? ' [缺口動態]' : ''} (Binance $${bSpent.toFixed(2)} + OKX $${oSpent.toFixed(2)})`,
  };

  return {
    changed: true,
    record,
    portfolio: {
      ...prev,
      asOf: todayStr,
      binanceAvailableUsdt: Math.max(0, Number((Number(prev.binanceAvailableUsdt || 0) - bSpent).toFixed(2))),
      okxAvailableUsdt: Math.max(0, Number((Number(prev.okxAvailableUsdt || 0) - oSpent).toFixed(2))),
      positions: nextPositions,
      tradeHistory: [record, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, TRADE_HISTORY_CAP),
    },
  };
}

export function applyDeepWaterOrderFill(prevPortfolio, order, dateKey) {
  const prev = prevPortfolio && typeof prevPortfolio === 'object' ? prevPortfolio : createDefaultPortfolioState();
  if (!order || !order.id || prev.realFilledOrderIds?.[order.id]) {
    return { portfolio: prevPortfolio, changed: false };
  }
  const sym = String(order.symbol || '').toUpperCase();
  if (!VALID_SYMBOLS.has(sym)) return { portfolio: prevPortfolio, changed: false };

  const limitPrice = Number(order.limitPrice || 0);
  const qty = Number(order.qty || 0);
  const limitCost = Number.isFinite(Number(order.limitCost)) && Number(order.limitCost) > 0
    ? Number(order.limitCost)
    : limitPrice * qty;
  if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !Number.isFinite(qty) || qty <= 0) {
    return { portfolio: prevPortfolio, changed: false };
  }

  const resolvedDateKey = resolveDateKey(dateKey);
  const todayStr = resolvedDateKey.replace(/-/g, '/');
  const ex = order.exchange === 'okx' ? 'okx' : getDefaultExchangeForSymbol(sym);
  const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
  const prevCash = Number.isFinite(Number(prev[cashField])) ? Math.max(0, Number(prev[cashField])) : 0;
  const nextCash = Math.max(0, Number((prevCash - limitCost).toFixed(2)));
  const prevPos = prev.positions?.[sym] || { held: 0, avgPrice: 0, target: null, note: '' };
  const prevHeld = Number.isFinite(Number(prevPos.held)) ? Math.max(0, Number(prevPos.held)) : 0;
  const prevAvgPrice = Number.isFinite(Number(prevPos.avgPrice)) ? Math.max(0, Number(prevPos.avgPrice)) : 0;
  const nextHeld = Number((prevHeld + qty).toFixed(8));
  const totalCost = prevHeld * prevAvgPrice + limitCost;
  const nextAvg = nextHeld > 0 ? totalCost / nextHeld : limitPrice;

  const historyItem = {
    id: `fill-${order.id}-${Date.now()}`,
    orderId: order.id,
    type: 'order-fill',
    timestamp: new Date().toISOString(),
    dateKey: resolvedDateKey,
    exchange: ex,
    totalCostUsd: Number(limitCost.toFixed(2)),
    prevCash,
    items: [
      {
        symbol: sym,
        qty,
        price: limitPrice,
        cost: Number(limitCost.toFixed(2)),
        prevHeld,
        prevAvgPrice,
      },
    ],
    note: `掛單實盤成交：${order.label || sym}`,
  };

  return {
    changed: true,
    portfolio: {
      ...prev,
      asOf: todayStr,
      [cashField]: nextCash,
      positions: {
        ...(prev.positions || {}),
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: Number(nextAvg.toFixed(4)),
        },
      },
      realFilledOrderIds: {
        ...(prev.realFilledOrderIds || {}),
        [order.id]: {
          filledAt: todayStr,
          price: limitPrice,
          qty,
          cost: Number(limitCost.toFixed(2)),
          exchange: ex,
          prevHeld,
          prevAvgPrice,
          prevCash,
          deductedCash: Number((prevCash - nextCash).toFixed(2)),
        },
      },
      tradeHistory: [historyItem, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, TRADE_HISTORY_CAP),
    },
  };
}

export function undoLatestDcaRecord(prevPortfolio, dcaEntry, dateKey) {
  const prev = prevPortfolio && typeof prevPortfolio === 'object' ? prevPortfolio : createDefaultPortfolioState();
  if (!dcaEntry) return { portfolio: prevPortfolio, changed: false };
  const resolvedDateKey = resolveDateKey(dateKey);
  const todayStr = resolvedDateKey.replace(/-/g, '/');
  const nextPositions = { ...(prev.positions || {}) };
  const entryTs = Date.parse(dcaEntry.timestamp || '') || 0;
  const newerTrades = (Array.isArray(prev.tradeHistory) ? prev.tradeHistory : []).filter(
    (t) => t && t.id !== dcaEntry.id && (Date.parse(t.timestamp || '') || 0) > entryTs
  );

  for (const it of dcaEntry.items || []) {
    const cur = nextPositions[it.symbol] || { held: 0, avgPrice: 0, target: null, note: '' };
    const touchedLater = newerTrades.some(
      (t) => Array.isArray(t.items) && t.items.some((sub) => sub.symbol === it.symbol)
    );
    if (!touchedLater && Number.isFinite(Number(it.prevHeld)) && Number.isFinite(Number(it.prevAvgPrice))) {
      nextPositions[it.symbol] = {
        ...cur,
        held: Number(it.prevHeld),
        avgPrice: Number(it.prevAvgPrice),
      };
    } else {
      const curHeld = Number(cur.held || 0);
      const curAvg = Number(cur.avgPrice || 0);
      const remHeld = Math.max(0, Number((curHeld - Number(it.qty || 0)).toFixed(8)));
      const remCost = Math.max(0, curHeld * curAvg - Number(it.cost || 0));
      nextPositions[it.symbol] = {
        ...cur,
        held: remHeld,
        avgPrice: remHeld > 1e-8 ? Number((remCost / remHeld).toFixed(4)) : 0,
      };
    }
  }

  return {
    changed: true,
    portfolio: {
      ...prev,
      asOf: todayStr,
      binanceAvailableUsdt: Number((Number(prev.binanceAvailableUsdt || 0) + Number(dcaEntry.bSpent || 0)).toFixed(2)),
      okxAvailableUsdt: Number((Number(prev.okxAvailableUsdt || 0) + Number(dcaEntry.oSpent || 0)).toFixed(2)),
      positions: nextPositions,
      tradeHistory: (prev.tradeHistory || []).filter((t) => t.id !== dcaEntry.id),
    },
  };
}

export function recordRealSell(prevPortfolio, { symbol, exchange, qty, price, feeUsd = 0, note = '', dateKey } = {}) {
  const prev = prevPortfolio && typeof prevPortfolio === 'object' ? prevPortfolio : createDefaultPortfolioState();
  const sym = String(symbol || '').toUpperCase();
  if (!VALID_SYMBOLS.has(sym)) return prevPortfolio;

  const reqQty = Number(qty);
  const sellPrice = Number(price);
  const fee = Number.isFinite(Number(feeUsd)) && Number(feeUsd) >= 0 ? Number(feeUsd) : 0;
  if (!Number.isFinite(reqQty) || reqQty <= 0 || !Number.isFinite(sellPrice) || sellPrice <= 0) {
    return prevPortfolio;
  }

  const prevPos = prev.positions?.[sym] || { held: 0, avgPrice: 0, target: null, note: '' };
  const prevHeld = Number.isFinite(Number(prevPos.held)) ? Math.max(0, Number(prevPos.held)) : 0;
  const prevAvgPrice = Number.isFinite(Number(prevPos.avgPrice)) ? Math.max(0, Number(prevPos.avgPrice)) : 0;
  const actualQty = Math.min(prevHeld, reqQty);
  if (actualQty <= 0) return prevPortfolio;

  const rawRem = prevHeld - actualQty;
  const remainingHeld = rawRem <= 1e-8 ? 0 : Number(rawRem.toFixed(8));
  const nextAvgPrice = remainingHeld <= 1e-8 ? 0 : prevAvgPrice;

  const grossProceeds = actualQty * sellPrice;
  const netProceeds = Math.max(0, grossProceeds - fee);
  const realizedPnl = (sellPrice - prevAvgPrice) * actualQty - fee;

  const ex = exchange === 'okx' || exchange === 'binance' ? exchange : getDefaultExchangeForSymbol(sym);
  const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
  const prevCash = Number.isFinite(Number(prev[cashField])) ? Math.max(0, Number(prev[cashField])) : 0;
  const nextCash = Number((prevCash + netProceeds).toFixed(2));
  const resolvedDateKey = resolveDateKey(dateKey);
  const asOfStr = resolvedDateKey.replace(/-/g, '/');

  const roundedProceeds = Number(netProceeds.toFixed(2));
  const roundedPnl = Number(realizedPnl.toFixed(2));
  const roundedFee = Number(fee.toFixed(2));
  const prevRealizedTotal = Number.isFinite(Number(prev.realizedPnlTotal)) ? Number(prev.realizedPnlTotal) : 0;

  const historyItem = {
    id: `sell-${sym.toLowerCase()}-${Date.now()}`,
    type: 'sell',
    timestamp: new Date().toISOString(),
    dateKey: resolvedDateKey,
    exchange: ex,
    totalProceedsUsd: roundedProceeds,
    realizedPnlUsd: roundedPnl,
    feeUsd: roundedFee,
    items: [
      {
        symbol: sym,
        qty: Number(actualQty.toFixed(8)),
        price: sellPrice,
        avgCostAtSell: prevAvgPrice,
        proceeds: roundedProceeds,
        realizedPnl: roundedPnl,
        prevHeld,
        prevAvgPrice,
      },
    ],
    note: String(note || '').trim() || `賣出止盈：${sym}`,
  };

  return {
    ...prev,
    asOf: asOfStr,
    [cashField]: nextCash,
    realizedPnlTotal: Number((prevRealizedTotal + realizedPnl).toFixed(2)),
    positions: {
      ...(prev.positions || {}),
      [sym]: {
        ...prevPos,
        held: remainingHeld,
        avgPrice: nextAvgPrice,
      },
    },
    tradeHistory: [historyItem, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, TRADE_HISTORY_CAP),
  };
}

export function recordCashFlow(prevPortfolio, { type = 'deposit', exchange = 'binance', amountUsd, note = '', dateKey } = {}) {
  const prev = prevPortfolio && typeof prevPortfolio === 'object' ? prevPortfolio : createDefaultPortfolioState();
  const amt = Number(amountUsd);
  if (!Number.isFinite(amt) || amt <= 0) return prevPortfolio;

  const flowType = type === 'withdraw' ? 'withdraw' : 'deposit';
  const ex = exchange === 'okx' ? 'okx' : 'binance';
  const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
  const prevCash = Number(prev[cashField] || 0);
  const rawNextCash = flowType === 'withdraw' ? prevCash - amt : prevCash + amt;
  const nextCash = Math.max(0, Number(rawNextCash.toFixed(2)));
  const resolvedDateKey = resolveDateKey(dateKey);
  const asOfStr = resolvedDateKey.replace(/-/g, '/');

  const historyItem = {
    id: `${flowType}-${ex}-${Date.now()}`,
    type: flowType,
    timestamp: new Date().toISOString(),
    dateKey: resolvedDateKey,
    exchange: ex,
    amountUsd: Number(amt.toFixed(2)),
    prevCash,
    nextCash,
    note: String(note || '').trim() || (flowType === 'withdraw' ? '出金提現' : '入金儲值'),
  };

  return {
    ...prev,
    asOf: asOfStr,
    [cashField]: nextCash,
    tradeHistory: [historyItem, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, TRADE_HISTORY_CAP),
  };
}

export function upsertNetWorthSnapshot(prevPortfolio, prices, todayDate) {
  if (!prevPortfolio || typeof prevPortfolio !== 'object') return prevPortfolio;
  const resolvedDate = resolveDateKey(todayDate);
  let bSpot = 0;
  let oSpot = 0;

  for (const coin of COINS_CONFIG) {
    const sym = coin.symbol;
    const pos = prevPortfolio.positions?.[sym];
    const held = Number(pos?.held || 0);
    if (held <= 0) continue;
    const rawPrice = Number(prices?.[sym]?.price);
    const spotPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : Number(coin.fallbackPrice || 0);
    if (!Number.isFinite(spotPrice) || spotPrice <= 0) continue;
    const val = held * spotPrice;
    if (getDefaultExchangeForSymbol(sym) === 'okx') {
      oSpot += val;
    } else {
      bSpot += val;
    }
  }

  const cCash = Number(prevPortfolio.binanceAvailableUsdt || 0) + Number(prevPortfolio.okxAvailableUsdt || 0);
  const totalNetWorth = bSpot + oSpot + cCash;
  if (!Number.isFinite(totalNetWorth) || totalNetWorth <= 0) return prevPortfolio;

  const roundedTotal = Number(totalNetWorth.toFixed(2));
  const list = Array.isArray(prevPortfolio.netWorthHistory) ? prevPortfolio.netWorthHistory : [];
  const existing = list.find((item) => item && item.date === resolvedDate);
  if (existing && Math.abs(Number(existing.totalUsd) - roundedTotal) < 5) {
    return prevPortfolio;
  }

  const filtered = list.filter((item) => item && item.date !== resolvedDate);
  const nextHistory = [
    ...filtered,
    {
      date: resolvedDate,
      totalUsd: roundedTotal,
      binanceSpotUsd: Number(bSpot.toFixed(2)),
      okxSpotUsd: Number(oSpot.toFixed(2)),
      cashUsd: Number(cCash.toFixed(2)),
    },
  ]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-90);

  return {
    ...prevPortfolio,
    netWorthHistory: nextHistory,
  };
}

export function readPortfolioState() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultPortfolioState();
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
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(normalized));
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PORTFOLIO_UPDATED_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function summarizeDeepWaterOrders(portfolio, prices = {}, fallbackPrices = {}, options = {}) {
  const safePortfolio = portfolio && typeof portfolio === 'object' ? portfolio : createDefaultPortfolioState();
  const resolvedFallback = { ...fallbackPrices };
  for (const c of COINS_CONFIG) {
    if (!Number.isFinite(Number(resolvedFallback[c.symbol]))) {
      resolvedFallback[c.symbol] = c.fallbackPrice;
    }
  }

  const baseOrders = Array.isArray(safePortfolio.deepWaterOrders) ? safePortfolio.deepWaterOrders : [];
  const orders = baseOrders.map((o) => {
    const exchange =
      o.exchange === 'okx' || o.exchange === 'binance'
        ? o.exchange
        : getDefaultExchangeForSymbol(o.symbol);
    const limitCost = Number(o.limitPrice || 0) * Number(o.qty || 0);
    const livePx = Number(prices?.[o.symbol]?.price);
    const fbPx = Number(resolvedFallback[o.symbol]);
    const marketPrice =
      Number.isFinite(livePx) && livePx > 0
        ? livePx
        : Number.isFinite(fbPx) && fbPx > 0
        ? fbPx
        : Number(o.limitPrice || 0);
    const marketCost = marketPrice * Number(o.qty || 0);
    const savings = marketCost - limitCost;
    const realFill = safePortfolio.realFilledOrderIds?.[o.id] || null;
    const isRealFilled = Boolean(realFill);
    return {
      ...o,
      exchange,
      limitCost,
      marketPrice,
      marketCost,
      savings,
      realFill,
      isRealFilled,
      isFilled: isRealFilled,
    };
  });

  const pendingOrders = orders.filter((o) => !o.isRealFilled);
  const totalLimitCost = pendingOrders.reduce((acc, o) => acc + o.limitCost, 0);
  const totalMarketCost = pendingOrders.reduce((acc, o) => acc + o.marketCost, 0);
  const totalSavings = totalMarketCost - totalLimitCost;

  const binanceTotalLimitCost = pendingOrders
    .filter((o) => o.exchange === 'binance')
    .reduce((acc, o) => acc + o.limitCost, 0);
  const okxTotalLimitCost = pendingOrders
    .filter((o) => o.exchange === 'okx')
    .reduce((acc, o) => acc + o.limitCost, 0);

  const openLockedUsd = Math.max(0, Number(options?.openLockedUsd || 0));
  const binanceCash = Math.max(0, Number(safePortfolio.binanceAvailableUsdt || 0) - openLockedUsd);
  const excessAfterAllOrders = Math.max(0, binanceCash - binanceTotalLimitCost);
  const binanceDca = Number(safePortfolio.binanceDailyDca || 0) > 0 ? Number(safePortfolio.binanceDailyDca) : 0;
  const runwayDaysFullLoad = binanceDca > 0 ? excessAfterAllOrders / binanceDca : 0;

  const pendingOrdersSummary = {};
  for (const sym of ['BTC', 'ETH']) {
    const pending = pendingOrders.filter((o) => o.symbol === sym);
    const pendingTotalUsd = pending.reduce((sum, o) => sum + Number(o.limitCost || 0), 0);
    const pricesList = pending.map((o) => Number(o.limitPrice)).filter((p) => Number.isFinite(p) && p > 0);
    const fallbackLow = Number(safePortfolio.corridorThresholds?.[sym]?.low ?? resolvedFallback[sym] ?? 0);
    const lowestLimitPrice = pricesList.length > 0 ? Math.min(...pricesList) : fallbackLow;
    const primaryLimitPrice = pricesList.length > 0 ? pricesList[0] : lowestLimitPrice;
    pendingOrdersSummary[sym] = {
      pendingTotalUsd,
      lowestLimitPrice,
      primaryLimitPrice,
      count: pending.length,
      orders: pending.map((o) => ({
        id: o.id,
        label: o.label,
        limitPrice: o.limitPrice,
        qty: o.qty,
        limitCost: o.limitCost,
      })),
    };
  }

  return {
    orders,
    pendingOrders,
    totalLimitCost,
    totalMarketCost,
    totalSavings,
    binanceTotalLimitCost,
    okxTotalLimitCost,
    excessAfterAllOrders,
    runwayDaysFullLoad,
    pendingOrdersSummary,
  };
}

/**
 * Pure helper adjusting 90-day net worth chart stats for deposits/withdrawals
 * so capital inflows/outflows do not distort investment PnL or TWR max drawdown.
 */
export function computeCashflowAdjustedNetWorthStats(chartData = [], tradeHistory = []) {
  const rows = (Array.isArray(chartData) ? chartData : [])
    .filter((pt) => pt && typeof pt.date === 'string' && Number.isFinite(Number(pt.totalUsd)))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length === 0) {
    return {
      netCashflowUsd: 0,
      adjustedPnlUsd: 0,
      twrReturnPct: 0,
      twrMaxDrawdownPct: 0,
    };
  }

  const startDate = rows[0].date;
  const endDate = rows[rows.length - 1].date;
  const flowByDate = new Map();
  let netCashflowUsd = 0;

  for (const tx of Array.isArray(tradeHistory) ? tradeHistory : []) {
    if (!tx || (tx.type !== 'deposit' && tx.type !== 'withdraw')) continue;
    const dk = String(tx.dateKey || '').replace(/\//g, '-').slice(0, 10);
    if (!dk || dk <= startDate || dk > endDate) continue;
    const rawAmt = Number(tx.amountUsd ?? tx.totalProceedsUsd ?? tx.totalCostUsd ?? 0);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) continue;
    const signed = tx.type === 'deposit' ? rawAmt : -rawAmt;
    flowByDate.set(dk, (flowByDate.get(dk) || 0) + signed);
    netCashflowUsd += signed;
  }

  let twrIndex = 1;
  let twrPeak = 1;
  let twrMaxDd = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const prevVal = Number(rows[i - 1].totalUsd || 0);
    const currVal = Number(rows[i].totalUsd || 0);
    const flow = flowByDate.get(rows[i].date) || 0;
    if (prevVal > 0) {
      const periodRet = (currVal - flow) / prevVal - 1;
      const safeFactor = Number.isFinite(periodRet) ? Math.max(0.0001, 1 + periodRet) : 1;
      twrIndex *= safeFactor;
      if (twrIndex > twrPeak) twrPeak = twrIndex;
      const dd = twrPeak > 0 ? ((twrIndex - twrPeak) / twrPeak) * 100 : 0;
      if (dd < twrMaxDd) twrMaxDd = dd;
    }
  }

  const rawDelta = Number(rows[rows.length - 1].totalUsd || 0) - Number(rows[0].totalUsd || 0);
  return {
    netCashflowUsd: Number(netCashflowUsd.toFixed(2)),
    adjustedPnlUsd: Number((rawDelta - netCashflowUsd).toFixed(2)),
    twrReturnPct: Number(((twrIndex - 1) * 100).toFixed(2)),
    twrMaxDrawdownPct: Number(twrMaxDd.toFixed(2)),
  };
}

export function resetPortfolioState() {
  const defaults = createDefaultPortfolioState();
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(defaults));
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PORTFOLIO_UPDATED_EVENT, { detail: defaults }));
  }
  return defaults;
}
