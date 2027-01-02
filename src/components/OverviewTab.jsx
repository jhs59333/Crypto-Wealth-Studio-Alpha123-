import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { COINS_CONFIG, RADAR_EVENTS } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';
import {
  PORTFOLIO_UPDATED_EVENT,
  applyDeepWaterOrderFill,
  buildDailyDcaPreview,
  createDefaultDcaWeights,
  createDefaultDeepWaterOrders,
  executeDailyDca,
  getDefaultExchangeForSymbol,
  normalizePortfolioState,
  readPortfolioState,
  resetPortfolioState,
  savePortfolioState,
  summarizeDeepWaterOrders,
  undoLatestDcaRecord,
} from '../utils/portfolioStore';
import {
  DUAL_INVEST_UPDATED_EVENT,
  evaluateBmsbWwiCycleRegime,
  getOpenDualInvestSummary,
  readCachedBmsbWwiInputs,
  readDualInvestState,
} from '../utils/dualInvestEngine';
import { FORCE_REALTIME_SYNC_EVENT, isPageVisible } from '../utils/realtimeBus';
import { buildDailyAutopilotActions, computeDailyRitualProgress, evaluateMacroCalendarStaleness } from '../utils/autopilotEngine';
import { computeDailyDualDecision } from '../utils/dualInvestEngine';
import {
  WEALTH_LOOP_UPDATED_EVENT,
  computeRunwayMetrics,
  evaluateCrashLetterTrigger,
  evaluateZeroAudit,
  normalizeWealthLoopPrefs,
  readWealthLoopPrefs,
  saveWealthLoopPrefs,
} from '../utils/wealthLoopCore';
import { computeDualMarketSignals } from '../utils/taMetrics';
import { readDualTwapCache } from '../utils/dualTwap';
import { ALPHA_UPDATED_EVENT, readAlphaAccounts } from '../utils/alphaStore';
import { lazyWithChunkRetry } from '../utils/chunkRetry';
import DualInvestCountdownBadge from './DualInvestCountdownBadge';
const DualInvestmentPanel = lazyWithChunkRetry(() => import('./DualInvestmentPanel'));
import DailyAutopilotBar from './DailyAutopilotBar';
import DeepWaterOrdersCards from './DeepWaterOrdersCards';
import WealthLoopDrawer from './WealthLoopDrawer';
import {
  ConfirmDialog,
  IntradayRangeBar,
  MetricWell,
  ModalShell,
  SegmentedTabs,
  StatusToast,
} from './ui/Primitives';

function maskValue(privacyMode, formatted) {
  return privacyMode ? '•••••' : formatted;
}

function readCachedDualKlinesCoins() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const rawKlines = localStorage.getItem('cws_v17_dual_klines_cache');
    if (!rawKlines) return null;
    const parsedK = JSON.parse(rawKlines);
    return parsedK?.coins && typeof parsedK.coins === 'object' ? parsedK.coins : null;
  } catch {
    return null;
  }
}

function formatBreakevenPct(held, avgPrice, currentPrice) {
  if (held <= 0 || avgPrice <= 0 || currentPrice <= 0 || currentPrice >= avgPrice) return null;
  const pct = ((avgPrice - currentPrice) / currentPrice) * 100;
  return Number.isFinite(pct) && pct > 0 ? `+${pct.toFixed(1)}%` : null;
}

export default function OverviewTab({
  prices,
  privacyMode,
  currencyPrefs,
  radarEvents = RADAR_EVENTS,
  dualInvestBanner = null,
  onDismissDualBanner,
  onShowDualBanner,
  dualJumpTick = 0,
  alphaAnnState = null,
  onJumpToDual,
  onJumpToAlpha,
  onJumpToWealth,
  onJumpToMarket,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [exchangeFilter, setExchangeFilter] = useState('all');
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [isEditPortfolioOpen, setIsEditPortfolioOpen] = useState(false);
  const [portfolioDraft, setPortfolioDraft] = useState(null);
  const [showAddOrder, setShowAddOrder] = useState(false);
  const [newOrderDraft, setNewOrderDraft] = useState({
    symbol: 'ONDO',
    exchange: 'okx',
    label: '',
    limitPrice: '',
    qty: '',
    note: '',
  });
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcDraft, setCalcDraft] = useState({
    symbol: 'BTC',
    budgetUsd: '400',
    entryPrice: '',
  });
  const [dcaToast, setDcaToast] = useState('');
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [section2Mode, setSection2Mode] = useState('orders');
  const [dualStateSnapshot, setDualStateSnapshot] = useState(readDualInvestState);
  const [dualOpenSummary, setDualOpenSummary] = useState(() =>
    getOpenDualInvestSummary(readDualInvestState().records)
  );
  const [alphaAccountsSnap, setAlphaAccountsSnap] = useState(readAlphaAccounts);
  const [dualTwapSnap, setDualTwapSnap] = useState(readDualTwapCache);
  const [dualKlinesCoinsSnap, setDualKlinesCoinsSnap] = useState(readCachedDualKlinesCoins);
  const [bmsbWwiCacheSnap, setBmsbWwiCacheSnap] = useState(readCachedBmsbWwiInputs);
  const [wealthLoopPrefs, setWealthLoopPrefs] = useState(readWealthLoopPrefs);
  const [wealthLoopOpen, setWealthLoopOpen] = useState(false);

  const portfolioMountedRef = useRef(false);
  const skipNextPortfolioSaveRef = useRef(false);
  const emittingPortfolioSaveRef = useRef(false);
  const dualSectionRef = useRef(null);
  const calcSectionRef = useRef(null);
  const dcaToastTimerRef = useRef(null);

  const showDcaToast = (msg, ms = 3200) => {
    if (dcaToastTimerRef.current) clearTimeout(dcaToastTimerRef.current);
    setDcaToast(msg);
    dcaToastTimerRef.current = setTimeout(() => {
      dcaToastTimerRef.current = null;
      setDcaToast('');
    }, ms);
  };

  useEffect(() => {
    return () => {
      if (dcaToastTimerRef.current) clearTimeout(dcaToastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (dualJumpTick > 0) {
      if (onJumpToDual) {
        onJumpToDual();
      } else {
        setSection2Mode('dual');
        dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [dualJumpTick, onJumpToDual]);

  const fmtUsdOrTwd = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    if (skipNextPortfolioSaveRef.current) {
      skipNextPortfolioSaveRef.current = false;
      return;
    }
    if (!portfolioMountedRef.current) {
      portfolioMountedRef.current = true;
      return;
    }
    emittingPortfolioSaveRef.current = true;
    try {
      savePortfolioState(portfolio);
    } finally {
      emittingPortfolioSaveRef.current = false;
    }
    if (!isApplyingRemote()) {
      notifyLocalDataChanged();
    }
  }, [portfolio]);

  useEffect(() => {
    const onPortfolioUpdated = (evt) => {
      if (emittingPortfolioSaveRef.current) return;
      const next = evt?.detail && typeof evt.detail === 'object' ? evt.detail : readPortfolioState();
      skipNextPortfolioSaveRef.current = true;
      setPortfolio(normalizePortfolioState(next));
    };
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object') {
        skipNextPortfolioSaveRef.current = true;
        setPortfolio(normalizePortfolioState(d.cws_v17_portfolio_state));
      }
      if (d.cws_v17_wealth_loop_prefs && typeof d.cws_v17_wealth_loop_prefs === 'object') {
        setWealthLoopPrefs(normalizeWealthLoopPrefs(d.cws_v17_wealth_loop_prefs));
      }
      const nextDual = readDualInvestState();
      setDualStateSnapshot(nextDual);
      setDualOpenSummary(getOpenDualInvestSummary(nextDual.records));
      setAlphaAccountsSnap(readAlphaAccounts());
      setDualTwapSnap(readDualTwapCache());
      setDualKlinesCoinsSnap(readCachedDualKlinesCoins());
      setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
    };
    const onWealthLoopUpdated = (evt) => {
      if (evt?.detail && typeof evt.detail === 'object') {
        setWealthLoopPrefs(normalizeWealthLoopPrefs(evt.detail));
      }
    };
    const onDualUpdated = (evt) => {
      const nextDual = evt?.detail?.state || readDualInvestState();
      setDualStateSnapshot(nextDual);
      setDualOpenSummary(getOpenDualInvestSummary(nextDual.records));
      setDualTwapSnap(readDualTwapCache());
      setDualKlinesCoinsSnap(readCachedDualKlinesCoins());
      setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
    };
    const onAlphaUpdated = () => {
      setAlphaAccountsSnap(readAlphaAccounts());
    };
    const onForceSync = () => {
      setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
      setDualKlinesCoinsSnap(readCachedDualKlinesCoins());
    };
    const onVisibilityChange = () => {
      if (isPageVisible()) {
        setAlphaAccountsSnap(readAlphaAccounts());
        setDualTwapSnap(readDualTwapCache());
        setDualKlinesCoinsSnap(readCachedDualKlinesCoins());
        setBmsbWwiCacheSnap(readCachedBmsbWwiInputs());
      }
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    window.addEventListener(DUAL_INVEST_UPDATED_EVENT, onDualUpdated);
    window.addEventListener(ALPHA_UPDATED_EVENT, onAlphaUpdated);
    window.addEventListener(WEALTH_LOOP_UPDATED_EVENT, onWealthLoopUpdated);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
      window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
      window.removeEventListener(DUAL_INVEST_UPDATED_EVENT, onDualUpdated);
      window.removeEventListener(ALPHA_UPDATED_EVENT, onAlphaUpdated);
      window.removeEventListener(WEALTH_LOOP_UPDATED_EVENT, onWealthLoopUpdated);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, []);

  const fallbackPrices = useMemo(() => {
    const map = {};
    for (const c of COINS_CONFIG) {
      map[c.symbol] = c.fallbackPrice;
    }
    return map;
  }, []);

  const livePrice = (sym) => prices[sym]?.price ?? fallbackPrices[sym] ?? 0;

  const btcPrice = livePrice('BTC');
  const ethPrice = livePrice('ETH');
  const adaPrice = livePrice('ADA');
  const ondoPrice = livePrice('ONDO');
  const hbarPrice = livePrice('HBAR');
  const linkPrice = livePrice('LINK');

  const orderCalculations = useMemo(
    () =>
      summarizeDeepWaterOrders(portfolio, prices, fallbackPrices, {
        openLockedUsd: dualOpenSummary.openLockedUsd,
      }),
    [portfolio, prices, fallbackPrices, dualOpenSummary.openLockedUsd]
  );

  const handleRealFill = (order) => {
    if (order.isRealFilled) return;
    const exchangeLabel = order.exchange === 'okx' ? 'OKX' : '幣安';
    const costLabel = privacyMode ? '•••••' : `$${order.limitCost.toFixed(2)} U`;
    const qtyLabel = privacyMode ? '•••••' : `${order.qty}`;
    const priceLabel = privacyMode ? '•••••' : `$${order.limitPrice.toLocaleString('en-US')}`;
    setConfirmDialog({
      title: '確認深水限價單實盤成交',
      message: `確定將「${order.label}」設為實盤已成交入帳嗎？\n將會從 ${exchangeLabel} 可用現金扣除 ${costLabel}，並把 ${qtyLabel} ${order.symbol}（限價 ${priceLabel}）加權計入真實底倉（支援隨時無損撤銷）。`,
      confirmLabel: '確認入帳',
      tone: 'accent',
      onConfirm: () => {
        const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
        setPortfolio((prev) => applyDeepWaterOrderFill(prev, order, dateKey).portfolio);
      },
    });
  };

  const handleUndoRealFill = (order) => {
    const snap = order.realFill;
    if (!snap) return;
    setConfirmDialog({
      title: '撤銷實盤入帳紀錄',
      message: `確定撤銷「${order.label}」的實盤入帳紀錄，並無損還原成交前的持倉顆數、均價與可用現金嗎？`,
      confirmLabel: '確定撤銷',
      tone: 'danger',
      onConfirm: () => {
        const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
        setPortfolio((prev) => {
          const ex = snap.exchange === 'okx' ? 'okx' : 'binance';
          const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
          const prevPos = prev.positions[order.symbol] || { held: 0, avgPrice: 0, target: null, note: '' };
          const hasExactSnap = Number.isFinite(Number(snap.prevHeld)) && Number.isFinite(Number(snap.prevAvgPrice));
          let restoredHeld;
          let restoredAvg;
          if (hasExactSnap) {
            restoredHeld = Number(snap.prevHeld);
            restoredAvg = Number(snap.prevAvgPrice);
          } else {
            restoredHeld = Math.max(0, Number((prevPos.held - Number(snap.qty || order.qty)).toFixed(8)));
            const remCost = Math.max(0, prevPos.held * prevPos.avgPrice - Number(snap.cost || order.limitCost));
            restoredAvg = restoredHeld > 0 ? Number((remCost / restoredHeld).toFixed(4)) : 0;
          }
          const restoredCash = Number.isFinite(Number(snap.deductedCash))
            ? Number((Number(prev[cashField] || 0) + Number(snap.deductedCash)).toFixed(2))
            : Number((Number(prev[cashField] || 0) + Number(snap.cost || order.limitCost)).toFixed(2));

          const nextFilled = { ...(prev.realFilledOrderIds || {}) };
          delete nextFilled[order.id];

          return {
            ...prev,
            asOf: todayStr,
            [cashField]: restoredCash,
            positions: {
              ...prev.positions,
              [order.symbol]: {
                ...prevPos,
                held: restoredHeld,
                avgPrice: restoredAvg,
              },
            },
            realFilledOrderIds: nextFilled,
            tradeHistory: (Array.isArray(prev.tradeHistory) ? prev.tradeHistory : []).filter(
              (t) =>
                !(
                  t &&
                  (t.orderId === order.id ||
                    (t.type === 'order-fill' && String(t.id || '').startsWith(`fill-${order.id}-`)))
                )
            ),
          };
        });
      },
    });
  };

  const handleAddOrder = (e) => {
    e.preventDefault();
    const limitPrice = Number(newOrderDraft.limitPrice);
    const qty = Number(newOrderDraft.qty);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !Number.isFinite(qty) || qty <= 0) return;
    const sym = newOrderDraft.symbol;
    const order = {
      id: `custom-${sym.toLowerCase()}-${Date.now()}`,
      symbol: sym,
      exchange: newOrderDraft.exchange === 'okx' ? 'okx' : 'binance',
      label: newOrderDraft.label.trim() || `${sym} 自訂限價單`,
      limitPrice,
      qty,
      note: newOrderDraft.note.trim() || '手動自訂深水單',
    };
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: [...(Array.isArray(prev.deepWaterOrders) ? prev.deepWaterOrders : []), order],
    }));
    setNewOrderDraft((d) => ({ ...d, label: '', limitPrice: '', qty: '', note: '' }));
    setShowAddOrder(false);
  };

  const handleDeleteOrder = (order) => {
    if (order.isRealFilled) {
      showDcaToast('此單已實盤入帳，請先點「撤銷」還原倉位後再刪除。', 3500);
      return;
    }
    setConfirmDialog({
      title: '刪除深水限價單',
      message: `確定刪除掛單「${order.label}」嗎？`,
      confirmLabel: '確定刪除',
      tone: 'danger',
      onConfirm: () => {
        setPortfolio((prev) => ({
          ...prev,
          deepWaterOrders: (prev.deepWaterOrders || []).filter((o) => o.id !== order.id),
        }));
      },
    });
  };

  const handleResetOrders = () => {
    const defOrders = createDefaultDeepWaterOrders();
    setConfirmDialog({
      title: '還原預設掛單',
      message: `確定將掛單列表還原為預設 ${defOrders.length} 筆深水限價單嗎？`,
      confirmLabel: '確定還原',
      tone: 'danger',
      onConfirm: () => {
        setPortfolio((prev) => ({
          ...prev,
          deepWaterOrders: defOrders,
        }));
      },
    });
  };

  const dailyDcaPreview = useMemo(
    () =>
      buildDailyDcaPreview(portfolio, prices, {
        openLockedUsd: dualOpenSummary.openLockedUsd,
      }),
    [portfolio, prices, dualOpenSummary.openLockedUsd]
  );

  const handleToggleGapAwareDca = () => {
    setPortfolio((prev) =>
      normalizePortfolioState({
        ...prev,
        gapAwareDca: !prev.gapAwareDca,
      })
    );
  };

  const handleExecuteDailyDca = (skipConfirm = false) => {
    const dcaOpts = { openLockedUsd: dualOpenSummary.openLockedUsd };
    const preview = buildDailyDcaPreview(portfolio, prices, dcaOpts);
    if (!preview.executable) {
      showDcaToast(
        preview.gapAwareMode && preview.pausedExchanges.length > 0
          ? '缺口動態模式：目標顆數已補齊（已停扣保留 USDT 乾粉）。'
          : '目前沒有可執行的定投分配（請確認可用現金與定投權重皆大於 0）。',
        3600
      );
      return;
    }

    const doCommit = () => {
      const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
      setPortfolio((prev) => executeDailyDca(prev, prices, dateKey, dcaOpts).portfolio);
      showDcaToast('已完成今日雙線定投實盤入帳！', 3200);
    };

    if (skipConfirm) {
      doCommit();
      return;
    }

    const detailLines = privacyMode
      ? '（隱私模式已遮罩金額與顆數）'
      : preview.lines.join('\n');
    setConfirmDialog({
      title: '執行今日雙線定投',
      message: `確定依目前即時報價執行今日雙線定投並寫入實盤持倉嗎？\n\n${detailLines}`,
      confirmLabel: '確認執行',
      tone: 'accent',
      onConfirm: doCommit,
    });
  };

  const latestDcaEntry = useMemo(
    () => (Array.isArray(portfolio.tradeHistory) ? portfolio.tradeHistory.find((t) => t.type === 'dca') : null),
    [portfolio.tradeHistory]
  );

  const handleUndoLatestDca = () => {
    if (!latestDcaEntry) return;
    const confirmLabel = privacyMode ? '最近一筆雙線定投' : latestDcaEntry.note;
    setConfirmDialog({
      title: '撤銷最近一筆定投',
      message: `確定撤銷${confirmLabel}，並還原各幣顆數與雙帳戶現金嗎？`,
      confirmLabel: '確定撤銷',
      tone: 'danger',
      onConfirm: () => {
        const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
        setPortfolio((prev) => undoLatestDcaRecord(prev, latestDcaEntry, dateKey).portfolio);
        showDcaToast('已無損撤銷最近一筆定投紀錄', 3000);
      },
    });
  };

  const openEditPortfolioModal = () => {
    const draft = JSON.parse(JSON.stringify(portfolio));
    draft.binanceAvailableUsdt = String(draft.binanceAvailableUsdt ?? 0);
    draft.binanceDailyDca = String(draft.binanceDailyDca ?? 0);
    draft.okxAvailableUsdt = String(draft.okxAvailableUsdt ?? 0);
    draft.okxDailyDca = String(draft.okxDailyDca ?? 0);
    if (!draft.dcaWeights) draft.dcaWeights = createDefaultDcaWeights();
    if (draft.positions && typeof draft.positions === 'object') {
      for (const sym of Object.keys(draft.positions)) {
        const p = draft.positions[sym] || {};
        draft.positions[sym] = {
          ...p,
          held: String(p.held ?? 0),
          avgPrice: String(p.avgPrice ?? 0),
          target: p.target === null || p.target === undefined ? null : String(p.target),
        };
      }
    }
    setPortfolioDraft(draft);
    setIsEditPortfolioOpen(true);
  };

  const saveEditPortfolioModal = (e) => {
    e.preventDefault();
    if (!portfolioDraft) return;
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    const keepNum = (raw, fallback) => {
      if (raw === '' || raw === null || raw === undefined) return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };
    const nextPositions = { ...(portfolioDraft.positions || {}) };
    for (const sym of Object.keys(nextPositions)) {
      const curPos = portfolio.positions?.[sym] || { held: 0, avgPrice: 0, target: null };
      const dPos = nextPositions[sym] || {};
      nextPositions[sym] = {
        ...dPos,
        held: keepNum(dPos.held, curPos.held),
        avgPrice: keepNum(dPos.avgPrice, curPos.avgPrice),
        target: dPos.target === null || dPos.target === '' ? null : keepNum(dPos.target, curPos.target),
      };
    }
    setPortfolio(
      normalizePortfolioState({
        ...portfolioDraft,
        binanceAvailableUsdt: keepNum(portfolioDraft.binanceAvailableUsdt, portfolio.binanceAvailableUsdt),
        binanceDailyDca: keepNum(portfolioDraft.binanceDailyDca, portfolio.binanceDailyDca),
        okxAvailableUsdt: keepNum(portfolioDraft.okxAvailableUsdt, portfolio.okxAvailableUsdt),
        okxDailyDca: keepNum(portfolioDraft.okxDailyDca, portfolio.okxDailyDca),
        positions: nextPositions,
        asOf: todayStr,
      })
    );
    setIsEditPortfolioOpen(false);
  };

  const handleResetPortfolio = () => {
    setConfirmDialog({
      title: '還原快照預設值',
      message: '確定要還原所有持倉、可用現金、掛單與實盤入帳紀錄回快照預設值嗎？',
      confirmLabel: '確定還原',
      tone: 'danger',
      onConfirm: () => {
        const defaults = resetPortfolioState();
        skipNextPortfolioSaveRef.current = true;
        setPortfolio(defaults);
        if (!isApplyingRemote()) {
          notifyLocalDataChanged();
        }
        setIsEditPortfolioOpen(false);
      },
    });
  };

  const cycleRegime = useMemo(
    () =>
      evaluateBmsbWwiCycleRegime({
        btcWeeklyCandles: bmsbWwiCacheSnap.btcWeeklyCandles,
        btcSpot: Number(prices?.BTC?.price || 0),
        wwiTipHeight: bmsbWwiCacheSnap.wwiTipHeight,
      }),
    [bmsbWwiCacheSnap, prices?.BTC?.price]
  );

  const autopilotActions = useMemo(() => {
    const unreadIds = Array.isArray(alphaAnnState?.unreadIds) ? alphaAnnState.unreadIds : [];
    const alphaItems = Array.isArray(alphaAnnState?.items) ? alphaAnnState.items : [];
    const cachedSignals = dualKlinesCoinsSnap
      ? {
          BTC: computeDualMarketSignals(dualKlinesCoinsSnap.BTC || {}, prices?.BTC || {}, 'BTC'),
          ETH: computeDualMarketSignals(dualKlinesCoinsSnap.ETH || {}, prices?.ETH || {}, 'ETH'),
        }
      : null;
    return buildDailyAutopilotActions({
      portfolio,
      dualState: dualStateSnapshot,
      prices,
      radarEvents,
      alphaUnreadCount: unreadIds.length,
      alphaLatestTitle: alphaItems[0]?.title || '',
      alphaAccounts: alphaAccountsSnap,
      twapMap: dualTwapSnap,
      marketSignals: cachedSignals,
      cycleRegime,
      nowMs: Date.now(),
      privacyMode,
    });
  }, [
    portfolio,
    dualStateSnapshot,
    prices,
    radarEvents,
    alphaAnnState,
    alphaAccountsSnap,
    dualTwapSnap,
    dualKlinesCoinsSnap,
    cycleRegime,
    privacyMode,
  ]);

  const ritualProgress = useMemo(
    () =>
      computeDailyRitualProgress({
        portfolio,
        dualState: dualStateSnapshot,
        alphaAccounts: alphaAccountsSnap,
        prices,
        radarEvents,
        nowMs: Date.now(),
      }),
    [portfolio, dualStateSnapshot, prices, radarEvents, alphaAccountsSnap]
  );

  const handleUpdateWealthLoopPrefs = (nextPrefs) => {
    const saved = saveWealthLoopPrefs(nextPrefs);
    setWealthLoopPrefs(saved);
    if (!isApplyingRemote()) {
      notifyLocalDataChanged();
    }
  };

  const runwayMetrics = useMemo(
    () => computeRunwayMetrics(wealthLoopPrefs),
    [wealthLoopPrefs]
  );

  const wealthLoopDualDecision = useMemo(() => {
    const cachedSignals = dualKlinesCoinsSnap
      ? {
          BTC: computeDualMarketSignals(dualKlinesCoinsSnap.BTC || {}, prices?.BTC || {}, 'BTC'),
          ETH: computeDualMarketSignals(dualKlinesCoinsSnap.ETH || {}, prices?.ETH || {}, 'ETH'),
        }
      : {};
    try {
      return computeDailyDualDecision({
        portfolio,
        prices,
        radarEvents,
        openRecords: (dualStateSnapshot?.records || []).filter((r) => r && r.outcome === 'open'),
        allRecords: dualStateSnapshot?.records || [],
        marketSignals: cachedSignals,
        yieldDefenseEnabled: dualStateSnapshot?.autoDecision?.yieldDefenseEnabled !== false,
        yieldDefenseCapBySym: dualStateSnapshot?.autoDecision?.yieldDefenseCapBySym,
        cycleRegime,
        nowMs: Date.now(),
      });
    } catch {
      return null;
    }
  }, [portfolio, prices, radarEvents, dualStateSnapshot, dualKlinesCoinsSnap, cycleRegime]);

  const wealthLoopStaleness = useMemo(
    () => evaluateMacroCalendarStaleness(radarEvents, Date.now(), 14),
    [radarEvents]
  );

  const zeroAudit = useMemo(
    () =>
      evaluateZeroAudit({
        portfolio,
        decision: wealthLoopDualDecision,
        staleness: wealthLoopStaleness,
        runway: runwayMetrics,
      }),
    [portfolio, wealthLoopDualDecision, wealthLoopStaleness, runwayMetrics]
  );

  const crashState = useMemo(
    () => evaluateCrashLetterTrigger({ prices, decision: wealthLoopDualDecision }),
    [prices, wealthLoopDualDecision]
  );

  const handleExecuteAutopilotAction = (action) => {
    if (!action) return;
    if (action.kind === 'dca_pending') {
      handleExecuteDailyDca(false);
      return;
    }
    if (action.kind === 'deep_water_hit' && action.payload?.order) {
      handleRealFill(action.payload.order);
      return;
    }
    if (action.kind === 'dual_settlement_due' || action.kind === 'dual_golden_window') {
      if (onJumpToDual) {
        onJumpToDual();
      } else {
        setSection2Mode('dual');
        dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (action.kind === 'take_profit_hit') {
      onJumpToWealth?.(action.payload);
      return;
    }
    if (action.kind === 'allocation_drift') {
      onJumpToWealth?.({ subTab: 'allocation' });
      return;
    }
    if (action.kind === 'macro_calendar_stale') {
      onJumpToMarket?.('macro');
      return;
    }
    if (action.kind === 'cycle_switch_bull') {
      onJumpToMarket?.('kline');
      return;
    }
    if (action.kind === 'alpha_airdrop_unread' || action.kind === 'alpha_checkin_pending') {
      onJumpToAlpha?.();
    }
  };

  const handleCopyLimit = (order) => {
    navigator.clipboard?.writeText(String(order.limitPrice))?.catch(() => {});
    setCopiedId(order.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const posBtc = portfolio.positions.BTC;
  const posEth = portfolio.positions.ETH;
  const posAda = portfolio.positions.ADA;
  const posOndo = portfolio.positions.ONDO;
  const posHbar = portfolio.positions.HBAR;
  const posLink = portfolio.positions.LINK;

  const coinStats = [
    { symbol: 'BTC', name: 'Bitcoin', exchange: 'Binance', pos: posBtc, price: btcPrice, change24h: Number(prices?.BTC?.change24h), qtyDecimals: 5, avgDecimals: 0, barColor: 'var(--accent)' },
    { symbol: 'ETH', name: 'Ethereum', exchange: 'Binance', pos: posEth, price: ethPrice, change24h: Number(prices?.ETH?.change24h), qtyDecimals: 4, avgDecimals: 2, barColor: 'var(--info)' },
    { symbol: 'ADA', name: 'Cardano', exchange: 'Binance', pos: posAda, price: adaPrice, change24h: Number(prices?.ADA?.change24h), qtyDecimals: 0, avgDecimals: 4, barColor: 'var(--positive)' },
    { symbol: 'ONDO', name: 'Ondo Finance', exchange: 'OKX', pos: posOndo, price: ondoPrice, change24h: Number(prices?.ONDO?.change24h), qtyDecimals: 4, avgDecimals: 4, barColor: 'var(--positive)' },
    { symbol: 'HBAR', name: 'Hedera', exchange: 'OKX', pos: posHbar, price: hbarPrice, change24h: Number(prices?.HBAR?.change24h), qtyDecimals: 4, avgDecimals: 4, barColor: 'var(--info)' },
    { symbol: 'LINK', name: 'Chainlink', exchange: 'OKX', pos: posLink, price: linkPrice, change24h: Number(prices?.LINK?.change24h), qtyDecimals: 4, avgDecimals: 2, barColor: 'var(--accent)' },
  ].map((item) => {
    const held = Number(item.pos?.held || 0);
    const avg = Number(item.pos?.avgPrice || 0);
    const target = item.pos?.target > 0 ? Number(item.pos.target) : null;
    const costBasis = held * avg;
    const value = held * item.price;
    const pnl = value - costBasis;
    const progressPct = target ? (held / target) * 100 : null;
    const gapQty = target ? Math.max(0, target - held) : 0;
    const gapCost = gapQty * item.price;
    const breakeven = formatBreakevenPct(held, avg, item.price);
    const safeChg = Number.isFinite(item.change24h) ? item.change24h : null;
    const rawHigh = Number(prices?.[item.symbol]?.high24h);
    const rawLow = Number(prices?.[item.symbol]?.low24h);
    return {
      ...item,
      change24h: safeChg,
      high24h: Number.isFinite(rawHigh) && rawHigh > 0 ? rawHigh : null,
      low24h: Number.isFinite(rawLow) && rawLow > 0 ? rawLow : null,
      held,
      avg,
      target,
      costBasis,
      value,
      pnl,
      progressPct,
      gapQty,
      gapCost,
      breakeven,
    };
  });

  const visibleCoinStats =
    exchangeFilter === 'all'
      ? coinStats
      : coinStats.filter((c) => c.exchange.toLowerCase() === exchangeFilter);

  const binanceSpotTotal = coinStats.filter((c) => c.exchange === 'Binance').reduce((s, c) => s + c.value, 0);
  const okxSpotTotal = coinStats.filter((c) => c.exchange === 'OKX').reduce((s, c) => s + c.value, 0);
  const totalCash = portfolio.binanceAvailableUsdt + portfolio.okxAvailableUsdt;
  const binanceTotalUsd = binanceSpotTotal + portfolio.binanceAvailableUsdt;
  const okxTotalUsd = okxSpotTotal + portfolio.okxAvailableUsdt;
  const dualAccountTotalUsd = binanceTotalUsd + okxTotalUsd;
  const binanceSharePct = dualAccountTotalUsd > 0 ? Math.max(0, Math.min(100, (binanceTotalUsd / dualAccountTotalUsd) * 100)) : 50;
  const okxSharePct = Math.max(0, 100 - binanceSharePct);
  const flagshipCoins = coinStats.filter((c) => c.symbol === 'BTC' || c.symbol === 'ETH');
  const coreAccumCoins = coinStats.filter((c) => c.symbol !== 'BTC' && c.symbol !== 'ETH');
  const dualTotalPnl = coinStats.reduce((s, c) => s + c.pnl, 0);
  const okxRunwayDays =
    portfolio.okxDailyDca > 0 ? Math.round(portfolio.okxAvailableUsdt / portfolio.okxDailyDca) : 0;

  const btcGapMarketCost = coinStats[0].gapCost;
  const ethGapMarketCost = coinStats[1].gapCost;
  const totalGapMarketCost = btcGapMarketCost + ethGapMarketCost;
  const cashAfterGapBuy = portfolio.binanceAvailableUsdt - totalGapMarketCost;
  const freeBinanceAfterDual = Math.max(
    0,
    Number(portfolio.binanceAvailableUsdt || 0) - Number(dualOpenSummary.openLockedUsd || 0)
  );
  const latestTrendLabel = dualStateSnapshot?.autoDecision?.recommendation?.marketTrend16h?.shortLabel || '';

  const calcPreview = useMemo(() => {
    const sym = calcDraft.symbol || 'BTC';
    const pos = portfolio.positions?.[sym] || { held: 0, avgPrice: 0, target: null };
    const curSpot = livePrice(sym);
    const entryP = Number(calcDraft.entryPrice) > 0 ? Number(calcDraft.entryPrice) : curSpot;
    const budget = Math.max(0, Number(calcDraft.budgetUsd) || 0);
    const addQty = entryP > 0 ? budget / entryP : 0;
    const curHeld = Number(pos.held || 0);
    const curAvg = Number(pos.avgPrice || 0);
    const nextHeld = curHeld + addQty;
    const nextAvg = nextHeld > 0 ? (curHeld * curAvg + budget) / nextHeld : 0;
    const nextBreakeven = formatBreakevenPct(nextHeld, nextAvg, curSpot);
    const nextTargetPct = pos.target > 0 ? (nextHeld / pos.target) * 100 : null;
    const ex = getDefaultExchangeForSymbol(sym);
    const exCash = ex === 'okx' ? portfolio.okxAvailableUsdt : portfolio.binanceAvailableUsdt;
    const exDca = ex === 'okx' ? portfolio.okxDailyDca : portfolio.binanceDailyDca;
    const remCash = Math.max(0, exCash - budget);
    const remRunway = exDca > 0 ? Math.round(remCash / exDca) : 0;
    return {
      sym,
      ex,
      exCash,
      curSpot,
      entryP,
      budget,
      addQty,
      nextHeld,
      nextAvg,
      nextBreakeven,
      nextTargetPct,
      remCash,
      remRunway,
    };
  }, [calcDraft, portfolio, btcPrice, ethPrice, adaPrice, ondoPrice, hbarPrice, linkPrice]);

  return (
    <div className="space-y-6">
      {/* Zone 1: Bento Hero Command Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Hero Net Worth & Dual-Exchange Cash Bento */}
        <section className="lg:col-span-7 cws-bento p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>雙帳戶總資產淨值 ({portfolio.asOf})</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <div className="font-num text-3xl sm:text-4xl font-bold tracking-tight">
                  {fmtUsdOrTwd(dualAccountTotalUsd)}
                </div>
                <span
                  className={`font-num text-xs font-bold px-2.5 py-1 rounded-full ${
                    dualTotalPnl >= 0 ? 'cws-badge-pos' : 'cws-badge-neg'
                  }`}
                >
                  未實現 {fmtUsdOrTwd(dualTotalPnl, { signed: true })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleExecuteDailyDca(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Zap className="w-3.5 h-3.5" /> 一鍵今日定投
              </button>
              <button
                type="button"
                onClick={handleToggleGapAwareDca}
                title={
                  portfolio.gapAwareDca
                    ? dailyDcaPreview.pausedExchanges.length > 0
                      ? `已達標停扣：${dailyDcaPreview.pausedExchanges.join('/')}`
                      : `已啟用缺口動態：自動把達標幣歸零，集中補齊缺口（點擊切回固定權重）`
                    : '點擊啟用缺口動態配權：自動跳過已達標幣種並保留 USDT 乾粉'
                }
                className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl font-semibold transition hover:opacity-85 ${
                  portfolio.gapAwareDca ? 'cws-badge-pos' : 'cws-elevated'
                }`}
                style={portfolio.gapAwareDca ? undefined : { color: 'var(--text-secondary)' }}
              >
                <span>缺口動態：{portfolio.gapAwareDca ? '開' : '關'}</span>
                {portfolio.gapAwareDca && dailyDcaPreview.zeroedSymbols.length > 0 && (
                  <span className="font-num text-[10px] opacity-85">
                    (-{dailyDcaPreview.zeroedSymbols.join('/')})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={openEditPortfolioModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold cws-elevated hover:opacity-85"
                style={{ color: 'var(--text-primary)' }}
              >
                <Edit3 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> 編輯持倉
              </button>
              <button
                type="button"
                onClick={() => setCalcOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl font-semibold cws-elevated hover:opacity-85"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Calculator className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>試算</span>
                {calcOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {latestDcaEntry && (
                <button
                  type="button"
                  onClick={handleUndoLatestDca}
                  title={privacyMode ? '撤銷最近一筆定投' : `撤銷最近定投：${latestDcaEntry.note}`}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl font-semibold cws-elevated hover:opacity-85"
                  style={{ color: 'var(--warning)' }}
                >
                  <Undo2 className="w-3.5 h-3.5" /> 撤銷
                </button>
              )}
            </div>
          </div>

          {dcaToast && (
            <StatusToast
              message={`✓ ${dcaToast}`}
              tone="pos"
              onDismiss={() => setDcaToast('')}
              className="w-full"
            />
          )}

          {/* Dual-Exchange Liquidity Proportion Bar */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="cws-metric-label">雙帳戶流動性占比（現貨 + USDT）</span>
              <span className="font-num font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Binance {maskValue(privacyMode, `${binanceSharePct.toFixed(1)}%`)} · OKX {maskValue(privacyMode, `${okxSharePct.toFixed(1)}%`)}
              </span>
            </div>
            <div
              className="h-2 rounded-full overflow-hidden flex"
              style={{ backgroundColor: 'var(--bg-input)' }}
              aria-hidden="true"
            >
              <div
                className="h-full transition-all"
                style={{ width: `${binanceSharePct}%`, backgroundColor: 'var(--accent)' }}
              />
              <div
                className="h-full transition-all"
                style={{ width: `${okxSharePct}%`, backgroundColor: 'var(--info)' }}
              />
            </div>
          </div>

          {/* Clean 2-Exchange Cash Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <MetricWell
              label="Binance 主帳戶現金"
              value={fmtUsdOrTwd(portfolio.binanceAvailableUsdt)}
              badge={
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  定投 {maskValue(privacyMode, `$${portfolio.binanceDailyDca}`)}/天
                </span>
              }
              subtext={
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {dualOpenSummary.openLockedUsd > 0
                      ? `雙幣進行中鎖倉 ${fmtUsdOrTwd(dualOpenSummary.openLockedUsd)} · 自由 ${fmtUsdOrTwd(freeBinanceAfterDual)}`
                      : `滿血掛單後剩 ${fmtUsdOrTwd(orderCalculations.excessAfterAllOrders)}`}
                  </span>
                  <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
                    續航 {maskValue(privacyMode, `${Math.round(orderCalculations.runwayDaysFullLoad)} 天`)}
                  </span>
                </span>
              }
            />

            <MetricWell
              label="OKX RWA 現金"
              value={fmtUsdOrTwd(portfolio.okxAvailableUsdt)}
              badge={
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  定投 {maskValue(privacyMode, `$${portfolio.okxDailyDca}`)}/天
                </span>
              }
              subtext={
                <span className="flex items-center justify-between gap-2">
                  <span>ONDO · HBAR · LINK 現貨 {fmtUsdOrTwd(okxSpotTotal)}</span>
                  <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
                    續航 {maskValue(privacyMode, `${okxRunwayDays} 天`)}
                  </span>
                </span>
              }
            />
          </div>
        </section>

        {/* Right 5-col: Autopilot Strip + 16:00 Dual Quick-Launch Bento Card */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          <DailyAutopilotBar
            actions={autopilotActions}
            ritualProgress={ritualProgress}
            zeroAudit={zeroAudit}
            onOpenWealthLoop={() => setWealthLoopOpen(true)}
            onExecuteAction={handleExecuteAutopilotAction}
          />

          <section className="cws-bento p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <Layers className="w-4 h-4" />
                  </span>
                  <h2 className="text-sm font-bold">16:00 CST 雙幣策略與趨勢引擎</h2>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  BTC & ETH 1 天期 · 自動判讀 16:00 ➔ 隔天 16:00 趨勢
                </p>
              </div>
              <DualInvestCountdownBadge />
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="cws-card rounded-xl px-3 py-2.5">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>進行中雙幣鎖倉</div>
                <div className="font-num font-bold text-sm mt-0.5">
                  {dualOpenSummary.openCount > 0
                    ? `${maskValue(privacyMode, `${dualOpenSummary.openCount} 筆`)} · ${fmtUsdOrTwd(dualOpenSummary.openLockedUsd)}`
                    : '目前無進行中單'}
                </div>
              </div>
              <div className="cws-card rounded-xl px-3 py-2.5">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>最新 24H 趨勢狀態</div>
                <div className="font-bold text-sm mt-0.5 truncate" style={{ color: 'var(--accent)' }}>
                  {latestTrendLabel || '進入看板即時運算'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (onJumpToDual) {
                  onJumpToDual();
                } else {
                  setSection2Mode('dual');
                  dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <span>進入 16:00 雙幣獨立工作台</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>
        </div>
      </div>

      {/* Collapsible Averaging / Right-Side 30% Recovery Calculator */}
      {calcOpen && (
        <section ref={calcSectionRef} className="cws-bento p-5 space-y-3 border" style={{ borderColor: 'var(--border-strong)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold flex items-center gap-2">
              <Calculator className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              加倉攤平 ／ 右側 30% 追回試算器（純模擬，不更動真實帳本）
            </div>
            <button
              type="button"
              onClick={() =>
                setCalcDraft((d) => ({
                  ...d,
                  budgetUsd: String(Number((calcPreview.exCash * 0.3).toFixed(2))),
                  entryPrice: String(calcPreview.curSpot),
                }))
              }
              className="px-2.5 py-1 rounded-lg text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              帶入右側 30% 追回預算 ({fmtUsdOrTwd(calcPreview.exCash * 0.3)})
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                選擇幣種
              </label>
              <select
                value={calcDraft.symbol}
                onChange={(e) => {
                  const sym = e.target.value;
                  setCalcDraft((d) => ({ ...d, symbol: sym, entryPrice: String(livePrice(sym)) }));
                }}
                className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold"
              >
                {COINS_CONFIG.map((c) => (
                  <option key={c.symbol} value={c.symbol}>{c.symbol} ({c.exchange})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                預計投入金額 (USDT)
              </label>
              <input
                type={privacyMode ? 'password' : 'number'}
                step="any"
                min="0"
                value={calcDraft.budgetUsd}
                onChange={(e) => setCalcDraft((d) => ({ ...d, budgetUsd: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full font-num"
              />
            </div>
            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                假設買入單價（留空＝現價 ${calcPreview.curSpot}）
              </label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder={String(calcPreview.curSpot)}
                value={calcDraft.entryPrice}
                onChange={(e) => setCalcDraft((d) => ({ ...d, entryPrice: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full font-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="cws-card rounded-xl px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>新增 / 累計總顆數</div>
              <div className="font-num font-bold mt-0.5">
                {maskValue(privacyMode, `+${calcPreview.addQty.toFixed(5)} ➔ ${calcPreview.nextHeld.toFixed(5)}`)}
              </div>
            </div>
            <div className="cws-card rounded-xl px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>試算後新均價</div>
              <div className="font-num font-bold mt-0.5" style={{ color: 'var(--accent)' }}>
                {maskValue(
                  privacyMode,
                  `$${calcPreview.nextAvg.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
                )}
                {calcPreview.nextBreakeven && !privacyMode && (
                  <span className="ml-1 text-[10px]" style={{ color: 'var(--warning)' }}>
                    ({calcPreview.nextBreakeven})
                  </span>
                )}
              </div>
            </div>
            <div className="cws-card rounded-xl px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>目標達成率</div>
              <div className="font-num font-bold mt-0.5">
                {calcPreview.nextTargetPct !== null
                  ? maskValue(privacyMode, `${calcPreview.nextTargetPct.toFixed(2)}%`)
                  : '無設定目標'}
              </div>
            </div>
            <div className="cws-card rounded-xl px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {calcPreview.ex === 'okx' ? 'OKX' : '幣安'}剩餘現金 / 續航
              </div>
              <div className="font-num font-bold mt-0.5" style={{ color: 'var(--positive)' }}>
                {maskValue(
                  privacyMode,
                  `${formatMoney(calcPreview.remCash, currencyPrefs, { decimals: 0 })} · ${calcPreview.remRunway}天`
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Zone 2: Asymmetric 6-Coin Precision Cockpit */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                6 幣實盤底倉配置（零槓桿）
              </h2>
              <span className="cws-section-underline" aria-hidden="true" />
            </div>
            <SegmentedTabs
              items={[
                { id: 'all', label: '全部 6 幣' },
                { id: 'binance', label: 'Binance (3)' },
                { id: 'okx', label: 'OKX RWA (3)' },
              ]}
              value={exchangeFilter}
              onChange={setExchangeFilter}
              ariaLabel="篩選交易所幣種"
              size="sm"
            />
          </div>
          <span className="text-xs font-num" style={{ color: 'var(--text-muted)' }}>
            Binance 主流＋ADA ｜ OKX RWA 鐵三角
          </span>
        </div>

        {(() => {
          const renderCoinCard = (item, isFlagship = false) => {
            const qtyText =
              item.qtyDecimals === 0
                ? item.held.toLocaleString('en-US', { maximumFractionDigits: 0 })
                : item.held.toFixed(item.qtyDecimals);
            const avgText = item.held > 0
              ? `$${item.avg.toLocaleString('en-US', { minimumFractionDigits: item.avgDecimals, maximumFractionDigits: item.avgDecimals })}`
              : '—';
            const canDual = item.symbol === 'BTC' || item.symbol === 'ETH';

            return (
              <div
                key={item.symbol}
                className={`cws-bento ${isFlagship ? 'p-5' : 'p-4'} flex flex-col justify-between gap-3`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`font-bold ${isFlagship ? 'text-base' : 'text-sm'}`}>{item.symbol}</span>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full font-semibold cws-well"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.exchange}
                    </span>
                    {isFlagship && (
                      <span className="hidden sm:inline text-[10px] font-semibold px-2 py-0.5 rounded-full cws-badge-info">
                        16:00 雙幣標的
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-num text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      ${item.price.toLocaleString('en-US', { maximumFractionDigits: item.avgDecimals === 0 ? 0 : item.avgDecimals })}
                    </span>
                    {item.change24h !== null && (
                      <span
                        className={`font-num text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          item.change24h >= 0 ? 'cws-badge-pos' : 'cws-badge-neg'
                        }`}
                      >
                        {item.change24h >= 0 ? '▲' : '▼'} {Math.abs(item.change24h).toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  {item.held > 0 ? (
                    <div className="flex items-baseline justify-between gap-2">
                      <div className={`font-num font-bold ${isFlagship ? 'text-2xl' : 'text-lg'}`}>
                        {maskValue(privacyMode, `${qtyText}`)}{' '}
                        <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                          {item.symbol}
                        </span>
                      </div>
                      <div className="font-num text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        {fmtUsdOrTwd(item.value)}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>尚未登記持倉</span>
                      <button
                        type="button"
                        onClick={openEditPortfolioModal}
                        className="font-semibold underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        立即填入
                      </button>
                    </div>
                  )}
                </div>

                {item.progressPct !== null && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-num">
                      <span style={{ color: 'var(--text-muted)' }}>目標完成率</span>
                      <span className="font-bold" style={{ color: 'var(--accent)' }}>
                        {maskValue(privacyMode, `${item.progressPct.toFixed(1)}%`)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${Math.min(100, item.progressPct)}%`, backgroundColor: item.barColor }}
                      />
                    </div>
                  </div>
                )}

                {isFlagship && item.high24h && item.low24h && item.high24h > item.low24h && (
                  <IntradayRangeBar
                    low={item.low24h}
                    high={item.high24h}
                    current={item.price}
                    decimals={item.avgDecimals === 0 ? 0 : item.avgDecimals}
                  />
                )}

                <div
                  className="cws-well px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span style={{ color: 'var(--text-muted)' }}>
                    均價 <strong className="font-num" style={{ color: 'var(--text-secondary)' }}>{maskValue(privacyMode, avgText)}</strong>
                    {item.gapQty > 0 && ` · 缺口 ${fmtUsdOrTwd(item.gapCost)}`}
                  </span>
                  <span
                    className="font-num font-semibold"
                    style={{ color: item.pnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {fmtUsdOrTwd(item.pnl, { signed: true })}
                    {!privacyMode && item.breakeven && (
                      <span className="ml-1 text-[11px] opacity-85">({item.breakeven})</span>
                    )}
                  </span>
                </div>

                {/* Contextual Quick Actions */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setCalcDraft((d) => ({
                        symbol: item.symbol,
                        budgetUsd: d.budgetUsd || '400',
                        entryPrice: String(item.price),
                      }));
                      setCalcOpen(true);
                      setTimeout(() => {
                        calcSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                      }, 40);
                    }}
                    className="px-2.5 py-1 rounded-lg font-semibold cws-well hover:opacity-85 transition"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    攤平試算
                  </button>
                  {canDual && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onJumpToDual) {
                          onJumpToDual();
                        } else {
                          setSection2Mode('dual');
                          dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg font-semibold transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      雙幣
                    </button>
                  )}
                  {item.held > 0 && onJumpToWealth && (
                    <button
                      type="button"
                      onClick={() => onJumpToWealth({ symbol: item.symbol })}
                      className="px-2.5 py-1 rounded-lg font-semibold cws-well hover:opacity-85 transition"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      止盈
                    </button>
                  )}
                  {onJumpToMarket && (
                    <button
                      type="button"
                      onClick={() => onJumpToMarket('kline')}
                      className="px-2.5 py-1 rounded-lg font-semibold cws-well hover:opacity-85 transition"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      K線
                    </button>
                  )}
                </div>
              </div>
            );
          };

          if (exchangeFilter !== 'all') {
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {visibleCoinStats.map((item) => renderCoinCard(item, item.symbol === 'BTC' || item.symbol === 'ETH'))}
              </div>
            );
          }

          return (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="cws-nav-group-label px-0.5">旗艦雙核 · 支援 16:00 雙幣</div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {flagshipCoins.map((item) => renderCoinCard(item, true))}
                </div>
              </div>
              <div className="space-y-2">
                <div className="cws-nav-group-label px-0.5">累積與 RWA 底倉</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {coreAccumCoins.map((item) => renderCoinCard(item, false))}
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Zone 3: Deep-Water Limit Orders Bento Table (with standalone fallback for Dual tab) */}
      <section ref={dualSectionRef} className="cws-bento p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {section2Mode === 'orders'
                ? `${orderCalculations.orders.length} 筆雙帳戶深水限價單`
                : '每日 16:00 雙幣低買引擎（BTC & ETH 專用）'}
            </h2>
            {!onJumpToDual && (
              <div className="cws-segment-bar text-xs">
                <button
                  type="button"
                  onClick={() => setSection2Mode('orders')}
                  data-active={section2Mode === 'orders'}
                  className="cws-segment-btn"
                >
                  深水限價單 ({orderCalculations.orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSection2Mode('dual')}
                  data-active={section2Mode === 'dual'}
                  className="cws-segment-btn"
                >
                  <span>16:00 雙幣低買 (BTC/ETH)</span>
                  <DualInvestCountdownBadge />
                </button>
              </div>
            )}
          </div>

          {section2Mode === 'orders' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl px-3 py-1.5 cws-badge-warn font-semibold">
                <span>缺口總價 </span>
                <span className="font-num font-bold">{fmtUsdOrTwd(totalGapMarketCost)}</span>
                <span className="ml-1 opacity-85">
                  ({maskValue(
                    privacyMode,
                    cashAfterGapBuy >= 0
                      ? `剩 ${formatMoney(cashAfterGapBuy, currencyPrefs, { decimals: 0 })}`
                      : `缺 ${formatMoney(Math.abs(cashAfterGapBuy), currencyPrefs, { decimals: 0 })}`
                  )})
                </span>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-1.5">
                <span style={{ color: 'var(--text-muted)' }}>掛單預留 </span>
                <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                  {fmtUsdOrTwd(orderCalculations.totalLimitCost)}
                </span>
              </div>
              <div className="rounded-xl px-3 py-1.5 cws-badge-pos font-semibold">
                <span>省下 </span>
                <span className="font-num">
                  {maskValue(
                    privacyMode,
                    `${formatMoney(orderCalculations.totalSavings, currencyPrefs, { signed: true })} (${orderCalculations.totalMarketCost > 0 ? ((orderCalculations.totalSavings / orderCalculations.totalMarketCost) * 100).toFixed(1) : '0.0'}%)`
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddOrder((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Plus className="w-3.5 h-3.5" /> 新增掛單
              </button>
            </div>
          )}
        </div>

        {section2Mode === 'dual' ? (
          <Suspense
            fallback={
              <div className="cws-card p-6 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                載入雙幣引擎中...
              </div>
            }
          >
            <DualInvestmentPanel
              prices={prices}
              portfolio={portfolio}
              onApplyPortfolioUpdate={setPortfolio}
              pendingOrdersSummary={orderCalculations.pendingOrdersSummary}
              excessAfterBinanceOrders={orderCalculations.excessAfterAllOrders}
              privacyMode={privacyMode}
              currencyPrefs={currencyPrefs}
              radarEvents={radarEvents}
              dualInvestBanner={dualInvestBanner}
              onDismissDualBanner={onDismissDualBanner}
              onShowDualBanner={onShowDualBanner}
            />
          </Suspense>
        ) : (
          <>
            {showAddOrder && (
              <form onSubmit={handleAddOrder} className="cws-card rounded-2xl p-3.5 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                <select
                  value={newOrderDraft.symbol}
                  onChange={(e) => {
                    const sym = e.target.value;
                    setNewOrderDraft((d) => ({
                      ...d,
                      symbol: sym,
                      exchange: getDefaultExchangeForSymbol(sym),
                    }));
                  }}
                  className="cws-input rounded-lg px-2.5 py-2 font-num font-bold"
                >
                  {COINS_CONFIG.map((c) => (
                    <option key={c.symbol} value={c.symbol}>{c.symbol}</option>
                  ))}
                </select>
                <select
                  value={newOrderDraft.exchange}
                  onChange={(e) => setNewOrderDraft((d) => ({ ...d, exchange: e.target.value }))}
                  className="cws-input rounded-lg px-2.5 py-2 font-semibold"
                >
                  <option value="binance">Binance</option>
                  <option value="okx">OKX</option>
                </select>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="限價 (USDT)"
                  value={newOrderDraft.limitPrice}
                  onChange={(e) => setNewOrderDraft((d) => ({ ...d, limitPrice: e.target.value }))}
                  className="cws-input rounded-lg px-2.5 py-2 font-num"
                />
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  required
                  placeholder="掛單顆數"
                  value={newOrderDraft.qty}
                  onChange={(e) => setNewOrderDraft((d) => ({ ...d, qty: e.target.value }))}
                  className="cws-input rounded-lg px-2.5 py-2 font-num"
                />
                <input
                  type="text"
                  placeholder="名稱 / 備註 (選填)"
                  value={newOrderDraft.label}
                  onChange={(e) => setNewOrderDraft((d) => ({ ...d, label: e.target.value }))}
                  className="cws-input rounded-lg px-2.5 py-2"
                />
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 rounded-lg font-bold"
                    style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
                  >
                    加入
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddOrder(false)}
                    className="px-2.5 py-2 rounded-lg cws-elevated"
                  >
                    取消
                  </button>
                </div>
              </form>
            )}

            {/* Mobile Touch-Friendly Card List */}
            <div className="md:hidden">
              <DeepWaterOrdersCards
                orders={orderCalculations.orders}
                privacyMode={privacyMode}
                fmtUsdOrTwd={fmtUsdOrTwd}
                copiedId={copiedId}
                onCopyLimit={handleCopyLimit}
                onRealFill={handleRealFill}
                onUndoRealFill={handleUndoRealFill}
                onDeleteOrder={handleDeleteOrder}
                onAddOrderClick={() => setShowAddOrder(true)}
              />
            </div>

            {/* Desktop Data Table (or empty state) */}
            <div className="hidden md:block overflow-x-auto">
              {orderCalculations.orders.length === 0 ? (
                <div
                  role="status"
                  className="cws-card rounded-2xl p-6 text-center space-y-2 text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    目前尚無深水限價單
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddOrder(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> 新增深水掛單
                  </button>
                </div>
              ) : (
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b text-xs" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2.5 px-2">順序 / 標的</th>
                    <th className="py-2.5 px-2">戰術說明</th>
                    <th className="py-2.5 px-2 text-right">限價 (USDT)</th>
                    <th className="py-2.5 px-2 text-right">距現價折扣</th>
                    <th className="py-2.5 px-2 text-right">掛單顆數</th>
                    <th className="py-2.5 px-2 text-right">預估金額</th>
                    <th className="py-2.5 px-2 text-center">複製限價</th>
                    <th className="py-2.5 px-2 text-center">實盤入帳</th>
                    <th className="py-2.5 px-2 text-center">刪</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {orderCalculations.orders.map((order, idx) => {
                    const distPct = order.marketPrice > 0
                      ? ((order.limitPrice - order.marketPrice) / order.marketPrice) * 100
                      : 0;
                    return (
                      <tr
                        key={order.id}
                        className="cws-table-row transition-colors"
                        style={order.isFilled ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                      >
                        <td className="py-3 px-2 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-5 h-5 rounded-full text-xs flex items-center justify-center font-num"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                            >
                              {idx + 1}
                            </span>
                            <span>{order.symbol}</span>
                            <span
                              className="text-[11px] px-1.5 py-0.2 rounded font-num"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                            >
                              {order.exchange === 'okx' ? 'OKX' : 'Binance'}
                            </span>
                          </span>
                        </td>
                        <td className="py-3 px-2">
                          <div className="font-medium">{order.label}</div>
                          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {maskValue(privacyMode, order.note)}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                          {maskValue(privacyMode, `$${order.limitPrice.toLocaleString('en-US', { maximumFractionDigits: 4 })}`)}
                        </td>
                        <td
                          className="py-3 px-2 text-right font-num font-semibold"
                          style={{ color: distPct <= 0 ? 'var(--positive)' : 'var(--warning)' }}
                        >
                          {maskValue(privacyMode, `${distPct.toFixed(2)}%`)}
                        </td>
                        <td className="py-3 px-2 text-right font-num">
                          {maskValue(privacyMode, order.qty.toFixed(order.symbol === 'BTC' ? 5 : 4))}
                        </td>
                        <td className="py-3 px-2 text-right font-num font-semibold">
                          {fmtUsdOrTwd(order.limitCost)}
                        </td>
                        <td className="py-3 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleCopyLimit(order)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border transition hover:opacity-80"
                            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
                          >
                            {copiedId === order.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
                                <span>已複製</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>複製</span>
                              </>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-2 text-center">
                          {order.isRealFilled ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cws-badge-pos">
                                <CheckCircle2 className="w-3.5 h-3.5" /> 已實盤
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUndoRealFill(order)}
                                title="無損撤銷實盤入帳並還原倉位與現金"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cws-elevated hover:opacity-85"
                                style={{ color: 'var(--warning)' }}
                              >
                                <Undo2 className="w-3 h-3" /> 撤銷
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRealFill(order)}
                              title="確認已實盤成交並扣減可用現金、更新底倉均價"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition hover:opacity-90"
                              style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
                            >
                              實盤成交
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteOrder(order)}
                            title="刪除此掛單"
                            aria-label="刪除此掛單"
                            className="p-1.5 rounded-lg hover:opacity-75"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
            </div>

            <div className="cws-elevated rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  待成交（{orderCalculations.pendingOrders.length} 筆）預留：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.totalLimitCost)}</strong>
                </span>
                <span>
                  幣安掛單後剩餘：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.excessAfterAllOrders)}</strong>
                </span>
                <span>
                  滿血定投續航：<strong className="font-num" style={{ color: 'var(--positive)' }}>{maskValue(privacyMode, `${Math.round(orderCalculations.runwayDaysFullLoad)} 天`)}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetOrders}
                className="inline-flex items-center gap-1 text-xs underline"
                style={{ color: 'var(--text-muted)' }}
              >
                還原預設掛單
              </button>
            </div>
          </>
        )}
      </section>

      {/* Portfolio & DCA Weights Edit Modal */}
      {isEditPortfolioOpen && portfolioDraft && (
        <ModalShell
          isOpen={isEditPortfolioOpen}
          onClose={() => setIsEditPortfolioOpen(false)}
          ariaLabel="編輯持倉與定投配比"
          maxWidthClass="max-w-2xl"
          className="p-5"
        >
          <form onSubmit={saveEditPortfolioModal} className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                編輯雙帳戶真實持倉、可用現金與定投配比
              </h3>
              <button
                type="button"
                onClick={() => setIsEditPortfolioOpen(false)}
                aria-label="關閉編輯持倉視窗"
                className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  幣安可用 USDT
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  value={portfolioDraft.binanceAvailableUsdt}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, binanceAvailableUsdt: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  幣安日定投 (U)
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  value={portfolioDraft.binanceDailyDca}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, binanceDailyDca: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  OKX 可用 USDT
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  value={portfolioDraft.okxAvailableUsdt}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, okxAvailableUsdt: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  OKX 日定投 (U)
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  value={portfolioDraft.okxDailyDca}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, okxDailyDca: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
            </div>

            {/* Mobile per-coin full-width inputs */}
            <div className="md:hidden space-y-2.5 text-xs">
              {['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'].map((sym) => {
                const pos = portfolioDraft.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                return (
                  <div key={sym} className="cws-card rounded-xl p-3 space-y-2">
                    <div className="font-bold text-sm">{sym}</div>
                    <div className="space-y-2">
                      <label className="block space-y-1">
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>持有顆數</span>
                        <input
                          type={privacyMode ? 'password' : 'number'}
                          step="any"
                          min="0"
                          value={pos.held}
                          onChange={(e) =>
                            setPortfolioDraft((d) => {
                              const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                              return {
                                ...d,
                                positions: {
                                  ...d.positions,
                                  [sym]: { ...curPos, held: e.target.value },
                                },
                              };
                            })
                          }
                          className="cws-input rounded-lg px-3 py-2 min-h-[40px] w-full text-right font-num"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>持倉均價 (U)</span>
                        <input
                          type={privacyMode ? 'password' : 'number'}
                          step="any"
                          min="0"
                          value={pos.avgPrice}
                          onChange={(e) =>
                            setPortfolioDraft((d) => {
                              const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                              return {
                                ...d,
                                positions: {
                                  ...d.positions,
                                  [sym]: { ...curPos, avgPrice: e.target.value },
                                },
                              };
                            })
                          }
                          className="cws-input rounded-lg px-3 py-2 min-h-[40px] w-full text-right font-num"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>目標顆數 (選填)</span>
                        <input
                          type={privacyMode ? 'password' : 'number'}
                          step="any"
                          min="0"
                          value={pos.target ?? ''}
                          placeholder="無"
                          onChange={(e) =>
                            setPortfolioDraft((d) => {
                              const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                              return {
                                ...d,
                                positions: {
                                  ...d.positions,
                                  [sym]: {
                                    ...curPos,
                                    target: e.target.value === '' ? null : e.target.value,
                                  },
                                },
                              };
                            })
                          }
                          className="cws-input rounded-lg px-3 py-2 min-h-[40px] w-full text-right font-num"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop 4-col table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2 px-2 text-left">幣種</th>
                    <th className="py-2 px-2 text-right">持有顆數</th>
                    <th className="py-2 px-2 text-right">持倉均價 (U)</th>
                    <th className="py-2 px-2 text-right">目標顆數 (選填)</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'].map((sym) => {
                    const pos = portfolioDraft.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                    return (
                      <tr key={sym}>
                        <td className="py-2 px-2 font-bold">{sym}</td>
                        <td className="py-2 px-2">
                          <input
                            type={privacyMode ? 'password' : 'number'}
                            step="any"
                            min="0"
                            value={pos.held}
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: { ...curPos, held: e.target.value },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type={privacyMode ? 'password' : 'number'}
                            step="any"
                            min="0"
                            value={pos.avgPrice}
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: { ...curPos, avgPrice: e.target.value },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type={privacyMode ? 'password' : 'number'}
                            step="any"
                            min="0"
                            value={pos.target ?? ''}
                            placeholder="無"
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: {
                                      ...curPos,
                                      target: e.target.value === '' ? null : e.target.value,
                                    },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
              <div className="font-bold">每日一鍵定投權重配比（會自動依比例正規化分配）</div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {['BTC', 'ETH', 'ADA'].map((sym) => (
                  <label key={sym} className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>幣安 {sym}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={portfolioDraft.dcaWeights?.binance?.[sym] ?? 0}
                      onChange={(e) =>
                        setPortfolioDraft((d) => ({
                          ...d,
                          dcaWeights: {
                            ...d.dcaWeights,
                            binance: { ...(d.dcaWeights?.binance || {}), [sym]: e.target.value },
                          },
                        }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                ))}
                {['ONDO', 'HBAR', 'LINK'].map((sym) => (
                  <label key={sym} className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>OKX {sym}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={portfolioDraft.dcaWeights?.okx?.[sym] ?? 0}
                      onChange={(e) =>
                        setPortfolioDraft((d) => ({
                          ...d,
                          dcaWeights: {
                            ...d.dcaWeights,
                            okx: { ...(d.dcaWeights?.okx || {}), [sym]: e.target.value },
                          },
                        }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={handleResetPortfolio}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ color: 'var(--negative)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> 還原快照預設
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditPortfolioOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cws-elevated"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  儲存持倉
                </button>
              </div>
            </div>
          </form>
        </ModalShell>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        confirmLabel={confirmDialog?.confirmLabel}
        tone={confirmDialog?.tone}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => {
          const fn = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          fn?.();
        }}
      />

      <WealthLoopDrawer
        open={wealthLoopOpen}
        onClose={() => setWealthLoopOpen(false)}
        zeroAudit={zeroAudit}
        runway={runwayMetrics}
        prefs={wealthLoopPrefs}
        onUpdatePrefs={handleUpdateWealthLoopPrefs}
        crashState={crashState}
        privacyMode={privacyMode}
        currencyPrefs={currencyPrefs}
      />
    </div>
  );
}
