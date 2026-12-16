import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Shield,
  Trash2,
  Undo2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  COINS_CONFIG,
  RADAR_EVENTS,
} from '../data/marketSnapshot';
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
  createDefaultCorridorThresholds,
  createDefaultDcaWeights,
  createDefaultDeepWaterOrders,
  executeDailyDca,
  getDefaultExchangeForSymbol,
  normalizePortfolioState,
  readPortfolioState,
  resetPortfolioState,
  savePortfolioState,
  undoLatestDcaRecord,
} from '../utils/portfolioStore';
import {
  DUAL_INVEST_UPDATED_EVENT,
  getOpenDualInvestSummary,
  readDualInvestState,
} from '../utils/dualInvestEngine';
import { buildDailyAutopilotActions } from '../utils/autopilotEngine';
import { readDualTwapCache } from '../utils/dualTwap';
import { readAlphaAccounts } from '../utils/alphaStore';
import DualInvestmentPanel, { DualInvestCountdownBadge } from './DualInvestmentPanel';
import DailyAutopilotBar from './DailyAutopilotBar';

function maskValue(privacyMode, formatted) {
  return privacyMode ? '•••••' : formatted;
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
  onJumpToAlpha,
  onJumpToWealth,
}) {
  const [copiedId, setCopiedId] = useState(null);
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
  const [section2Mode, setSection2Mode] = useState('orders');
  const [dualStateSnapshot, setDualStateSnapshot] = useState(readDualInvestState);
  const [dualOpenSummary, setDualOpenSummary] = useState(() =>
    getOpenDualInvestSummary(readDualInvestState().records)
  );

  const portfolioMountedRef = useRef(false);
  const skipNextPortfolioSaveRef = useRef(false);
  const emittingPortfolioSaveRef = useRef(false);
  const dualSectionRef = useRef(null);

  useEffect(() => {
    if (dualJumpTick > 0) {
      setSection2Mode('dual');
      dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [dualJumpTick]);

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
      const nextDual = readDualInvestState();
      setDualStateSnapshot(nextDual);
      setDualOpenSummary(getOpenDualInvestSummary(nextDual.records));
    };
    const onDualUpdated = (evt) => {
      const nextDual = evt?.detail?.state || readDualInvestState();
      setDualStateSnapshot(nextDual);
      setDualOpenSummary(getOpenDualInvestSummary(nextDual.records));
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    window.addEventListener(DUAL_INVEST_UPDATED_EVENT, onDualUpdated);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
      window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
      window.removeEventListener(DUAL_INVEST_UPDATED_EVENT, onDualUpdated);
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

  const orderCalculations = useMemo(() => {
    const baseOrders = Array.isArray(portfolio.deepWaterOrders) ? portfolio.deepWaterOrders : [];
    const orders = baseOrders.map((o) => {
      const exchange = o.exchange === 'okx' || o.exchange === 'binance'
        ? o.exchange
        : getDefaultExchangeForSymbol(o.symbol);
      const limitCost = o.limitPrice * o.qty;
      const marketPrice = prices[o.symbol]?.price ?? fallbackPrices[o.symbol] ?? o.limitPrice;
      const marketCost = marketPrice * o.qty;
      const savings = marketCost - limitCost;
      const realFill = portfolio.realFilledOrderIds?.[o.id] || null;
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

    const excessAfterAllOrders = Math.max(0, portfolio.binanceAvailableUsdt - binanceTotalLimitCost);
    const binanceDca = portfolio.binanceDailyDca > 0 ? portfolio.binanceDailyDca : 0;
    const runwayDaysFullLoad = binanceDca > 0 ? excessAfterAllOrders / binanceDca : 0;

    return {
      orders,
      totalLimitCost,
      totalMarketCost,
      totalSavings,
      binanceTotalLimitCost,
      okxTotalLimitCost,
      excessAfterAllOrders,
      runwayDaysFullLoad,
    };
  }, [prices, fallbackPrices, portfolio]);

  const pendingOrdersSummary = useMemo(() => {
    const out = {};
    for (const sym of ['BTC', 'ETH']) {
      const pending = orderCalculations.orders.filter((o) => !o.isRealFilled && o.symbol === sym);
      const pendingTotalUsd = pending.reduce((sum, o) => sum + Number(o.limitCost || 0), 0);
      const pricesList = pending.map((o) => Number(o.limitPrice)).filter((p) => Number.isFinite(p) && p > 0);
      const fallbackLow = Number(portfolio.corridorThresholds?.[sym]?.low ?? fallbackPrices[sym] ?? 0);
      const lowestLimitPrice = pricesList.length > 0 ? Math.min(...pricesList) : fallbackLow;
      const primaryLimitPrice = pricesList.length > 0 ? pricesList[0] : lowestLimitPrice;
      out[sym] = {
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
    return out;
  }, [orderCalculations.orders, portfolio.corridorThresholds, fallbackPrices]);

  const handleRealFill = (order) => {
    if (order.isRealFilled) return;
    const exchangeLabel = order.exchange === 'okx' ? 'OKX' : '幣安';
    if (
      !window.confirm(
        `確定將「${order.label}」設為實盤已成交入帳嗎？\n將會從 ${exchangeLabel} 可用現金扣除 $${order.limitCost.toFixed(2)} U，並把 ${order.qty} ${order.symbol}（限價 $${order.limitPrice.toLocaleString('en-US')}）加權計入真實底倉（支援隨時無損撤銷）。`
      )
    ) {
      return;
    }
    const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    setPortfolio((prev) => applyDeepWaterOrderFill(prev, order, dateKey).portfolio);
  };

  const handleUndoRealFill = (order) => {
    const snap = order.realFill;
    if (!snap) return;
    if (!window.confirm(`確定撤銷「${order.label}」的實盤入帳紀錄，並無損還原成交前的持倉顆數、均價與可用現金嗎？`)) {
      return;
    }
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
      window.alert('此單已實盤入帳，請先點「撤銷」還原倉位後再刪除。');
      return;
    }
    if (!window.confirm(`確定刪除掛單「${order.label}」嗎？`)) return;
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: (prev.deepWaterOrders || []).filter((o) => o.id !== order.id),
    }));
  };

  const handleResetOrders = () => {
    const defOrders = createDefaultDeepWaterOrders();
    if (!window.confirm(`確定將掛單列表還原為預設 ${defOrders.length} 筆深水限價單嗎？`)) return;
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: defOrders,
    }));
  };

  const handleExecuteDailyDca = (skipConfirm = false) => {
    const preview = buildDailyDcaPreview(portfolio, prices);
    if (!preview.executable) {
      window.alert('目前沒有可執行的定投分配（請確認可用現金與定投權重皆大於 0）。');
      return;
    }

    if (
      !skipConfirm &&
      !window.confirm(`確定依目前即時報價執行今日雙線定投並寫入實盤持倉嗎？\n\n${preview.lines.join('\n')}`)
    ) {
      return;
    }

    const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    setPortfolio((prev) => executeDailyDca(prev, prices, dateKey).portfolio);

    setDcaToast('已完成今日雙線定投實盤入帳！');
    setTimeout(() => setDcaToast(''), 3200);
  };

  const latestDcaEntry = useMemo(
    () => (Array.isArray(portfolio.tradeHistory) ? portfolio.tradeHistory.find((t) => t.type === 'dca') : null),
    [portfolio.tradeHistory]
  );

  const handleUndoLatestDca = () => {
    if (!latestDcaEntry) return;
    const confirmLabel = privacyMode ? '最近一筆雙線定投' : latestDcaEntry.note;
    if (!window.confirm(`確定撤銷${confirmLabel}，並還原各幣顆數與雙帳戶現金嗎？`)) {
      return;
    }
    const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    setPortfolio((prev) => undoLatestDcaRecord(prev, latestDcaEntry, dateKey).portfolio);
    setDcaToast('已無損撤銷最近一筆定投紀錄');
    setTimeout(() => setDcaToast(''), 3000);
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
    if (!window.confirm('確定要還原所有持倉、可用現金、掛單與實盤入帳紀錄回快照預設值嗎？')) {
      return;
    }
    const defaults = resetPortfolioState();
    skipNextPortfolioSaveRef.current = true;
    setPortfolio(defaults);
    if (!isApplyingRemote()) {
      notifyLocalDataChanged();
    }
    setIsEditPortfolioOpen(false);
  };

  const autopilotActions = useMemo(() => {
    const unreadIds = Array.isArray(alphaAnnState?.unreadIds) ? alphaAnnState.unreadIds : [];
    const alphaItems = Array.isArray(alphaAnnState?.items) ? alphaAnnState.items : [];
    return buildDailyAutopilotActions({
      portfolio,
      dualState: dualStateSnapshot,
      prices,
      radarEvents,
      alphaUnreadCount: unreadIds.length,
      alphaLatestTitle: alphaItems[0]?.title || '',
      alphaAccounts: readAlphaAccounts(),
      twapMap: readDualTwapCache(),
      nowMs: Date.now(),
      privacyMode,
    });
  }, [portfolio, dualStateSnapshot, prices, radarEvents, alphaAnnState, privacyMode]);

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
      setSection2Mode('dual');
      dualSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (action.kind === 'take_profit_hit') {
      onJumpToWealth?.(action.payload);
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

  const btcTotalHeld = posBtc.held;
  const ethTotalHeld = posEth.held;
  const adaTotalHeld = posAda.held;
  const ondoTotalHeld = posOndo.held;
  const hbarTotalHeld = posHbar.held;
  const linkTotalHeld = posLink.held;

  const btcValue = btcTotalHeld * btcPrice;
  const ethValue = ethTotalHeld * ethPrice;
  const adaValue = adaTotalHeld * adaPrice;
  const ondoValue = ondoTotalHeld * ondoPrice;
  const hbarValue = hbarTotalHeld * hbarPrice;
  const linkValue = linkTotalHeld * linkPrice;

  const btcCostBasis = posBtc.held * posBtc.avgPrice;
  const ethCostBasis = posEth.held * posEth.avgPrice;
  const adaCostBasis = posAda.held * posAda.avgPrice;
  const ondoCostBasis = posOndo.held * posOndo.avgPrice;
  const hbarCostBasis = posHbar.held * posHbar.avgPrice;
  const linkCostBasis = posLink.held * posLink.avgPrice;

  const btcPnl = btcValue - btcCostBasis;
  const ethPnl = ethValue - ethCostBasis;
  const adaPnl = adaValue - adaCostBasis;
  const ondoPnl = ondoValue - ondoCostBasis;
  const hbarPnl = hbarValue - hbarCostBasis;
  const linkPnl = linkValue - linkCostBasis;

  const binanceSpotTotal = btcValue + ethValue + adaValue;
  const okxSpotTotal = ondoValue + hbarValue + linkValue;
  const totalCash = portfolio.binanceAvailableUsdt + portfolio.okxAvailableUsdt;
  const dualAccountTotalUsd = binanceSpotTotal + okxSpotTotal + totalCash;
  const dualTotalPnl = btcPnl + ethPnl + adaPnl + ondoPnl + hbarPnl + linkPnl;
  const okxRunwayDays =
    portfolio.okxDailyDca > 0 ? Math.round(portfolio.okxAvailableUsdt / portfolio.okxDailyDca) : 0;

  const btcProgressPct = posBtc.target > 0 ? (btcTotalHeld / posBtc.target) * 100 : 0;
  const ethProgressPct = posEth.target > 0 ? (ethTotalHeld / posEth.target) * 100 : 0;

  const btcGapQty = Math.max(0, (posBtc.target || 0) - btcTotalHeld);
  const ethGapQty = Math.max(0, (posEth.target || 0) - ethTotalHeld);
  const btcGapMarketCost = btcGapQty * btcPrice;
  const ethGapMarketCost = ethGapQty * ethPrice;
  const totalGapMarketCost = btcGapMarketCost + ethGapMarketCost;
  const cashAfterGapBuy = portfolio.binanceAvailableUsdt - totalGapMarketCost;

  // Averaging / Right-side 30% Recovery Calculator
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
    <div className="space-y-5">
      <DailyAutopilotBar
        actions={autopilotActions}
        onExecuteAction={handleExecuteAutopilotAction}
      />

      {/* Section 1: Core Portfolio KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Cash & Dual-Exchange DCA */}
        <div className="cws-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              幣安可用現金 ({portfolio.asOf})
            </span>
            <button
              type="button"
              onClick={openEditPortfolioModal}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85"
              style={{ color: 'var(--accent)' }}
              title="編輯真實持倉與可用現金"
            >
              <Edit3 className="w-3 h-3" /> 編輯持倉
            </button>
          </div>
          <div>
            <div className="font-num text-2xl font-bold">
              {fmtUsdOrTwd(portfolio.binanceAvailableUsdt)}
            </div>
            <div className="text-xs mt-1.5 space-y-1" style={{ color: 'var(--text-secondary)' }}>
              <div>• 幣安主帳戶：主流組 {maskValue(privacyMode, `$${portfolio.binanceDailyDca}`)}/天</div>
              <div>• OKX 獨立帳戶：RWA 鐵三角 {maskValue(privacyMode, `$${portfolio.okxDailyDca}`)}/天</div>
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 text-xs space-y-1">
            {dualOpenSummary.openLockedUsd > 0 && (
              <>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>
                    雙幣進行中鎖倉 ({maskValue(privacyMode, `${dualOpenSummary.openCount} 筆`)})
                  </span>
                  <span className="font-num font-bold" style={{ color: 'var(--warning)' }}>
                    {fmtUsdOrTwd(dualOpenSummary.openLockedUsd)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>扣除鎖倉自由可用</span>
                  <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                    {fmtUsdOrTwd(Math.max(0, Number(portfolio.binanceAvailableUsdt || 0) - dualOpenSummary.openLockedUsd))}
                  </span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時市價買齊缺口總需</span>
              <span className="font-num font-bold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(totalGapMarketCost)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>幣安滿血掛單後剩餘現金</span>
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {fmtUsdOrTwd(orderCalculations.excessAfterAllOrders)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: BTC Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              BTC 主流底倉（目標 {maskValue(privacyMode, String(posBtc.target ?? '-'))} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {maskValue(privacyMode, `${btcProgressPct.toFixed(2)}%`)}
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${btcTotalHeld.toFixed(5)} BTC`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, btcTotalHeld > 0 ? `$${(btcCostBasis / btcTotalHeld).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '$0')}</span>
              <span>現值 {fmtUsdOrTwd(btcValue)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, btcProgressPct)}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: btcPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(btcPnl, { signed: true })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({maskValue(privacyMode, btcGapQty.toFixed(5))})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(btcGapMarketCost)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: ETH Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ETH 主流底倉（目標 {maskValue(privacyMode, String(posEth.target ?? '-'))} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {maskValue(privacyMode, `${ethProgressPct.toFixed(2)}%`)}
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${ethTotalHeld.toFixed(4)} ETH`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, ethTotalHeld > 0 ? `$${(ethCostBasis / ethTotalHeld).toFixed(2)}` : '$0.00')}</span>
              <span>現值 {fmtUsdOrTwd(ethValue)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, ethProgressPct)}%`, backgroundColor: 'var(--info)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: ethPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(ethPnl, { signed: true })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({maskValue(privacyMode, ethGapQty.toFixed(4))})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(ethGapMarketCost)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: ADA Position + Runway */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ADA 持倉 ＋ 滿血續航力
            </span>
            <Shield className="w-4 h-4" style={{ color: 'var(--positive)' }} />
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${adaTotalHeld.toLocaleString('en-US')} ADA`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, `$${posAda.avgPrice.toFixed(4)}`)}</span>
              <span>現值 {fmtUsdOrTwd(adaValue)}</span>
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>ADA 未實現損益</span>
              <span className="font-num font-bold" style={{ color: adaPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(adaPnl, { signed: true })}
                {!privacyMode && formatBreakevenPct(adaTotalHeld, adaTotalHeld > 0 ? adaCostBasis / adaTotalHeld : 0, adaPrice) && (
                  <span className="ml-1 text-[11px] opacity-85">
                    (回本 {formatBreakevenPct(adaTotalHeld, adaCostBasis / adaTotalHeld, adaPrice)})
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>
                {orderCalculations.orders.filter((o) => !o.isRealFilled).length} 筆滿血後預備金 / 續航
              </span>
              <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                {maskValue(privacyMode, `${formatMoney(orderCalculations.excessAfterAllOrders, currencyPrefs, { decimals: 0 })} · ${Math.round(orderCalculations.runwayDaysFullLoad)}天`)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1.5: OKX RWA Trio + Dual-Account Net Worth + One-Click DCA + Allocation & Calc */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              雙帳戶總資產淨值 × OKX RWA 鐵三角
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              整合幣安主流現貨＋現金與 OKX 獨立帳戶（ONDO / HBAR / LINK）；支援「一鍵執行今日定投」、加倉攤平試算與每日淨值追蹤。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>雙帳戶總淨值：</span>
              <span className="font-num font-bold text-sm" style={{ color: 'var(--accent)' }}>
                {fmtUsdOrTwd(dualAccountTotalUsd)}
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>6 幣總損益：</span>
              <span className="font-num font-bold" style={{ color: dualTotalPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(dualTotalPnl, { signed: true })}
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>OKX 現金：</span>
              <span className="font-num font-bold">
                {maskValue(privacyMode, `${formatMoney(portfolio.okxAvailableUsdt, currencyPrefs)} (${okxRunwayDays}天)`)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleExecuteDailyDca(false)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
            >
              <Zap className="w-3.5 h-3.5" /> 一鍵今日定投
            </button>
            {latestDcaEntry && (
              <button
                type="button"
                onClick={handleUndoLatestDca}
                title={privacyMode ? '撤銷最近一筆定投' : `撤銷最近定投：${latestDcaEntry.note}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
                style={{ color: 'var(--warning)' }}
              >
                <Undo2 className="w-3.5 h-3.5" /> 撤銷定投
              </button>
            )}
            <button
              type="button"
              onClick={() => setCalcOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl cws-elevated font-semibold hover:opacity-85"
            >
              <Calculator className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>攤平/右側試算</span>
              {calcOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {dcaToast && (
          <div className="rounded-xl px-3.5 py-2 text-xs font-semibold cws-badge-pos">
            ✓ {dcaToast}
          </div>
        )}

        {/* OKX RWA Trio Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { symbol: 'ONDO', name: 'Ondo Finance', pos: posOndo, held: ondoTotalHeld, costBasis: ondoCostBasis, price: ondoPrice, val: ondoValue, pnl: ondoPnl, decimals: 4 },
            { symbol: 'HBAR', name: 'Hedera', pos: posHbar, held: hbarTotalHeld, costBasis: hbarCostBasis, price: hbarPrice, val: hbarValue, pnl: hbarPnl, decimals: 4 },
            { symbol: 'LINK', name: 'Chainlink', pos: posLink, held: linkTotalHeld, costBasis: linkCostBasis, price: linkPrice, val: linkValue, pnl: linkPnl, decimals: 2 },
          ].map((item) => {
            const effAvg = item.held > 0 ? item.costBasis / item.held : 0;
            const breakeven = formatBreakevenPct(item.held, effAvg, item.price);
            return (
              <div key={item.symbol} className="cws-card rounded-xl p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold">
                    {item.symbol} <span className="font-normal" style={{ color: 'var(--text-muted)' }}>· {item.name}</span>
                  </span>
                  <span className="font-num font-semibold" style={{ color: 'var(--accent)' }}>
                    ${item.price.toFixed(item.decimals)}
                  </span>
                </div>
                {item.held > 0 ? (
                  <>
                    <div className="font-num text-lg font-bold">
                      {maskValue(privacyMode, `${item.held.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${item.symbol}`)}
                    </div>
                    <div className="text-xs flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                      <span>均價 {maskValue(privacyMode, `$${effAvg.toFixed(item.decimals)}`)}</span>
                      <span>現值 {fmtUsdOrTwd(item.val)}</span>
                    </div>
                    <div className="text-xs flex items-center justify-between pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
                      <span className="font-num font-semibold" style={{ color: item.pnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                        {fmtUsdOrTwd(item.pnl, { signed: true })}
                        {!privacyMode && breakeven && <span className="ml-1 text-[11px] opacity-85">(回本 {breakeven})</span>}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="text-xs py-2 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                    <span>尚未登記持倉顆數</span>
                    <button
                      type="button"
                      onClick={openEditPortfolioModal}
                      className="underline font-semibold"
                      style={{ color: 'var(--accent)' }}
                    >
                      立即填入
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Collapsible Averaging / Right-Side 30% Recovery Calculator */}
        {calcOpen && (
          <div className="cws-card rounded-xl p-4 space-y-3 border" style={{ borderColor: 'var(--border-strong)' }}>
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
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>新增 / 累計總顆數</div>
                <div className="font-num font-bold mt-0.5">
                  {maskValue(privacyMode, `+${calcPreview.addQty.toFixed(5)} ➔ ${calcPreview.nextHeld.toFixed(5)}`)}
                </div>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-2">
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
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>目標達成率</div>
                <div className="font-num font-bold mt-0.5">
                  {calcPreview.nextTargetPct !== null
                    ? maskValue(privacyMode, `${calcPreview.nextTargetPct.toFixed(2)}%`)
                    : '無設定目標'}
                </div>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-2">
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
          </div>
        )}
      </div>

      {/* Section 2: Customizable 6-Coin Deep-Water Limit Orders & Daily 16:00 Dual Investment Panel */}
      <div ref={dualSectionRef} className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                {section2Mode === 'orders'
                  ? `${orderCalculations.orders.length} 筆雙帳戶深水限價單互動戰術表（支援 6 幣自訂 ＋ 實盤撤銷）`
                  : '每日 16:00 雙幣低買引擎（BTC & ETH 專用）'}
              </h2>
              <div className="inline-flex rounded-xl p-0.5 cws-elevated text-xs">
                <button
                  type="button"
                  onClick={() => setSection2Mode('orders')}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    section2Mode === 'orders'
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  深水限價單 ({orderCalculations.orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSection2Mode('dual')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    section2Mode === 'dual'
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  <span>16:00 雙幣低買 (BTC/ETH)</span>
                  <DualInvestCountdownBadge />
                </button>
              </div>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {section2Mode === 'orders'
                ? '支援幣安主帳戶與 OKX RWA 全自訂掛單；點擊「實盤成交」自動扣對應交易所現金，誤按可一鍵「撤銷」無損還原；複製限價維持 USDT 方便貼上交易所。'
                : '僅限 BTC & ETH 幣安 1 天期雙幣低買試算與每日 16:00 CST 結算追蹤；對齊 $250 / $5 盤口刻度並動態連動幣安可用 USDT 與定投保留金。'}
            </p>
          </div>
          {section2Mode === 'orders' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl px-3 py-1.5 cws-badge-warn font-semibold">
                <span>即時購買缺口總價：</span>
                <span className="font-num font-bold">{fmtUsdOrTwd(totalGapMarketCost)}</span>
                <span className="ml-1.5 text-xs opacity-90">
                  ({maskValue(
                    privacyMode,
                    cashAfterGapBuy >= 0
                      ? `買齊後剩 ${formatMoney(cashAfterGapBuy, currencyPrefs, { decimals: 0 })}`
                      : `現金尚缺 ${formatMoney(Math.abs(cashAfterGapBuy), currencyPrefs, { decimals: 0 })}`
                  )})
                </span>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-1.5">
                <span style={{ color: 'var(--text-muted)' }}>深水掛單總需：</span>
                <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                  {fmtUsdOrTwd(orderCalculations.totalLimitCost)}
                </span>
              </div>
              <div className="rounded-xl px-3 py-1.5 cws-badge-pos font-semibold">
                <span>價差省下：</span>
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
          <DualInvestmentPanel
            prices={prices}
            portfolio={portfolio}
            onApplyPortfolioUpdate={setPortfolio}
            pendingOrdersSummary={pendingOrdersSummary}
            excessAfterBinanceOrders={orderCalculations.excessAfterAllOrders}
            privacyMode={privacyMode}
            currencyPrefs={currencyPrefs}
            radarEvents={radarEvents}
            dualInvestBanner={dualInvestBanner}
            onDismissDualBanner={onDismissDualBanner}
            onShowDualBanner={onShowDualBanner}
          />
        ) : (
          <>
        {/* Inline Add Custom Order Form */}
        {showAddOrder && (
          <form onSubmit={handleAddOrder} className="cws-card rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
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
              type="number"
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

        <div className="overflow-x-auto">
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
                    className="transition-colors"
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
                        className="p-1 rounded hover:opacity-75"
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
        </div>

        <div className="cws-elevated rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              待成交預留總需：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.totalLimitCost)}</strong>
            </span>
            <span>
              幣安掛單預留後剩餘：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.excessAfterAllOrders)}</strong>
            </span>
            <span>
              滿血後幣安定投續航：<strong className="font-num" style={{ color: 'var(--positive)' }}>{maskValue(privacyMode, `${Math.round(orderCalculations.runwayDaysFullLoad)} 天`)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleResetOrders}
              className="inline-flex items-center gap-1 text-xs underline"
              style={{ color: 'var(--text-muted)' }}
            >
              還原預設掛單
            </button>
          </div>
        </div>
          </>
        )}
      </div>

      {/* Portfolio & DCA Weights Edit Modal */}
      {isEditPortfolioOpen && portfolioDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4 backdrop-blur-sm">
          <form
            onSubmit={saveEditPortfolioModal}
            className="cws-panel rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                編輯雙帳戶真實持倉、可用現金與定投配比
              </h3>
              <button type="button" onClick={() => setIsEditPortfolioOpen(false)} className="p-1 rounded hover:opacity-75">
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

            <div className="overflow-x-auto">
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

            {/* Dual-Exchange DCA Allocation Weights */}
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
        </div>
      )}
    </div>
  );
}
