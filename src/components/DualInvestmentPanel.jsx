import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT, isApplyingRemote, notifyLocalDataChanged } from '../utils/gistSync';
import { recordCashFlow } from '../utils/portfolioStore';

export const DUAL_INVEST_STORAGE_KEY = 'cws_v17_dual_invest';
const DUAL_SYMBOLS = ['BTC', 'ETH'];
const BINANCE_FLEX_APR = 1.79;
const ROUNDS_PER_MONTH = 90;
const ROUND_HOURS = 8;
const HOURS_PER_YEAR = 8760;
const RECORDS_CAP = 200;
const CST_OFFSET_MS = 8 * 3600 * 1000;

const TIER_META = {
  conservative: {
    id: 'conservative',
    label: '-8% 保守',
    discountRate: 0.08,
    hintRange: { BTC: '8%–18%', ETH: '12%–26%' },
    defaultApr: { BTC: 12, ETH: 16 },
  },
  balanced: {
    id: 'balanced',
    label: '-5% 均衡',
    discountRate: 0.05,
    hintRange: { BTC: '18%–35%', ETH: '25%–48%' },
    defaultApr: { BTC: 24, ETH: 32 },
  },
  aggressive: {
    id: 'aggressive',
    label: '-3% 積極',
    discountRate: 0.03,
    hintRange: { BTC: '35%–65%', ETH: '45%–85%' },
    defaultApr: { BTC: 45, ETH: 60 },
  },
  deepwater: {
    id: 'deepwater',
    label: '深水線',
    discountRate: null,
    hintRange: { BTC: '3%–10%', ETH: '3%–10%' },
    defaultApr: { BTC: 6, ETH: 6 },
  },
};

function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function floor2(n) {
  return Math.floor((Number(n) || 0) * 100) / 100;
}

function roundPrice(sym, val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return sym === 'BTC' ? Math.round(num) : round2(num);
}

function formatDurationHms(diffMs) {
  const safe = Math.max(0, Math.floor(diffMs / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function getNext8hSettlementSlot(nowMs = Date.now()) {
  const taipeiMs = nowMs + CST_OFFSET_MS;
  const taipeiDate = new Date(taipeiMs);
  const utcHour = taipeiDate.getUTCHours();
  const slotStartHour = Math.floor(utcHour / 8) * 8;
  const slotEndHour = slotStartHour + 8;

  const nextTaipeiMs = Date.UTC(
    taipeiDate.getUTCFullYear(),
    taipeiDate.getUTCMonth(),
    taipeiDate.getUTCDate(),
    slotEndHour,
    0,
    0,
    0
  );
  const nextSettlementMs = nextTaipeiMs - CST_OFFSET_MS;
  const remainingMs = Math.max(0, nextSettlementMs - nowMs);
  const taipeiDateKey = taipeiDate.toISOString().slice(0, 10);
  const startLabel = `${pad2(slotStartHour)}:00`;
  const endLabel = `${pad2(slotEndHour % 24)}:00`;

  return {
    taipeiDateKey,
    roundLabel: `${startLabel}–${endLabel} CST`,
    nextNodeLabel: `${endLabel} CST`,
    slotId: `${taipeiDateKey} ${startLabel}–${endLabel} CST`,
    nextSettlementMs,
    remainingMs,
    countdownText: formatDurationHms(remainingMs),
  };
}

export function DualInvestCountdownBadge() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const slot = getNext8hSettlementSlot(nowMs);
  return (
    <span
      className="font-num text-[11px] px-1.5 py-0.5 rounded-md border"
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--accent)',
      }}
      title={`距離下個結算節點 ${slot.nextNodeLabel}`}
    >
      {slot.countdownText}
    </span>
  );
}

function createDefaultCoinConfig(sym) {
  return {
    enabled: true,
    principalMode: 'pending',
    customPrincipalUsd: '',
    tier: 'balanced',
    targetPrice: 0,
    aprPct: TIER_META.balanced.defaultApr[sym],
    autoSyncToPortfolio: true,
  };
}

export function createDefaultDualInvestState() {
  return {
    schemaVersion: 1,
    btc: createDefaultCoinConfig('BTC'),
    eth: createDefaultCoinConfig('ETH'),
    records: [],
  };
}

function normalizeCoinConfig(raw, sym) {
  const def = createDefaultCoinConfig(sym);
  if (!raw || typeof raw !== 'object') return def;
  const validTiers = new Set(['conservative', 'balanced', 'aggressive', 'deepwater', 'custom']);
  const targetPrice = Number(raw.targetPrice);
  const aprPct = Number(raw.aprPct);
  return {
    enabled: raw.enabled !== false,
    principalMode: raw.principalMode === 'custom' ? 'custom' : 'pending',
    customPrincipalUsd:
      raw.customPrincipalUsd === '' || raw.customPrincipalUsd === undefined || raw.customPrincipalUsd === null
        ? ''
        : String(raw.customPrincipalUsd),
    tier: validTiers.has(raw.tier) ? raw.tier : def.tier,
    targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
    aprPct: Number.isFinite(aprPct) && aprPct >= 0 ? aprPct : def.aprPct,
    autoSyncToPortfolio: raw.autoSyncToPortfolio !== false,
  };
}

function normalizeDualInvestRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  const outcome = rec.outcome === 'interest' || rec.outcome === 'exercised' ? rec.outcome : 'open';
  const principalUsd = Number(rec.principalUsd);
  const targetPrice = Number(rec.targetPrice);
  const aprPct = Number(rec.aprPct);
  if (!Number.isFinite(principalUsd) || principalUsd <= 0) return null;
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const earnedInterestUsd = Number(rec.earnedInterestUsd);
  const acquiredQty = Number(rec.acquiredQty);
  const effectiveEntryPrice = Number(rec.effectiveEntryPrice);

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `di-${sym.toLowerCase()}-${Date.now()}`,
    symbol: sym,
    nodeLabel: typeof rec.nodeLabel === 'string' && rec.nodeLabel ? rec.nodeLabel : '',
    roundLabel: typeof rec.roundLabel === 'string' ? rec.roundLabel : '',
    openedAt: typeof rec.openedAt === 'string' ? rec.openedAt : new Date().toISOString(),
    settledAt: typeof rec.settledAt === 'string' ? rec.settledAt : '',
    dateKey:
      typeof rec.dateKey === 'string' && rec.dateKey
        ? rec.dateKey
        : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }),
    outcome,
    principalUsd: round2(principalUsd),
    targetPrice,
    aprPct: Number.isFinite(aprPct) && aprPct >= 0 ? aprPct : 0,
    earnedInterestUsd: Number.isFinite(earnedInterestUsd) && earnedInterestUsd >= 0 ? earnedInterestUsd : 0,
    acquiredQty: Number.isFinite(acquiredQty) && acquiredQty >= 0 ? acquiredQty : 0,
    effectiveEntryPrice:
      Number.isFinite(effectiveEntryPrice) && effectiveEntryPrice >= 0 ? effectiveEntryPrice : 0,
    syncedToPortfolio: Boolean(rec.syncedToPortfolio),
    portfolioSyncRefId: rec.portfolioSyncRefId ? String(rec.portfolioSyncRefId) : null,
    note: typeof rec.note === 'string' ? rec.note : '',
  };
}

export function normalizeDualInvestState(raw) {
  const def = createDefaultDualInvestState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const records = Array.isArray(raw.records)
    ? raw.records.map(normalizeDualInvestRecord).filter(Boolean).slice(0, RECORDS_CAP)
    : [];
  return {
    schemaVersion: 1,
    btc: normalizeCoinConfig(raw.btc, 'BTC'),
    eth: normalizeCoinConfig(raw.eth, 'ETH'),
    records,
  };
}

function readDualInvestState() {
  try {
    const raw = localStorage.getItem(DUAL_INVEST_STORAGE_KEY);
    if (raw) return normalizeDualInvestState(JSON.parse(raw));
  } catch {
    // ignore malformed localStorage state
  }
  return createDefaultDualInvestState();
}

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function formatQty(sym, qty) {
  const num = Number(qty || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(sym === 'BTC' ? 5 : 4);
}

function formatPriceUsd(sym, price) {
  const num = Number(price || 0);
  if (!Number.isFinite(num) || num <= 0) return '$0';
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: sym === 'BTC' ? 0 : 2,
    maximumFractionDigits: sym === 'BTC' ? 2 : 2,
  })}`;
}

export default function DualInvestmentPanel({
  prices,
  portfolio,
  onApplyPortfolioUpdate,
  pendingOrdersSummary,
  excessAfterBinanceOrders,
  privacyMode,
  currencyPrefs,
}) {
  const [dualState, setDualState] = useState(readDualInvestState);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [feedbackToast, setFeedbackToast] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState('all'); // 'all' | 'open' | 'settled'
  const mountedRef = useRef(false);

  const fmtMoney = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const normalized = normalizeDualInvestState(dualState);
      localStorage.setItem(DUAL_INVEST_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
    if (mountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      mountedRef.current = true;
    }
  }, [dualState]);

  useEffect(() => {
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (d.cws_v17_dual_invest && typeof d.cws_v17_dual_invest === 'object') {
        setDualState(normalizeDualInvestState(d.cws_v17_dual_invest));
      } else {
        setDualState(readDualInvestState());
      }
    };
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    return () => window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
  }, []);

  const showToast = (msg) => {
    setFeedbackToast(msg);
    setTimeout(() => setFeedbackToast(''), 3200);
  };

  const slotInfo = useMemo(() => getNext8hSettlementSlot(nowMs), [nowMs]);

  const radarAlerts = useMemo(() => {
    const list = [];
    for (const ev of RADAR_EVENTS || []) {
      const evMs = Date.parse(ev.targetIso);
      if (!Number.isFinite(evMs)) continue;
      const diffMs = evMs - nowMs;
      if (diffMs > -2 * 3600 * 1000 && diffMs <= 0) {
        list.push({
          ...ev,
          status: 'active',
          diffMs,
          countdown: '進行中（高波動窗口）',
          twTime: new Date(evMs).toLocaleString('zh-TW', {
            timeZone: 'Asia/Taipei',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }),
        });
      } else if (diffMs > 0 && diffMs <= 24 * 3600 * 1000) {
        list.push({
          ...ev,
          status: 'imminent',
          diffMs,
          countdown: formatDurationHms(diffMs),
          twTime: new Date(evMs).toLocaleString('zh-TW', {
            timeZone: 'Asia/Taipei',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }),
        });
      }
    }
    return list.sort((a, b) => a.diffMs - b.diffMs);
  }, [nowMs]);

  const highVolAlert = radarAlerts.length > 0;

  const fallbackPriceMap = useMemo(() => {
    const out = {};
    for (const c of COINS_CONFIG) {
      out[c.symbol] = Number(c.fallbackPrice || 0);
    }
    return out;
  }, []);

  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);

  const rawPendingBtc = Math.max(0, Number(pendingOrdersSummary?.BTC?.pendingTotalUsd) || 0);
  const rawPendingEth = Math.max(0, Number(pendingOrdersSummary?.ETH?.pendingTotalUsd) || 0);
  const rawPendingTotal = rawPendingBtc + rawPendingEth;

  const scaledPending = useMemo(() => {
    if (rawPendingTotal <= liveAvailableCash || rawPendingTotal <= 0) {
      return {
        BTC: round2(rawPendingBtc),
        ETH: round2(rawPendingEth),
        isScaled: false,
      };
    }
    const scale = liveAvailableCash / rawPendingTotal;
    return {
      BTC: floor2(rawPendingBtc * scale),
      ETH: floor2(rawPendingEth * scale),
      isScaled: true,
    };
  }, [rawPendingBtc, rawPendingEth, rawPendingTotal, liveAvailableCash]);

  const coinData = useMemo(() => {
    const res = {};
    for (const sym of DUAL_SYMBOLS) {
      const key = sym.toLowerCase();
      const cfg = dualState[key] || createDefaultCoinConfig(sym);
      const spot = Number(prices?.[sym]?.price) || fallbackPriceMap[sym] || 0;
      const corridorLow = Number(
        portfolio?.corridorThresholds?.[sym]?.low ??
          CORRIDOR_THRESHOLDS?.[sym]?.low ??
          pendingOrdersSummary?.[sym]?.lowestLimitPrice ??
          spot * 0.88
      );
      const pendingOrders = Array.isArray(pendingOrdersSummary?.[sym]?.orders)
        ? pendingOrdersSummary[sym].orders
        : [];
      const lowestPending = Number(pendingOrdersSummary?.[sym]?.lowestLimitPrice || corridorLow);

      const principal =
        cfg.principalMode === 'custom'
          ? Math.max(0, Number(cfg.customPrincipalUsd) || 0)
          : scaledPending[sym];

      let effTarget = Number(cfg.targetPrice) || 0;
      if (effTarget <= 0 && spot > 0 && cfg.tier !== 'custom') {
        if (cfg.tier === 'deepwater') {
          effTarget = corridorLow > 0 ? corridorLow : lowestPending;
        } else if (TIER_META[cfg.tier]?.discountRate) {
          effTarget = roundPrice(sym, spot * (1 - TIER_META[cfg.tier].discountRate));
        } else {
          effTarget = roundPrice(sym, spot * 0.95);
        }
      }

      const apr = Math.max(0, Number(cfg.aprPct) || 0);
      const discountPct = spot > 0 && effTarget > 0 ? ((spot - effTarget) / spot) * 100 : 0;
      const isTargetAboveSpot = spot > 0 && effTarget >= spot;

      const rate8h = (apr / 100) * (ROUND_HOURS / HOURS_PER_YEAR);
      const estInterest8h = principal * rate8h;
      const monthlyEstInterest = estInterest8h * ROUNDS_PER_MONTH;
      const monthlyCompoundInterest =
        principal > 0 ? principal * (Math.pow(1 + rate8h, ROUNDS_PER_MONTH) - 1) : 0;

      const flex8h = principal * (BINANCE_FLEX_APR / 100) * (ROUND_HOURS / HOURS_PER_YEAR);
      const flexMonthly = flex8h * ROUNDS_PER_MONTH;
      const netExcessVsFlex8h = estInterest8h - flex8h;
      const netExcessVsFlexMonthly = monthlyEstInterest - flexMonthly;
      const aprSpreadVsFlex = apr - BINANCE_FLEX_APR;

      const acquiredQty =
        effTarget > 0 && principal > 0 ? (principal + estInterest8h) / effTarget : 0;
      const effectiveEntryPrice = acquiredQty > 0 ? principal / acquiredQty : 0;

      const pos = portfolio?.positions?.[sym] || { held: 0, avgPrice: 0, target: null };
      const curHeld = Math.max(0, Number(pos.held || 0));
      const curAvg = Math.max(0, Number(pos.avgPrice || 0));
      const targetGoal = Number(pos.target) > 0 ? Number(pos.target) : null;
      const postHeld = curHeld + acquiredQty;
      const postAvgPrice = postHeld > 0 ? (curHeld * curAvg + principal) / postHeld : 0;
      const curTargetPct = targetGoal ? (curHeld / targetGoal) * 100 : null;
      const postTargetPct = targetGoal ? (postHeld / targetGoal) * 100 : null;

      res[sym] = {
        sym,
        key,
        cfg,
        spot,
        corridorLow,
        lowestPending,
        pendingOrders,
        principal,
        effTarget,
        apr,
        discountPct,
        isTargetAboveSpot,
        estInterest8h,
        monthlyEstInterest,
        monthlyCompoundInterest,
        flex8h,
        flexMonthly,
        netExcessVsFlex8h,
        netExcessVsFlexMonthly,
        aprSpreadVsFlex,
        acquiredQty,
        effectiveEntryPrice,
        curHeld,
        curAvg,
        targetGoal,
        postHeld,
        postAvgPrice,
        curTargetPct,
        postTargetPct,
      };
    }
    return res;
  }, [dualState, prices, fallbackPriceMap, portfolio, pendingOrdersSummary, scaledPending]);

  const totalAllocated = coinData.BTC.principal + coinData.ETH.principal;
  const exceedsLiveCash = totalAllocated > liveAvailableCash + 0.01;
  const idleCash = Math.max(0, liveAvailableCash - rawPendingTotal);

  const updateCoinConfig = (sym, patch) => {
    const key = sym.toLowerCase();
    setDualState((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || createDefaultCoinConfig(sym)),
        ...patch,
      },
    }));
  };

  const applyTierPreset = (sym, tierId) => {
    const d = coinData[sym];
    const meta = TIER_META[tierId];
    if (!meta) return;
    let nextTarget = d.effTarget;
    if (tierId === 'deepwater') {
      nextTarget = d.corridorLow > 0 ? d.corridorLow : d.lowestPending;
    } else if (d.spot > 0 && meta.discountRate) {
      nextTarget = roundPrice(sym, d.spot * (1 - meta.discountRate));
    }
    updateCoinConfig(sym, {
      tier: tierId,
      targetPrice: nextTarget,
      aprPct: meta.defaultApr[sym],
    });
  };

  const applyOrderChip = (sym, limitPrice) => {
    updateCoinConfig(sym, {
      tier: 'deepwater',
      targetPrice: Number(limitPrice),
      aprPct: TIER_META.deepwater.defaultApr[sym],
    });
  };

  const syncRecordToPortfolio = (record) => {
    if (!record || record.outcome === 'open' || record.syncedToPortfolio === true) return;
    if (typeof onApplyPortfolioUpdate !== 'function') return;

    const sym = record.symbol;
    const principalUsd = Number(record.principalUsd || 0);
    const interestUsd = Number(record.earnedInterestUsd || 0);
    const acqQty = Number(record.acquiredQty || 0);
    const effEntry = Number(record.effectiveEntryPrice || record.targetPrice || 0);

    if (record.outcome === 'interest') {
      if (interestUsd <= 0) return;
      onApplyPortfolioUpdate((prev) => {
        if (
          Array.isArray(prev?.tradeHistory) &&
          prev.tradeHistory.some((t) => t && t.dualInvestRecordId === record.id)
        ) {
          return prev;
        }
        const nextPortfolio = recordCashFlow(prev, {
          type: 'deposit',
          exchange: 'binance',
          amountUsd: interestUsd,
          dateKey: record.dateKey,
          note: `8H 雙幣低買賺息：${sym} (${record.roundLabel || record.nodeLabel})`,
        });
        if (
          nextPortfolio === prev ||
          !Array.isArray(nextPortfolio?.tradeHistory) ||
          nextPortfolio.tradeHistory.length === 0
        ) {
          return prev;
        }
        const [head, ...rest] = nextPortfolio.tradeHistory;
        return {
          ...nextPortfolio,
          tradeHistory: [{ ...head, dualInvestRecordId: record.id }, ...rest],
        };
      });
    } else if (record.outcome === 'exercised') {
      if (principalUsd <= 0 || acqQty <= 0) return;
      onApplyPortfolioUpdate((prev) => {
        if (
          Array.isArray(prev?.tradeHistory) &&
          prev.tradeHistory.some((t) => t && t.dualInvestRecordId === record.id)
        ) {
          return prev;
        }
        const prevCash = Math.max(0, Number(prev?.binanceAvailableUsdt || 0));
        const deductedCash = Math.min(prevCash, principalUsd);
        const nextCash = Math.max(0, Number((prevCash - deductedCash).toFixed(2)));
        const prevPos = prev?.positions?.[sym] || { held: 0, avgPrice: 0, target: null, note: '' };
        const prevHeld = Math.max(0, Number(prevPos.held || 0));
        const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
        const nextHeld = Number((prevHeld + acqQty).toFixed(8));
        const nextAvg = nextHeld > 0 ? (prevHeld * prevAvg + principalUsd) / nextHeld : effEntry;
        const asOfStr = (record.dateKey || slotInfo.taipeiDateKey).replace(/-/g, '/');
        const dateKey = (record.dateKey || slotInfo.taipeiDateKey).replace(/\//g, '-');

        const historyItem = {
          id: `dual-fill-${record.id}`,
          dualInvestRecordId: record.id,
          type: 'order-fill',
          timestamp: new Date().toISOString(),
          dateKey,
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
          note: `8H 雙幣低買行權接幣：${sym} (${record.roundLabel || record.nodeLabel})`,
        };

        return {
          ...prev,
          asOf: asOfStr,
          binanceAvailableUsdt: nextCash,
          positions: {
            ...(prev.positions || {}),
            [sym]: {
              ...prevPos,
              held: nextHeld,
              avgPrice: Number(nextAvg.toFixed(4)),
            },
          },
          tradeHistory: [
            historyItem,
            ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : []),
          ].slice(0, 1000),
        };
      });
    }

    setDualState((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === record.id
          ? { ...r, syncedToPortfolio: true, portfolioSyncRefId: record.id }
          : r
      ),
    }));
  };

  const handleOpenRound = (sym) => {
    const d = coinData[sym];
    if (d.principal <= 0 || d.effTarget <= 0) {
      showToast(`${sym} 本金與目標買低價必須大於 0`);
      return;
    }
    const tierLabel = TIER_META[d.cfg.tier]?.label || '自訂';
    const newRec = {
      id: `di-${sym.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol: sym,
      nodeLabel: slotInfo.slotId,
      roundLabel: slotInfo.roundLabel,
      openedAt: new Date().toISOString(),
      settledAt: '',
      dateKey: slotInfo.taipeiDateKey,
      outcome: 'open',
      principalUsd: round2(d.principal),
      targetPrice: d.effTarget,
      aprPct: d.apr,
      earnedInterestUsd: Number(d.estInterest8h.toFixed(6)),
      acquiredQty: Number(d.acquiredQty.toFixed(8)),
      effectiveEntryPrice: Number(d.effectiveEntryPrice.toFixed(4)),
      syncedToPortfolio: false,
      portfolioSyncRefId: null,
      note: `${sym} 8H 雙幣 (${tierLabel})`,
    };
    setDualState((prev) => ({
      ...prev,
      records: [newRec, ...(prev.records || [])].slice(0, RECORDS_CAP),
    }));
    showToast(`已記錄 ${sym} 本輪開單（${slotInfo.roundLabel}）`);
  };

  const handleSettleRecord = (record, outcome) => {
    if (!record || record.outcome !== 'open') return;
    const sym = record.symbol;
    const principalUsd = Number(record.principalUsd || 0);
    const earnedInterestUsd = Number(
      record.earnedInterestUsd ||
        principalUsd * (Number(record.aprPct || 0) / 100) * (ROUND_HOURS / HOURS_PER_YEAR)
    );
    const acqQty =
      outcome === 'exercised' && record.targetPrice > 0
        ? (principalUsd + earnedInterestUsd) / record.targetPrice
        : 0;
    const effEntry = outcome === 'exercised' && acqQty > 0 ? principalUsd / acqQty : 0;

    const settledRec = {
      ...record,
      outcome,
      settledAt: new Date().toISOString(),
      earnedInterestUsd: Number(earnedInterestUsd.toFixed(6)),
      acquiredQty: Number(acqQty.toFixed(8)),
      effectiveEntryPrice: Number(effEntry.toFixed(4)),
    };

    const autoSync = Boolean(dualState[sym.toLowerCase()]?.autoSyncToPortfolio);

    setDualState((prev) => ({
      ...prev,
      records: prev.records.map((r) => (r.id === record.id ? settledRec : r)),
    }));

    if (autoSync) {
      syncRecordToPortfolio(settledRec);
      showToast(
        outcome === 'interest'
          ? `${sym} 已結算賺息續滾並自動同步至幣安帳本`
          : `${sym} 已結算行權接幣並自動入帳更新底倉均價`
      );
    } else {
      showToast(
        outcome === 'interest'
          ? `${sym} 已結算為賺息續滾（可點「同步至實盤帳本」入帳）`
          : `${sym} 已結算為行權接幣（可點「同步至實盤帳本」入帳）`
      );
    }
  };

  const handleDeleteRecord = (record) => {
    if (!window.confirm(`確定刪除這筆 ${record.symbol} (${record.roundLabel || record.nodeLabel}) 紀錄嗎？\n（若已同步至實盤帳本，將保留帳本既有交易明細，僅移除雙幣追蹤紀錄）`)) {
      return;
    }
    setDualState((prev) => ({
      ...prev,
      records: prev.records.filter((r) => r.id !== record.id),
    }));
  };

  const handleExportCsv = () => {
    const rows = (dualState.records || []).map((r) => [
      r.dateKey,
      r.roundLabel || r.nodeLabel,
      r.symbol,
      r.outcome,
      r.principalUsd,
      r.targetPrice,
      r.aprPct,
      r.earnedInterestUsd,
      r.acquiredQty,
      r.effectiveEntryPrice,
      r.syncedToPortfolio ? 'synced' : 'unsynced',
      `"${String(r.note || '').replace(/"/g, '""')}"`,
    ]);
    const header =
      'dateKey,round,symbol,outcome,principalUsd,targetPrice,aprPct,earnedInterestUsd,acquiredQty,effectiveEntryPrice,syncStatus,note';
    const csv = [header, ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cws-dual-invest-${slotInfo.taipeiDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ledgerStats = useMemo(() => {
    const list = dualState.records || [];
    let settledCount = 0;
    let openCount = 0;
    let totalUsdtInterest = 0;
    let btcAcquired = 0;
    let ethAcquired = 0;
    for (const r of list) {
      if (r.outcome === 'open') {
        openCount += 1;
      } else {
        settledCount += 1;
        if (r.outcome === 'interest') {
          totalUsdtInterest += Number(r.earnedInterestUsd || 0);
        } else if (r.outcome === 'exercised') {
          if (r.symbol === 'BTC') btcAcquired += Number(r.acquiredQty || 0);
          if (r.symbol === 'ETH') ethAcquired += Number(r.acquiredQty || 0);
        }
      }
    }
    return { settledCount, openCount, totalUsdtInterest, btcAcquired, ethAcquired };
  }, [dualState.records]);

  const filteredRecords = useMemo(() => {
    const list = dualState.records || [];
    if (ledgerFilter === 'open') return list.filter((r) => r.outcome === 'open');
    if (ledgerFilter === 'settled') return list.filter((r) => r.outcome !== 'open');
    return list;
  }, [dualState.records, ledgerFilter]);

  return (
    <div className="space-y-4">
      {/* 1. 8H Countdown & Macro Volatility Radar Strip */}
      <div className="cws-card rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Clock className="w-3.5 h-3.5" />
              當前輪次：{slotInfo.roundLabel}
            </span>
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              下個結算節點 <strong className="font-num">{slotInfo.nextNodeLabel}</strong> 倒數：
              <strong className="font-num ml-1 text-sm" style={{ color: 'var(--accent)' }}>
                {slotInfo.countdownText}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="cws-elevated rounded-lg px-2.5 py-1">
              <span style={{ color: 'var(--text-muted)' }}>幣安可用 USDT：</span>
              <strong className="font-num" style={{ color: 'var(--positive)' }}>
                {fmtMoney(liveAvailableCash)}
              </strong>
            </span>
            <span className="cws-elevated rounded-lg px-2.5 py-1">
              <span style={{ color: 'var(--text-muted)' }}>BTC+ETH 待掛深水：</span>
              <strong className="font-num" style={{ color: 'var(--accent)' }}>
                {fmtMoney(rawPendingTotal)}
              </strong>
            </span>
            <span className="cws-elevated rounded-lg px-2.5 py-1">
              <span style={{ color: 'var(--text-muted)' }}>非 BTC/ETH 預備／閒置：</span>
              <strong className="font-num">
                {fmtMoney(idleCash)}
              </strong>
              <span className="ml-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                (滿血後餘 {fmtMoney(excessAfterBinanceOrders ?? 0, { decimals: 0 })})
              </span>
            </span>
          </div>
        </div>

        {/* 24H Macro Volatility Guardrail Banner */}
        {highVolAlert ? (
          <div className="rounded-xl p-3 bg-amber-500/15 border border-amber-500/40 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                高波動警戒：建議拉寬目標價至 -8% 或暫停本輪
              </span>
              <span className="text-[11px] font-normal opacity-90">
                24H 內總經事件護欄已觸發（已自動高亮 -8% 保守檔）
              </span>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px]">
              {radarAlerts.map((ev) => (
                <span
                  key={ev.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200"
                >
                  <span className="font-bold">{ev.title}</span>
                  <span className="opacity-80">({ev.level} · {ev.twTime} CST)</span>
                  <span className="font-num font-bold text-amber-300">{ev.countdown}</span>
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div
            className="rounded-xl px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 cws-elevated"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
              24H 總經雷達綠燈：未來 24 小時無一級總經／央行事件，可依折價紀律執行 8H 雙幣低買滾動（僅限 BTC &amp; ETH）。
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              結算基準：00:00 / 08:00 / 16:00 CST（每月 90 輪）
            </span>
          </div>
        )}

        {scaledPending.isScaled && (
          <div className="rounded-xl px-3 py-2 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-300">
            注意：目前 BTC+ETH 待掛深水資金（{fmtMoney(rawPendingTotal)}）大於幣安可用現金（{fmtMoney(liveAvailableCash)}），動態預設本金已按比例縮放以不超配可用現金。
          </div>
        )}

        {exceedsLiveCash && (
          <div className="rounded-xl px-3 py-2 text-xs bg-rose-500/15 border border-rose-500/35 text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              BTC + ETH 配置本金合計（{fmtMoney(totalAllocated)}）已超過幣安可用 USDT（{fmtMoney(liveAvailableCash)}），請下調自訂金額或保留現貨深水預備金。
            </span>
          </div>
        )}

        {feedbackToast && (
          <div className="rounded-xl px-3 py-2 text-xs font-semibold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
            ✓ {feedbackToast}
          </div>
        )}
      </div>

      {/* 2. Dual BTC & ETH Interactive Config + Live Calculator Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {DUAL_SYMBOLS.map((sym) => {
          const d = coinData[sym];
          const activeTierMeta = TIER_META[d.cfg.tier];

          return (
            <div key={sym} className="cws-card rounded-2xl p-4 space-y-3.5">
              {/* Card Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-2">
                  <span
                    className="px-2.5 py-1 rounded-lg text-xs font-bold font-num"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    {sym} / USDT
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    即時現價 <strong className="font-num">{formatPriceUsd(sym, d.spot)}</strong>
                  </span>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(d.cfg.autoSyncToPortfolio)}
                    onChange={(e) => updateCoinConfig(sym, { autoSyncToPortfolio: e.target.checked })}
                    className="rounded accent-cyan-400"
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>結算同步入帳</span>
                </label>
              </div>

              {/* Principal Input */}
              <div className="space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    投入本金 (USDT)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateCoinConfig(sym, {
                          principalMode: 'pending',
                          customPrincipalUsd: String(scaledPending[sym]),
                        })
                      }
                      className="px-2 py-0.5 rounded-lg text-[11px] font-semibold transition"
                      style={
                        d.cfg.principalMode === 'pending'
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                          : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                      }
                    >
                      帶入待掛深水資金 ({fmtMoney(scaledPending[sym])})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateCoinConfig(sym, {
                          principalMode: 'custom',
                          customPrincipalUsd:
                            d.cfg.customPrincipalUsd !== ''
                              ? d.cfg.customPrincipalUsd
                              : String(scaledPending[sym]),
                        })
                      }
                      className="px-2 py-0.5 rounded-lg text-[11px] font-semibold transition"
                      style={
                        d.cfg.principalMode === 'custom'
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                          : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                      }
                    >
                      自訂金額
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type={privacyMode ? 'password' : 'number'}
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={
                      d.cfg.principalMode === 'pending'
                        ? scaledPending[sym]
                        : d.cfg.customPrincipalUsd
                    }
                    onChange={(e) =>
                      updateCoinConfig(sym, {
                        principalMode: 'custom',
                        customPrincipalUsd: e.target.value,
                      })
                    }
                    placeholder="輸入投入 USDT"
                    className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold text-sm"
                  />
                  <span className="text-[11px] whitespace-nowrap font-num" style={{ color: 'var(--text-muted)' }}>
                    {maskValue(privacyMode, `${d.principal.toFixed(2)} U`)}
                  </span>
                </div>
              </div>

              {/* Target Price & Preset Pills */}
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    買低目標價 (USDT)
                  </span>
                  <span
                    className="font-num font-semibold text-[11px]"
                    style={{ color: d.isTargetAboveSpot ? 'var(--negative)' : 'var(--positive)' }}
                  >
                    相對現價 {d.discountPct >= 0 ? `-${d.discountPct.toFixed(2)}%` : `+${Math.abs(d.discountPct).toFixed(2)}%`}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyTierPreset(sym, 'deepwater')}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition border"
                    style={
                      d.cfg.tier === 'deepwater'
                        ? {
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-contrast)',
                            borderColor: 'var(--accent)',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                            borderColor: 'var(--border-subtle)',
                          }
                    }
                  >
                    深水線 ({formatPriceUsd(sym, d.corridorLow)})
                  </button>

                  {['conservative', 'balanced', 'aggressive'].map((tierId) => {
                    const meta = TIER_META[tierId];
                    const isSelected = d.cfg.tier === tierId;
                    const isRecommendedAlert = highVolAlert && tierId === 'conservative';
                    const isRiskyAlert = highVolAlert && tierId === 'aggressive';
                    return (
                      <button
                        key={tierId}
                        type="button"
                        onClick={() => applyTierPreset(sym, tierId)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition border ${
                          isRecommendedAlert ? 'ring-2 ring-amber-400/75' : ''
                        }`}
                        style={
                          isSelected
                            ? {
                                backgroundColor: isRecommendedAlert ? 'var(--warning)' : 'var(--accent)',
                                color: 'var(--accent-contrast)',
                                borderColor: isRecommendedAlert ? 'var(--warning)' : 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--bg-elevated)',
                                color: isRiskyAlert ? 'var(--negative)' : 'var(--text-secondary)',
                                borderColor: isRecommendedAlert ? 'var(--warning)' : 'var(--border-subtle)',
                              }
                        }
                        title={
                          isRecommendedAlert
                            ? '24H 高波動警戒推薦檔位'
                            : isRiskyAlert
                            ? '24H 高波動警戒期間此檔位風險偏高'
                            : `參考 APR ${meta.hintRange[sym]}`
                        }
                      >
                        {meta.label}
                        {isRecommendedAlert ? ' ★警戒推薦' : ''}
                        {isRiskyAlert ? ' ⚠高風險' : ''}
                      </button>
                    );
                  })}
                </div>

                {/* Multi-order quick chips when symbol has multiple pending orders */}
                {d.pendingOrders.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span style={{ color: 'var(--text-muted)' }}>深水掛單快選：</span>
                    {d.pendingOrders.map((po) => (
                      <button
                        key={po.id}
                        type="button"
                        onClick={() => applyOrderChip(sym, po.limitPrice)}
                        className="px-2 py-0.5 rounded-md font-num border transition hover:opacity-85"
                        style={
                          Math.abs(d.effTarget - po.limitPrice) < 0.01
                            ? {
                                borderColor: 'var(--accent)',
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--accent)',
                              }
                            : {
                                borderColor: 'var(--border-subtle)',
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--text-secondary)',
                              }
                        }
                      >
                        {formatPriceUsd(sym, po.limitPrice)}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={
                        d.cfg.tier === 'custom'
                          ? d.cfg.targetPrice > 0
                            ? d.cfg.targetPrice
                            : ''
                          : d.effTarget || ''
                      }
                      onChange={(e) =>
                        updateCoinConfig(sym, {
                          tier: 'custom',
                          targetPrice: Number(e.target.value) || 0,
                        })
                      }
                      placeholder="輸入目標買低價"
                      className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold text-sm"
                    />
                  </div>
                  <div>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={d.cfg.aprPct}
                        onChange={(e) =>
                          updateCoinConfig(sym, {
                            aprPct: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="手動填入幣安 APR (%)"
                        className="cws-input rounded-xl px-3 py-2 pr-12 w-full font-num font-bold text-sm"
                      />
                      <span
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-num font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        % APR
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <span>
                    參考 APR 區間：
                    <strong className="font-num ml-1" style={{ color: 'var(--text-secondary)' }}>
                      {activeTierMeta ? activeTierMeta.hintRange[sym] : '依幣安實盤報價手動填入'}
                    </strong>
                  </span>
                  {d.isTargetAboveSpot && (
                    <span className="text-rose-400 font-semibold">
                      ⚠ 買低目標價須低於現價（{formatPriceUsd(sym, d.spot)}）
                    </span>
                  )}
                </div>
              </div>

              {/* Live Readouts */}
              <div className="cws-elevated rounded-xl p-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      本輪 8H 預估利息
                    </div>
                    <div className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--positive)' }}>
                      +{fmtMoney(d.estInterest8h, { decimals: 2 })}
                    </div>
                    <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                      30D 等值 +{fmtMoney(d.monthlyEstInterest, { decimals: 2 })}
                      <span className="ml-1 opacity-75">
                        (複利 {fmtMoney(d.monthlyCompoundInterest, { decimals: 2 })})
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      vs 活期 {BINANCE_FLEX_APR}% 淨超額
                    </div>
                    <div
                      className="font-num font-bold text-sm mt-0.5"
                      style={{ color: d.netExcessVsFlex8h >= 0 ? 'var(--accent)' : 'var(--warning)' }}
                    >
                      {fmtMoney(d.netExcessVsFlex8h, { signed: true, decimals: 2 })} / 輪
                    </div>
                    <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                      30D 利差 {fmtMoney(d.netExcessVsFlexMonthly, { signed: true, decimals: 2 })} ({d.aprSpreadVsFlex >= 0 ? '+' : ''}{d.aprSpreadVsFlex.toFixed(2)}% APR)
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>對比 0% 純掛限價單 (單輪 / 30D)</span>
                    <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
                      +{fmtMoney(d.estInterest8h)} / +{fmtMoney(d.monthlyEstInterest)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>若行權接幣（本金+8H息）</span>
                    <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                      +{maskValue(privacyMode, `${formatQty(sym, d.acquiredQty)} ${sym}`)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>等效含息買入均價</span>
                    <span className="font-num font-semibold">
                      {maskValue(privacyMode, formatPriceUsd(sym, d.effectiveEntryPrice))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>行權後底倉混合均價</span>
                    <span className="font-num font-semibold">
                      {maskValue(
                        privacyMode,
                        `${formatPriceUsd(sym, d.curAvg)} → ${formatPriceUsd(sym, d.postAvgPrice)}`
                      )}
                    </span>
                  </div>
                  {d.targetGoal !== null && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>達標進度變化（目標 {maskValue(privacyMode, String(d.targetGoal))}）</span>
                      <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                        {maskValue(
                          privacyMode,
                          `${d.curTargetPct.toFixed(2)}% → ${d.postTargetPct.toFixed(2)}%`
                        )}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={d.principal <= 0 || d.effTarget <= 0}
                onClick={() => handleOpenRound(sym)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <PlusCircle className="w-4 h-4" />
                記錄本輪開單（{slotInfo.roundLabel}）
              </button>
            </div>
          );
        })}
      </div>

      {/* 3. 8H Rolling Execution Ledger */}
      <div className="cws-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              8H 滾動執行帳本（BTC &amp; ETH 實戰紀錄）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              先「記錄本輪開單」，於 00:00 / 08:00 / 16:00 CST 結算時點擊「賺息續滾 USDT」或「行權接幣」，支援冪等自動或手動同步至實盤帳本。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex rounded-xl p-0.5 cws-elevated">
              {[
                { id: 'all', label: `全部 (${dualState.records.length})` },
                { id: 'open', label: `進行中 (${ledgerStats.openCount})` },
                { id: 'settled', label: `已結算 (${ledgerStats.settledCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    ledgerFilter === f.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>
            {dualState.records.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
              >
                <Download className="w-3.5 h-3.5" /> 匯出 CSV
              </button>
            )}
          </div>
        </div>

        {/* Top KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="cws-elevated rounded-xl px-3 py-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              累計滾動輪數（已結算／進行中）
            </div>
            <div className="font-num font-bold text-base mt-0.5">
              {maskValue(privacyMode, `${ledgerStats.settledCount} 輪已結算`)}
              <span className="text-xs font-normal ml-1.5" style={{ color: 'var(--accent)' }}>
                / {maskValue(privacyMode, `${ledgerStats.openCount} 輪進行中`)}
              </span>
            </div>
          </div>

          <div className="cws-elevated rounded-xl px-3 py-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              累計賺取 USDT 利息（未行權續滾）
            </div>
            <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--positive)' }}>
              +{fmtMoney(ledgerStats.totalUsdtInterest, { decimals: 2 })}
            </div>
          </div>

          <div className="cws-elevated rounded-xl px-3 py-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              雙幣行權已補齊顆數（BTC / ETH）
            </div>
            <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--accent)' }}>
              {maskValue(
                privacyMode,
                `${ledgerStats.btcAcquired.toFixed(5)} BTC · ${ledgerStats.ethAcquired.toFixed(4)} ETH`
              )}
            </div>
          </div>
        </div>

        {/* Records List */}
        {filteredRecords.length === 0 ? (
          <div
            className="cws-elevated rounded-xl py-6 px-4 text-center text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            尚無符合條件的 8H 雙幣紀錄。請先在上方 BTC 或 ETH 卡片設定目標價與 APR 後點擊「記錄本輪開單」。
          </div>
        ) : (
          <div className="space-y-2">
            {filteredRecords.map((rec) => {
              const isOpen = rec.outcome === 'open';
              const isInterest = rec.outcome === 'interest';
              const isExercised = rec.outcome === 'exercised';

              return (
                <div
                  key={rec.id}
                  className="cws-elevated rounded-xl p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-md font-num font-bold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        {rec.symbol}
                      </span>
                      <span className="font-num font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        {rec.nodeLabel || `${rec.dateKey} ${rec.roundLabel}`}
                      </span>
                      {isOpen && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/35">
                          進行中
                        </span>
                      )}
                      {isInterest && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                          賺息續滾 USDT
                        </span>
                      )}
                      {isExercised && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 text-sky-300 border border-sky-500/35">
                          行權接幣 {rec.symbol}
                        </span>
                      )}
                      {rec.syncedToPortfolio && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" /> 已入實盤帳本
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-num" style={{ color: 'var(--text-secondary)' }}>
                      <span>本金 {fmtMoney(rec.principalUsd)}</span>
                      <span>目標買低 {formatPriceUsd(rec.symbol, rec.targetPrice)}</span>
                      <span>APR {Number(rec.aprPct).toFixed(1)}%</span>
                      {isOpen && (
                        <span style={{ color: 'var(--positive)' }}>
                          預估 8H 息 +{fmtMoney(rec.earnedInterestUsd, { decimals: 2 })}
                        </span>
                      )}
                      {isInterest && (
                        <span style={{ color: 'var(--positive)' }}>
                          實收利息 +{fmtMoney(rec.earnedInterestUsd, { decimals: 2 })}
                        </span>
                      )}
                      {isExercised && (
                        <span style={{ color: 'var(--accent)' }}>
                          接幣 +{maskValue(privacyMode, `${formatQty(rec.symbol, rec.acquiredQty)} ${rec.symbol}`)}
                          {' '}@ 等效 {maskValue(privacyMode, formatPriceUsd(rec.symbol, rec.effectiveEntryPrice))}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isOpen && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSettleRecord(rec, 'interest')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:opacity-85"
                        >
                          <RefreshCw className="w-3 h-3" /> 賺息續滾 USDT
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSettleRecord(rec, 'exercised')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold bg-sky-500/20 text-sky-300 border border-sky-500/35 hover:opacity-85"
                        >
                          <Coins className="w-3 h-3" /> 行權接幣 {rec.symbol}
                        </button>
                      </>
                    )}

                    {!isOpen && !rec.syncedToPortfolio && (
                      <button
                        type="button"
                        onClick={() => {
                          syncRecordToPortfolio(rec);
                          showToast(`已將 ${rec.symbol} 結算結果同步至實盤帳本`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold border hover:opacity-85"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        <ArrowRight className="w-3 h-3" /> 同步至實盤帳本
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteRecord(rec)}
                      title="刪除此筆雙幣紀錄"
                      className="p-1.5 rounded-lg hover:opacity-75"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
