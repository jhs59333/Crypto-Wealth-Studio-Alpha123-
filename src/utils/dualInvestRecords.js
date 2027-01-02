/**
 * Dual Investment record normalization, legacy 8H migration, TWAP/manual settlement,
 * portfolio ledger sync, localStorage persistence, execution tickets, and performance scorecard.
 */
import { SETTLED_DUAL_SEED_RECORDS } from '../data/marketSnapshot.js';
import { createDefaultDeepWaterOrders, reconcileSpotFillSeeds, recordCashFlow } from './portfolioStore.js';
import {
  DUAL_INVEST_STORAGE_KEY,
  DUAL_INVEST_UPDATED_EVENT,
  BINANCE_FLEX_APR,
  DEFAULT_REFERENCE_APR,
  TENOR_DAYS,
  DAYS_PER_YEAR,
  RECORDS_CAP,
  MIN_ORDER_USD,
  DEFAULT_YIELD_DEFENSE_CAP_BY_SYM,
  LEGACY_8H_RE,
  normalizeYieldDefenseCapBySym,
  toFiniteOrNull,
  round2,
  getTickSize,
  ceilToTick,
  ensureBuyLowStrike,
  ensureSellHighStrike,
} from './dualInvestMath.js';

export function createDefaultCoinConfig(sym) {
  return {
    enabled: true,
    principalMode: 'pending',
    customPrincipalUsd: '',
    tier: 'balanced',
    targetPrice: 0,
    aprPct: DEFAULT_REFERENCE_APR,
    farAprPct: '',
    sellHighAprPct: DEFAULT_REFERENCE_APR,
    autoSyncToPortfolio: true,
  };
}

export function createDefaultAutoDecisionState() {
  return {
    notifyEnabled: true,
    ethUseDeepWater: false,
    allowTier1DeepOverride: false,
    allowLowGapDeepOverride: false,
    yieldDefenseEnabled: true,
    yieldDefenseCapBySym: { ...DEFAULT_YIELD_DEFENSE_CAP_BY_SYM },
    lastEvaluatedSettlementDate: '',
    lastEvaluatedAt: '',
    lastNotifiedPreDate: '',
    lastNotifiedRolloverDate: '',
    recommendation: null,
  };
}

export function createDefaultDualInvestState() {
  const seedRecords = (Array.isArray(SETTLED_DUAL_SEED_RECORDS) ? SETTLED_DUAL_SEED_RECORDS : [])
    .map((r) => normalizeDualInvestRecord(r, false))
    .filter(Boolean);
  return {
    schemaVersion: 3,
    btc: createDefaultCoinConfig('BTC'),
    eth: createDefaultCoinConfig('ETH'),
    records: seedRecords,
    autoDecision: createDefaultAutoDecisionState(),
  };
}

const LEGACY_8H_DEFAULT_APRS = new Set([6, 12, 16, 24, 32, 45, 60]);

function normalizeCoinConfig(raw, sym, isLegacySchema = false) {
  const def = createDefaultCoinConfig(sym);
  if (!raw || typeof raw !== 'object') return def;
  const validTiers = new Set(['conservative', 'balanced', 'aggressive', 'deepwater', 'custom']);
  const targetPrice = toFiniteOrNull(raw.targetPrice);
  const rawApr = toFiniteOrNull(raw.aprPct);
  let aprPct = rawApr !== null && rawApr >= 0 ? rawApr : def.aprPct;
  if (isLegacySchema && LEGACY_8H_DEFAULT_APRS.has(aprPct)) {
    aprPct = DEFAULT_REFERENCE_APR;
  }
  const rawFarApr = toFiniteOrNull(raw.farAprPct);
  const farAprPct = rawFarApr !== null && rawFarApr > 0 ? rawFarApr : '';
  const rawSellApr = toFiniteOrNull(raw.sellHighAprPct);
  const sellHighAprPct =
    rawSellApr !== null && rawSellApr >= 0 ? rawSellApr : aprPct;
  return {
    enabled: raw.enabled !== false,
    principalMode: raw.principalMode === 'custom' ? 'custom' : 'pending',
    customPrincipalUsd:
      raw.customPrincipalUsd === '' || raw.customPrincipalUsd === undefined || raw.customPrincipalUsd === null
        ? ''
        : String(raw.customPrincipalUsd),
    tier: validTiers.has(raw.tier) ? raw.tier : def.tier,
    targetPrice: targetPrice !== null && targetPrice > 0 ? targetPrice : 0,
    aprPct,
    farAprPct,
    sellHighAprPct,
    autoSyncToPortfolio: raw.autoSyncToPortfolio !== false,
  };
}

export function normalizeDualInvestRecord(rec, isLegacySchema = false) {
  if (!rec || typeof rec !== 'object') return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  const outcome = rec.outcome === 'interest' || rec.outcome === 'exercised' ? rec.outcome : 'open';
  const principalUsd = Number(rec.principalUsd ?? rec.principal);
  const targetPrice = Number(rec.targetPrice ?? rec.strikePrice);
  const aprRaw = Number(rec.aprPct ?? rec.apr);
  if (!Number.isFinite(principalUsd) || principalUsd <= 0) return null;
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const aprPct = Number.isFinite(aprRaw) && aprRaw >= 0 ? aprRaw : 0;

  const windowSlot = typeof rec.windowSlot === 'string' ? rec.windowSlot.trim() : '';
  const nodeLabel =
    typeof rec.nodeLabel === 'string' && rec.nodeLabel.trim()
      ? rec.nodeLabel.trim()
      : windowSlot;
  const roundLabel =
    typeof rec.roundLabel === 'string' && rec.roundLabel.trim()
      ? rec.roundLabel.trim()
      : windowSlot;
  const rawDateKey =
    typeof rec.dateKey === 'string' && rec.dateKey.trim()
      ? rec.dateKey.trim().replace(/\//g, '-')
      : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  const dateKey = rawDateKey;

  const hasSettlementTime = typeof rec.settlementTime === 'string' && rec.settlementTime.trim().length > 0;
  const rawTenorDays = Number(rec.tenorDays);
  const hasTenorDays = Number.isFinite(rawTenorDays) && rawTenorDays > 0;

  const isLegacy8h =
    Boolean(windowSlot) ||
    LEGACY_8H_RE.test(`${nodeLabel} ${roundLabel} ${rec.note || ''}`) ||
    (isLegacySchema && (!hasSettlementTime || !hasTenorDays));

  const tenorDays = hasTenorDays
    ? rawTenorDays
    : isLegacy8h
    ? 8 / 24
    : TENOR_DAYS;

  const settlementTime = hasSettlementTime
    ? rec.settlementTime.trim()
    : isLegacy8h
    ? `${dateKey} (${roundLabel || nodeLabel || '8H 遷移'})`
    : `${dateKey} 16:00 CST`;

  const rawInterest = toFiniteOrNull(
    rec.earnedInterestUsd !== undefined && rec.earnedInterestUsd !== null && rec.earnedInterestUsd !== ''
      ? rec.earnedInterestUsd
      : rec.interest
  );
  const earnedInterestUsd =
    rawInterest !== null && rawInterest >= 0
      ? rawInterest
      : outcome === 'open'
      ? Number((principalUsd * (aprPct / 100) * (tenorDays / DAYS_PER_YEAR)).toFixed(6))
      : 0;

  const rawAcquired = Number(rec.acquiredQty ?? rec.qty);
  const acquiredQty = Number.isFinite(rawAcquired) && rawAcquired >= 0 ? rawAcquired : 0;

  const rawEffEntry = Number(rec.effectiveEntryPrice);
  const effectiveEntryPrice =
    Number.isFinite(rawEffEntry) && rawEffEntry >= 0 ? rawEffEntry : 0;

  const rawSettlementPrice = Number(rec.settlementPrice);
  const settlementPrice =
    Number.isFinite(rawSettlementPrice) && rawSettlementPrice > 0 ? rawSettlementPrice : null;

  const rawSpotAtEntry = Number(rec.spotAtEntry);
  const spotAtEntry =
    Number.isFinite(rawSpotAtEntry) && rawSpotAtEntry > 0 ? rawSpotAtEntry : null;

  const rawSide = String(rec.side || '').trim().toLowerCase();
  const side =
    rawSide === 'sell_high' ? 'sell_high' : rawSide === 'buy_low' ? 'buy_low' : '';

  const rawCoinQty = Number(rec.coinQty);
  const coinQty = Number.isFinite(rawCoinQty) && rawCoinQty > 0 ? rawCoinQty : 0;
  const rawEarnedCoinQty = Number(rec.earnedCoinQty);
  const earnedCoinQty = Number.isFinite(rawEarnedCoinQty) && rawEarnedCoinQty > 0 ? rawEarnedCoinQty : 0;
  const rawProceedsUsd = Number(rec.proceedsUsd);
  const proceedsUsd = Number.isFinite(rawProceedsUsd) && rawProceedsUsd > 0 ? round2(rawProceedsUsd) : 0;

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `di-${sym.toLowerCase()}-${Date.now()}`,
    symbol: sym,
    ...(side ? { side } : {}),
    ...(coinQty > 0 ? { coinQty } : {}),
    ...(earnedCoinQty > 0 ? { earnedCoinQty } : {}),
    ...(proceedsUsd > 0 ? { proceedsUsd } : {}),
    trancheRole: typeof rec.trancheRole === 'string' ? rec.trancheRole : 'single',
    nodeLabel: nodeLabel || settlementTime,
    roundLabel: roundLabel || (isLegacy8h ? '8H 遷移' : '1 天期 (16:00 CST 結算)'),
    settlementTime,
    tenorDays,
    migratedFrom8h: Boolean(rec.migratedFrom8h || isLegacy8h),
    openedAt: typeof rec.openedAt === 'string' && rec.openedAt ? rec.openedAt : new Date().toISOString(),
    settledAt: typeof rec.settledAt === 'string' ? rec.settledAt : '',
    dateKey,
    outcome,
    principalUsd: round2(principalUsd),
    targetPrice,
    ...(settlementPrice !== null ? { settlementPrice } : {}),
    ...(spotAtEntry !== null ? { spotAtEntry } : {}),
    aprPct,
    earnedInterestUsd,
    acquiredQty,
    effectiveEntryPrice,
    ...(typeof rec.csvRowHash === 'string' && rec.csvRowHash ? { csvRowHash: rec.csvRowHash } : {}),
    syncedToPortfolio: Boolean(rec.syncedToPortfolio),
    portfolioSyncRefId: rec.portfolioSyncRefId ? String(rec.portfolioSyncRefId) : null,
    note: typeof rec.note === 'string' ? rec.note : '',
  };
}

function normalizeAutoDecisionState(raw, isLegacySchema = false) {
  const def = createDefaultAutoDecisionState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;

  const rawRec =
    raw.recommendation && typeof raw.recommendation === 'object' ? raw.recommendation : null;
  const isCurrentRec = Boolean(
    rawRec &&
      Number(rawRec.schemaVersion) >= 3 &&
      typeof rawRec.settlementDateKey === 'string' &&
      rawRec.coins?.BTC &&
      rawRec.coins?.ETH
  );

  const lastEvaluatedSettlementDate =
    typeof raw.lastEvaluatedSettlementDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.lastEvaluatedSettlementDate)
      ? raw.lastEvaluatedSettlementDate
      : '';

  return {
    notifyEnabled: raw.notifyEnabled !== false,
    ethUseDeepWater: Boolean(raw.ethUseDeepWater),
    allowTier1DeepOverride: Boolean(raw.allowTier1DeepOverride),
    allowLowGapDeepOverride: Boolean(raw.allowLowGapDeepOverride),
    yieldDefenseEnabled: raw.yieldDefenseEnabled !== false,
    yieldDefenseCapBySym: normalizeYieldDefenseCapBySym(raw.yieldDefenseCapBySym),
    lastEvaluatedSettlementDate: isLegacySchema || !isCurrentRec ? '' : lastEvaluatedSettlementDate,
    lastEvaluatedAt: isCurrentRec && typeof raw.lastEvaluatedAt === 'string' ? raw.lastEvaluatedAt : '',
    lastNotifiedPreDate:
      typeof raw.lastNotifiedPreDate === 'string' ? raw.lastNotifiedPreDate : '',
    lastNotifiedRolloverDate:
      typeof raw.lastNotifiedRolloverDate === 'string' ? raw.lastNotifiedRolloverDate : '',
    recommendation: isCurrentRec ? rawRec : null,
  };
}

export function normalizeDualInvestState(raw) {
  const def = createDefaultDualInvestState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const isLegacySchema = Number(raw.schemaVersion || 1) < 3;
  const records = Array.isArray(raw.records)
    ? raw.records
        .map((r) => normalizeDualInvestRecord(r, isLegacySchema))
        .filter(Boolean)
        .slice(0, RECORDS_CAP)
    : [];
  return {
    schemaVersion: 3,
    btc: normalizeCoinConfig(raw.btc, 'BTC', isLegacySchema),
    eth: normalizeCoinConfig(raw.eth, 'ETH', isLegacySchema),
    records,
    autoDecision: normalizeAutoDecisionState(raw.autoDecision, isLegacySchema),
  };
}

export function settleDualInvestRecord(record, outcome, nowIso = new Date().toISOString()) {
  if (!record || record.outcome !== 'open') return record;
  if (outcome !== 'interest' && outcome !== 'exercised') return record;

  const isSellHigh = String(record.side || '').trim().toLowerCase() === 'sell_high';
  const principalUsd = Number(record.principalUsd || 0);
  const tenorDays =
    Number.isFinite(Number(record.tenorDays)) && Number(record.tenorDays) > 0
      ? Number(record.tenorDays)
      : TENOR_DAYS;

  if (isSellHigh) {
    const coinQty =
      Number(record.coinQty) > 0
        ? Number(record.coinQty)
        : Number(record.acquiredQty) > 0
        ? Number(record.acquiredQty)
        : record.targetPrice > 0
        ? principalUsd / Number(record.targetPrice)
        : 0;
    const rate = (Number(record.aprPct || 0) / 100) * (tenorDays / DAYS_PER_YEAR);
    const storedEarnedCoin = Number(record.earnedCoinQty);
    const earnedCoinQty =
      Number.isFinite(storedEarnedCoin) && storedEarnedCoin > 0 ? storedEarnedCoin : coinQty * rate;
    const targetPrice = Number(record.targetPrice || 0);
    const earnedInterestUsd =
      Number(record.earnedInterestUsd) > 0
        ? Number(record.earnedInterestUsd)
        : earnedCoinQty * targetPrice;
    const proceedsUsd = outcome === 'exercised' ? (coinQty + earnedCoinQty) * targetPrice : 0;

    return {
      ...record,
      outcome,
      settledAt: nowIso,
      coinQty: Number(coinQty.toFixed(8)),
      earnedCoinQty: Number(earnedCoinQty.toFixed(8)),
      earnedInterestUsd: Number(earnedInterestUsd.toFixed(6)),
      acquiredQty: outcome === 'interest' ? Number(earnedCoinQty.toFixed(8)) : Number(coinQty.toFixed(8)),
      effectiveEntryPrice: targetPrice,
      ...(proceedsUsd > 0 ? { proceedsUsd: round2(proceedsUsd) } : {}),
    };
  }

  const fallbackInterest =
    principalUsd * (Number(record.aprPct || 0) / 100) * (tenorDays / DAYS_PER_YEAR);
  const storedInterest = Number(record.earnedInterestUsd);
  const earnedInterestUsd =
    Number.isFinite(storedInterest) && storedInterest > 0 ? storedInterest : fallbackInterest;

  const acqQty =
    outcome === 'exercised' && record.targetPrice > 0
      ? (principalUsd + earnedInterestUsd) / record.targetPrice
      : 0;
  const effEntry = outcome === 'exercised' && acqQty > 0 ? principalUsd / acqQty : 0;

  return {
    ...record,
    outcome,
    settledAt: nowIso,
    earnedInterestUsd: Number(earnedInterestUsd.toFixed(6)),
    acquiredQty: Number(acqQty.toFixed(8)),
    effectiveEntryPrice: Number(effEntry.toFixed(4)),
  };
}

export function applyDualSettlementToPortfolio(prevPortfolio, record, fallbackDateKey = '') {
  if (!prevPortfolio || typeof prevPortfolio !== 'object') return prevPortfolio;
  if (!record || record.outcome === 'open') return prevPortfolio;
  if (
    Array.isArray(prevPortfolio.tradeHistory) &&
    prevPortfolio.tradeHistory.some((t) => t && t.dualInvestRecordId === record.id)
  ) {
    return prevPortfolio;
  }

  const sym = String(record.symbol || '').toUpperCase();
  const isSellHigh = String(record.side || '').trim().toLowerCase() === 'sell_high';
  const principalUsd = Number(record.principalUsd || 0);
  const interestUsd = Number(record.earnedInterestUsd || 0);
  const acqQty = Number(record.acquiredQty || 0);
  const effEntry = Number(record.effectiveEntryPrice || record.targetPrice || 0);
  const label = record.settlementTime || record.roundLabel || record.nodeLabel || '';

  if (isSellHigh) {
    const prevPos = prevPortfolio.positions?.[sym] || {
      held: 0,
      avgPrice: 0,
      target: null,
      note: '',
    };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
    const resolvedDateKey = (
      record.dateKey ||
      fallbackDateKey ||
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
    ).replace(/\//g, '-');
    const asOfStr = resolvedDateKey.replace(/-/g, '/');

    if (record.outcome === 'interest') {
      const bonusCoin = Number(record.earnedCoinQty || record.acquiredQty || 0);
      if (bonusCoin <= 0) return prevPortfolio;
      const nextHeld = Number((prevHeld + bonusCoin).toFixed(8));
      const nextAvg = nextHeld > 0 ? (prevHeld * prevAvg) / nextHeld : prevAvg;
      const historyItem = {
        id: `dual-sh-int-${record.id}`,
        dualInvestRecordId: record.id,
        type: 'order-fill',
        timestamp: new Date().toISOString(),
        dateKey: resolvedDateKey,
        exchange: 'binance',
        totalCostUsd: 0,
        prevCash: Number(prevPortfolio.binanceAvailableUsdt || 0),
        items: [
          {
            symbol: sym,
            qty: Number(bonusCoin.toFixed(8)),
            price: 0,
            cost: 0,
            prevHeld,
            prevAvgPrice: prevAvg,
          },
        ],
        note: `每日 16:00 雙幣高賣未行權賺幣息：+${bonusCoin.toFixed(6)} ${sym} (${label})`,
      };
      return {
        ...prevPortfolio,
        asOf: asOfStr,
        positions: {
          ...(prevPortfolio.positions || {}),
          [sym]: {
            ...prevPos,
            held: nextHeld,
            avgPrice: Number(nextAvg.toFixed(4)),
          },
        },
        tradeHistory: [
          historyItem,
          ...(Array.isArray(prevPortfolio.tradeHistory) ? prevPortfolio.tradeHistory : []),
        ].slice(0, 1000),
      };
    }

    if (record.outcome === 'exercised') {
      const soldQty = Math.min(prevHeld, Number(record.coinQty || acqQty || 0));
      const proceedsUsd = Number(
        record.proceedsUsd ||
          (Number(record.coinQty || acqQty || 0) + Number(record.earnedCoinQty || 0)) *
            Number(record.targetPrice || 0)
      );
      if (proceedsUsd <= 0) return prevPortfolio;
      const rawRem = prevHeld - soldQty;
      const nextHeld = rawRem <= 1e-8 ? 0 : Number(rawRem.toFixed(8));
      const nextAvg = nextHeld <= 1e-8 ? 0 : prevAvg;
      const realizedPnlUsd = prevAvg > 0 && soldQty > 0 ? round2(proceedsUsd - soldQty * prevAvg) : 0;
      const prevRealizedTotal = Number.isFinite(Number(prevPortfolio.realizedPnlTotal))
        ? Number(prevPortfolio.realizedPnlTotal)
        : 0;
      const prevCash = Math.max(0, Number(prevPortfolio.binanceAvailableUsdt || 0));
      const nextCash = round2(prevCash + proceedsUsd);
      const historyItem = {
        id: `dual-sh-sell-${record.id}`,
        dualInvestRecordId: record.id,
        type: 'sell',
        timestamp: new Date().toISOString(),
        dateKey: resolvedDateKey,
        exchange: 'binance',
        totalProceedsUsd: round2(proceedsUsd),
        realizedPnlUsd,
        items: [
          {
            symbol: sym,
            qty: Number(soldQty.toFixed(8)),
            price: Number(record.targetPrice || effEntry),
            avgCostAtSell: prevAvg,
            proceeds: round2(proceedsUsd),
            realizedPnl: realizedPnlUsd,
            prevHeld,
            prevAvgPrice: prevAvg,
          },
        ],
        note: `每日 16:00 雙幣高賣行權成交：賣出 ${soldQty.toFixed(6)} ${sym} 換回 $${proceedsUsd.toFixed(2)} U (${label})`,
      };
      return {
        ...prevPortfolio,
        asOf: asOfStr,
        binanceAvailableUsdt: nextCash,
        realizedPnlTotal: round2(prevRealizedTotal + realizedPnlUsd),
        positions: {
          ...(prevPortfolio.positions || {}),
          [sym]: {
            ...prevPos,
            held: nextHeld,
            avgPrice: nextAvg,
          },
        },
        tradeHistory: [
          historyItem,
          ...(Array.isArray(prevPortfolio.tradeHistory) ? prevPortfolio.tradeHistory : []),
        ].slice(0, 1000),
      };
    }
    return prevPortfolio;
  }

  if (record.outcome === 'interest') {
    if (interestUsd <= 0) return prevPortfolio;
    const nextPortfolio = recordCashFlow(prevPortfolio, {
      type: 'deposit',
      exchange: 'binance',
      amountUsd: interestUsd,
      dateKey: record.dateKey || fallbackDateKey,
      note: `每日 16:00 雙幣低買賺息：${sym} (${label})`,
    });
    if (
      nextPortfolio === prevPortfolio ||
      !Array.isArray(nextPortfolio?.tradeHistory) ||
      nextPortfolio.tradeHistory.length === 0
    ) {
      return prevPortfolio;
    }
    const [head, ...rest] = nextPortfolio.tradeHistory;
    return {
      ...nextPortfolio,
      tradeHistory: [{ ...head, dualInvestRecordId: record.id }, ...rest],
    };
  }

  if (record.outcome === 'exercised') {
    if (principalUsd <= 0 || acqQty <= 0) return prevPortfolio;
    const prevCash = Math.max(0, Number(prevPortfolio.binanceAvailableUsdt || 0));
    const deductedCash = Math.min(prevCash, principalUsd);
    const nextCash = Math.max(0, Number((prevCash - deductedCash).toFixed(2)));
    const prevPos = prevPortfolio.positions?.[sym] || {
      held: 0,
      avgPrice: 0,
      target: null,
      note: '',
    };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
    const nextHeld = Number((prevHeld + acqQty).toFixed(8));
    const nextAvg = nextHeld > 0 ? (prevHeld * prevAvg + principalUsd) / nextHeld : effEntry;
    const resolvedDateKey = (
      record.dateKey ||
      fallbackDateKey ||
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
    ).replace(/\//g, '-');
    const asOfStr = resolvedDateKey.replace(/-/g, '/');

    const historyItem = {
      id: `dual-fill-${record.id}`,
      dualInvestRecordId: record.id,
      type: 'order-fill',
      timestamp: new Date().toISOString(),
      dateKey: resolvedDateKey,
      exchange: 'binance',
      totalCostUsd: round2(principalUsd),
      prevCash,
      items: [
        {
          symbol: sym,
          qty: Number(acqQty.toFixed(8)),
          price: Number(effEntry.toFixed(4)),
          cost: round2(principalUsd),
          prevHeld,
          prevAvgPrice: prevAvg,
        },
      ],
      note: `每日 16:00 雙幣低買行權接幣：${sym} (${label})`,
    };

    return {
      ...prevPortfolio,
      asOf: asOfStr,
      binanceAvailableUsdt: nextCash,
      positions: {
        ...(prevPortfolio.positions || {}),
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: Number(nextAvg.toFixed(4)),
        },
      },
      tradeHistory: [
        historyItem,
        ...(Array.isArray(prevPortfolio.tradeHistory) ? prevPortfolio.tradeHistory : []),
      ].slice(0, 1000),
    };
  }

  return prevPortfolio;
}

/**
 * Idempotently reconciles verified settled Dual Investment seeds (e.g. 2026-12-04 16:00 CST)
 * into existing browser / Gist portfolio & Dual Investment state without double-counting.
 */
export function reconcileSettledSeedDualRecords(portfolio, dualState) {
  const seeds = Array.isArray(SETTLED_DUAL_SEED_RECORDS) ? SETTLED_DUAL_SEED_RECORDS : [];
  if (seeds.length === 0 || !portfolio || typeof portfolio !== 'object' || !dualState || typeof dualState !== 'object') {
    return { portfolio, dualState, changed: false };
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
  let nextRecords = Array.isArray(dualState.records) ? [...dualState.records] : [];
  let changed = false;
  let appliedAnyHoldingToPortfolio = false;

  for (const seed of seeds) {
    if (!seed?.id) continue;
    const sym = String(seed.symbol || '').toUpperCase();
    const alreadyInAppliedMap = nextPortfolio.appliedSeedSettlementIds[seed.id] === true;
    const alreadyInTradeHistory =
      Array.isArray(nextPortfolio.tradeHistory) &&
      nextPortfolio.tradeHistory.some((t) => t && t.dualInvestRecordId === seed.id);

    if (alreadyInAppliedMap || alreadyInTradeHistory) {
      if (!alreadyInAppliedMap) {
        nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
        changed = true;
      }
      continue;
    }

    const preThreshold = sym === 'BTC' ? 0.0185 : 1.0;
    const currentHeld = Number(nextPortfolio.positions?.[sym]?.held || 0);

    // 1) Check if an already-settled matching record exists
    const settledMatch = nextRecords.find(
      (r) =>
        r &&
        r.outcome === 'exercised' &&
        String(r.symbol || '').toUpperCase() === sym &&
        String(r.dateKey || '').replace(/\//g, '-') === seed.dateKey &&
        Math.abs(Number(r.principalUsd || 0) - seed.principalUsd) <= 1
    );

    if (settledMatch) {
      nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
      changed = true;
      continue;
    }

    // 2) Check if an open matching record exists (upgrade in-place)
    const openMatchIdx = nextRecords.findIndex(
      (r) =>
        r &&
        r.outcome === 'open' &&
        String(r.symbol || '').toUpperCase() === sym &&
        Math.abs(Number(r.principalUsd || 0) - seed.principalUsd) <= 1 &&
        Math.abs(Number(r.targetPrice || 0) - seed.targetPrice) <= 5
    );

    if (openMatchIdx >= 0) {
      const existingOpen = nextRecords[openMatchIdx];
      const upgraded = normalizeDualInvestRecord(
        {
          ...existingOpen,
          outcome: 'exercised',
          settlementTime: seed.settlementTime,
          settledAt: seed.settledAt,
          dateKey: seed.dateKey,
          settlementPrice: seed.settlementPrice,
          aprPct: seed.aprPct,
          earnedInterestUsd: seed.earnedInterestUsd,
          acquiredQty: seed.acquiredQty,
          effectiveEntryPrice: seed.effectiveEntryPrice,
          syncedToPortfolio: true,
          note: seed.note,
        },
        false
      );
      if (upgraded) {
        nextRecords[openMatchIdx] = upgraded;
        if (currentHeld < preThreshold) {
          const updatedPortfolio = applyDualSettlementToPortfolio(
            nextPortfolio,
            upgraded,
            seed.dateKey
          );
          if (updatedPortfolio !== nextPortfolio) {
            nextPortfolio = {
              ...updatedPortfolio,
              appliedSeedSettlementIds: { ...nextPortfolio.appliedSeedSettlementIds },
            };
            appliedAnyHoldingToPortfolio = true;
          }
        }
      }
      nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
      changed = true;
      continue;
    }

    // 3) No matching record: prepend seed record, and apply holding delta only if pre-settlement
    const normalizedSeed = normalizeDualInvestRecord(seed, false);
    if (normalizedSeed) {
      nextRecords = [normalizedSeed, ...nextRecords].slice(0, RECORDS_CAP);
      if (currentHeld < preThreshold) {
        const updatedPortfolio = applyDualSettlementToPortfolio(
          nextPortfolio,
          normalizedSeed,
          seed.dateKey
        );
        if (updatedPortfolio !== nextPortfolio) {
          nextPortfolio = {
            ...updatedPortfolio,
            appliedSeedSettlementIds: { ...nextPortfolio.appliedSeedSettlementIds },
          };
          appliedAnyHoldingToPortfolio = true;
        }
      }
    }
    nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
    changed = true;
  }

  if (appliedAnyHoldingToPortfolio) {
    const orders = Array.isArray(nextPortfolio.deepWaterOrders) ? nextPortfolio.deepWaterOrders : [];
    const hasNoRealFills = Object.keys(nextPortfolio.realFilledOrderIds || {}).length === 0;
    const isLegacyPre1204Orders = orders.some(
      (o) =>
        o &&
        ((o.id === 'btc-deep-1' && Math.abs(Number(o.qty) - 0.00491) < 1e-6) ||
          (o.id === 'eth-deep-1' && Math.abs(Number(o.qty) - 0.2) < 1e-6))
    );
    if (hasNoRealFills && isLegacyPre1204Orders) {
      nextPortfolio = {
        ...nextPortfolio,
        deepWaterOrders: createDefaultDeepWaterOrders(),
      };
    }
  }

  const spotFillRes = reconcileSpotFillSeeds(nextPortfolio);
  if (spotFillRes.changed) {
    nextPortfolio = spotFillRes.portfolio;
    changed = true;
  }

  if (!changed) {
    return { portfolio, dualState, changed: false };
  }

  return {
    portfolio: nextPortfolio,
    dualState: {
      ...dualState,
      records: nextRecords,
    },
    changed: true,
  };
}

export function readDualInvestState() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultDualInvestState();
    const raw = localStorage.getItem(DUAL_INVEST_STORAGE_KEY);
    if (raw) return normalizeDualInvestState(JSON.parse(raw));
  } catch {
    // ignore malformed localStorage state
  }
  return createDefaultDualInvestState();
}

export function saveDualInvestState(nextState, { origin = 'external' } = {}) {
  const normalized = normalizeDualInvestState(nextState);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DUAL_INVEST_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(DUAL_INVEST_UPDATED_EVENT, {
          detail: { state: normalized, origin },
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function isBrowserNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function triggerDailyRolloverNotification({ title, body }) {
  if (typeof window === 'undefined') {
    return { delivered: false, method: 'banner' };
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        tag: 'cws-daily-16h-dual-invest-rollover',
        renotify: true,
      });
      return { delivered: true, method: 'browser' };
    } catch {
      // Mobile browsers may reject `new Notification()` without SW; fall back to banner
    }
  }
  return { delivered: false, method: 'banner' };
}

/**
 * Pure helper validating and formatting a single-leg Buy-Low execution ticket
 * against live spot and Binance tick/minimum invariants.
 */
export function buildBuyLowExecutionTicket({
  sym,
  strikePrice,
  principalUsd,
  aprPct = DEFAULT_REFERENCE_APR,
  spot,
  settlementLabel = '',
  settlementDateKey = '',
  trancheLabel = '深防低買',
  privacyMode = false,
} = {}) {
  const cleanSym = String(sym || '').trim().toUpperCase();
  if (cleanSym !== 'BTC' && cleanSym !== 'ETH') {
    return { ok: false, error: '雙幣投資僅支援 BTC 與 ETH' };
  }
  const liveSpot = Number(spot);
  if (!Number.isFinite(liveSpot) || liveSpot <= 0) {
    return { ok: false, error: '無有效現價，請等待行情連線後重試' };
  }
  const tick = getTickSize(cleanSym);
  const rawStrike = Number(strikePrice);
  if (!Number.isFinite(rawStrike) || rawStrike <= 0) {
    return { ok: false, error: '請提供有效的買低目標價' };
  }
  if (rawStrike >= liveSpot) {
    return { ok: false, error: `${cleanSym} 目標買低價必須嚴格低於即時現價` };
  }
  const alignedStrike = ensureBuyLowStrike(rawStrike, liveSpot, tick, cleanSym);
  if (!(alignedStrike > 0 && alignedStrike < liveSpot)) {
    return { ok: false, error: `${cleanSym} 目標買低價必須嚴格低於即時現價` };
  }
  const cleanPrincipal = round2(Number(principalUsd));
  if (!Number.isFinite(cleanPrincipal) || cleanPrincipal < MIN_ORDER_USD) {
    return { ok: false, error: `申購本金需達幣安最低門檻 $${MIN_ORDER_USD} U` };
  }

  const cleanApr =
    Number.isFinite(Number(aprPct)) && Number(aprPct) >= 0 ? Number(aprPct) : DEFAULT_REFERENCE_APR;
  const discountPct = round2(((liveSpot - alignedStrike) / liveSpot) * 100);
  const rate1d = (cleanApr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
  const estInterest1d = Number((cleanPrincipal * rate1d).toFixed(6));
  const acquiredQty = Number(((cleanPrincipal + estInterest1d) / alignedStrike).toFixed(8));
  const effectiveEntryPrice =
    acquiredQty > 0 ? Number((cleanPrincipal / acquiredQty).toFixed(4)) : 0;

  const strikeText =
    cleanSym === 'BTC'
      ? Math.round(alignedStrike).toLocaleString('en-US')
      : alignedStrike.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const settleText = settlementLabel || (settlementDateKey ? `${settlementDateKey} 16:00 CST` : '明日 16:00 CST');
  const clipboardText = privacyMode
    ? `[幣安雙幣 1D 買低] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (-${discountPct.toFixed(2)}%) | 本金 ••••• | APR ${cleanApr}% | 結算 ${settleText}`
    : `[幣安雙幣 1D 買低] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (-${discountPct.toFixed(2)}%) | 本金 $${cleanPrincipal.toFixed(2)} U | APR ${cleanApr}% | 預估接幣 ${acquiredQty.toFixed(6)} ${cleanSym} | 結算 ${settleText}`;

  return {
    ok: true,
    error: '',
    symbol: cleanSym,
    trancheLabel,
    strikePrice: alignedStrike,
    principalUsd: cleanPrincipal,
    aprPct: cleanApr,
    discountPct,
    estInterest1d,
    acquiredQty,
    effectiveEntryPrice,
    settlementLabel: settleText,
    settlementDateKey,
    clipboardText,
  };
}

/**
 * Pure helper validating and formatting a single-leg Sell-High execution ticket
 * against live spot, cost-floor protection, and Binance tick/minimum invariants.
 */
export function buildSellHighExecutionTicket({
  sym,
  strikePrice,
  coinQty,
  aprPct = DEFAULT_REFERENCE_APR,
  spot,
  costFloorPrice = 0,
  settlementLabel = '',
  settlementDateKey = '',
  trancheLabel = '波段高賣',
  privacyMode = false,
} = {}) {
  const cleanSym = String(sym || '').trim().toUpperCase();
  if (cleanSym !== 'BTC' && cleanSym !== 'ETH') {
    return { ok: false, error: '雙幣投資僅支援 BTC 與 ETH' };
  }
  const liveSpot = Number(spot);
  if (!Number.isFinite(liveSpot) || liveSpot <= 0) {
    return { ok: false, error: '無有效現價，請等待行情連線後重試' };
  }
  const tick = getTickSize(cleanSym);
  const rawStrike = Number(strikePrice);
  if (!Number.isFinite(rawStrike) || rawStrike <= 0) {
    return { ok: false, error: '請提供有效的高賣目標價' };
  }
  if (rawStrike <= liveSpot) {
    return { ok: false, error: `${cleanSym} 高賣目標價必須嚴格高於即時現價` };
  }
  const alignedStrike = ensureSellHighStrike(rawStrike, liveSpot, tick, cleanSym);
  if (!(alignedStrike > liveSpot)) {
    return { ok: false, error: `${cleanSym} 高賣目標價必須嚴格高於即時現價` };
  }
  const minFloor = Number(costFloorPrice) > 0 ? ceilToTick(Number(costFloorPrice) * 1.005, tick) : 0;
  if (minFloor > 0 && alignedStrike < minFloor) {
    return { ok: false, error: `${cleanSym} 高賣價低於持倉成本安全地板 ($${minFloor.toLocaleString('en-US')})，嚴禁虧本賣飛` };
  }

  const cleanQty = Number(Number(coinQty).toFixed(8));
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    return { ok: false, error: `請輸入有效的 ${cleanSym} 投入顆數` };
  }
  const notionalUsd = round2(cleanQty * alignedStrike);
  if (notionalUsd < MIN_ORDER_USD) {
    return { ok: false, error: `高賣等值金額需達幣安最低門檻 $${MIN_ORDER_USD} U` };
  }

  const cleanApr =
    Number.isFinite(Number(aprPct)) && Number(aprPct) >= 0 ? Number(aprPct) : DEFAULT_REFERENCE_APR;
  const premiumPct = round2(((alignedStrike - liveSpot) / liveSpot) * 100);
  const rate1d = (cleanApr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
  const estInterestCoin = Number((cleanQty * rate1d).toFixed(8));
  const estInterestUsd = Number((estInterestCoin * alignedStrike).toFixed(6));
  const proceedsUsd = round2((cleanQty + estInterestCoin) * alignedStrike);

  const strikeText =
    cleanSym === 'BTC'
      ? Math.round(alignedStrike).toLocaleString('en-US')
      : alignedStrike.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const settleText = settlementLabel || (settlementDateKey ? `${settlementDateKey} 16:00 CST` : '明日 16:00 CST');
  const clipboardText = privacyMode
    ? `[幣安雙幣 1D 高賣] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (+${premiumPct.toFixed(2)}%) | 數量 ••••• | APR ${cleanApr}% | 結算 ${settleText}`
    : `[幣安雙幣 1D 高賣] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (+${premiumPct.toFixed(2)}%) | 數量 ${cleanQty.toFixed(cleanSym === 'BTC' ? 5 : 4)} ${cleanSym} (約 $${notionalUsd.toFixed(2)} U) | APR ${cleanApr}% | 結算 ${settleText}`;

  return {
    ok: true,
    error: '',
    symbol: cleanSym,
    side: 'sell_high',
    trancheLabel,
    strikePrice: alignedStrike,
    coinQty: cleanQty,
    principalUsd: notionalUsd,
    aprPct: cleanApr,
    premiumPct,
    estInterestCoin,
    estInterestUsd,
    proceedsUsd,
    settlementLabel: settleText,
    settlementDateKey,
    clipboardText,
  };
}

function classifyPerfTranche(rec) {
  const role = String(rec?.trancheRole || '').toLowerCase();
  const label = `${role} ${rec?.nodeLabel || ''} ${rec?.note || ''}`.toLowerCase();
  if (role.includes('near') || label.includes('近防') || label.includes('40%')) return 'near';
  if (role.includes('deep') || role.includes('far') || label.includes('深防') || label.includes('深水') || label.includes('60%')) return 'deep';
  return 'other';
}

/**
 * Pure performance scorecard summarizer over Dual Investment execution records.
 * Computes non-exercise win rate, weighted realized APR, cumulative interest,
 * exercised discount savings, BTC/ETH breakdown, and 40/60 tranche comparison.
 */
export function summarizeDualPerformance(records = [], prices = {}, fallbackPrices = {}) {
  const safeRecords = Array.isArray(records) ? records.filter((r) => r && (r.symbol === 'BTC' || r.symbol === 'ETH')) : [];
  let openCount = 0;
  let settledCount = 0;
  let interestCount = 0;
  let exercisedCount = 0;
  let totalUsdtInterestUsd = 0;
  let sellHighCoinInterestUsd = 0;
  const sellHighCoinInterestBySym = { BTC: 0, ETH: 0 };
  let btcAcquired = 0;
  let ethAcquired = 0;
  let exercisedCostUsd = 0;
  let exercisedMarketValueUsd = 0;
  let exercisedDiscountPctSum = 0;
  let exercisedDiscountPctCount = 0;
  let totalSavedUsd = 0;
  let weightedAprNum = 0;
  let weightedAprDenom = 0;

  const bySymbol = {
    BTC: { settledCount: 0, interestCount: 0, exercisedCount: 0, interestUsd: 0, winRatePct: null },
    ETH: { settledCount: 0, interestCount: 0, exercisedCount: 0, interestUsd: 0, winRatePct: null },
  };
  const byTranche = {
    near: { count: 0, interestCount: 0, exercisedCount: 0, winRatePct: null, interestUsd: 0 },
    deep: { count: 0, interestCount: 0, exercisedCount: 0, winRatePct: null, interestUsd: 0 },
    other: { count: 0, interestCount: 0, exercisedCount: 0, winRatePct: null, interestUsd: 0 },
  };

  for (const r of safeRecords) {
    if (r.outcome === 'open') {
      openCount += 1;
      continue;
    }
    if (r.outcome !== 'interest' && r.outcome !== 'exercised') continue;

    settledCount += 1;
    const sym = r.symbol === 'ETH' ? 'ETH' : 'BTC';
    const isSellHigh = String(r.side || '').trim().toLowerCase() === 'sell_high';
    const liveSpot = Number(prices?.[sym]?.price) || Number(fallbackPrices?.[sym]) || 0;
    const principal = Math.max(0, Number(r.principalUsd) || 0);
    const tenor = Number(r.tenorDays) > 0 ? Number(r.tenorDays) : TENOR_DAYS;
    const coinIntQty = Math.max(0, Number(r.earnedCoinQty) || 0);
    const usdtInt = Math.max(0, Number(r.earnedInterestUsd) || 0);
    const effIntUsd = isSellHigh && coinIntQty > 0 ? coinIntQty * (liveSpot || Number(r.targetPrice) || 0) : usdtInt;

    if (principal > 0) {
      const explicitApr = Number(r.aprPct);
      const realizedApr =
        Number.isFinite(explicitApr) && explicitApr > 0
          ? explicitApr
          : effIntUsd > 0
          ? (effIntUsd / principal) * (DAYS_PER_YEAR / tenor) * 100
          : 0;
      if (realizedApr > 0) {
        weightedAprNum += principal * realizedApr;
        weightedAprDenom += principal;
      }
    }

    const trancheKey = classifyPerfTranche(r);
    byTranche[trancheKey].count += 1;
    bySymbol[sym].settledCount += 1;

    if (r.outcome === 'interest') {
      interestCount += 1;
      bySymbol[sym].interestCount += 1;
      byTranche[trancheKey].interestCount += 1;
      if (isSellHigh && coinIntQty > 0) {
        sellHighCoinInterestBySym[sym] += coinIntQty;
        sellHighCoinInterestUsd += effIntUsd;
      }
      totalUsdtInterestUsd += effIntUsd;
      byTranche[trancheKey].interestUsd += effIntUsd;
      bySymbol[sym].interestUsd += effIntUsd;
    } else {
      exercisedCount += 1;
      bySymbol[sym].exercisedCount += 1;
      byTranche[trancheKey].exercisedCount += 1;

      if (!isSellHigh) {
        const qty = Math.max(0, Number(r.acquiredQty) || 0);
        if (sym === 'BTC') btcAcquired += qty;
        else ethAcquired += qty;
        exercisedCostUsd += principal;
        exercisedMarketValueUsd += qty * (liveSpot || Number(r.targetPrice) || 0);

        const refSpot = Number(r.spotAtEntry);
        const effEntry = Number(r.effectiveEntryPrice) > 0 ? Number(r.effectiveEntryPrice) : Number(r.targetPrice) || 0;
        if (Number.isFinite(refSpot) && refSpot > 0 && effEntry > 0 && qty > 0) {
          const pctSaved = ((refSpot - effEntry) / refSpot) * 100;
          exercisedDiscountPctSum += pctSaved;
          exercisedDiscountPctCount += 1;
          totalSavedUsd += (refSpot - effEntry) * qty;
        }
      }
    }
  }

  for (const sym of ['BTC', 'ETH']) {
    const s = bySymbol[sym];
    s.interestUsd = round2(s.interestUsd);
    s.winRatePct = s.settledCount > 0 ? Number(((s.interestCount / s.settledCount) * 100).toFixed(1)) : null;
  }
  for (const k of ['near', 'deep', 'other']) {
    const t = byTranche[k];
    t.interestUsd = round2(t.interestUsd);
    t.winRatePct = t.count > 0 ? Number(((t.interestCount / t.count) * 100).toFixed(1)) : null;
  }

  const interestWinRatePct =
    settledCount > 0 ? Number(((interestCount / settledCount) * 100).toFixed(1)) : null;
  const weightedRealizedApr =
    weightedAprDenom > 0 ? Number((weightedAprNum / weightedAprDenom).toFixed(1)) : null;
  const aprAlphaMultiple =
    weightedRealizedApr !== null && BINANCE_FLEX_APR > 0
      ? Number((weightedRealizedApr / BINANCE_FLEX_APR).toFixed(1))
      : null;
  const exercisedUnrealizedUsd = round2(exercisedMarketValueUsd - exercisedCostUsd);
  const avgDiscountSavedPct =
    exercisedDiscountPctCount > 0
      ? Number((exercisedDiscountPctSum / exercisedDiscountPctCount).toFixed(2))
      : null;

  return {
    totalCount: safeRecords.length,
    openCount,
    settledCount,
    interestCount,
    exercisedCount,
    interestWinRatePct,
    totalUsdtInterestUsd: round2(totalUsdtInterestUsd),
    sellHighCoinInterestUsd: round2(sellHighCoinInterestUsd),
    sellHighCoinInterestBySym,
    weightedRealizedApr,
    flexBenchmarkApr: BINANCE_FLEX_APR,
    aprAlphaMultiple,
    btcAcquired,
    ethAcquired,
    exercisedUnrealizedUsd,
    exercisedSavings: {
      count: exercisedDiscountPctCount,
      avgDiscountSavedPct,
      totalSavedUsd: round2(totalSavedUsd),
    },
    bySymbol,
    byTranche,
  };
}

