import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT, isApplyingRemote, notifyLocalDataChanged } from '../utils/gistSync';
import { computeDualMarketSignals } from '../utils/taMetrics';
import { FORCE_REALTIME_SYNC_EVENT, isPageVisible } from '../utils/realtimeBus';
import { CRYPTO_BUZZ_UPDATED_EVENT, readCryptoBuzzCache } from '../utils/cryptoBuzzEngine';
import {
  fetchSettlementTwapPrice,
  readDualTwapCache,
  writeDualTwapCache,
} from '../utils/dualTwap';
import {
  DERIV_ALL_AT_KEY,
  DERIV_ALL_CACHE_KEY,
  fetchBinanceFuturesDirectSnapshot,
  fetchOkxDirectFallbackSnapshot,
} from '../utils/derivativesRealtime';
import {
  BINANCE_FLEX_APR,
  BTC_DEEP_WATER_TICK,
  CST_OFFSET_MS,
  DAYS_PER_YEAR,
  DCA_RESERVE_USD,
  DEFAULT_REFERENCE_APR,
  DUAL_INVEST_STORAGE_KEY,
  DUAL_INVEST_UPDATED_EVENT,
  DUAL_SYMBOLS,
  MIN_ORDER_USD,
  PRE_ROLLOVER_NOTIFY_MS,
  RECORDS_CAP,
  ROUNDS_PER_MONTH,
  TENOR_DAYS,
  TIER_META,
  applyDualSettlementToPortfolio,
  buildBuyLowExecutionTicket,
  buildSellHighExecutionTicket,
  claimNotificationSlot,
  computeDailyDualDecision,
  computeMinFairApr,
  createDefaultCoinConfig,
  createDefaultDualInvestState,
  ensureBuyLowStrike,
  ensureSellHighStrike,
  evaluateAprEdge,
  evaluateBmsbWwiCycleRegime,
  evaluateTwapSettlement,
  floor2,
  floorToTick,
  getDailySettlementSlot,
  getTickSize,
  isBrowserNotificationSupported,
  isLivePriceSource,
  normalizeDualInvestState,
  parseSettlementTimeMs,
  readCachedBmsbWwiInputs,
  readDualInvestState,
  resolveBtcDeepWaterTarget,
  round2,
  settleDualInvestRecord,
  summarizeDualPerformance,
  triggerDailyRolloverNotification,
} from '../utils/dualInvestEngine';
import DualTrendRadar from './DualTrendRadar';
import DualRecordsLedger from './DualRecordsLedger';
import DualCoinStrategyCard from './DualCoinStrategyCard';
import DualYieldDefenseBar from './DualYieldDefenseBar';
import { ConfirmDialog } from './ui/Primitives';

export {
  DUAL_INVEST_STORAGE_KEY,
  createDefaultDualInvestState,
  getDailySettlementSlot,
  normalizeDualInvestState,
};

const DUAL_KLINES_CACHE_KEY = 'cws_v17_dual_klines_cache';
const DERIVATIVES_CACHE_KEY = 'cws_v17_derivatives_cache';
const DUAL_KLINES_TTL_MS = 60 * 1000;
const DUAL_DERIV_TTL_MS = 2 * 60 * 1000;

function csvCell(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function getRecord16hSettlementMeta(rec) {
  const settleMs = parseSettlementTimeMs(rec?.settlementTime, rec?.dateKey);
  if (!Number.isFinite(settleMs)) return null;
  const dateStr = new Date(settleMs + CST_OFFSET_MS).toISOString().slice(0, 10);
  const sym = String(rec?.symbol || '').toUpperCase();
  if (!sym) return null;
  return {
    key: `${sym}:${dateStr}`,
    symbol: sym,
    date: dateStr,
    settleMs,
  };
}

import DualInvestCountdownBadge from './DualInvestCountdownBadge';
export { DualInvestCountdownBadge };

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function resolveActiveDeepTick(sym, spot, portfolio) {
  if (sym === 'BTC') return resolveBtcDeepWaterTarget(spot, portfolio).tick;
  const ethTick = getTickSize('ETH');
  const filledMap = portfolio?.realFilledOrderIds || {};
  const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  const ethOrders = orders.filter(
    (order) => order && String(order.symbol || '').toUpperCase() === 'ETH' && Number(order.limitPrice) > 0
  );
  const activeBelowSpot = ethOrders
    .filter((order) => !filledMap[order.id] && Number(order.limitPrice) < spot)
    .sort((a, b) => Number(b.limitPrice) - Number(a.limitPrice));
  if (activeBelowSpot.length > 0) {
    return ensureBuyLowStrike(Number(activeBelowSpot[0].limitPrice), spot, ethTick, 'ETH');
  }
  if (ethOrders.length === 0) {
    const legacyLines = [
      { line: 1558, tick: 1555, id: 'eth-deep-1' },
      { line: 1360, tick: 1360, id: 'eth-deep-2' },
      { line: 1160, tick: 1160, id: 'eth-deep-3' },
    ];
    for (const item of legacyLines) {
      if (!filledMap[item.id] && spot > item.line) {
        return item.tick;
      }
    }
  }
  return ensureBuyLowStrike(spot * 0.95, spot, ethTick, 'ETH');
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
    maximumFractionDigits: sym === 'BTC' ? 0 : 2,
  })}`;
}

const REGIME_BADGE_STYLE = {
  tier1_macro_lock: 'cws-badge-neg',
  knife_circuit_breaker: 'cws-badge-neg',
  macro_caution: 'cws-badge-warn',
  normal_precision: 'cws-badge-pos',
};

function readDualKlinesCache() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DUAL_KLINES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.coins) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeDualKlinesCache(payload) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DUAL_KLINES_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

function extractDerivativesFromParsed(parsed) {
  const coins = parsed?.data?.coins || parsed?.coins || {};
  const fundingHint = {};
  const derivatives = {};
  for (const sym of DUAL_SYMBOLS) {
    const c = coins?.[sym] || {};
    const rawRate = c.fundingRatePct;
    const fr =
      rawRate === null || rawRate === undefined || String(rawRate).trim() === ''
        ? NaN
        : Number(rawRate);
    const rawLs = c.longShortRatio;
    const lsr =
      rawLs === null || rawLs === undefined || String(rawLs).trim() === ''
        ? NaN
        : Number(rawLs);
    if (Number.isFinite(fr)) fundingHint[sym] = fr;
    derivatives[sym] = {
      ...(Number.isFinite(fr) ? { fundingRatePct: fr } : {}),
      ...(Number.isFinite(lsr) && lsr > 0 ? { longShortRatio: lsr } : {}),
    };
  }
  return { fundingHint, derivatives };
}

function readDerivativesTelemetry() {
  try {
    if (typeof localStorage === 'undefined') return { fundingHint: {}, derivatives: {} };
    const raw =
      localStorage.getItem(DERIV_ALL_CACHE_KEY) ||
      localStorage.getItem(DERIVATIVES_CACHE_KEY);
    if (!raw) return { fundingHint: {}, derivatives: {} };
    return extractDerivativesFromParsed(JSON.parse(raw));
  } catch {
    return { fundingHint: {}, derivatives: {} };
  }
}

async function fetchLiveDerivativesTelemetry(force = false) {
  try {
    if (typeof localStorage !== 'undefined' && !force) {
      const at = Number(localStorage.getItem(DERIV_ALL_AT_KEY) || '0');
      const cached = localStorage.getItem(DERIV_ALL_CACHE_KEY);
      if (cached && Number.isFinite(at) && Date.now() - at < DUAL_DERIV_TTL_MS) {
        return extractDerivativesFromParsed(JSON.parse(cached));
      }
    }
  } catch {
    // ignore cache parse errors
  }

  let payload = null;
  try {
    payload = await fetchBinanceFuturesDirectSnapshot();
  } catch {
    // fallback below
  }
  if (!payload?.coins) {
    try {
      const res = await fetch(`/api/derivatives-live?scope=all${force ? '&force=1' : ''}`, {
        signal: AbortSignal.timeout(5000),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (json?.coins) payload = json;
      }
    } catch {
      // fallback below
    }
  }
  if (!payload?.coins) {
    try {
      payload = await fetchOkxDirectFallbackSnapshot();
    } catch {
      // ignore
    }
  }
  if (payload?.coins) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(DERIV_ALL_CACHE_KEY, JSON.stringify(payload));
        localStorage.setItem(DERIV_ALL_AT_KEY, String(Date.now()));
      }
    } catch {
      // ignore quota errors
    }
    return extractDerivativesFromParsed(payload);
  }
  return readDerivativesTelemetry();
}

async function fetchBinanceDirectKlines(symbol, interval, limit) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}USDT&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Binance ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty');
  return {
    symbol,
    provider: 'Binance Direct',
    candles: rows
      .map((r) => ({
        ts: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]) || 0,
      }))
      .filter((c) => Number.isFinite(c.ts) && c.close > 0),
  };
}

async function fetchDualKlinesBundle() {
  try {
    const res = await fetch('/api/klines-live?mode=dual', { signal: AbortSignal.timeout(6500) });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json();
      if (json?.ok && json?.coins) {
        return {
          fetchedAt: json.fetchedAt || new Date().toISOString(),
          fetchedMs: Date.now(),
          coins: json.coins,
        };
      }
    }
  } catch {
    // fallback to browser-direct Binance spot klines (helpful in local vite dev)
  }

  const coins = { BTC: {}, ETH: {} };
  await Promise.all(
    [
      { sym: 'BTC', bar: '1H', bin: '1h', limit: 72 },
      { sym: 'BTC', bar: '4H', bin: '4h', limit: 60 },
      { sym: 'BTC', bar: '1D', bin: '1d', limit: 30 },
      { sym: 'ETH', bar: '1H', bin: '1h', limit: 72 },
      { sym: 'ETH', bar: '4H', bin: '4h', limit: 60 },
      { sym: 'ETH', bar: '1D', bin: '1d', limit: 30 },
    ].map(async (item) => {
      try {
        coins[item.sym][item.bar] = await fetchBinanceDirectKlines(item.sym, item.bin, item.limit);
      } catch {
        // ignore partial fetch failure
      }
    })
  );

  return {
    fetchedAt: new Date().toISOString(),
    fetchedMs: Date.now(),
    coins,
  };
}

function readTwapSummaryFallback() {
  return readDualTwapCache();
}

export default function DualInvestmentPanel({
  prices,
  portfolio,
  onApplyPortfolioUpdate,
  pendingOrdersSummary,
  privacyMode,
  currencyPrefs,
  radarEvents = RADAR_EVENTS,
  dualInvestBanner = null,
  onDismissDualBanner,
  onShowDualBanner,
  nowMsOverride,
}) {
  const isValidOverride =
    nowMsOverride !== null &&
    nowMsOverride !== undefined &&
    nowMsOverride !== '' &&
    Number.isFinite(Number(nowMsOverride)) &&
    Number(nowMsOverride) > 0;
  const [dualState, setDualState] = useState(readDualInvestState);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [nowMs, setNowMs] = useState(() =>
    isValidOverride ? Number(nowMsOverride) : Date.now()
  );
  const [feedbackToast, setFeedbackToast] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState('all');
  const [localBanner, setLocalBanner] = useState(null);
  const [notifyPerm, setNotifyPerm] = useState(() =>
    isBrowserNotificationSupported() ? Notification.permission : 'unsupported'
  );
  const [klinesBundle, setKlinesBundle] = useState(() => readDualKlinesCache());
  const [klinesLoading, setKlinesLoading] = useState(false);
  const [derivState, setDerivState] = useState(() => readDerivativesTelemetry());
  const fundingHint = derivState.fundingHint;
  const derivatives = derivState.derivatives;
  const [whaleRefBadge, setWhaleRefBadge] = useState(
    () => readCryptoBuzzCache()?.whaleFlow?.dualRefBadge || null
  );
  const [bmsbWwiCacheSnap, setBmsbWwiCacheSnap] = useState(readCachedBmsbWwiInputs);
  const [twapMap, setTwapMap] = useState(() => readTwapSummaryFallback());
  const [manualOpenMap, setManualOpenMap] = useState({ BTC: false, ETH: false });
  const [sellHighOpenMap, setSellHighOpenMap] = useState({ BTC: false, ETH: false });
  const [sellHighCustomMap, setSellHighCustomMap] = useState({
    BTC: { strikePrice: '', coinQty: '' },
    ETH: { strikePrice: '', coinQty: '' },
  });

  const mountedRef = useRef(false);
  const skipNextLocalPersistRef = useRef(false);
  const skipNextCloudNotifyRef = useRef(false);
  const twapInflightRef = useRef(new Set());
  const twapMapRef = useRef(twapMap);
  twapMapRef.current = twapMap;
  const toastTimerRef = useRef(null);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const hasNowOverride = isValidOverride;
  const effectiveNowMs = hasNowOverride ? Number(nowMsOverride) : nowMs;
  const fmtMoney = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    if (hasNowOverride) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasNowOverride]);

  useEffect(() => {
    if (hasNowOverride) return undefined;
    let active = true;
    const refreshKlines = async (force = false) => {
      const cached = readDualKlinesCache();
      const klinesFresh = !force && cached?.fetchedMs && Date.now() - cached.fetchedMs < DUAL_KLINES_TTL_MS;
      if (!klinesFresh) {
        setKlinesLoading(true);
        const next = await fetchDualKlinesBundle();
        if (active && (next.coins?.BTC?.['1H'] || next.coins?.ETH?.['1H'] || next.coins?.BTC?.['1D'])) {
          writeDualKlinesCache(next);
          setKlinesBundle(next);
        }
        if (active) setKlinesLoading(false);
      }
      const nextDeriv = await fetchLiveDerivativesTelemetry(force);
      if (active) {
        setDerivState(nextDeriv);
      }
    };
    refreshKlines(false);
    const id = setInterval(() => {
      if (isPageVisible()) {
        refreshKlines(false);
      }
    }, DUAL_KLINES_TTL_MS);
    const onBuzzUpdated = (evt) => {
      setWhaleRefBadge(evt?.detail?.whaleFlow?.dualRefBadge || readCryptoBuzzCache()?.whaleFlow?.dualRefBadge || null);
    };
    const onVisible = () => {
      if (isPageVisible()) {
        refreshKlines(false);
        setWhaleRefBadge(readCryptoBuzzCache()?.whaleFlow?.dualRefBadge || null);
        setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
      }
    };
    const onForceSync = () => {
      refreshKlines(true);
      setWhaleRefBadge(readCryptoBuzzCache()?.whaleFlow?.dualRefBadge || null);
      setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    window.addEventListener(CRYPTO_BUZZ_UPDATED_EVENT, onBuzzUpdated);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
      window.removeEventListener(CRYPTO_BUZZ_UPDATED_EVENT, onBuzzUpdated);
    };
  }, [hasNowOverride]);

  useEffect(() => {
    const suppressCloudNotify = skipNextCloudNotifyRef.current;
    skipNextCloudNotifyRef.current = false;

    if (skipNextLocalPersistRef.current) {
      skipNextLocalPersistRef.current = false;
      return;
    }
    try {
      const normalized = normalizeDualInvestState(dualState);
      localStorage.setItem(DUAL_INVEST_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent(DUAL_INVEST_UPDATED_EVENT, {
          detail: { state: normalized, origin: 'panel' },
        })
      );
    } catch {
      // ignore
    }
    if (mountedRef.current && !isApplyingRemote() && !suppressCloudNotify) {
      notifyLocalDataChanged();
    } else {
      mountedRef.current = true;
    }
  }, [dualState]);

  useEffect(() => {
    const onExternalUpdate = (evt) => {
      if (evt?.detail?.origin === 'panel') return;
      if (evt?.detail?.state) {
        skipNextLocalPersistRef.current = true;
        setDualState(normalizeDualInvestState(evt.detail.state));
      }
    };
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      skipNextLocalPersistRef.current = true;
      if (d.cws_v17_dual_invest && typeof d.cws_v17_dual_invest === 'object') {
        setDualState(normalizeDualInvestState(d.cws_v17_dual_invest));
      } else {
        setDualState(readDualInvestState());
      }
    };
    window.addEventListener(DUAL_INVEST_UPDATED_EVENT, onExternalUpdate);
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    return () => {
      window.removeEventListener(DUAL_INVEST_UPDATED_EVENT, onExternalUpdate);
      window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    };
  }, []);

  const showToast = (msg) => {
    setFeedbackToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setFeedbackToast(''), 3800);
  };

  const slotInfo = useMemo(() => getDailySettlementSlot(effectiveNowMs), [effectiveNowMs]);
  const minuteBucket = Math.floor(effectiveNowMs / 60000);

  const fallbackPriceMap = useMemo(() => {
    const out = {};
    for (const c of COINS_CONFIG) out[c.symbol] = Number(c.fallbackPrice || 0);
    return out;
  }, []);

  const signalNowMs = hasNowOverride ? effectiveNowMs : minuteBucket * 60000;
  const marketSignals = useMemo(() => {
    return {
      BTC: computeDualMarketSignals(klinesBundle?.coins?.BTC || {}, prices?.BTC || {}, 'BTC', { nowMs: signalNowMs }),
      ETH: computeDualMarketSignals(klinesBundle?.coins?.ETH || {}, prices?.ETH || {}, 'ETH', { nowMs: signalNowMs }),
    };
  }, [klinesBundle, prices, signalNowMs]);

  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);
  const customAprs = useMemo(
    () => ({
      BTC:
        dualState.btc?.aprPct !== '' &&
        dualState.btc?.aprPct !== null &&
        Number.isFinite(Number(dualState.btc?.aprPct))
          ? Number(dualState.btc.aprPct)
          : DEFAULT_REFERENCE_APR,
      ETH:
        dualState.eth?.aprPct !== '' &&
        dualState.eth?.aprPct !== null &&
        Number.isFinite(Number(dualState.eth?.aprPct))
          ? Number(dualState.eth.aprPct)
          : DEFAULT_REFERENCE_APR,
      far: {
        BTC:
          dualState.btc?.farAprPct !== '' &&
          dualState.btc?.farAprPct !== null &&
          dualState.btc?.farAprPct !== undefined &&
          Number.isFinite(Number(dualState.btc?.farAprPct)) &&
          Number(dualState.btc?.farAprPct) > 0
            ? Number(dualState.btc.farAprPct)
            : undefined,
        ETH:
          dualState.eth?.farAprPct !== '' &&
          dualState.eth?.farAprPct !== null &&
          dualState.eth?.farAprPct !== undefined &&
          Number.isFinite(Number(dualState.eth?.farAprPct)) &&
          Number(dualState.eth?.farAprPct) > 0
            ? Number(dualState.eth.farAprPct)
            : undefined,
      },
      sellHigh: {
        BTC:
          dualState.btc?.sellHighAprPct !== '' &&
          dualState.btc?.sellHighAprPct !== null &&
          Number.isFinite(Number(dualState.btc?.sellHighAprPct))
            ? Number(dualState.btc.sellHighAprPct)
            : dualState.btc?.aprPct !== '' &&
              dualState.btc?.aprPct !== null &&
              Number.isFinite(Number(dualState.btc?.aprPct))
            ? Number(dualState.btc.aprPct)
            : DEFAULT_REFERENCE_APR,
        ETH:
          dualState.eth?.sellHighAprPct !== '' &&
          dualState.eth?.sellHighAprPct !== null &&
          Number.isFinite(Number(dualState.eth?.sellHighAprPct))
            ? Number(dualState.eth.sellHighAprPct)
            : dualState.eth?.aprPct !== '' &&
              dualState.eth?.aprPct !== null &&
              Number.isFinite(Number(dualState.eth?.aprPct))
            ? Number(dualState.eth.aprPct)
            : DEFAULT_REFERENCE_APR,
      },
    }),
    [
      dualState.btc?.aprPct,
      dualState.eth?.aprPct,
      dualState.btc?.farAprPct,
      dualState.eth?.farAprPct,
      dualState.btc?.sellHighAprPct,
      dualState.eth?.sellHighAprPct,
    ]
  );

  const allRecords = useMemo(() => dualState.records || [], [dualState.records]);
  const openRecords = useMemo(() => allRecords.filter((r) => r.outcome === 'open'), [allRecords]);

  const cycleRegime = useMemo(
    () =>
      evaluateBmsbWwiCycleRegime({
        btcWeeklyCandles: bmsbWwiCacheSnap.btcWeeklyCandles,
        btcSpot: Number(prices?.BTC?.price || 0),
        wwiTipHeight: bmsbWwiCacheSnap.wwiTipHeight,
        nowMs: signalNowMs,
      }),
    [bmsbWwiCacheSnap, prices?.BTC?.price, signalNowMs]
  );

  const liveAutoDecision = useMemo(
    () =>
      computeDailyDualDecision({
        prices,
        portfolio,
        radarEvents,
        nowMs: signalNowMs,
        ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
        allowTier1DeepOverride: Boolean(dualState.autoDecision?.allowTier1DeepOverride),
        allowLowGapDeepOverride: Boolean(dualState.autoDecision?.allowLowGapDeepOverride),
        yieldDefenseEnabled: dualState.autoDecision?.yieldDefenseEnabled !== false,
        yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
        customAprs,
        marketSignals,
        derivatives,
        openRecords,
        allRecords,
        cycleRegime,
      }),
    [
      prices,
      portfolio,
      radarEvents,
      signalNowMs,
      dualState.autoDecision?.ethUseDeepWater,
      dualState.autoDecision?.allowTier1DeepOverride,
      dualState.autoDecision?.allowLowGapDeepOverride,
      dualState.autoDecision?.yieldDefenseEnabled,
      dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    ]
  );

  // Lazily fetch 15:30–16:00 CST 30m TWAP for overdue open records (race-free)
  useEffect(() => {
    if (hasNowOverride) return undefined;
    let active = true;
    const overdue = openRecords
      .map((rec) => {
        const meta = getRecord16hSettlementMeta(rec);
        if (!meta || effectiveNowMs < meta.settleMs) return null;
        return meta;
      })
      .filter(Boolean);

    const uniqueMissing = [];
    const seen = new Set();
    const curTwap = twapMapRef.current || {};
    for (const item of overdue) {
      if (seen.has(item.key) || curTwap[item.key] || twapInflightRef.current.has(item.key)) continue;
      seen.add(item.key);
      uniqueMissing.push(item);
    }
    if (uniqueMissing.length === 0) return undefined;

    (async () => {
      const results = await Promise.all(
        uniqueMissing.slice(0, 4).map(async (item) => {
          twapInflightRef.current.add(item.key);
          try {
            const res = await fetchSettlementTwapPrice(item.symbol, item.date);
            return { item, res };
          } finally {
            twapInflightRef.current.delete(item.key);
          }
        })
      );
      if (!active) return;
      const valid = results.filter((x) => x.res?.ok);
      if (valid.length > 0) {
        setTwapMap((prev) => {
          const next = { ...prev };
          for (const { item, res } of valid) {
            next[item.key] = res;
          }
          writeDualTwapCache(next);
          return next;
        });
      }
    })();

    return () => {
      active = false;
    };
  }, [hasNowOverride, openRecords, liveAutoDecision.dueNowCount]);

  // Background auto-eval sync on 16:00 CST rollover or significant live state drift
  useEffect(() => {
    if (hasNowOverride) return;
    const auto = dualState.autoDecision || {};
    const stored = auto.recommendation;
    const cycleChanged = auto.lastEvaluatedSettlementDate !== slotInfo.cycleDateKey || !stored;
    const targetDateChanged =
      stored && stored.settlementDateKey !== slotInfo.targetSettlementDateKey;
    const hasLiveBtcEth =
      isLivePriceSource(prices?.BTC?.source) && isLivePriceSource(prices?.ETH?.source);
    const liveUpgraded = stored && !isLivePriceSource(stored.priceSource) && hasLiveBtcEth;
    const cashDrifted =
      stored &&
      (Math.abs(Number(stored.liveAvailableCash ?? -1) - round2(liveAvailableCash)) > 0.01 ||
        Math.abs(Number(stored.openLockedUsd ?? -1) - liveAutoDecision.openLockedUsd) > 0.01);
    const gapDrifted =
      stored &&
      (Math.abs(Number(stored?.coins?.BTC?.gapQty ?? -1) - liveAutoDecision.coins.BTC.gapQty) > 1e-7 ||
        Math.abs(Number(stored?.coins?.ETH?.gapQty ?? -1) - liveAutoDecision.coins.ETH.gapQty) > 1e-7);
    const regimeChanged = stored && stored.regimeId !== liveAutoDecision.regimeId;
    const trendDrifted =
      stored &&
      (stored?.marketTrend16h?.regimeId !== liveAutoDecision?.marketTrend16h?.regimeId ||
        stored?.coins?.BTC?.trend16h?.regimeId !== liveAutoDecision?.coins?.BTC?.trend16h?.regimeId ||
        stored?.coins?.ETH?.trend16h?.regimeId !== liveAutoDecision?.coins?.ETH?.trend16h?.regimeId);
    const overrideChanged =
      stored &&
      (Boolean(stored.allowLowGapDeepOverride) !== liveAutoDecision.allowLowGapDeepOverride ||
        Boolean(stored.allowTier1DeepOverride) !== liveAutoDecision.allowTier1DeepOverride ||
        Boolean(stored.yieldDefenseEnabled) !== liveAutoDecision.yieldDefenseEnabled ||
        Number(stored?.yieldDefenseCapBySym?.BTC ?? 100) !== Number(liveAutoDecision?.yieldDefenseCapBySym?.BTC ?? 100) ||
        Number(stored?.yieldDefenseCapBySym?.ETH ?? 100) !== Number(liveAutoDecision?.yieldDefenseCapBySym?.ETH ?? 100));
    const nextWarnChanged =
      stored &&
      (stored?.nextRoundMacroWarning?.id || '') !== (liveAutoDecision?.nextRoundMacroWarning?.id || '');
    const aprDrifted =
      stored &&
      (Math.abs(Number(stored?.coins?.BTC?.suggestedAprPct ?? -1) - customAprs.BTC) > 0.01 ||
        Math.abs(Number(stored?.coins?.ETH?.suggestedAprPct ?? -1) - customAprs.ETH) > 0.01);
    const strikeDrifted =
      stored &&
      (Number(stored?.coins?.BTC?.strikePrice ?? 0) !== liveAutoDecision.coins.BTC.strikePrice ||
        Number(stored?.coins?.ETH?.strikePrice ?? 0) !== liveAutoDecision.coins.ETH.strikePrice);
    const principalDrifted =
      stored &&
      (Math.abs(Number(stored?.coins?.BTC?.principalUsd ?? -1) - liveAutoDecision.coins.BTC.principalUsd) > 0.01 ||
        Math.abs(Number(stored?.coins?.ETH?.principalUsd ?? -1) - liveAutoDecision.coins.ETH.principalUsd) > 0.01);
    const spotInvalidOrDrifted =
      stored &&
      (liveAutoDecision.coins.BTC.spot <= Number(stored?.coins?.BTC?.strikePrice ?? 0) ||
        liveAutoDecision.coins.ETH.spot <= Number(stored?.coins?.ETH?.strikePrice ?? 0) ||
        (Number(stored?.coins?.BTC?.spot ?? 0) > 0 &&
          Math.abs(liveAutoDecision.coins.BTC.spot - Number(stored.coins.BTC.spot)) /
            Number(stored.coins.BTC.spot) >=
            0.005) ||
        (Number(stored?.coins?.ETH?.spot ?? 0) > 0 &&
          Math.abs(liveAutoDecision.coins.ETH.spot - Number(stored.coins.ETH.spot)) /
            Number(stored.coins.ETH.spot) >=
            0.005));

    if (
      !cycleChanged &&
      !targetDateChanged &&
      !liveUpgraded &&
      !cashDrifted &&
      !gapDrifted &&
      !regimeChanged &&
      !trendDrifted &&
      !overrideChanged &&
      !nextWarnChanged &&
      !aprDrifted &&
      !strikeDrifted &&
      !principalDrifted &&
      !spotInvalidOrDrifted
    ) {
      return;
    }

    const prevCycleDate = auto.lastEvaluatedSettlementDate;
    const evalMs = minuteBucket * 60000;
    const freshDecision = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(auto.ethUseDeepWater),
      allowTier1DeepOverride: Boolean(auto.allowTier1DeepOverride),
      allowLowGapDeepOverride: Boolean(auto.allowLowGapDeepOverride),
      yieldDefenseEnabled: auto.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: auto.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });

    const persistedAuto = readDualInvestState().autoDecision || {};
    const shouldNotifyRollover =
      cycleChanged &&
      auto.notifyEnabled !== false &&
      auto.lastNotifiedRolloverDate !== slotInfo.cycleDateKey &&
      persistedAuto.lastNotifiedRolloverDate !== slotInfo.cycleDateKey &&
      (Boolean(prevCycleDate) || slotInfo.activeElapsedMs <= PRE_ROLLOVER_NOTIFY_MS) &&
      claimNotificationSlot(`rollover:${slotInfo.cycleDateKey}`);

    skipNextCloudNotifyRef.current = true;
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastEvaluatedSettlementDate: slotInfo.cycleDateKey,
        lastEvaluatedAt: freshDecision.evaluatedAt,
        lastNotifiedRolloverDate: shouldNotifyRollover
          ? slotInfo.cycleDateKey
          : prev.autoDecision?.lastNotifiedRolloverDate || '',
        recommendation: freshDecision,
      },
    }));

    if (shouldNotifyRollover) {
      const title = `🤖 每日 16:00 雙幣自動判定完成（${slotInfo.targetSettlementLabel} 結算）`;
      const btcPart = freshDecision.coins.BTC.isSkipped
        ? 'BTC 觀望'
        : `BTC ${formatPriceUsd('BTC', freshDecision.coins.BTC.strikePrice)}`;
      const ethPart = freshDecision.coins.ETH.isSkipped
        ? 'ETH 觀望'
        : `ETH ${formatPriceUsd('ETH', freshDecision.coins.ETH.strikePrice)}`;
      const body = `${freshDecision.regimeLabel}｜${btcPart} / ${ethPart}`;
      const res = triggerDailyRolloverNotification({ title, body });
      if (!res.delivered) {
        const bannerPayload = {
          id: `rollover-${slotInfo.cycleDateKey}`,
          type: 'rollover',
          title,
          body,
          settlementDate: slotInfo.cycleDateKey,
        };
        if (typeof onShowDualBanner === 'function') {
          onShowDualBanner(bannerPayload);
        } else {
          setLocalBanner(bannerPayload);
        }
      }
    }
  }, [
    hasNowOverride,
    slotInfo.cycleDateKey,
    slotInfo.targetSettlementDateKey,
    slotInfo.targetSettlementLabel,
    slotInfo.activeElapsedMs,
    dualState.autoDecision,
    prices,
    portfolio,
    radarEvents,
    liveAvailableCash,
    liveAutoDecision.openLockedUsd,
    liveAutoDecision.regimeId,
    liveAutoDecision.coins.BTC.gapQty,
    liveAutoDecision.coins.ETH.gapQty,
    liveAutoDecision.coins.BTC.strikePrice,
    liveAutoDecision.coins.ETH.strikePrice,
    liveAutoDecision.coins.BTC.principalUsd,
    liveAutoDecision.coins.ETH.principalUsd,
    liveAutoDecision.coins.BTC.spot,
    liveAutoDecision.coins.ETH.spot,
    liveAutoDecision?.nextRoundMacroWarning?.id,
    liveAutoDecision?.marketTrend16h?.regimeId,
    liveAutoDecision?.coins?.BTC?.trend16h?.regimeId,
    liveAutoDecision?.coins?.ETH?.trend16h?.regimeId,
    minuteBucket,
    customAprs,
    marketSignals,
    derivatives,
    openRecords,
    allRecords,
    cycleRegime,
    onShowDualBanner,
  ]);

  // 15:50 CST pre-rollover reminder (standalone fallback when not inside App.jsx)
  useEffect(() => {
    if (hasNowOverride || typeof onShowDualBanner === 'function') return;
    const auto = dualState.autoDecision || {};
    if (
      auto.notifyEnabled === false ||
      slotInfo.activeRemainingMs <= 0 ||
      slotInfo.activeRemainingMs > PRE_ROLLOVER_NOTIFY_MS ||
      auto.lastNotifiedPreDate === slotInfo.cycleDateKey ||
      !claimNotificationSlot(`pre:${slotInfo.cycleDateKey}`)
    ) {
      return;
    }

    skipNextCloudNotifyRef.current = true;
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastNotifiedPreDate: slotInfo.cycleDateKey,
      },
    }));

    const minsLeft = Math.max(1, Math.ceil(slotInfo.activeRemainingMs / 60000));
    const title = `⏰ 15:50 CST 換倉提醒：距離 16:00 結算剩餘約 ${minsLeft} 分鐘`;
    const body = `請準備結算今日 16:00 雙幣，並檢視下一輪（${slotInfo.targetSettlementDisplay}）動態建議`;
    const res = triggerDailyRolloverNotification({ title, body });
    if (!res.delivered) {
      setLocalBanner({
        id: `pre-${slotInfo.cycleDateKey}`,
        type: 'pre-rollover',
        title,
        body,
        settlementDate: slotInfo.cycleDateKey,
      });
    }
  }, [
    hasNowOverride,
    onShowDualBanner,
    dualState.autoDecision,
    slotInfo.activeRemainingMs,
    slotInfo.cycleDateKey,
    slotInfo.targetSettlementDisplay,
  ]);

  const activeDecision = liveAutoDecision;
  const currentMacroAlert = activeDecision.currentRoundMacroEvent;
  const currentTier2Warning = activeDecision.currentRoundTier2Warning;
  const nextRoundMacroWarning = activeDecision.nextRoundMacroWarning;
  const notifyEnabled = dualState.autoDecision?.notifyEnabled !== false;

  const handleToggleNotify = async () => {
    const nextEnabled = !notifyEnabled;
    let nextPerm = isBrowserNotificationSupported() ? Notification.permission : 'unsupported';
    if (nextEnabled && isBrowserNotificationSupported() && Notification.permission === 'default') {
      try {
        nextPerm = await Notification.requestPermission();
      } catch {
        nextPerm = Notification.permission;
      }
    }
    setNotifyPerm(nextPerm);
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        notifyEnabled: nextEnabled,
      },
    }));
    showToast(
      nextEnabled
        ? nextPerm === 'granted'
          ? '已開啟每日 15:50 CST 換倉提醒（瀏覽器通知已授權）'
          : '已開啟每日 15:50 CST 換倉提醒（將於頁面頂部顯示高亮提示條）'
        : '已關閉每日 15:50 CST 自動提醒'
    );
  };

  const handleManualReevaluate = async () => {
    const evalMs = hasNowOverride ? effectiveNowMs : Date.now();
    let latestSignals = marketSignals;
    let latestDerivatives = derivatives;
    if (!hasNowOverride) {
      setKlinesLoading(true);
      const nextBundle = await fetchDualKlinesBundle();
      if (nextBundle.coins?.BTC?.['1H'] || nextBundle.coins?.ETH?.['1H'] || nextBundle.coins?.BTC?.['1D']) {
        writeDualKlinesCache(nextBundle);
        setKlinesBundle(nextBundle);
        latestSignals = {
          BTC: computeDualMarketSignals(nextBundle.coins?.BTC || {}, prices?.BTC || {}, 'BTC', { nowMs: evalMs }),
          ETH: computeDualMarketSignals(nextBundle.coins?.ETH || {}, prices?.ETH || {}, 'ETH', { nowMs: evalMs }),
        };
      }
      const nextDeriv = await fetchLiveDerivativesTelemetry(true);
      setDerivState(nextDeriv);
      latestDerivatives = nextDeriv.derivatives;
      setKlinesLoading(false);
    }

    const curSlot = getDailySettlementSlot(evalMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      allowTier1DeepOverride: Boolean(dualState.autoDecision?.allowTier1DeepOverride),
      allowLowGapDeepOverride: Boolean(dualState.autoDecision?.allowLowGapDeepOverride),
      yieldDefenseEnabled: dualState.autoDecision?.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals: latestSignals,
      derivatives: latestDerivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastEvaluatedSettlementDate: curSlot.cycleDateKey,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(`已依即時 16:00 趨勢／ATR／K 線重算（${fresh.marketTrend16h?.label || fresh.regimeLabel}）`);
  };

  const handleToggleEthDeepWater = () => {
    const nextOverride = !Boolean(dualState.autoDecision?.ethUseDeepWater);
    const evalMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: nextOverride,
      allowTier1DeepOverride: Boolean(dualState.autoDecision?.allowTier1DeepOverride),
      allowLowGapDeepOverride: Boolean(dualState.autoDecision?.allowLowGapDeepOverride),
      yieldDefenseEnabled: dualState.autoDecision?.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        ethUseDeepWater: nextOverride,
        lastEvaluatedSettlementDate: curSlot.cycleDateKey,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(
      nextOverride
        ? 'ETH 建議點位已切換至深水防線刻度'
        : `ETH 已切回動態雙檔刻度 (${formatPriceUsd('ETH', fresh.coins.ETH.strikePrice)})`
    );
  };

  const handleToggleTier1Override = () => {
    const nextOverride = !Boolean(dualState.autoDecision?.allowTier1DeepOverride);
    const evalMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      allowTier1DeepOverride: nextOverride,
      allowLowGapDeepOverride: Boolean(dualState.autoDecision?.allowLowGapDeepOverride),
      yieldDefenseEnabled: dualState.autoDecision?.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        allowTier1DeepOverride: nextOverride,
        lastEvaluatedSettlementDate: curSlot.cycleDateKey,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(
      nextOverride
        ? '已開啟 Tier-1 深水手動覆寫（限 15% 退守深水防線）'
        : '已恢復 Tier-1 重大數據預設 0% NO-TRADE 保護'
    );
  };

  const handleToggleLowGapDeepOverride = () => {
    const nextOverride = !Boolean(dualState.autoDecision?.allowLowGapDeepOverride);
    const evalMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      allowTier1DeepOverride: Boolean(dualState.autoDecision?.allowTier1DeepOverride),
      allowLowGapDeepOverride: nextOverride,
      yieldDefenseEnabled: dualState.autoDecision?.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        allowLowGapDeepOverride: nextOverride,
        lastEvaluatedSettlementDate: curSlot.cycleDateKey,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(
      nextOverride
        ? '已解鎖「缺口 < 15% 深水防線單檔」（嚴禁近價、仍受接飛刀與總經鎖保護）'
        : '已恢復「剩餘缺口 < 15% 停開雙幣」保守鎖定'
    );
  };

  const handleToggleYieldDefense = () => {
    const next = !(dualState.autoDecision?.yieldDefenseEnabled !== false);
    const evalMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      allowTier1DeepOverride: Boolean(dualState.autoDecision?.allowTier1DeepOverride),
      allowLowGapDeepOverride: Boolean(dualState.autoDecision?.allowLowGapDeepOverride),
      yieldDefenseEnabled: next,
      yieldDefenseCapBySym: dualState.autoDecision?.yieldDefenseCapBySym,
      customAprs,
      marketSignals,
      derivatives,
      openRecords,
      allRecords,
      cycleRegime,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: { ...(prev.autoDecision || {}), yieldDefenseEnabled: next, lastEvaluatedSettlementDate: curSlot.cycleDateKey, lastEvaluatedAt: fresh.evaluatedAt, recommendation: fresh },
    }));
    showToast(next ? '已啟用滿倉／低缺口「極端深水純收息模式」' : '已關閉「極端深水純收息模式」');
  };

  const handleUpdateYieldDefenseCap = (sym, rawValue) => {
    const n = rawValue === '' ? 0 : Math.max(0, Math.min(1_000_000, Number(rawValue)));
    if (!Number.isFinite(n)) return;
    setDualState((prev) => {
      const prevCaps = prev.autoDecision?.yieldDefenseCapBySym || { BTC: 100, ETH: 100 };
      return {
        ...prev,
        autoDecision: { ...(prev.autoDecision || {}), yieldDefenseCapBySym: { ...prevCaps, [sym]: n } },
      };
    });
  };

  const handleCopyBuyLowTicket = ({ sym, strikePrice, principalUsd, aprPct, trancheLabel }) => {
    const rec = activeDecision.coins?.[sym];
    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const ticket = buildBuyLowExecutionTicket({
      sym,
      strikePrice,
      principalUsd,
      aprPct: aprPct ?? rec?.suggestedAprPct ?? DEFAULT_REFERENCE_APR,
      spot: rec?.spot,
      settlementLabel,
      settlementDateKey,
      trancheLabel,
      privacyMode,
    });
    if (!ticket.ok) {
      showToast(ticket.error);
      return;
    }
    navigator.clipboard?.writeText(ticket.clipboardText)?.catch(() => {});
    showToast(
      privacyMode
        ? `已複製 ${ticket.symbol} 下單參數（目標 ${formatPriceUsd(ticket.symbol, ticket.strikePrice)} · 本金已遮罩）`
        : `已複製 ${ticket.symbol} 下單參數（$${ticket.principalUsd.toFixed(2)} U @ ${formatPriceUsd(ticket.symbol, ticket.strikePrice)}）`
    );
  };

  const handleQuickOpenBuyLowLeg = ({ sym, strikePrice, principalUsd, aprPct, trancheLabel, role = 'far' }) => {
    const rec = activeDecision.coins?.[sym];
    if (!rec) return;
    if (!rec.isYieldDefense) {
      if (rec.gapQty <= 0) {
        showToast(`${sym} 目標底倉已補齊，依紀律不重複開低買單`);
        return;
      }
      if (rec.lowGapGuard && !activeDecision.allowLowGapDeepOverride) {
        showToast(`⛔ ${sym} 剩餘缺口低於 15%，請先開啟「低缺口深水低買解鎖」或於下方手動申購`);
        return;
      }
    }
    if (rec.knifeStatus?.triggered) {
      showToast(`⛔ ${sym} 接飛刀熔斷觸發中，禁止開立雙幣低買`);
      return;
    }
    if (activeDecision.isCurrentRoundMacroAlert && !activeDecision.allowTier1DeepOverride) {
      showToast('⛔ Tier-1 總經封鎖期間禁開低買（請先評估是否開啟深水覆寫）');
      return;
    }

    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const nowIso = hasNowOverride
      ? new Date(effectiveNowMs).toISOString()
      : new Date().toISOString();

    const ticket = buildBuyLowExecutionTicket({
      sym,
      strikePrice,
      principalUsd,
      aprPct: aprPct ?? rec.suggestedAprPct,
      spot: rec.spot,
      settlementLabel,
      settlementDateKey,
      trancheLabel,
      privacyMode,
    });
    if (!ticket.ok) {
      showToast(ticket.error);
      return;
    }

    const deepTick = resolveActiveDeepTick(sym, rec.spot, portfolio);
    const isDeepEligible = !rec.isYieldDefense && ticket.strikePrice <= deepTick;
    const cashCap = Math.max(
      0,
      Number(isDeepEligible ? activeDecision.deployableCashWithDeepWater : activeDecision.deployableCashCap) || 0
    );
    if (ticket.principalUsd > cashCap + 0.01) {
      showToast(
        isDeepEligible
          ? privacyMode
            ? `⛔ ${sym} 投入本金超出扣除進行中鎖倉與定投保護後可用餘額`
            : `⛔ ${sym} 投入本金超出扣除進行中鎖倉與 $600 定投保護後可用餘額（上限 $${cashCap.toFixed(2)} U）`
          : privacyMode
          ? `⛔ ${sym} 非深水防線點位不可動用 50% 深水預備金（退守 ≤ ${formatPriceUsd(sym, deepTick)} 方可解鎖）`
          : `⛔ ${sym} 非深水防線點位不可動用 50% 深水預備金（上限 $${cashCap.toFixed(2)} U，退守 ≤ ${formatPriceUsd(sym, deepTick)} 方可解鎖）`
      );
      return;
    }

    const legEval = (rec.tranches || []).find((t) => t.role === role)?.aprEvaluation || rec.aprEvaluation;
    const commitLegRecord = () => {
      const existingRecords = Array.isArray(dualState.records) ? dualState.records : [];
      const alreadyOpenSame = existingRecords.some(
        (r) =>
          r.outcome === 'open' &&
          (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
          r.symbol === sym &&
          Math.abs(Number(r.principalUsd) - ticket.principalUsd) < 0.01 &&
          Math.abs(Number(r.targetPrice) - ticket.strikePrice) < 0.01
      );
      if (alreadyOpenSame) {
        showToast(`本輪已存在相同 ${sym} ${formatPriceUsd(sym, ticket.strikePrice)} 進行中紀錄，未重複寫入`);
        return;
      }

      setDualState((prev) => {
        const nextRecords = [...(prev.records || [])];
        const key = sym.toLowerCase();
        nextRecords.unshift({
          id: `di-${sym.toLowerCase()}-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: sym,
          trancheRole: role,
          nodeLabel: settlementLabel,
          roundLabel: `1 天期 · ${trancheLabel}`,
          settlementTime: settlementLabel,
          tenorDays: TENOR_DAYS,
          migratedFrom8h: false,
          openedAt: nowIso,
          settledAt: '',
          dateKey: settlementDateKey,
          outcome: 'open',
          principalUsd: ticket.principalUsd,
          targetPrice: ticket.strikePrice,
          ...(Number(rec?.spot) > 0 ? { spotAtEntry: Number(rec.spot) } : {}),
          aprPct: ticket.aprPct,
          earnedInterestUsd: ticket.estInterest1d,
          acquiredQty: ticket.acquiredQty,
          effectiveEntryPrice: ticket.effectiveEntryPrice,
          syncedToPortfolio: false,
          portfolioSyncRefId: null,
          note: `低買單筆執行 (${trancheLabel} · 結算 ${settlementLabel})`,
        });
        return {
          ...prev,
          [key]: {
            ...(prev[key] || createDefaultCoinConfig(sym)),
            principalMode: 'custom',
            customPrincipalUsd: String(ticket.principalUsd),
            tier: rec.isDeepWater || role === 'far' ? 'deepwater' : 'custom',
            targetPrice: ticket.strikePrice,
            aprPct: ticket.aprPct,
          },
          records: nextRecords.slice(0, RECORDS_CAP),
        };
      });

      showToast(
        privacyMode
          ? `已執行記錄 ${sym} 雙幣低買（${trancheLabel} @ ${formatPriceUsd(sym, ticket.strikePrice)} · 本金已遮罩）`
          : `已執行記錄 ${sym} $${ticket.principalUsd.toFixed(2)} U @ ${formatPriceUsd(sym, ticket.strikePrice)}（${trancheLabel}）`
      );
    };

    if (legEval?.status === 'negative_ev') {
      const msg = privacyMode
        ? `此筆 ${sym} 雙幣低買評估為「負期望值 (APR 低於 fairApr)」。\n確定仍要記錄此單嗎？`
        : `此筆 ${sym} 雙幣低買（$${ticket.principalUsd.toFixed(2)} U @ ${formatPriceUsd(sym, ticket.strikePrice)}）評估為負 EV（APR ${ticket.aprPct}% < fairApr）。\n確定仍要記錄此單嗎？`;
      setConfirmDialog({
        title: '負期望值 (EV) 確認',
        message: msg,
        confirmLabel: '仍要記錄',
        tone: 'danger',
        onConfirm: commitLegRecord,
      });
      return;
    }

    commitLegRecord();
  };

  const handleCopySellHighTicket = ({ sym, strikePrice, coinQty, aprPct, trancheLabel }) => {
    const rec = activeDecision.coins?.[sym];
    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const ticket = buildSellHighExecutionTicket({
      sym,
      strikePrice,
      coinQty,
      aprPct: aprPct ?? rec?.sellHighPlan?.suggestedAprPct ?? DEFAULT_REFERENCE_APR,
      spot: rec?.spot,
      costFloorPrice: rec?.sellHighGuard?.costFloorPrice || 0,
      settlementLabel,
      settlementDateKey,
      trancheLabel,
      privacyMode,
    });
    if (!ticket.ok) {
      showToast(ticket.error);
      return;
    }
    navigator.clipboard?.writeText(ticket.clipboardText)?.catch(() => {});
    showToast(
      privacyMode
        ? `已複製 ${ticket.symbol} 高賣參數（目標 ${formatPriceUsd(ticket.symbol, ticket.strikePrice)} · 數量已遮罩）`
        : `已複製 ${ticket.symbol} 高賣參數（${formatQty(ticket.symbol, ticket.coinQty)} ${ticket.symbol} @ ${formatPriceUsd(ticket.symbol, ticket.strikePrice)}）`
    );
  };

  const handleQuickOpenSellHighLeg = ({ sym, strikePrice, coinQty, aprPct, trancheLabel, role = 'sh_near' }) => {
    const rec = activeDecision.coins?.[sym];
    if (!rec) return;
    if (!rec.sellHighGuard?.isUnlocked) {
      showToast(`⛔ ${sym} 現價低於成本保護地板，嚴禁低價高賣`);
      return;
    }
    if (activeDecision.isCurrentRoundMacroAlert) {
      showToast('⛔ Tier-1 總經封鎖期間禁開雙幣高賣');
      return;
    }
    const availableQty = Number(rec.sellHighPlan?.availableSellHighQty || 0);
    if (!Number.isFinite(Number(coinQty)) || Number(coinQty) <= 0) {
      showToast(`⛔ 請輸入有效的 ${sym} 高賣投入顆數`);
      return;
    }
    if (Number(coinQty) > availableQty + 1e-8) {
      showToast(`⛔ ${sym} 高賣投入顆數超出未鎖定可用持倉`);
      return;
    }
    const rawStrike = Number(strikePrice);
    const minSafeStrike = Number(rec.sellHighGuard?.minSellHighStrike || 0);
    if (!Number.isFinite(rawStrike) || rawStrike <= Number(rec.spot || 0)) {
      showToast(`⛔ ${sym} 高賣目標價必須嚴格高於即時現價`);
      return;
    }
    if (minSafeStrike > 0 && rawStrike < minSafeStrike) {
      showToast(
        privacyMode
          ? `⛔ ${sym} 高賣價低於成本保護地板，嚴禁虧本賣飛`
          : `⛔ ${sym} 高賣價低於成本保護地板 (${formatPriceUsd(sym, minSafeStrike)})，嚴禁虧本賣飛`
      );
      return;
    }

    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const nowIso = hasNowOverride
      ? new Date(effectiveNowMs).toISOString()
      : new Date().toISOString();

    const ticket = buildSellHighExecutionTicket({
      sym,
      strikePrice,
      coinQty,
      aprPct: aprPct ?? rec.sellHighPlan?.suggestedAprPct,
      spot: rec.spot,
      costFloorPrice: rec.sellHighGuard?.costFloorPrice || 0,
      settlementLabel,
      settlementDateKey,
      trancheLabel,
      privacyMode,
    });
    if (!ticket.ok) {
      showToast(ticket.error);
      return;
    }

    const existingRecords = Array.isArray(dualState.records) ? dualState.records : [];
    const alreadyOpenSame = existingRecords.some(
      (r) =>
        r.outcome === 'open' &&
        String(r.side || '').toLowerCase() === 'sell_high' &&
        (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
        r.symbol === sym &&
        Math.abs(Number(r.targetPrice) - ticket.strikePrice) < 0.01 &&
        Math.abs(Number(r.coinQty || r.acquiredQty || 0) - ticket.coinQty) < 1e-6
    );
    if (alreadyOpenSame) {
      showToast(`本輪已存在相同 ${sym} 高賣 ${formatPriceUsd(sym, ticket.strikePrice)} 進行中紀錄`);
      return;
    }

    setDualState((prev) => ({
      ...prev,
      records: [
        {
          id: `di-${sym.toLowerCase()}-sh-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: sym,
          side: 'sell_high',
          coinQty: ticket.coinQty,
          earnedCoinQty: ticket.estInterestCoin,
          trancheRole: role,
          nodeLabel: settlementLabel,
          roundLabel: `1 天期 · ${trancheLabel}`,
          settlementTime: settlementLabel,
          tenorDays: TENOR_DAYS,
          migratedFrom8h: false,
          openedAt: nowIso,
          settledAt: '',
          dateKey: settlementDateKey,
          outcome: 'open',
          principalUsd: ticket.principalUsd,
          targetPrice: ticket.strikePrice,
          ...(Number(rec?.spot) > 0 ? { spotAtEntry: Number(rec.spot) } : {}),
          aprPct: ticket.aprPct,
          earnedInterestUsd: ticket.estInterestUsd,
          acquiredQty: ticket.coinQty,
          effectiveEntryPrice: ticket.strikePrice,
          syncedToPortfolio: false,
          portfolioSyncRefId: null,
          note: `高賣單筆執行 (${trancheLabel} · 結算 ${settlementLabel})`,
        },
        ...(prev.records || []),
      ].slice(0, RECORDS_CAP),
    }));

    showToast(
      privacyMode
        ? `已執行記錄 ${sym} 雙幣高賣（${trancheLabel} · 數量已遮罩）`
        : `已執行記錄 ${sym} 高賣 ${formatQty(sym, ticket.coinQty)} ${sym} @ ${formatPriceUsd(sym, ticket.strikePrice)}`
    );
  };

  const handleApplyAndOpenAutoDecision = () => {
    const nowIso = hasNowOverride
      ? new Date(effectiveNowMs).toISOString()
      : new Date().toISOString();
    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const existingRecords = Array.isArray(dualState.records) ? dualState.records : [];
    const openedList = [];
    const skippedList = [];

    const candidateLegs = [];
    for (const sym of DUAL_SYMBOLS) {
      const rec = activeDecision.coins[sym];
      for (const tr of rec.tranches || []) {
        if (tr.principalUsd >= MIN_ORDER_USD && tr.strikePrice > 0 && tr.strikePrice < rec.spot) {
          candidateLegs.push({ sym, rec, tr });
        }
      }
    }

    if (candidateLegs.length === 0) {
      showToast('目前為熔斷封鎖或剩餘可動用資金不足，無可申購分檔');
      return;
    }

    const commitBatchRecords = () => {
      for (const { sym, tr } of candidateLegs) {
        const alreadyOpenSame = existingRecords.some(
          (r) =>
            r.outcome === 'open' &&
            (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
            r.symbol === sym &&
            Math.abs(Number(r.principalUsd) - tr.principalUsd) < 0.01 &&
            Math.abs(Number(r.targetPrice) - tr.strikePrice) < 0.01
        );
        if (alreadyOpenSame) {
          skippedList.push(`${sym} (${tr.label})`);
        } else {
          openedList.push(`${sym} (${tr.label})`);
        }
      }

      setDualState((prev) => {
        const nextRecords = [...(prev.records || [])];
        const nextState = { ...prev };

        for (const sym of DUAL_SYMBOLS) {
          const rec = activeDecision.coins[sym];
          const key = sym.toLowerCase();
          nextState[key] = {
            ...(prev[key] || createDefaultCoinConfig(sym)),
            principalMode: 'custom',
            customPrincipalUsd: rec.principalUsd >= MIN_ORDER_USD ? String(rec.principalUsd) : '0',
            tier: rec.isDeepWater ? 'deepwater' : 'custom',
            targetPrice: rec.strikePrice,
            aprPct: rec.suggestedAprPct,
          };
        }

        for (const { sym, rec, tr } of [...candidateLegs].reverse()) {
          const alreadyOpenSame = nextRecords.some(
            (r) =>
              r.outcome === 'open' &&
              (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
              r.symbol === sym &&
              Math.abs(Number(r.principalUsd) - tr.principalUsd) < 0.01 &&
              Math.abs(Number(r.targetPrice) - tr.strikePrice) < 0.01
          );
          if (!alreadyOpenSame) {
            const legAprPct =
              Number.isFinite(Number(tr.aprPct)) && Number(tr.aprPct) > 0
                ? Number(tr.aprPct)
                : rec.suggestedAprPct;
            const rate1d = (legAprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
            const estInterest1d = tr.principalUsd * rate1d;
            const acqQty = (tr.principalUsd + estInterest1d) / tr.strikePrice;
            const effEntry = acqQty > 0 ? tr.principalUsd / acqQty : 0;

            nextRecords.unshift({
              id: `di-${sym.toLowerCase()}-${tr.role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              symbol: sym,
              trancheRole: tr.role,
              nodeLabel: settlementLabel,
              roundLabel: `1 天期 · ${tr.label}`,
              settlementTime: settlementLabel,
              tenorDays: TENOR_DAYS,
              migratedFrom8h: false,
              openedAt: nowIso,
              settledAt: '',
              dateKey: settlementDateKey,
              outcome: 'open',
              principalUsd: round2(tr.principalUsd),
              targetPrice: tr.strikePrice,
              ...(Number(rec?.spot) > 0 ? { spotAtEntry: Number(rec.spot) } : {}),
              aprPct: legAprPct,
              earnedInterestUsd: Number(estInterest1d.toFixed(6)),
              acquiredQty: Number(acqQty.toFixed(8)),
              effectiveEntryPrice: Number(effEntry.toFixed(4)),
              syncedToPortfolio: false,
              portfolioSyncRefId: null,
              note: `每日 16:00 動態雙檔 (${tr.label} / ${activeDecision.regimeLabel})`,
            });
          }
        }

        return {
          ...nextState,
          records: nextRecords.slice(0, RECORDS_CAP),
        };
      });

      if (openedList.length > 0) {
        showToast(`已記錄 ${openedList.length} 筆分檔申購（${settlementLabel}）`);
      } else if (skippedList.length > 0) {
        showToast(`相同條件本輪分檔已存在：${skippedList.join('、')}`);
      }
    };

    const hasNegEv = candidateLegs.some(({ tr }) => tr.aprEvaluation?.status === 'negative_ev');
    if (hasNegEv) {
      const confirmMsg = privacyMode
        ? '本輪包含負 EV（APR 低於公平門檻）分檔，確定仍要一鍵記錄嗎？'
        : '本輪包含負 EV（APR 低於公平門檻）分檔，建議核對幣安實盤 APR 或改掛現貨深水單。確定仍要記錄嗎？';
      setConfirmDialog({
        title: '批次申購含負 EV 分檔',
        message: confirmMsg,
        confirmLabel: '仍要記錄',
        tone: 'danger',
        onConfirm: commitBatchRecords,
      });
      return;
    }

    commitBatchRecords();
  };

  // Manual override data inside each unified coin card
  const coinManualData = useMemo(() => {
    const res = {};
    for (const sym of DUAL_SYMBOLS) {
      const key = sym.toLowerCase();
      const cfg = dualState[key] || createDefaultCoinConfig(sym);
      const tickSize = getTickSize(sym);
      const spot = Number(prices?.[sym]?.price) || fallbackPriceMap[sym] || 0;
      const rec = activeDecision.coins[sym];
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
          : rec.principalUsd;

      const parsedTarget = Number(cfg.targetPrice);
      const hasValidTarget = Number.isFinite(parsedTarget) && parsedTarget > 0;
      let effTarget =
        cfg.tier === 'custom' && cfg.targetPrice !== '' && cfg.targetPrice !== undefined && cfg.targetPrice !== null
          ? hasValidTarget
            ? parsedTarget
            : 0
          : (hasValidTarget ? parsedTarget : 0) || rec.strikePrice || 0;
      if (effTarget <= 0 && cfg.tier !== 'custom' && spot > 0) {
        effTarget = ensureBuyLowStrike(spot * (sym === 'BTC' ? 0.978 : 0.968), spot, tickSize, sym);
      }

      const apr = Math.max(
        0,
        cfg.aprPct === '' || cfg.aprPct === null || cfg.aprPct === undefined
          ? DEFAULT_REFERENCE_APR
          : Number(cfg.aprPct) || 0
      );
      const discountPct = spot > 0 && effTarget > 0 ? ((spot - effTarget) / spot) * 100 : 0;
      const isTargetAboveSpot = spot > 0 && effTarget >= spot;
      const isTickAligned = effTarget > 0 && Math.abs(effTarget % tickSize) < 1e-6;

      const rate1d = (apr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
      const estInterest1d = principal * rate1d;
      const flex1d = principal * (BINANCE_FLEX_APR / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
      const netExcessVsFlex1d = estInterest1d - flex1d;

      const fairMeta = computeMinFairApr({
        spot,
        strikePrice: effTarget,
        sigmaEffPct: rec.sigmaEffPct,
        tauDays: activeDecision.tauDays,
      });
      const aprEvaluation = evaluateAprEdge({
        aprPct: apr,
        principalUsd: principal,
        minFairAprPct: fairMeta.minFairAprPct,
        tenorDays: TENOR_DAYS,
      });

      const acquiredQty =
        effTarget > 0 && principal > 0 ? (principal + estInterest1d) / effTarget : 0;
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
        tickSize,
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
        isTickAligned,
        estInterest1d,
        monthlyEstInterest: estInterest1d * ROUNDS_PER_MONTH,
        netExcessVsFlex1d,
        fairMeta,
        aprEvaluation,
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
  }, [dualState, prices, fallbackPriceMap, activeDecision, portfolio, pendingOrdersSummary]);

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

  const handleOpenManualOrder = (sym) => {
    const d = coinManualData[sym];
    if (!(d.spot > 0)) {
      showToast(`無有效 ${sym} 現價，請等待行情連線後重試`);
      return;
    }
    if (d.principal < MIN_ORDER_USD || d.effTarget <= 0) {
      showToast(`${sym} 手動投入本金須 ≥ $${MIN_ORDER_USD} USDT 且買低目標價須大於 0`);
      return;
    }
    if (d.isTargetAboveSpot) {
      showToast(`${sym} 低買目標價不可高於或等於現價 (${formatPriceUsd(sym, d.spot)})`);
      return;
    }
    const deepTick = resolveActiveDeepTick(sym, d.spot, portfolio);
    const maxCap =
      d.effTarget <= deepTick
        ? activeDecision.deployableCashWithDeepWater
        : activeDecision.deployableCashCap;
    if (d.principal > maxCap + 0.01) {
      showToast(
        d.effTarget <= deepTick
          ? `${sym} 手動金額超出扣除鎖倉與定投保護後之上限`
          : privacyMode
          ? `${sym} 非深水防線點位不可動用 50% 深水預備金（退守 <= $${deepTick.toLocaleString('en-US')} 方可解鎖）`
          : `${sym} 非深水防線點位不可動用 50% 深水預備金（上限 $${maxCap.toFixed(2)} U，退守 <= $${deepTick.toLocaleString('en-US')} 方可解鎖）`
      );
      return;
    }
    const commitManualRecord = () => {
      const nowIso = hasNowOverride
        ? new Date(effectiveNowMs).toISOString()
        : new Date().toISOString();
      const newRec = {
        id: `di-${sym.toLowerCase()}-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol: sym,
        trancheRole: 'manual',
        nodeLabel: slotInfo.targetSettlementLabel,
        roundLabel: '1 天期 · 手動微調',
        settlementTime: slotInfo.targetSettlementLabel,
        tenorDays: TENOR_DAYS,
        migratedFrom8h: false,
        openedAt: nowIso,
        settledAt: '',
        dateKey: slotInfo.targetSettlementDateKey,
        outcome: 'open',
        principalUsd: round2(d.principal),
        targetPrice: d.effTarget,
        ...(Number(d?.spot) > 0 ? { spotAtEntry: Number(d.spot) } : {}),
        aprPct: d.apr,
        earnedInterestUsd: Number(d.estInterest1d.toFixed(6)),
        acquiredQty: Number(d.acquiredQty.toFixed(8)),
        effectiveEntryPrice: Number(d.effectiveEntryPrice.toFixed(4)),
        syncedToPortfolio: false,
        portfolioSyncRefId: null,
        note: `${sym} 1 天期手動微調申購`,
      };
      setDualState((prev) => ({
        ...prev,
        records: [newRec, ...(prev.records || [])].slice(0, RECORDS_CAP),
      }));
      showToast(`已記錄 ${sym} 手動微調 1 天期申購（${slotInfo.targetSettlementLabel}）`);
    };

    const manualCoinRec = activeDecision.coins?.[sym];
    const manualOverrideRisk =
      Boolean(manualCoinRec?.knifeStatus?.triggered) ||
      manualCoinRec?.aprEvaluation?.status === 'negative_ev';
    if (manualOverrideRisk) {
      const reason = manualCoinRec?.knifeStatus?.triggered ? '接飛刀熔斷生效中' : '負 EV (APR 低於 fairApr)';
      setConfirmDialog({
        title: '手動覆寫風控警示',
        message: `${sym} 目前為「${reason}」，確定手動覆寫並記錄此筆雙幣單嗎？`,
        confirmLabel: '確定覆寫',
        tone: 'danger',
        onConfirm: commitManualRecord,
      });
      return;
    }

    commitManualRecord();
  };

  const syncRecordToPortfolio = (record) => {
    if (!record || record.outcome === 'open' || record.syncedToPortfolio === true) return false;
    if (typeof onApplyPortfolioUpdate !== 'function') return false;

    const isSellHigh = String(record.side || '').trim().toLowerCase() === 'sell_high';
    const interestUsd = Number(record.earnedInterestUsd || 0);
    const principalUsd = Number(record.principalUsd || 0);
    const acqQty = Number(record.acquiredQty || 0);
    if (isSellHigh) {
      if (record.outcome === 'interest' && Number(record.earnedCoinQty || acqQty || 0) <= 0) return false;
      if (record.outcome === 'exercised' && Number(record.proceedsUsd || principalUsd || 0) <= 0) return false;
    } else {
      if (record.outcome === 'interest' && interestUsd <= 0) return false;
      if (record.outcome === 'exercised' && (principalUsd <= 0 || acqQty <= 0)) return false;
    }

    onApplyPortfolioUpdate((prev) =>
      applyDualSettlementToPortfolio(prev, record, slotInfo.todayDateKey)
    );

    setDualState((prev) => ({
      ...prev,
      records: prev.records.map((r) =>
        r.id === record.id ? { ...r, syncedToPortfolio: true, portfolioSyncRefId: record.id } : r
      ),
    }));
    return true;
  };

  const handleSettleRecord = (record, outcome) => {
    if (!record || record.outcome !== 'open') return;
    const sym = record.symbol;
    const isSellHigh = String(record.side || '').trim().toLowerCase() === 'sell_high';
    const settledRec = settleDualInvestRecord(
      record,
      outcome,
      hasNowOverride ? new Date(effectiveNowMs).toISOString() : new Date().toISOString()
    );
    const autoSync = dualState[sym.toLowerCase()]?.autoSyncToPortfolio !== false;

    setDualState((prev) => ({
      ...prev,
      records: prev.records.map((r) => (r.id === record.id ? settledRec : r)),
    }));

    const didSync = autoSync ? syncRecordToPortfolio(settledRec) : false;
    if (didSync) {
      showToast(
        isSellHigh
          ? outcome === 'interest'
            ? `${sym} 高賣未行權已賺幣息並自動寫入底倉`
            : `${sym} 高賣行權已賣出並自動入帳 USDT`
          : outcome === 'interest'
          ? `${sym} 已結算賺息續滾並自動同步至幣安帳本`
          : `${sym} 已結算行權接幣並自動入帳更新底倉均價（已啟動 48H 冷卻放寬）`
      );
    } else {
      showToast(
        isSellHigh
          ? outcome === 'interest'
            ? `${sym} 高賣已結算為賺幣息`
            : `${sym} 高賣已結算為成交換回 USDT`
          : outcome === 'interest'
          ? `${sym} 已結算為賺息續滾`
          : `${sym} 已結算為行權接幣`
      );
    }
  };

  const batchTwapCandidates = useMemo(() => {
    return openRecords
      .map((rec) => {
        const meta = getRecord16hSettlementMeta(rec);
        if (!meta || effectiveNowMs < meta.settleMs) return null;
        const verdict = evaluateTwapSettlement(rec, twapMap[meta.key]);
        if (!verdict || !verdict.suggestedOutcome) return null;
        return { rec, verdict };
      })
      .filter(Boolean);
  }, [openRecords, twapMap, effectiveNowMs]);

  const handleBatchSettleTwap = () => {
    if (batchTwapCandidates.length === 0) return;
    const nowIso = hasNowOverride ? new Date(effectiveNowMs).toISOString() : new Date().toISOString();
    const settledList = [];
    const settledMap = {};
    for (const { rec, verdict } of batchTwapCandidates) {
      const settled = settleDualInvestRecord(rec, verdict.suggestedOutcome, nowIso);
      const sym = settled.symbol;
      const isSellHigh = String(settled.side || '').trim().toLowerCase() === 'sell_high';
      const autoSync = dualState[sym.toLowerCase()]?.autoSyncToPortfolio !== false;
      const canSync =
        autoSync &&
        typeof onApplyPortfolioUpdate === 'function' &&
        (isSellHigh
          ? (settled.outcome === 'interest' && Number(settled.earnedCoinQty || settled.acquiredQty || 0) > 0) ||
            (settled.outcome === 'exercised' && Number(settled.proceedsUsd || settled.principalUsd || 0) > 0)
          : (settled.outcome === 'interest' && Number(settled.earnedInterestUsd || 0) > 0) ||
            (settled.outcome === 'exercised' &&
              Number(settled.principalUsd || 0) > 0 &&
              Number(settled.acquiredQty || 0) > 0));
      if (canSync) {
        onApplyPortfolioUpdate((prev) =>
          applyDualSettlementToPortfolio(prev, settled, slotInfo.todayDateKey)
        );
        settled.syncedToPortfolio = true;
        settled.portfolioSyncRefId = settled.id;
      }
      settledList.push(settled);
      settledMap[settled.id] = settled;
    }
    setDualState((prev) => ({
      ...prev,
      records: prev.records.map((r) => settledMap[r.id] || r),
    }));
    showToast(`已完成 ${settledList.length} 筆 16:00 TWAP 一鍵自動結算並更新帳本`);
  };

  const handleDeleteRecord = (record) => {
    setConfirmDialog({
      title: '刪除雙幣追蹤紀錄',
      message: `確定刪除這筆 ${record.symbol} (${record.settlementTime || record.roundLabel || record.nodeLabel}) 紀錄嗎？\n（若已同步至實盤帳本，將保留帳本既有交易明細，僅移除雙幣追蹤紀錄）`,
      confirmLabel: '確定刪除',
      tone: 'danger',
      onConfirm: () => {
        setDualState((prev) => ({
          ...prev,
          records: prev.records.filter((r) => r.id !== record.id),
        }));
      },
    });
  };

  const handleExportCsv = () => {
    const rows = (dualState.records || []).map((r) =>
      [
        r.dateKey,
        r.settlementTime || r.roundLabel || r.nodeLabel,
        r.tenorDays || TENOR_DAYS,
        r.symbol,
        r.side || 'buy_low',
        r.trancheRole || 'single',
        r.outcome,
        r.principalUsd,
        r.coinQty || '',
        r.targetPrice,
        r.aprPct,
        r.earnedInterestUsd,
        r.earnedCoinQty || '',
        r.acquiredQty,
        r.effectiveEntryPrice,
        r.proceedsUsd || '',
        r.syncedToPortfolio ? 'synced' : 'unsynced',
        r.note || '',
      ].map(csvCell)
    );
    const header =
      'dateKey,settlementTime,tenorDays,symbol,side,trancheRole,outcome,principalUsd,coinQty,targetPrice,aprPct,earnedInterestUsd,earnedCoinQty,acquiredQty,effectiveEntryPrice,proceedsUsd,syncStatus,note';
    const csv = [header, ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cws-dual-invest-${slotInfo.todayDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ledgerStats = useMemo(() => {
    const list = dualState.records || [];
    let settledCount = 0;
    let interestCount = 0;
    let buyLowSettledCount = 0;
    let buyLowInterestCount = 0;
    let exercisedCount = 0;
    let sellHighExercisedCount = 0;
    let sellHighProceedsUsd = 0;
    let openCount = 0;
    let totalUsdtInterest = 0;
    let sellHighCoinInterestUsd = 0;
    const sellHighCoinInterestBySym = { BTC: 0, ETH: 0 };
    let btcAcquired = 0;
    let ethAcquired = 0;
    let exercisedCostUsd = 0;
    let exercisedLiveUsd = 0;
    const btcSpot = Number(prices?.BTC?.price) || fallbackPriceMap.BTC || 0;
    const ethSpot = Number(prices?.ETH?.price) || fallbackPriceMap.ETH || 0;

    for (const r of list) {
      const isSellHigh = String(r.side || '').trim().toLowerCase() === 'sell_high';
      if (r.outcome === 'open') {
        openCount += 1;
      } else {
        settledCount += 1;
        if (!isSellHigh) buyLowSettledCount += 1;
        if (r.outcome === 'interest') {
          interestCount += 1;
          const val = Number(r.earnedInterestUsd);
          if (!isSellHigh) {
            buyLowInterestCount += 1;
            totalUsdtInterest += Number.isFinite(val) ? val : 0;
          } else {
            const coinBonus = Number(r.earnedCoinQty || r.acquiredQty || 0);
            if (Number.isFinite(coinBonus) && coinBonus > 0) {
              if (r.symbol === 'BTC' || r.symbol === 'ETH') {
                sellHighCoinInterestBySym[r.symbol] += coinBonus;
              }
              const spotPx = r.symbol === 'BTC' ? btcSpot : ethSpot;
              const usdEq = spotPx > 0 ? coinBonus * spotPx : Number.isFinite(val) ? val : 0;
              sellHighCoinInterestUsd += usdEq;
              totalUsdtInterest += usdEq;
            }
          }
        } else if (r.outcome === 'exercised') {
          if (!isSellHigh) {
            exercisedCount += 1;
            const q = Number(r.acquiredQty);
            const p = Number(r.principalUsd || 0);
            if (Number.isFinite(p)) exercisedCostUsd += p;
            if (Number.isFinite(q)) {
              if (r.symbol === 'BTC') {
                btcAcquired += q;
                exercisedLiveUsd += q * btcSpot;
              } else if (r.symbol === 'ETH') {
                ethAcquired += q;
                exercisedLiveUsd += q * ethSpot;
              }
            }
          } else {
            sellHighExercisedCount += 1;
            const pUsd = Number(r.proceedsUsd || r.principalUsd || 0);
            if (Number.isFinite(pUsd) && pUsd > 0) {
              sellHighProceedsUsd += pUsd;
            }
          }
        }
      }
    }

    const winDenom = buyLowSettledCount > 0 ? buyLowSettledCount : settledCount;
    const winNum = buyLowSettledCount > 0 ? buyLowInterestCount : interestCount;
    const interestWinRatePct =
      winDenom > 0 ? Math.round((winNum / winDenom) * 100) : null;
    const exercisedUnrealizedUsd = round2(exercisedLiveUsd - exercisedCostUsd);
    const netStrategyUsd = round2(totalUsdtInterest + exercisedUnrealizedUsd);
    let diagnosis = '累計足夠結算輪次後將顯示策略健檢診斷。';
    if (settledCount >= 2) {
      if (exercisedCount > buyLowInterestCount) {
        diagnosis = `近 ${buyLowSettledCount || settledCount} 輪買低行權率偏高（未行權勝率 ${interestWinRatePct}%），建議嚴格使用「深防層 60%」或再拉寬 1 檔刻度。`;
      } else if (netStrategyUsd >= 0) {
        diagnosis = `買低未行權勝率 ${interestWinRatePct}% · 含接幣浮盈虧合計 ${netStrategyUsd >= 0 ? '+' : ''}$${netStrategyUsd.toFixed(2)}，雙檔紀律穩健。`;
      } else {
        diagnosis = `雖有賺息但行權接幣浮虧放大，務必確認 APR ≥ minFairApr 且遇急殺遵守接飛刀熔斷。`;
      }
    }

    return {
      settledCount,
      interestCount,
      exercisedCount,
      sellHighExercisedCount,
      sellHighProceedsUsd: round2(sellHighProceedsUsd),
      openCount,
      totalUsdtInterest,
      sellHighCoinInterestUsd: round2(sellHighCoinInterestUsd),
      sellHighCoinInterestBySym,
      btcAcquired,
      ethAcquired,
      exercisedCostUsd: round2(exercisedCostUsd),
      exercisedUnrealizedUsd,
      netStrategyUsd,
      interestWinRatePct,
      diagnosis,
    };
  }, [dualState.records, prices, fallbackPriceMap]);

  const perfStats = useMemo(
    () => summarizeDualPerformance(dualState.records, prices, fallbackPriceMap),
    [dualState.records, prices, fallbackPriceMap]
  );

  const filteredRecords = useMemo(() => {
    const list = dualState.records || [];
    if (ledgerFilter === 'open') return list.filter((r) => r.outcome === 'open');
    if (ledgerFilter === 'settled') return list.filter((r) => r.outcome !== 'open');
    return list;
  }, [dualState.records, ledgerFilter]);

  const effectiveStandaloneBanner = !onShowDualBanner ? localBanner || dualInvestBanner : null;
  const evalTimeLabel = dualState.autoDecision?.lastEvaluatedAt
    ? new Date(dualState.autoDecision.lastEvaluatedAt).toLocaleTimeString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '--:--:--';

  const canApplyAnyOrder =
    activeDecision.coins.BTC.tranches.some((t) => t.principalUsd >= MIN_ORDER_USD) ||
    activeDecision.coins.ETH.tranches.some((t) => t.principalUsd >= MIN_ORDER_USD);

  const entryWinStyle =
    slotInfo.entryWindow.badgeTone === 'positive'
      ? 'cws-badge-pos'
      : slotInfo.entryWindow.badgeTone === 'warning'
      ? 'cws-badge-warn'
      : 'cws-badge-info';

  return (
    <div className="space-y-5">
      {effectiveStandaloneBanner && (
        <div className="rounded-2xl px-4 py-3 cws-badge-warn flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-start gap-2">
            <BellRing className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warning)' }} />
            <div>
              <div className="font-bold">{effectiveStandaloneBanner.title}</div>
              <div style={{ color: 'var(--text-secondary)' }}>{effectiveStandaloneBanner.body}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocalBanner(null);
              if (typeof onDismissDualBanner === 'function') onDismissDualBanner();
            }}
            className="p-1 rounded-lg hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Unified Top Risk & Cash Formula Board */}
      <div
        className="cws-card rounded-2xl p-4 sm:p-5 space-y-4 border"
        style={{
          borderColor:
            activeDecision.regimeId === 'tier1_macro_lock' ||
            activeDecision.regimeId === 'knife_circuit_breaker'
              ? 'var(--neg-border)'
              : activeDecision.regimeId === 'macro_caution' ||
                slotInfo.entryWindow.badgeTone === 'warning'
              ? 'var(--warn-border)'
              : 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs sm:text-sm font-bold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Bot className="w-4 h-4" />
              🤖 每日 16:00 雙幣動態精度看板
            </span>
            <span className="cws-elevated px-2.5 py-1 rounded-lg text-xs font-num font-bold">
              {activeDecision.settlementDisplay}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                REGIME_BADGE_STYLE[activeDecision.regimeId] || REGIME_BADGE_STYLE.normal_precision
              }`}
            >
              {activeDecision.regimeLabel}
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${entryWinStyle}`}>
              <Clock className="w-3 h-3" />
              {slotInfo.entryWindow.label}
            </span>
            {whaleRefBadge?.show && whaleRefBadge?.label && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  whaleRefBadge.tone === 'warn'
                    ? 'cws-badge-warn'
                    : whaleRefBadge.tone === 'pos'
                    ? 'cws-badge-pos'
                    : 'cws-badge-info'
                }`}
                title={`${whaleRefBadge.detail || ''}（純情報參考，不影響雙幣風控公式）`}
              >
                {whaleRefBadge.label}
              </span>
            )}
            {cycleRegime?.bmsbReady && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  cycleRegime.tone === 'pos'
                    ? 'cws-badge-pos'
                    : cycleRegime.tone === 'warn'
                    ? 'cws-badge-warn'
                    : cycleRegime.tone === 'info'
                    ? 'cws-badge-info'
                    : 'cws-badge-neutral'
                }`}
                title={`${cycleRegime.label}（20W/21W 支撐帶 $${cycleRegime.bmsbLower}–$${cycleRegime.bmsbUpper} · WWI ${cycleRegime.wwiValue.toFixed(3)}）`}
              >
                {cycleRegime.shortLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleToggleNotify}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border transition hover:opacity-90"
              style={
                notifyEnabled
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                      borderColor: 'var(--border-strong)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-muted)',
                      borderColor: 'var(--border-subtle)',
                    }
              }
            >
              {notifyEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>15:50 提醒：{notifyEnabled ? '開' : '關'}</span>
              {notifyEnabled && (
                <span className="text-[10px] opacity-80">
                  ({notifyPerm === 'granted' ? '通知' : '橫幅'})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleManualReevaluate}
              disabled={klinesLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold cws-elevated border hover:opacity-85 disabled:opacity-60"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${klinesLoading ? 'animate-spin' : ''}`} style={{ color: 'var(--accent)' }} />
              <span>{klinesLoading ? '更新 K 線...' : '重算精度'}</span>
            </button>
          </div>
        </div>

        {/* Countdown + Unified Cash Lock Formula Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-xs">
          <div className="cws-elevated rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {slotInfo.activeCountdownLabel} ({slotInfo.activeNodeLabel})｜{slotInfo.entryWindow.hoursRemaining.toFixed(1)}H 承險 (τ={activeDecision.tauDays.toFixed(2)})
              </div>
              <div className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--warning)' }}>
                {slotInfo.countdownText}
                <span className="ml-2 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  更新 {evalTimeLabel} CST · 單輪缺口上限 {activeDecision.deployRatioPct}%
                </span>
              </div>
            </div>
            {activeDecision.dueNowCount > 0 && (
              <span className="px-2.5 py-1 rounded-lg text-xs font-bold cws-badge-warn">
                ⏰ {activeDecision.dueNowCount} 筆已過 16:00 待結算
              </span>
            )}
          </div>

          <div className="cws-elevated rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-num">
            <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <span>幣安可用 {fmtMoney(activeDecision.liveAvailableCash)}</span>
              <span className="mx-1">−</span>
              <span style={{ color: 'var(--warning)' }}>雙幣鎖倉 {fmtMoney(activeDecision.openLockedUsd)}</span>
              <span className="mx-1">−</span>
              <span style={{ color: 'var(--info)' }}>深水50%保護 {fmtMoney(activeDecision.deepWaterReserveUsd)}</span>
              <span className="mx-1">−</span>
              <span>定投 {fmtMoney(activeDecision.dcaReserveUsd, { decimals: 0 })}</span>
            </div>
            <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
              ＝ 可動用 {fmtMoney(activeDecision.deployableCashCap)}
            </div>
          </div>
        </div>

        {/* 16:00 CST -> Next 16:00 CST Automated Trend Radar */}
        <DualTrendRadar activeDecision={activeDecision} slotInfo={slotInfo} />

        {/* Tier-1 / Tier-2 / Scenario B / Entry Window Advisories */}
        {currentMacroAlert && (
          <div className="rounded-xl p-3 cws-badge-neg flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--negative)' }} />
                <span>
                  ⛔ Tier-1 重大數據封鎖：鎖倉區間跨過「{currentMacroAlert.title}」（{currentMacroAlert.twTime} CST · {currentMacroAlert.countdownText}）
                </span>
              </div>
              <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                預設 0% 空手保護深水子彈；若僅願退守深水線（BTC ≤ $52,750 / ETH ≤ $1,555）以 15% 試單，可開啟右側深水覆寫。
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleTier1Override}
              className="px-3 py-1.5 rounded-xl font-bold border transition hover:opacity-90"
              style={
                activeDecision.allowTier1DeepOverride
                  ? { backgroundColor: 'var(--negative)', borderColor: 'var(--neg-border)', color: '#ffffff' }
                  : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }
              }
            >
              {activeDecision.allowTier1DeepOverride ? '已啟用深水覆寫 (15%) ➔ 切回 0%' : '手動啟用深水覆寫 (15%)'}
            </button>
          </div>
        )}

        {currentTier2Warning && !currentMacroAlert && (
          <div className="rounded-xl p-3 cws-badge-warn text-xs space-y-0.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{currentTier2Warning.message}</span>
            </div>
          </div>
        )}

        {nextRoundMacroWarning && !currentMacroAlert && (
          <div className="rounded-xl p-3 cws-badge-warn text-xs space-y-0.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{nextRoundMacroWarning.message}</span>
            </div>
            <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              本輪於 {activeDecision.settlementLabel} 結算（早於「{nextRoundMacroWarning.title}」{nextRoundMacroWarning.twTime} CST），為防前夕去風險仍自動降載至 15% 並外推檔位。
            </div>
          </div>
        )}

        <DualYieldDefenseBar
          enabled={activeDecision.yieldDefenseEnabled}
          capBySym={dualState.autoDecision?.yieldDefenseCapBySym}
          privacyMode={privacyMode}
          onUpdateCap={handleUpdateYieldDefenseCap}
          onToggle={handleToggleYieldDefense}
        />

        {((!activeDecision.yieldDefenseEnabled && activeDecision.hasLowGapUnlockCandidate) || activeDecision.allowLowGapDeepOverride) && (
          <div className="rounded-xl p-3 cws-badge-info flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>
                  低缺口深水低買解鎖（剩餘缺口 &lt; 15% 進階模式）
                </span>
              </div>
              <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                剩餘缺口 &lt; 15% 預設停開近防低買；手動解鎖後僅開「深水防線單檔」（嚴禁貼價近防、仍受接飛刀熔斷與總經鎖保護）。
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleLowGapDeepOverride}
              className="px-3 py-1.5 rounded-xl font-bold border transition hover:opacity-90"
              style={
                activeDecision.allowLowGapDeepOverride
                  ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }
              }
            >
              {activeDecision.allowLowGapDeepOverride
                ? '已解鎖深水低買 ➔ 切回保守鎖定'
                : '手動解鎖深水低買（缺口 <15%）'}
            </button>
          </div>
        )}

        <div
          className="rounded-xl px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
        >
          <div className="space-y-1 flex-1 min-w-[260px]">
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>白話策略說明：</strong>
              {activeDecision.reasonText}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <strong>進場時窗指引：</strong>
              {slotInfo.entryWindow.note}
            </div>
          </div>

          <button
            type="button"
            onClick={handleApplyAndOpenAutoDecision}
            disabled={!canApplyAnyOrder}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {canApplyAnyOrder
                ? `一鍵套用並記錄本輪雙幣 (${fmtMoney(activeDecision.totalAllocatedUsd)})`
                : '本輪為熔斷／觀望模式（無法下單）'}
            </span>
          </button>
        </div>
      </div>

      {feedbackToast && (
        <div
          className="rounded-xl px-4 py-2.5 text-xs font-semibold border flex items-center justify-between"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--border-strong)',
            color: 'var(--accent)',
          }}
        >
          <span>{feedbackToast}</span>
          <button type="button" onClick={() => setFeedbackToast('')} className="hover:opacity-75">
            ✕
          </button>
        </div>
      )}

      {/* 2. Consolidated BTC & ETH Precision Cards (Folded summary + actionable strikes) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>今日自動買低／高賣推薦點位（對齊 Binance 刻度 · 16:00 CST 結算）</span>
            </div>
            <span className="cws-section-underline" aria-hidden="true" />
          </div>
          <span className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            現價即時推算 · 點擊「帶入試算」可直接填入手動單
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {DUAL_SYMBOLS.map((sym) => (
            <DualCoinStrategyCard
              key={sym}
              sym={sym}
              rec={activeDecision.coins[sym]}
              manual={coinManualData[sym]}
              activeDecision={activeDecision}
              fundingHint={fundingHint}
              portfolio={portfolio}
              slotInfo={slotInfo}
              privacyMode={privacyMode}
              fmtMoney={fmtMoney}
              updateCoinConfig={updateCoinConfig}
              setManualOpenMap={setManualOpenMap}
              manualOpenMap={manualOpenMap}
              sellHighOpenMap={sellHighOpenMap}
              setSellHighOpenMap={setSellHighOpenMap}
              sellHighCustomMap={sellHighCustomMap}
              setSellHighCustomMap={setSellHighCustomMap}
              handleToggleEthDeepWater={handleToggleEthDeepWater}
              handleCopyBuyLowTicket={handleCopyBuyLowTicket}
              handleQuickOpenBuyLowLeg={handleQuickOpenBuyLowLeg}
              handleCopySellHighTicket={handleCopySellHighTicket}
              handleQuickOpenSellHighLeg={handleQuickOpenSellHighLeg}
              handleOpenManualOrder={handleOpenManualOrder}
              showToast={showToast}
            />
          ))}
        </div>
      </div>

      {/* 3. Execution Ledger + 15:30–16:00 TWAP Settlement Helper + Health Check */}
      <DualRecordsLedger
        dualState={dualState}
        ledgerStats={ledgerStats}
        perfStats={perfStats}
        batchTwapCandidates={batchTwapCandidates}
        handleBatchSettleTwap={handleBatchSettleTwap}
        ledgerFilter={ledgerFilter}
        setLedgerFilter={setLedgerFilter}
        handleExportCsv={handleExportCsv}
        filteredRecords={filteredRecords}
        prices={prices}
        fallbackPriceMap={fallbackPriceMap}
        twapMap={twapMap}
        privacyMode={privacyMode}
        fmtMoney={fmtMoney}
        handleSettleRecord={handleSettleRecord}
        syncRecordToPortfolio={syncRecordToPortfolio}
        showToast={showToast}
        handleDeleteRecord={handleDeleteRecord}
      />
      <ConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        confirmLabel={confirmDialog?.confirmLabel}
        cancelLabel={confirmDialog?.cancelLabel}
        tone={confirmDialog?.tone}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => {
          const fn = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          fn?.();
        }}
      />
    </div>
  );
}
