import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Coins,
  Download,
  Filter,
  Layers,
  PieChart,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import { COINS_CONFIG } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';
import {
  PORTFOLIO_UPDATED_EVENT,
  getDefaultExchangeForSymbol,
  readPortfolioState,
  recordCashFlow,
  recordRealSell,
  savePortfolioState,
} from '../utils/portfolioStore';
import {
  ALPHA_UPDATED_EVENT,
  readAlphaAccounts,
  summarizeAlphaLedger,
} from '../utils/alphaStore';
import {
  DUAL_INVEST_UPDATED_EVENT,
  readDualInvestState,
} from '../utils/dualInvestEngine';
import { computeGapAdjustedDcaWeights } from '../utils/rebalanceDcaHelper';
import { lazyWithChunkRetry } from '../utils/chunkRetry';
const CsvReconcileModal = lazyWithChunkRetry(() => import('./CsvReconcileModal'));
import NetWorthStackedChart from './NetWorthStackedChart';
import MonthlyCashflowCard from './MonthlyCashflowCard';
import WealthTakeProfitLadder from './WealthTakeProfitLadder';
import WealthLedgerCards from './WealthLedgerCards';
import { ConfirmDialog, SegmentedTabs } from './ui/Primitives';

const DEFAULT_TARGET_ALLOCATION = {
  BTC: 40,
  ETH: 25,
  ADA: 10,
  ONDO: 9,
  HBAR: 8,
  LINK: 8,
};

const COIN_COLORS = {
  BTC: '#f59e0b',
  ETH: '#38bdf8',
  ADA: '#818cf8',
  ONDO: '#10b981',
  HBAR: '#a78bfa',
  LINK: '#3b82f6',
};

const COIN_ATH_REFERENCE = {
  BTC: 126000,
  ETH: 4950,
  ADA: 3.1,
  ONDO: 2.14,
  HBAR: 0.57,
  LINK: 52.8,
};

const WEALTH_SUB_TABS = [
  { id: 'allocation', label: '資產總覽 & 再平衡' },
  { id: 'ledger', label: '止盈階梯 & 交易流水' },
];

const LEDGER_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'order-fill', label: '掛單成交' },
  { id: 'dca', label: '定投' },
  { id: 'sell', label: '賣出止盈' },
  { id: 'cashflow', label: '出入金' },
];

function getTodayTaipei() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

function maskText(privacyMode, text, placeholder = '•••••') {
  return privacyMode ? placeholder : text;
}

function safeNonNeg(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatQty(qty, symbol) {
  const val = Number(qty || 0);
  if (!Number.isFinite(val) || val === 0) return '0';
  const maxDigits = symbol === 'BTC' ? 6 : symbol === 'ETH' ? 5 : 4;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  });
}

function formatPrice(price, decimals = 2) {
  const val = Number(price || 0);
  if (!Number.isFinite(val)) return '-';
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatSecondaryCurrency(usdAmount, currencyPrefs) {
  const val = Number(usdAmount);
  if (!Number.isFinite(val)) return '';
  const rate = Number(currencyPrefs?.usdTwdRate) > 0 ? Number(currencyPrefs.usdTwdRate) : 32.5;
  if (currencyPrefs?.currency === 'TWD') {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} U`;
  }
  const twd = Math.round(Math.abs(val * rate));
  const sign = val < 0 ? '-' : '';
  return `${sign}NT$${twd.toLocaleString('en-US')}`;
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function roundByDecimals(value, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function buildLadderPreset(presetKey, symbol, basePrice, decimals) {
  const ref = Number(basePrice) > 0 ? Number(basePrice) : 1;
  const ath = Math.max(COIN_ATH_REFERENCE[symbol] || ref * 3, ref * 2.4);
  const stamp = Date.now();
  if (presetKey === 'breakeven') {
    return [
      {
        id: `tp-${symbol}-${stamp}-1`,
        label: '2x 出本減半（收回 100% 成本）',
        targetPrice: roundByDecimals(ref * 2, decimals),
        sellPct: 50,
      },
      {
        id: `tp-${symbol}-${stamp}-2`,
        label: '3x 鎖定利潤',
        targetPrice: roundByDecimals(ref * 3, decimals),
        sellPct: 25,
      },
    ];
  }
  if (presetKey === '1.5x') {
    return [
      {
        id: `tp-${symbol}-${stamp}-1`,
        label: '1.25x 初步減壓',
        targetPrice: roundByDecimals(ref * 1.25, decimals),
        sellPct: 25,
      },
      {
        id: `tp-${symbol}-${stamp}-2`,
        label: '1.5x 主波止盈',
        targetPrice: roundByDecimals(ref * 1.5, decimals),
        sellPct: 35,
      },
      {
        id: `tp-${symbol}-${stamp}-3`,
        label: '1.8x 延伸目標',
        targetPrice: roundByDecimals(ref * 1.8, decimals),
        sellPct: 20,
      },
    ];
  }
  if (presetKey === '2x') {
    return [
      {
        id: `tp-${symbol}-${stamp}-1`,
        label: '1.5x 預熱落袋',
        targetPrice: roundByDecimals(ref * 1.5, decimals),
        sellPct: 25,
      },
      {
        id: `tp-${symbol}-${stamp}-2`,
        label: '2.0x 翻倍減倉',
        targetPrice: roundByDecimals(ref * 2, decimals),
        sellPct: 40,
      },
      {
        id: `tp-${symbol}-${stamp}-3`,
        label: '2.5x 留尾衝刺',
        targetPrice: roundByDecimals(ref * 2.5, decimals),
        sellPct: 15,
      },
    ];
  }
  return [
    {
      id: `tp-${symbol}-${stamp}-1`,
      label: '70% 歷史前高減倉',
      targetPrice: roundByDecimals(ath * 0.7, decimals),
      sellPct: 25,
    },
    {
      id: `tp-${symbol}-${stamp}-2`,
      label: '95% 前高突破止盈',
      targetPrice: roundByDecimals(ath * 0.95, decimals),
      sellPct: 35,
    },
    {
      id: `tp-${symbol}-${stamp}-3`,
      label: '115% 價格發現尾倉',
      targetPrice: roundByDecimals(ath * 1.15, decimals),
      sellPct: 20,
    },
  ];
}

export default function WealthLedgerTab({
  prices,
  privacyMode,
  currencyPrefs,
  sellPrefill = null,
  onClearSellPrefill,
}) {
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [alphaAccounts, setAlphaAccounts] = useState(readAlphaAccounts);
  const [dualRecords, setDualRecords] = useState(() => readDualInvestState().records || []);

  // Chart overlay toggle
  const [showAlphaOverlay, setShowAlphaOverlay] = useState(true);

  // Take-Profit Ladder state (collapsed by default)
  const [tpOpen, setTpOpen] = useState(false);
  const [tpSymbol, setTpSymbol] = useState('BTC');
  const tpSymbolRef = useRef(tpSymbol);
  tpSymbolRef.current = tpSymbol;
  const [tpDraft, setTpDraft] = useState(() => {
    const p = readPortfolioState();
    const list = p.takeProfitPlans?.BTC;
    return Array.isArray(list) ? list : [];
  });
  const [tpSavedNotice, setTpSavedNotice] = useState('');

  // Target Allocation draft
  const [allocDraft, setAllocDraft] = useState(() => {
    const p = readPortfolioState();
    return { ...DEFAULT_TARGET_ALLOCATION, ...(p.targetAllocation || {}) };
  });
  const lastAllocJsonRef = useRef(
    JSON.stringify({ ...DEFAULT_TARGET_ALLOCATION, ...(portfolio.targetAllocation || {}) })
  );
  const [allocNotice, setAllocNotice] = useState('');
  const [dcaAdjustFeedback, setDcaAdjustFeedback] = useState(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);

  // Ledger filters
  const [activeSubTab, setActiveSubTab] = useState('allocation');
  const [typeFilter, setTypeFilter] = useState('all');
  const [symbolFilter, setSymbolFilter] = useState('ALL');
  const [exchangeFilter, setExchangeFilter] = useState('ALL');

  const sellFormRef = useRef(null);

  // Inline Sell Form state
  const [sellForm, setSellForm] = useState(() => ({
    symbol: 'BTC',
    exchange: getDefaultExchangeForSymbol('BTC'),
    qty: '',
    price: '',
    feeUsd: '0',
    dateKey: getTodayTaipei(),
    note: '',
  }));
  const [sellFeedback, setSellFeedback] = useState('');

  // Inline Cash Flow Form state
  const [cashForm, setCashForm] = useState(() => ({
    type: 'deposit',
    exchange: 'binance',
    amountUsd: '',
    dateKey: getTodayTaipei(),
    note: '',
  }));
  const [cashFeedback, setCashFeedback] = useState('');

  const lastTpJsonRef = useRef(JSON.stringify(readPortfolioState().takeProfitPlans || {}));

  useEffect(() => {
    const syncPortfolio = (evt) => {
      const next =
        evt?.detail && typeof evt.detail === 'object' ? evt.detail : readPortfolioState();
      setPortfolio(next);
      const nextAlloc = { ...DEFAULT_TARGET_ALLOCATION, ...(next.targetAllocation || {}) };
      const nextAllocJson = JSON.stringify(nextAlloc);
      if (nextAllocJson !== lastAllocJsonRef.current) {
        lastAllocJsonRef.current = nextAllocJson;
        setAllocDraft(nextAlloc);
      }
      const nextTpAllJson = JSON.stringify(next.takeProfitPlans || {});
      if (nextTpAllJson !== lastTpJsonRef.current) {
        lastTpJsonRef.current = nextTpAllJson;
        const nextTp = next.takeProfitPlans?.[tpSymbolRef.current];
        setTpDraft(Array.isArray(nextTp) ? nextTp : []);
      }
    };
    const syncAlpha = () => {
      setAlphaAccounts(readAlphaAccounts());
    };
    const syncDual = () => {
      setDualRecords(readDualInvestState().records || []);
    };
    const syncCloud = () => {
      const nextP = readPortfolioState();
      setPortfolio(nextP);
      const nextAlloc = { ...DEFAULT_TARGET_ALLOCATION, ...(nextP.targetAllocation || {}) };
      lastAllocJsonRef.current = JSON.stringify(nextAlloc);
      setAllocDraft(nextAlloc);
      lastTpJsonRef.current = JSON.stringify(nextP.takeProfitPlans || {});
      const nextTp = nextP.takeProfitPlans?.[tpSymbolRef.current];
      setTpDraft(Array.isArray(nextTp) ? nextTp : []);
      setAlphaAccounts(readAlphaAccounts());
      setDualRecords(readDualInvestState().records || []);
    };

    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
    window.addEventListener(ALPHA_UPDATED_EVENT, syncAlpha);
    window.addEventListener(DUAL_INVEST_UPDATED_EVENT, syncDual);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncCloud);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
      window.removeEventListener(ALPHA_UPDATED_EVENT, syncAlpha);
      window.removeEventListener(DUAL_INVEST_UPDATED_EVENT, syncDual);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncCloud);
    };
  }, []);

  const commitPortfolio = (updater) => {
    const latest = readPortfolioState();
    const next = typeof updater === 'function' ? updater(latest) : updater;
    const saved = savePortfolioState(next);
    setPortfolio(saved);
    if (!isApplyingRemote()) {
      notifyLocalDataChanged();
    }
    return saved;
  };

  const coinMetaMap = useMemo(() => {
    const map = {};
    for (const c of COINS_CONFIG) {
      map[c.symbol] = c;
    }
    return map;
  }, []);

  const livePrices = useMemo(() => {
    const map = {};
    for (const c of COINS_CONFIG) {
      const p = Number(prices?.[c.symbol]?.price);
      map[c.symbol] = Number.isFinite(p) && p > 0 ? p : c.fallbackPrice;
    }
    return map;
  }, [prices]);

  const alphaSummary = useMemo(() => summarizeAlphaLedger(alphaAccounts), [alphaAccounts]);

  // Section 1 metrics
  const wealthMetrics = useMemo(() => {
    const positions = portfolio.positions || {};
    let binanceSpot = 0;
    let okxSpot = 0;
    let totalCostBasis = 0;
    let unrealizedPnl = 0;
    const perCoin = {};

    for (const c of COINS_CONFIG) {
      const sym = c.symbol;
      const pos = positions[sym] || { held: 0, avgPrice: 0, target: null };
      const held = Math.max(0, Number(pos.held || 0));
      const avgPrice = Math.max(0, Number(pos.avgPrice || 0));
      const price = livePrices[sym] || c.fallbackPrice;
      const valueUsd = held * price;
      const costUsd = held * avgPrice;
      const pnlUsd = avgPrice > 0 ? valueUsd - costUsd : 0;
      const pnlPct = costUsd > 0 ? (pnlUsd / costUsd) * 100 : 0;

      if (c.exchange === 'OKX') {
        okxSpot += valueUsd;
      } else {
        binanceSpot += valueUsd;
      }
      totalCostBasis += costUsd;
      unrealizedPnl += pnlUsd;

      perCoin[sym] = {
        ...c,
        held,
        avgPrice,
        target: pos.target,
        price,
        valueUsd,
        costUsd,
        pnlUsd,
        pnlPct,
      };
    }

    const binanceCash = Math.max(0, Number(portfolio.binanceAvailableUsdt || 0));
    const okxCash = Math.max(0, Number(portfolio.okxAvailableUsdt || 0));
    const totalCash = binanceCash + okxCash;
    const totalSpot = binanceSpot + okxSpot;
    const dualAccountTotal = totalSpot + totalCash;
    const grandTotalWithAlpha = dualAccountTotal + Number(alphaSummary.totalNetProfit || 0);
    const realizedPnlTotal = Number(portfolio.realizedPnlTotal || 0);
    const unrealizedPct = totalCostBasis > 0 ? (unrealizedPnl / totalCostBasis) * 100 : 0;

    const totalDailyDca =
      Math.max(0, Number(portfolio.binanceDailyDca || 0)) +
      Math.max(0, Number(portfolio.okxDailyDca || 0));
    const alphaMonthNet = Number(alphaSummary.monthNetProfit || 0);
    const alphaRunwayDays = totalDailyDca > 0 ? alphaMonthNet / totalDailyDca : 0;

    return {
      binanceSpot,
      okxSpot,
      totalSpot,
      binanceCash,
      okxCash,
      totalCash,
      dualAccountTotal,
      grandTotalWithAlpha,
      unrealizedPnl,
      unrealizedPct,
      realizedPnlTotal,
      totalDailyDca,
      alphaMonthNet,
      alphaRunwayDays,
      perCoin,
    };
  }, [portfolio, livePrices, alphaSummary]);

  // Section 3: Take-Profit Ladder calculations
  const tpCoinInfo = wealthMetrics.perCoin[tpSymbol] || {
    symbol: tpSymbol,
    held: 0,
    avgPrice: 0,
    price: livePrices[tpSymbol] || 0,
    decimals: 2,
  };

  useEffect(() => {
    const raw = readPortfolioState().takeProfitPlans?.[tpSymbol];
    setTpDraft(Array.isArray(raw) ? raw : []);
  }, [tpSymbol]);

  const persistTpTranches = (nextList, showNotice = false, syncDraftFromSaved = false) => {
    const saved = commitPortfolio((prev) => {
      const nextPlans = { ...(prev.takeProfitPlans || {}) };
      const valid = nextList.filter(
        (item) => Number(item.targetPrice) > 0 && Number(item.sellPct) > 0
      );
      if (valid.length > 0) {
        nextPlans[tpSymbol] = valid;
      } else {
        delete nextPlans[tpSymbol];
      }
      return {
        ...prev,
        takeProfitPlans: nextPlans,
      };
    });
    if (syncDraftFromSaved) {
      const syncedList = saved.takeProfitPlans?.[tpSymbol];
      setTpDraft(Array.isArray(syncedList) ? syncedList : []);
    }
    if (showNotice) {
      setTpSavedNotice('止盈階梯已儲存');
      setTimeout(() => setTpSavedNotice(''), 2000);
    }
  };

  const handleApplyTpPreset = (presetKey) => {
    const base = tpCoinInfo.avgPrice > 0 ? tpCoinInfo.avgPrice : tpCoinInfo.price;
    const generated = buildLadderPreset(presetKey, tpSymbol, base, tpCoinInfo.decimals || 2);
    setTpDraft(generated);
    persistTpTranches(generated, true, true);
  };

  const handleAddTpTranche = () => {
    const refPrice = tpCoinInfo.avgPrice > 0 ? tpCoinInfo.avgPrice : tpCoinInfo.price;
    const nextPrice = roundByDecimals(refPrice * 1.5, tpCoinInfo.decimals || 2);
    const nextList = [
      ...tpDraft,
      {
        id: `tp-${tpSymbol}-${Date.now()}`,
        label: `階梯 #${tpDraft.length + 1}`,
        targetPrice: nextPrice,
        sellPct: 20,
      },
    ];
    setTpDraft(nextList);
    persistTpTranches(nextList, false, false);
  };

  const handleEditTpTranche = (id, patch) => {
    setTpDraft((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleBlurTpTranche = () => {
    persistTpTranches(tpDraft, false, false);
  };

  const handleCommitTpDraft = () => {
    persistTpTranches(tpDraft, true, true);
  };

  const handleRemoveTpTranche = (id) => {
    const nextList = tpDraft.filter((row) => row.id !== id);
    setTpDraft(nextList);
    persistTpTranches(nextList, false, false);
  };

  const tpSummary = useMemo(() => {
    const held = tpCoinInfo.held || 0;
    const avgPrice = tpCoinInfo.avgPrice || 0;
    const livePrice = tpCoinInfo.price || 0;
    let totalSellPct = 0;
    let totalCashOutUsd = 0;
    let totalSoldQty = 0;
    let highestTarget = 0;

    const rows = tpDraft.map((tr) => {
      const targetPrice = safeNonNeg(tr.targetPrice);
      const sellPct = safeNonNeg(tr.sellPct);
      const baseHeld =
        Number.isFinite(Number(tr.planBaseHeld)) && Number(tr.planBaseHeld) > 0
          ? Number(tr.planBaseHeld)
          : held;
      const sellQty = baseHeld * (sellPct / 100);
      const cashOutUsd = sellQty * targetPrice;
      const profitUsd = avgPrice > 0 ? sellQty * (targetPrice - avgPrice) : 0;
      const isExecuted = tr.status === 'executed';
      totalSellPct += sellPct;
      totalCashOutUsd += cashOutUsd;
      totalSoldQty += sellQty;
      if (targetPrice > highestTarget) highestTarget = targetPrice;
      return {
        ...tr,
        status: isExecuted ? 'executed' : 'pending',
        rawTargetPrice: tr.targetPrice,
        rawSellPct: tr.sellPct,
        targetPrice,
        sellPct,
        sellQty,
        cashOutUsd,
        profitUsd,
        gainVsLivePct: livePrice > 0 ? ((targetPrice - livePrice) / livePrice) * 100 : 0,
      };
    });

    const totalCostBasis = held * avgPrice;
    const clampedSellRatio = Math.min(1, totalSellPct / 100);
    const freeRollPrice =
      avgPrice > 0 && clampedSellRatio > 0 ? avgPrice / clampedSellRatio : 0;
    const moonbagPct = Math.max(0, 100 - totalSellPct);
    const moonbagQty = held * (moonbagPct / 100);
    const moonbagLiveUsd = moonbagQty * livePrice;
    const moonbagAtTopUsd = moonbagQty * (highestTarget > 0 ? highestTarget : livePrice);
    const costRecoveryPct = totalCostBasis > 0 ? (totalCashOutUsd / totalCostBasis) * 100 : 0;

    return {
      rows,
      totalSellPct,
      isOver100: totalSellPct > 100.0001,
      totalCashOutUsd,
      totalSoldQty,
      totalCostBasis,
      freeRollPrice,
      moonbagPct,
      moonbagQty,
      moonbagLiveUsd,
      moonbagAtTopUsd,
      costRecoveryPct,
    };
  }, [tpDraft, tpCoinInfo]);

  // Section 4: Target Allocation Rebalance
  const allocTotalDraftPct = useMemo(
    () =>
      COINS_CONFIG.reduce((sum, c) => sum + safeNonNeg(allocDraft[c.symbol]), 0),
    [allocDraft]
  );

  const rebalanceRows = useMemo(() => {
    const totalSpot = wealthMetrics.totalSpot;
    return COINS_CONFIG.map((c) => {
      const sym = c.symbol;
      const info = wealthMetrics.perCoin[sym];
      const actualUsd = info.valueUsd;
      const actualPct = totalSpot > 0 ? (actualUsd / totalSpot) * 100 : 0;
      const targetPct = safeNonNeg(allocDraft[sym] ?? DEFAULT_TARGET_ALLOCATION[sym] ?? 0);
      const targetUsd = totalSpot * (targetPct / 100);
      const deltaUsd = targetUsd - actualUsd;
      const deltaQty = info.price > 0 ? Math.abs(deltaUsd) / info.price : 0;
      return {
        symbol: sym,
        name: c.name,
        price: info.price,
        actualUsd,
        actualPct,
        targetPct,
        targetUsd,
        deltaUsd,
        deltaQty,
      };
    });
  }, [wealthMetrics, allocDraft]);

  const handleSaveTargetAllocation = (nextMap) => {
    const cleaned = {};
    for (const c of COINS_CONFIG) {
      const num = Number(nextMap[c.symbol]);
      cleaned[c.symbol] = Number.isFinite(num) && num >= 0 ? Number(num.toFixed(2)) : DEFAULT_TARGET_ALLOCATION[c.symbol];
    }
    const saved = commitPortfolio((prev) => ({
      ...prev,
      targetAllocation: cleaned,
    }));
    setAllocDraft({ ...DEFAULT_TARGET_ALLOCATION, ...(saved.targetAllocation || cleaned) });
    setAllocNotice('目標配置比例已儲存');
    setTimeout(() => setAllocNotice(''), 2200);
  };

  const handleNormalizeAllocation = () => {
    const sum = allocTotalDraftPct;
    if (sum <= 0) {
      handleSaveTargetAllocation(DEFAULT_TARGET_ALLOCATION);
      return;
    }
    const normalized = {};
    let running = 0;
    COINS_CONFIG.forEach((c, idx) => {
      if (idx === COINS_CONFIG.length - 1) {
        normalized[c.symbol] = Math.max(0, Number((100 - running).toFixed(1)));
      } else {
        const val = Number(((Math.max(0, Number(allocDraft[c.symbol] || 0)) / sum) * 100).toFixed(1));
        normalized[c.symbol] = val;
        running += val;
      }
    });
    handleSaveTargetAllocation(normalized);
  };

  const handleGapAdjustDcaWeights = () => {
    const latest = readPortfolioState();
    const prevDcaWeights = {
      binance: { ...(latest.dcaWeights?.binance || { BTC: 50, ETH: 35, ADA: 15 }) },
      okx: { ...(latest.dcaWeights?.okx || { ONDO: 34, HBAR: 33, LINK: 33 }) },
    };
    const currentWeights = {
      BTC: Number(prevDcaWeights.binance.BTC ?? 0),
      ETH: Number(prevDcaWeights.binance.ETH ?? 0),
      ADA: Number(prevDcaWeights.binance.ADA ?? 0),
      ONDO: Number(prevDcaWeights.okx.ONDO ?? 0),
      HBAR: Number(prevDcaWeights.okx.HBAR ?? 0),
      LINK: Number(prevDcaWeights.okx.LINK ?? 0),
    };
    const gapRows = rebalanceRows.map((r) => {
      const pos = latest.positions?.[r.symbol] || {};
      return {
        symbol: r.symbol,
        currentUsd: r.actualUsd,
        actualUsd: r.actualUsd,
        currentPct: r.actualPct,
        actualPct: r.actualPct,
        targetUsd: r.targetUsd,
        targetPct: r.targetPct,
        deltaUsd: r.deltaUsd,
        heldQty: Number(pos.held || 0),
        targetQty: Number(pos.target || 0) > 0 ? Number(pos.target) : null,
      };
    });

    const res = computeGapAdjustedDcaWeights({
      rows: gapRows,
      currentWeights,
      totalWeight: 100,
      respectTargetQtyCap: true,
    });

    const usePerExchange = res && res.exchangeWeights && res.exchangeWeights.binance && res.exchangeWeights.okx;
    const isUnchanged = usePerExchange ? res.exchangeUnchanged : (!res || res.unchanged);
    const feedbackChanges = usePerExchange && Array.isArray(res.exchangeChanges)
      ? res.exchangeChanges
      : Array.isArray(res?.changes)
      ? res.changes
      : [];

    if (!res || isUnchanged) {
      setDcaAdjustFeedback({
        unchanged: true,
        prevDcaWeights: null,
        changes: feedbackChanges,
        totalGapUsd: Number(res?.totalGapUsd || 0),
        message: '目前各交易所低配幣種權重已對齊缺口（或皆已達標），維持原配比（僅補倉不觸發賣出）。',
      });
      return;
    }

    const nextDcaWeights = usePerExchange
      ? {
          binance: {
            BTC: Number(res.exchangeWeights.binance.BTC ?? 0),
            ETH: Number(res.exchangeWeights.binance.ETH ?? 0),
            ADA: Number(res.exchangeWeights.binance.ADA ?? 0),
          },
          okx: {
            ONDO: Number(res.exchangeWeights.okx.ONDO ?? 0),
            HBAR: Number(res.exchangeWeights.okx.HBAR ?? 0),
            LINK: Number(res.exchangeWeights.okx.LINK ?? 0),
          },
        }
      : {
          binance: {
            BTC: Number(res.nextWeights?.BTC ?? 0),
            ETH: Number(res.nextWeights?.ETH ?? 0),
            ADA: Number(res.nextWeights?.ADA ?? 0),
          },
          okx: {
            ONDO: Number(res.nextWeights?.ONDO ?? 0),
            HBAR: Number(res.nextWeights?.HBAR ?? 0),
            LINK: Number(res.nextWeights?.LINK ?? 0),
          },
        };

    commitPortfolio((prev) => ({
      ...prev,
      dcaWeights: nextDcaWeights,
    }));

    setDcaAdjustFeedback({
      unchanged: false,
      prevDcaWeights,
      changes: feedbackChanges,
      totalGapUsd: Number(res.totalGapUsd || 0),
      message: '已依「幣安／OKX 各自低配缺口」微調雙線定投權重（各自合計 100%，僅買不賣）。',
    });
  };

  const handleUndoDcaWeights = () => {
    if (!dcaAdjustFeedback?.prevDcaWeights) return;
    const restored = dcaAdjustFeedback.prevDcaWeights;
    commitPortfolio((prev) => ({
      ...prev,
      dcaWeights: restored,
    }));
    setDcaAdjustFeedback(null);
    setAllocNotice('已撤銷此次定投權重微調，恢復調整前配比。');
    setTimeout(() => setAllocNotice(''), 2500);
  };

  useEffect(() => {
    if (!sellPrefill) return;
    if (sellPrefill.subTab === 'allocation') {
      setActiveSubTab('allocation');
      onClearSellPrefill?.();
      return;
    }
    if (!sellPrefill.symbol) return;
    const sym = String(sellPrefill.symbol).toUpperCase();
    const pos = wealthMetrics.perCoin?.[sym];
    const held = Number(pos?.held || 0);
    const pct = Number(sellPrefill.sellPct || 0);
    const estQty = held > 0 && pct > 0 ? Number((held * (pct / 100)).toFixed(8)) : '';
    const refPrice = Number(sellPrefill.livePrice || pos?.price || sellPrefill.tranche?.targetPrice || '');
    setSellForm({
      symbol: sym,
      exchange: getDefaultExchangeForSymbol(sym),
      qty: estQty !== '' ? String(estQty) : '',
      price: refPrice > 0 ? String(refPrice) : '',
      feeUsd: '0',
      dateKey: getTodayTaipei(),
      note: sellPrefill.tranche?.label ? `止盈觸發：${sellPrefill.tranche.label}` : `分批止盈：${sym}`,
    });
    setSellFeedback(`已預填 ${sym} 止盈賣出單，確認顆數與價格後送出即可入帳。`);
    setActiveSubTab('ledger');
    sellFormRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    onClearSellPrefill?.();
  }, [sellPrefill]);

  // Section 5: Sell Form preview & submission
  const sellTargetPos = wealthMetrics.perCoin[sellForm.symbol] || {
    held: 0,
    avgPrice: 0,
    price: livePrices[sellForm.symbol] || 0,
  };
  const sellQtyRaw = Number(sellForm.qty || 0);
  const sellPriceRaw = Number(sellForm.price || 0);
  const sellFeeRaw = sellForm.feeUsd === '' ? 0 : Number(sellForm.feeUsd);
  const sellQtyNum = Number.isFinite(sellQtyRaw) && sellQtyRaw > 0 ? sellQtyRaw : 0;
  const sellPriceNum = Number.isFinite(sellPriceRaw) && sellPriceRaw > 0 ? sellPriceRaw : 0;
  const sellFeeNum = Number.isFinite(sellFeeRaw) && sellFeeRaw >= 0 ? sellFeeRaw : 0;
  const sellFeeInvalid = sellForm.feeUsd !== '' && (!Number.isFinite(sellFeeRaw) || sellFeeRaw < 0);
  const sellActualQty = Math.min(sellQtyNum, sellTargetPos.held || 0);
  const sellGrossUsd = sellActualQty * sellPriceNum;
  const sellNetCreditUsd = Math.max(0, sellGrossUsd - sellFeeNum);
  const sellPreviewPnl =
    sellActualQty > 0 && sellPriceNum > 0
      ? (sellPriceNum - (sellTargetPos.avgPrice || 0)) * sellActualQty - sellFeeNum
      : 0;

  const handleSubmitRealSell = (e) => {
    e.preventDefault();
    if (sellTargetPos.held <= 0) {
      setSellFeedback(`${sellForm.symbol} 目前持倉為 0，無法賣出。`);
      return;
    }
    if (!Number.isFinite(sellQtyNum) || sellQtyNum <= 0) {
      setSellFeedback('請輸入大於 0 的賣出顆數。');
      return;
    }
    if (!Number.isFinite(sellPriceNum) || sellPriceNum <= 0) {
      setSellFeedback('請輸入大於 0 的成交賣價。');
      return;
    }
    if (sellFeeInvalid) {
      setSellFeedback('手續費須為大於或等於 0 的有效數字。');
      return;
    }
    commitPortfolio((prev) =>
      recordRealSell(prev, {
        symbol: sellForm.symbol,
        exchange: sellForm.exchange,
        qty: sellQtyNum,
        price: sellPriceNum,
        feeUsd: sellFeeNum,
        note: sellForm.note.trim(),
        dateKey: sellForm.dateKey || getTodayTaipei(),
      })
    );
    setSellForm((prev) => ({ ...prev, qty: '', note: '' }));
    setSellFeedback(
      `已入帳賣出 ${privacyMode ? '•••••' : formatQty(sellActualQty, sellForm.symbol)} ${sellForm.symbol}，可用 USDT 已自動入帳。`
    );
    setTimeout(() => setSellFeedback(''), 3500);
  };

  const cashAmountNum = safeNonNeg(cashForm.amountUsd);
  const currentExchangeCash =
    cashForm.exchange === 'okx' ? wealthMetrics.okxCash : wealthMetrics.binanceCash;
  const nextExchangeCashPreview =
    cashForm.type === 'deposit'
      ? currentExchangeCash + cashAmountNum
      : Math.max(0, currentExchangeCash - cashAmountNum);

  const handleSubmitCashFlow = (e) => {
    e.preventDefault();
    if (!Number.isFinite(cashAmountNum) || cashAmountNum <= 0) {
      setCashFeedback('請輸入大於 0 的出入金金額 (USD)。');
      return;
    }
    if (cashForm.type === 'withdraw' && cashAmountNum > currentExchangeCash + 0.01) {
      setCashFeedback(
        `${cashForm.exchange === 'okx' ? 'OKX' : 'Binance'} 可用餘額不足（目前僅 $${currentExchangeCash.toFixed(2)} U）。`
      );
      return;
    }
    commitPortfolio((prev) =>
      recordCashFlow(prev, {
        type: cashForm.type,
        exchange: cashForm.exchange,
        amountUsd: cashAmountNum,
        note: cashForm.note.trim(),
        dateKey: cashForm.dateKey || getTodayTaipei(),
      })
    );
    setCashForm((prev) => ({ ...prev, amountUsd: '', note: '' }));
    setCashFeedback(
      `已完成 ${cashForm.exchange === 'okx' ? 'OKX' : 'Binance'} ${
        cashForm.type === 'deposit' ? '入金' : '出金'
      }紀錄！`
    );
    setTimeout(() => setCashFeedback(''), 3500);
  };

  // Filtered tradeHistory
  const filteredTradeHistory = useMemo(() => {
    const list = Array.isArray(portfolio.tradeHistory) ? portfolio.tradeHistory : [];
    return list.filter((row) => {
      if (typeFilter === 'cashflow') {
        if (row.type !== 'deposit' && row.type !== 'withdraw') return false;
      } else if (typeFilter !== 'all' && row.type !== typeFilter) {
        return false;
      }
      if (exchangeFilter !== 'ALL' && String(row.exchange || '').toLowerCase() !== exchangeFilter) {
        return false;
      }
      if (symbolFilter !== 'ALL') {
        const items = Array.isArray(row.items) ? row.items : [];
        const hasSym = items.some((it) => String(it.symbol || '').toUpperCase() === symbolFilter);
        if (!hasSym) return false;
      }
      return true;
    });
  }, [portfolio.tradeHistory, typeFilter, symbolFilter, exchangeFilter]);

  const handleDeleteLogRow = (row) => {
    setConfirmDialog({
      title: '安全刪除流水紀錄',
      message: '確定刪除此筆流水紀錄嗎？\n\n⚠️ 注意：安全刪除僅會移除此條帳本紀錄，不會回溯或更動目前現貨持倉顆數、持倉均價、累計已實現損益或可用 USDT 餘額。',
      confirmLabel: '確定刪除',
      tone: 'danger',
      onConfirm: () => {
        commitPortfolio((prev) => ({
          ...prev,
          tradeHistory: (Array.isArray(prev.tradeHistory) ? prev.tradeHistory : []).filter(
            (t) => t.id !== row.id
          ),
        }));
      },
    });
  };

  const handleExportCsv = () => {
    const header = [
      '日期',
      '時間戳',
      '類型',
      '交易所',
      '幣別明細',
      '總金額 (USD)',
      '已實現損益 (USD)',
      '備註',
    ];
    const rows = filteredTradeHistory.map((row) => {
      const typeLabel =
        row.type === 'order-fill'
          ? '掛單成交'
          : row.type === 'dca'
          ? '雙線定投'
          : row.type === 'sell'
          ? '賣出止盈'
          : row.type === 'deposit'
          ? '入金'
          : row.type === 'withdraw'
          ? '出金'
          : row.type || '';
      const itemText = Array.isArray(row.items)
        ? row.items
            .map((it) => `${it.symbol} x${it.qty} @$${it.price}`)
            .join(' | ')
        : '';
      const usdVal =
        row.type === 'sell'
          ? row.totalProceedsUsd
          : row.type === 'deposit' || row.type === 'withdraw'
          ? row.amountUsd
          : row.totalCostUsd;
      const pnlVal = row.type === 'sell' ? row.realizedPnlUsd ?? 0 : '';
      return [
        row.dateKey || String(row.timestamp || '').slice(0, 10),
        row.timestamp || '',
        typeLabel,
        row.exchange || '',
        itemText,
        usdVal ?? '',
        pnlVal,
        row.note || '',
      ]
        .map(csvCell)
        .join(',');
    });
    const csvContent = `\uFEFF${[header.map(csvCell).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cws-wealth-ledger-${getTodayTaipei()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Dribbble Sub-View Segmented Header */}
      <div className="cws-bento p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          items={WEALTH_SUB_TABS}
          value={activeSubTab}
          onChange={setActiveSubTab}
          ariaLabel="資產止盈切換"
        />
        <button
          type="button"
          onClick={() => setCsvModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90"
          style={{ color: 'var(--accent)' }}
        >
          <Upload className="w-3.5 h-3.5" /> CSV 對帳匯入
        </button>
      </div>

      {/* Sub-view 1A: Cross-Ledger Summary & Net Worth Chart */}
      <div className={activeSubTab === 'allocation' ? 'space-y-5' : 'hidden'}>
      {/* SECTION 1: 跨帳本總財富總覽 (Spot + Cash + Alpha) */}
      <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                跨帳本總財富總覽（Spot + Cash + Alpha）
              </h2>
            </div>
            <span className="cws-section-underline" aria-hidden="true" />
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              即時彙總 Binance 現貨、OKX RWA 現貨、雙帳戶可用現金與 Alpha 空投累計淨收益
            </p>
          </div>
          <div className="cws-elevated rounded-xl px-3.5 py-2 text-right">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              跨帳本總淨值（Spot + Cash + Alpha）
            </div>
            <div className="text-lg sm:text-xl font-extrabold font-num" style={{ color: 'var(--accent)' }}>
              {maskText(privacyMode, formatMoney(wealthMetrics.grandTotalWithAlpha, currencyPrefs))}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              Spot+Cash: {maskText(privacyMode, formatMoney(wealthMetrics.dualAccountTotal, currencyPrefs))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Card 1: Binance Spot */}
          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Binance 主流現貨</span>
              <span className="font-num text-[11px]" style={{ color: 'var(--accent)' }}>BTC / ETH / ADA</span>
            </div>
            <div className="text-lg font-bold font-num" style={{ color: 'var(--text-primary)' }}>
              {maskText(privacyMode, formatMoney(wealthMetrics.binanceSpot, currencyPrefs))}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              佔雙帳本{' '}
              {wealthMetrics.dualAccountTotal > 0
                ? `${((wealthMetrics.binanceSpot / wealthMetrics.dualAccountTotal) * 100).toFixed(1)}%`
                : '0.0%'}
            </div>
          </div>

          {/* Card 2: OKX RWA Spot */}
          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>OKX RWA 現貨</span>
              <span className="font-num text-[11px]" style={{ color: 'var(--positive)' }}>ONDO / HBAR / LINK</span>
            </div>
            <div className="text-lg font-bold font-num" style={{ color: 'var(--text-primary)' }}>
              {maskText(privacyMode, formatMoney(wealthMetrics.okxSpot, currencyPrefs))}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              佔雙帳本{' '}
              {wealthMetrics.dualAccountTotal > 0
                ? `${((wealthMetrics.okxSpot / wealthMetrics.dualAccountTotal) * 100).toFixed(1)}%`
                : '0.0%'}
            </div>
          </div>

          {/* Card 3: Cash Reserve */}
          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>雙帳戶現金儲備</span>
              <span className="font-num text-[11px]" style={{ color: 'var(--warning)' }}>USDT</span>
            </div>
            <div className="text-lg font-bold font-num" style={{ color: 'var(--warning)' }}>
              {maskText(privacyMode, formatMoney(wealthMetrics.totalCash, currencyPrefs))}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              BN {maskText(privacyMode, formatMoney(wealthMetrics.binanceCash, currencyPrefs, { decimals: 0 }))} / OKX{' '}
              {maskText(privacyMode, formatMoney(wealthMetrics.okxCash, currencyPrefs, { decimals: 0 }))}
            </div>
          </div>

          {/* Card 4: Unrealized & Realized PnL */}
          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>未實現 / 已實現損益</span>
              {wealthMetrics.unrealizedPnl >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" style={{ color: 'var(--negative)' }} />
              )}
            </div>
            <div
              className="text-lg font-bold font-num"
              style={{ color: wealthMetrics.unrealizedPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}
            >
              {maskText(
                privacyMode,
                `${formatMoney(wealthMetrics.unrealizedPnl, currencyPrefs, { signed: true })} (${
                  wealthMetrics.unrealizedPct >= 0 ? '+' : ''
                }${wealthMetrics.unrealizedPct.toFixed(1)}%)`
              )}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              已實現:{' '}
              <span
                style={{
                  color: wealthMetrics.realizedPnlTotal >= 0 ? 'var(--positive)' : 'var(--negative)',
                }}
              >
                {maskText(
                  privacyMode,
                  formatMoney(wealthMetrics.realizedPnlTotal, currencyPrefs, { signed: true })
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Alpha Summary + DCA Subsidy Runway Banner */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="cws-card rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Alpha 累計淨利潤（{alphaSummary.accountCount} 個帳號 / {alphaSummary.totalClaims} 次領取）
                </div>
                <div className="text-[11px] font-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  總空投 {maskText(privacyMode, formatMoney(alphaSummary.totalAirdropIncome, currencyPrefs))} − 總磨損{' '}
                  {maskText(privacyMode, formatMoney(alphaSummary.totalWearCost, currencyPrefs))}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div
                className="text-base font-bold font-num"
                style={{
                  color: alphaSummary.totalNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)',
                }}
              >
                {maskText(
                  privacyMode,
                  formatMoney(alphaSummary.totalNetProfit, currencyPrefs, { signed: true })
                )}
              </div>
              <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
                本月淨利 {maskText(privacyMode, formatMoney(alphaSummary.monthNetProfit, currencyPrefs, { signed: true }))}
              </div>
            </div>
          </div>

          <div className="cws-card rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--positive)' }}
              >
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Alpha 本月定投補貼續航力（DCA Subsidy Runway）
                </div>
                <div className="text-[11px] font-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  本月 Alpha 淨利 {maskText(privacyMode, formatMoney(alphaSummary.monthNetProfit, currencyPrefs))} ÷ 雙線日定投{' '}
                  {maskText(privacyMode, formatMoney(wealthMetrics.totalDailyDca, currencyPrefs))}/日
                </div>
              </div>
            </div>
            <div className="text-right">
              <div
                className="text-base font-bold font-num"
                style={{
                  color:
                    wealthMetrics.totalDailyDca <= 0
                      ? 'var(--text-muted)'
                      : wealthMetrics.alphaRunwayDays > 0
                      ? 'var(--positive)'
                      : 'var(--warning)',
                }}
              >
                {maskText(
                  privacyMode,
                  wealthMetrics.totalDailyDca <= 0
                    ? '未設定日定投'
                    : wealthMetrics.alphaRunwayDays <= 0
                    ? '0.0 天'
                    : `${wealthMetrics.alphaRunwayDays.toFixed(1)} 天`
                )}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {privacyMode
                  ? '可零本補貼雙線定投天數'
                  : wealthMetrics.alphaRunwayDays >= 30
                  ? '本月全額覆蓋雙線定投 ✓'
                  : wealthMetrics.alphaRunwayDays > 0
                  ? '可零本補貼雙線定投天數'
                  : '尚待空投進帳補貼'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 1B: 月度被動現金流總表 */}
      <MonthlyCashflowCard
        dualRecords={dualRecords}
        alphaAccounts={alphaAccounts}
        tradeHistory={portfolio.tradeHistory}
        prices={prices}
        dailyDcaTotalUsd={wealthMetrics.totalDailyDca}
        currencyPrefs={currencyPrefs}
        privacyMode={privacyMode}
      />

      {/* SECTION 2: 90 日三層堆疊資產曲線（純手寫 SVG） */}
      <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                90 日三層堆疊資產曲線
              </h3>
              <span className="cws-section-underline" aria-hidden="true" />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Binance 現貨 × OKX RWA 現貨 × USDT 現金儲備，可疊加 Alpha 累計淨利走勢
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAlphaOverlay((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
            style={{
              backgroundColor: showAlphaOverlay ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: showAlphaOverlay ? 'var(--accent)' : 'var(--border-subtle)',
              color: showAlphaOverlay ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            {showAlphaOverlay ? '✓ 已疊加 Alpha 累計淨利' : '+ 疊加 Alpha 累計淨利'}
          </button>
        </div>

        <NetWorthStackedChart
          history={portfolio.netWorthHistory}
          tradeHistory={portfolio.tradeHistory}
          alphaSeries={alphaSummary.dailyNetSeries}
          showAlphaOverlay={showAlphaOverlay}
          currencyPrefs={currencyPrefs}
          privacyMode={privacyMode}
        />
      </section>
      </div>

      {/* Sub-view 2A: Take-Profit Ladder */}
      <div className={activeSubTab === 'ledger' ? 'space-y-5' : 'hidden'}>
        <WealthTakeProfitLadder
          tpOpen={tpOpen}
          setTpOpen={setTpOpen}
          tpSymbol={tpSymbol}
          setTpSymbol={setTpSymbol}
          tpCoinInfo={tpCoinInfo}
          tpSummary={tpSummary}
          tpDraft={tpDraft}
          setTpDraft={setTpDraft}
          tpSavedNotice={tpSavedNotice}
          wealthMetrics={wealthMetrics}
          privacyMode={privacyMode}
          currencyPrefs={currencyPrefs}
          handleApplyTpPreset={handleApplyTpPreset}
          handleAddTpTranche={handleAddTpTranche}
          handleEditTpTranche={handleEditTpTranche}
          handleBlurTpTranche={handleBlurTpTranche}
          handleRemoveTpTranche={handleRemoveTpTranche}
          handleCommitTpDraft={handleCommitTpDraft}
          persistTpTranches={persistTpTranches}
          setSellForm={setSellForm}
          setSellFeedback={setSellFeedback}
          sellFormRef={sellFormRef}
        />
      </div>

      {/* Sub-view 1B: 6-Coin Target Rebalance */}
      <div className={activeSubTab === 'allocation' ? 'space-y-5' : 'hidden'}>
      {/* SECTION 4: 6 幣目標配置再平衡 */}
      <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PieChart className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                6 幣目標配置再平衡
              </h3>
              <span className="cws-section-underline" aria-hidden="true" />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                對比 6 幣實際市值佔比與可編輯目標配置比例，精算各幣種應補倉或減倉金額
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <span>現貨總市值：{maskText(privacyMode, formatMoney(wealthMetrics.totalSpot, currencyPrefs))}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="font-num font-semibold"
                style={{
                  color:
                    Math.abs(allocTotalDraftPct - 100) <= 0.2 ? 'var(--positive)' : 'var(--warning)',
                }}
              >
                目標合計：{allocTotalDraftPct.toFixed(1)}%
              </span>
              {Math.abs(allocTotalDraftPct - 100) > 0.2 && (
                <button
                  type="button"
                  onClick={handleNormalizeAllocation}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-elevated"
                  style={{ color: 'var(--warning)' }}
                >
                  一鍵標準化 100%
                </button>
              )}
              <button
                type="button"
                onClick={handleGapAdjustDcaWeights}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-badge-info hover:opacity-90 transition"
                title="僅依低配缺口微調 6 幣定投權重，不觸發任何賣出"
              >
                依缺口微調定投權重
              </button>
              <button
                type="button"
                onClick={() => handleSaveTargetAllocation(DEFAULT_TARGET_ALLOCATION)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-elevated"
                style={{ color: 'var(--text-secondary)' }}
              >
                重設預設
              </button>
              <button
                type="button"
                onClick={() => handleSaveTargetAllocation(allocDraft)}
                className="px-3 py-1 rounded-lg text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                儲存目標配置
              </button>
            </div>
          </div>

          <div
            className="cws-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="font-semibold">目前雙線定投權重：</span>
            <span className="font-num">
              Binance（BTC {portfolio.dcaWeights?.binance?.BTC ?? 0}% · ETH {portfolio.dcaWeights?.binance?.ETH ?? 0}% · ADA {portfolio.dcaWeights?.binance?.ADA ?? 0}%）
              {' ｜ '}
              OKX（ONDO {portfolio.dcaWeights?.okx?.ONDO ?? 0}% · HBAR {portfolio.dcaWeights?.okx?.HBAR ?? 0}% · LINK {portfolio.dcaWeights?.okx?.LINK ?? 0}%）
            </span>
          </div>

          {allocNotice && (
            <div className="text-xs font-semibold" style={{ color: 'var(--positive)' }}>
              ✓ {allocNotice}
            </div>
          )}

          {dcaAdjustFeedback && (
            <div
              className={`rounded-xl p-3 space-y-2 text-xs ${
                dcaAdjustFeedback.unchanged ? 'cws-badge-info' : 'cws-badge-pos'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">
                  {dcaAdjustFeedback.message}
                  {!dcaAdjustFeedback.unchanged && (
                    <span className="ml-2 font-num">
                      （總低配缺口：{maskText(privacyMode, formatMoney(dcaAdjustFeedback.totalGapUsd, currencyPrefs))}）
                    </span>
                  )}
                </div>
                {!dcaAdjustFeedback.unchanged && dcaAdjustFeedback.prevDcaWeights && (
                  <button
                    type="button"
                    onClick={handleUndoDcaWeights}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold cws-elevated hover:opacity-90"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    撤銷此次微調
                  </button>
                )}
              </div>
              {Array.isArray(dcaAdjustFeedback.changes) && dcaAdjustFeedback.changes.length > 0 && (
                <div className="flex flex-wrap gap-1.5 font-num text-[11px]">
                  {dcaAdjustFeedback.changes.map((c) => (
                    <span key={c.symbol} className="px-2 py-0.5 rounded-lg cws-elevated">
                      {c.symbol} {c.oldWeight}% → {c.newWeight}% ({c.delta >= 0 ? `+${c.delta}` : c.delta}% · 缺口{' '}
                      {maskText(privacyMode, formatMoney(Math.max(0, Number(c.gapUsd || 0)), currencyPrefs))})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            {rebalanceRows.map((r) => {
              const barMax = Math.max(r.actualPct, r.targetPct, 1);
              const isBuy = r.deltaUsd > 1;
              const isTrim = r.deltaUsd < -1;
              return (
                <div key={r.symbol} className="cws-card rounded-xl p-3 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-3 flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: COIN_COLORS[r.symbol] || 'var(--accent)' }}
                      />
                      <div>
                        <div className="text-xs font-bold flex flex-wrap items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                          <span>{r.symbol}</span>
                          {Number(portfolio.positions?.[r.symbol]?.target || 0) > 0 &&
                            Number(portfolio.positions?.[r.symbol]?.held || 0) >=
                              Number(portfolio.positions?.[r.symbol]?.target) * 0.999 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full cws-badge-pos font-semibold">
                                顆數已滿
                              </span>
                            )}
                          <span className="font-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {r.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
                          現值 {maskText(privacyMode, formatMoney(r.actualUsd, currencyPrefs))}
                        </div>
                      </div>
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <div className="flex justify-between text-[11px] font-num">
                        <span style={{ color: 'var(--text-secondary)' }}>實際 {r.actualPct.toFixed(1)}%</span>
                        <span style={{ color: 'var(--accent)' }}>目標 {r.targetPct.toFixed(1)}%</span>
                      </div>
                      <div className="relative h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, (r.actualPct / Math.max(50, barMax * 1.1)) * 100)}%`,
                            backgroundColor: COIN_COLORS[r.symbol] || 'var(--accent)',
                          }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5"
                          style={{
                            left: `${Math.min(99, (r.targetPct / Math.max(50, barMax * 1.1)) * 100)}%`,
                            backgroundColor: 'var(--text-primary)',
                          }}
                          title={`目標 ${r.targetPct}%`}
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2 flex items-center gap-1.5">
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>目標%</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={allocDraft[r.symbol] ?? 0}
                        onChange={(e) =>
                          setAllocDraft((prev) => ({
                            ...prev,
                            [r.symbol]: e.target.value,
                          }))
                        }
                        onBlur={() => handleSaveTargetAllocation(allocDraft)}
                        className="cws-input font-num w-16 rounded-lg px-2 py-1 text-xs text-right"
                      />
                    </div>

                    <div className="sm:col-span-3 text-left sm:text-right font-num">
                      {isBuy ? (
                        <div>
                          <div className="text-xs font-bold" style={{ color: 'var(--positive)' }}>
                            應加倉 +{maskText(privacyMode, formatMoney(r.deltaUsd, currencyPrefs))}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            ≈ +{maskText(privacyMode, `${formatQty(r.deltaQty, r.symbol)} ${r.symbol}`)}
                          </div>
                        </div>
                      ) : isTrim ? (
                        <div>
                          <div className="text-xs font-bold" style={{ color: 'var(--negative)' }}>
                            應減倉 -{maskText(privacyMode, formatMoney(Math.abs(r.deltaUsd), currencyPrefs))}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            ≈ -{maskText(privacyMode, `${formatQty(r.deltaQty, r.symbol)} ${r.symbol}`)}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                          已接近目標 ✓
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      </div>

      {/* Sub-view 2B: Transaction Ledger */}
      <div className={activeSubTab === 'ledger' ? 'space-y-5' : 'hidden'}>
      {/* SECTION 5: 實盤交易流水帳本 × 賣出止盈／出入金入帳 */}
      <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                實盤交易流水帳本 × 賣出止盈／出入金入帳
              </h3>
              <span className="cws-section-underline" aria-hidden="true" />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                直接記帳實盤賣出止盈（自動入帳 USDT 並累計已實現損益）或雙帳戶出入金，並支援篩選與 UTF-8 CSV 匯出
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-badge-info hover:opacity-90 transition"
            >
              <Upload className="w-3.5 h-3.5" /> CSV 匯入對帳
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated"
              style={{ color: 'var(--accent)' }}
            >
              <Download className="w-3.5 h-3.5" /> 匯出 CSV ({filteredTradeHistory.length} 筆)
            </button>
          </div>
        </div>

        {/* Inline Forms: Real Sell + Cash Flow */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Form A: 新增賣出止盈入帳 */}
          <form ref={sellFormRef} onSubmit={handleSubmitRealSell} className="cws-card rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                <ArrowUpRight className="w-4 h-4" style={{ color: 'var(--positive)' }} />
                <span>新增賣出止盈入帳</span>
              </div>
              <span className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                持有 {maskText(privacyMode, `${formatQty(sellTargetPos.held, sellForm.symbol)} ${sellForm.symbol}`)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>幣種</label>
                <select
                  value={sellForm.symbol}
                  onChange={(e) => {
                    const sym = e.target.value;
                    setSellForm((prev) => ({
                      ...prev,
                      symbol: sym,
                      exchange: getDefaultExchangeForSymbol(sym),
                      price: String(livePrices[sym] || ''),
                    }));
                  }}
                  className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  {COINS_CONFIG.map((c) => (
                    <option key={c.symbol} value={c.symbol}>
                      {c.symbol}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>入帳交易所</label>
                <select
                  value={sellForm.exchange}
                  onChange={(e) => setSellForm((prev) => ({ ...prev, exchange: e.target.value }))}
                  className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                >
                  <option value="binance">Binance</option>
                  <option value="okx">OKX</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>日期</label>
                <input
                  type="date"
                  value={sellForm.dateKey}
                  onChange={(e) => setSellForm((prev) => ({ ...prev, dateKey: e.target.value }))}
                  className="cws-input font-num w-full rounded-lg px-2 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px]" style={{ color: 'var(--text-muted)' }}>賣出顆數</label>
                  <div className="flex gap-1">
                    {[0.25, 0.5, 1].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setSellForm((prev) => ({
                            ...prev,
                            qty: sellTargetPos.held > 0 ? String(Number((sellTargetPos.held * r).toFixed(8))) : '0',
                          }))
                        }
                        className="text-[10px] px-1 rounded cws-elevated"
                        style={{ color: 'var(--accent)' }}
                      >
                        {r * 100}%
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  placeholder="0.00"
                  value={sellForm.qty}
                  onChange={(e) => setSellForm((prev) => ({ ...prev, qty: e.target.value }))}
                  className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px]" style={{ color: 'var(--text-muted)' }}>賣出單價 (USD)</label>
                  <button
                    type="button"
                    onClick={() =>
                      setSellForm((prev) => ({
                        ...prev,
                        price: String(livePrices[prev.symbol] || ''),
                      }))
                    }
                    className="text-[10px] px-1.5 rounded cws-elevated"
                    style={{ color: 'var(--accent)' }}
                  >
                    帶入現價
                  </button>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder={String(livePrices[sellForm.symbol] || '')}
                  value={sellForm.price}
                  onChange={(e) => setSellForm((prev) => ({ ...prev, price: e.target.value }))}
                  className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>手續費 (USD)</label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  step="any"
                  min="0"
                  value={sellForm.feeUsd}
                  onChange={(e) => setSellForm((prev) => ({ ...prev, feeUsd: e.target.value }))}
                  className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <input
                type="text"
                placeholder="備註（例如：分批止盈第一槍 / 減倉降槓桿）"
                value={sellForm.note}
                onChange={(e) => setSellForm((prev) => ({ ...prev, note: e.target.value }))}
                className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>

            {/* Live Realized PnL Preview */}
            <div
              className="cws-elevated rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num"
            >
              <div>
                <span style={{ color: 'var(--text-muted)' }}>退回 USDT：</span>
                <span className="font-bold" style={{ color: 'var(--positive)' }}>
                  +{maskText(privacyMode, formatMoney(sellNetCreditUsd, currencyPrefs))}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>預估已實現損益：</span>
                <span
                  className="font-bold"
                  style={{ color: sellPreviewPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {maskText(privacyMode, formatMoney(sellPreviewPnl, currencyPrefs, { signed: true }))}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>剩餘：</span>
                <span style={{ color: 'var(--text-primary)' }}>
                  {maskText(
                    privacyMode,
                    `${formatQty(Math.max(0, (sellTargetPos.held || 0) - sellActualQty), sellForm.symbol)} ${sellForm.symbol}`
                  )}
                </span>
              </div>
            </div>

            {sellFeedback && (
              <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                {sellFeedback}
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2 rounded-xl text-xs font-bold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              確認賣出止盈並更新實盤倉位
            </button>
          </form>

          {/* Form B: 新增出入金 */}
          <form onSubmit={handleSubmitCashFlow} className="cws-card rounded-xl p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  <ArrowDownRight className="w-4 h-4" style={{ color: 'var(--warning)' }} />
                  <span>新增雙帳戶出入金</span>
                </div>
                <span className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                  目前 {cashForm.exchange === 'okx' ? 'OKX' : 'Binance'} 現金：
                  {maskText(privacyMode, formatMoney(currentExchangeCash, currencyPrefs))}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'deposit', label: '+ 入金 (Deposit)', color: 'var(--positive)' },
                  { id: 'withdraw', label: '− 出金 (Withdraw)', color: 'var(--negative)' },
                ].map((opt) => {
                  const active = cashForm.type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCashForm((prev) => ({ ...prev, type: opt.id }))}
                      className="py-1.5 rounded-xl text-xs font-semibold border transition"
                      style={{
                        backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                        borderColor: active ? opt.color : 'var(--border-subtle)',
                        color: active ? opt.color : 'var(--text-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>交易所</label>
                  <select
                    value={cashForm.exchange}
                    onChange={(e) => setCashForm((prev) => ({ ...prev, exchange: e.target.value }))}
                    className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value="binance">Binance</option>
                    <option value="okx">OKX</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>金額 (USD)</label>
                  <input
                    type={privacyMode ? 'password' : 'number'}
                    step="any"
                    min="0"
                    placeholder="100.00"
                    value={cashForm.amountUsd}
                    onChange={(e) => setCashForm((prev) => ({ ...prev, amountUsd: e.target.value }))}
                    className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>日期</label>
                  <input
                    type="date"
                    value={cashForm.dateKey}
                    onChange={(e) => setCashForm((prev) => ({ ...prev, dateKey: e.target.value }))}
                    className="cws-input font-num w-full rounded-lg px-2 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <input
                  type="text"
                  placeholder="備註（例如：C2C 轉入備用金 / Alpha 利潤劃轉）"
                  value={cashForm.note}
                  onChange={(e) => setCashForm((prev) => ({ ...prev, note: e.target.value }))}
                  className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="cws-elevated rounded-lg p-2.5 flex items-center justify-between text-[11px] font-num">
                <span style={{ color: 'var(--text-muted)' }}>執行後預估現金餘額：</span>
                <span className="font-bold" style={{ color: 'var(--warning)' }}>
                  {maskText(privacyMode, formatMoney(nextExchangeCashPreview, currencyPrefs))}
                </span>
              </div>

              {cashFeedback && (
                <div className="text-xs font-semibold" style={{ color: 'var(--positive)' }}>
                  {cashFeedback}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-2 rounded-xl text-xs font-bold cws-elevated border transition hover:opacity-90"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              確認寫入出入金紀錄
            </button>
          </form>
        </div>

        {/* Filters & Safe deletion notice */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {LEDGER_FILTERS.map((f) => {
                const active = typeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTypeFilter(f.id)}
                    className="px-3 py-1 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg-elevated)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Filter className="w-3.5 h-3.5" />
              </div>
              <select
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                className="cws-input rounded-lg px-2 py-1 text-xs"
              >
                <option value="ALL">全部幣別</option>
                {COINS_CONFIG.map((c) => (
                  <option key={c.symbol} value={c.symbol}>
                    {c.symbol}
                  </option>
                ))}
              </select>
              <select
                value={exchangeFilter}
                onChange={(e) => setExchangeFilter(e.target.value)}
                className="cws-input rounded-lg px-2 py-1 text-xs"
              >
                <option value="ALL">全部帳戶</option>
                <option value="binance">Binance</option>
                <option value="okx">OKX</option>
                <option value="dual">雙線定投</option>
              </select>
            </div>
          </div>

          <div
            className="text-[11px] px-3 py-2 rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            💡 帳本安全規範：此處「刪除紀錄」為非回溯性操作（僅移除單筆流水帳目），不會修改現有現貨顆數、成本均價或可用現金；若需撤銷剛成交之掛單或定投並還原餘額，請使用總覽頁的專屬「撤銷」功能。
          </div>
        </div>

        {/* Ledger Table (Desktop) + Touch Cards (Mobile) */}
        <div className="md:hidden">
          <WealthLedgerCards
            rows={filteredTradeHistory}
            privacyMode={privacyMode}
            currencyPrefs={currencyPrefs}
            coinMetaMap={coinMetaMap}
            onDeleteRow={handleDeleteLogRow}
          />
        </div>

        <div className="hidden md:block">
        {filteredTradeHistory.length === 0 ? (
          <div role="status" className="cws-card p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            目前篩選條件下尚無實盤交易流水紀錄。
          </div>
        ) : (
          <div className="cws-card rounded-2xl overflow-x-auto border" style={{ borderColor: 'var(--border-subtle)' }}>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-elevated)' }}>
                  <th className="py-2.5 px-3 font-semibold">日期</th>
                  <th className="py-2.5 px-3 font-semibold">類型</th>
                  <th className="py-2.5 px-3 font-semibold">帳戶</th>
                  <th className="py-2.5 px-3 font-semibold">明細</th>
                  <th className="py-2.5 px-3 font-semibold text-right">金額</th>
                  <th className="py-2.5 px-3 font-semibold text-right">已實現損益</th>
                  <th className="py-2.5 px-3 font-semibold">備註</th>
                  <th className="py-2.5 px-3 font-semibold text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredTradeHistory.map((row) => {
                  const isSell = row.type === 'sell';
                  const isDeposit = row.type === 'deposit';
                  const isWithdraw = row.type === 'withdraw';
                  const isOrderFill = row.type === 'order-fill';
                  const badgeCls = isSell
                    ? 'cws-badge-pos'
                    : isDeposit
                    ? 'cws-badge-info'
                    : isWithdraw
                    ? 'cws-badge-neg'
                    : isOrderFill
                    ? 'cws-badge-warn'
                    : 'cws-badge-neutral';
                  const typeLabel = isSell
                    ? '賣出止盈'
                    : isDeposit
                    ? '入金'
                    : isWithdraw
                    ? '出金'
                    : isOrderFill
                    ? '掛單成交'
                    : row.type === 'dca'
                    ? '雙線定投'
                    : row.type || '紀錄';
                  const amountUsd = isSell
                    ? Number(row.totalProceedsUsd || 0)
                    : isDeposit || isWithdraw
                    ? Number(row.amountUsd || 0)
                    : Number(row.totalCostUsd || 0);
                  const pnlUsd = isSell ? Number(row.realizedPnlUsd || 0) : null;

                  return (
                    <tr
                      key={row.id}
                      className="cws-table-row border-b last:border-b-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2.5 px-3 font-num whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {row.dateKey || String(row.timestamp || '').slice(0, 10) || '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeCls}`}>
                          {typeLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 uppercase font-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {row.exchange || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-num">
                        {Array.isArray(row.items) && row.items.length > 0 ? (
                          <div className="space-y-0.5">
                            {row.items.map((it, idx) => (
                              <div key={idx} style={{ color: 'var(--text-primary)' }}>
                                {it.symbol} × {maskText(privacyMode, formatQty(it.qty, it.symbol))} @{' '}
                                {formatPrice(it.price, coinMetaMap[it.symbol]?.decimals || 2)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>現金劃轉</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                        {isWithdraw ? '−' : isDeposit || isSell ? '+' : ''}
                        {maskText(privacyMode, formatMoney(amountUsd, currencyPrefs))}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold whitespace-nowrap">
                        {pnlUsd === null ? (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        ) : (
                          <span style={{ color: pnlUsd >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                            {maskText(privacyMode, formatMoney(pnlUsd, currencyPrefs, { signed: true }))}
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-3 max-w-[220px] truncate"
                        style={{ color: 'var(--text-secondary)' }}
                        title={privacyMode ? '•••••' : row.note || ''}
                      >
                        {privacyMode ? '•••••' : row.note || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteLogRow(row)}
                          className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
                          aria-label="刪除此筆流水紀錄"
                          title="僅刪除此筆流水紀錄（不更動實盤餘額）"
                          style={{ color: 'var(--negative)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </div>
      </section>
      </div>

      {csvModalOpen && (
        <Suspense fallback={null}>
          <CsvReconcileModal
            onClose={() => setCsvModalOpen(false)}
            portfolio={portfolio}
            onCommitPortfolio={commitPortfolio}
            privacyMode={privacyMode}
            currencyPrefs={currencyPrefs}
          />
        </Suspense>
      )}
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
