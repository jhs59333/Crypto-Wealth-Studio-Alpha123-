import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Bot,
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
  X,
  Zap,
} from 'lucide-react';
import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT, isApplyingRemote, notifyLocalDataChanged } from '../utils/gistSync';
import { recordCashFlow } from '../utils/portfolioStore';
import {
  BINANCE_FLEX_APR,
  DCA_RESERVE_USD,
  DUAL_INVEST_STORAGE_KEY,
  DUAL_INVEST_UPDATED_EVENT,
  DUAL_SYMBOLS,
  HOURS_PER_YEAR,
  PRE_ROLLOVER_NOTIFY_MS,
  RECORDS_CAP,
  ROUNDS_PER_MONTH,
  ROUND_HOURS,
  TIER_META,
  claimNotificationSlot,
  compute8hAutoDecision,
  createDefaultCoinConfig,
  createDefaultDualInvestState,
  floor2,
  formatDurationHms,
  getNext8hSettlementSlot,
  getNextMajorMacroEvent,
  isBrowserNotificationSupported,
  isLivePriceSource,
  isMajorMacroEvent,
  normalizeDualInvestState,
  readDualInvestState,
  round2,
  roundPrice,
  trigger8hRolloverNotification,
} from '../utils/dualInvestEngine';

export {
  DUAL_INVEST_STORAGE_KEY,
  createDefaultDualInvestState,
  getNext8hSettlementSlot,
  normalizeDualInvestState,
};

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
    maximumFractionDigits: 2,
  })}`;
}

const REGIME_BADGE_STYLE = {
  event_alert: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  oversold_dip: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  range_yield: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

export default function DualInvestmentPanel({
  prices,
  portfolio,
  onApplyPortfolioUpdate,
  pendingOrdersSummary,
  excessAfterBinanceOrders,
  privacyMode,
  currencyPrefs,
  radarEvents = RADAR_EVENTS,
  dualInvestBanner = null,
  onDismissDualBanner,
  onShowDualBanner,
}) {
  const [dualState, setDualState] = useState(readDualInvestState);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [feedbackToast, setFeedbackToast] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState('all'); // 'all' | 'open' | 'settled'
  const [localBanner, setLocalBanner] = useState(null);
  const [notifyPerm, setNotifyPerm] = useState(() =>
    isBrowserNotificationSupported() ? Notification.permission : 'unsupported'
  );
  const mountedRef = useRef(false);
  const skipNextLocalPersistRef = useRef(false);
  const skipNextCloudNotifyRef = useRef(false);

  const fmtMoney = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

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
      // ignore storage quota errors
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
    setTimeout(() => setFeedbackToast(''), 3600);
  };

  const slotInfo = useMemo(() => getNext8hSettlementSlot(nowMs), [nowMs]);
  const minuteBucket = Math.floor(nowMs / 60000);

  const radarAlerts = useMemo(() => {
    const list = [];
    for (const ev of radarEvents || []) {
      if (!isMajorMacroEvent(ev)) continue;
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
  }, [radarEvents, nowMs]);

  const highVolAlert = radarAlerts.length > 0;
  const nextMacroEvent = useMemo(
    () => getNextMajorMacroEvent(radarEvents, minuteBucket * 60000),
    [radarEvents, minuteBucket]
  );

  const fallbackPriceMap = useMemo(() => {
    const out = {};
    for (const c of COINS_CONFIG) {
      out[c.symbol] = Number(c.fallbackPrice || 0);
    }
    return out;
  }, []);

  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);

  const liveAutoDecision = useMemo(
    () =>
      compute8hAutoDecision({
        prices,
        portfolio,
        radarEvents,
        nowMs: minuteBucket * 60000,
        ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      }),
    [prices, portfolio, radarEvents, minuteBucket, dualState.autoDecision?.ethUseDeepWater]
  );

  // Auto-evaluate when crossing 8H window boundary, on initial empty state, or when regime/cash/priceSource shifts
  useEffect(() => {
    const auto = dualState.autoDecision || {};
    const stored = auto.recommendation;
    const windowChanged = auto.lastEvaluatedWindow !== slotInfo.slotId || !stored;
    const hasLiveBtcEth =
      isLivePriceSource(prices?.BTC?.source) && isLivePriceSource(prices?.ETH?.source);
    const liveUpgraded =
      stored && !isLivePriceSource(stored.priceSource) && hasLiveBtcEth;
    const cashDrifted =
      stored && Math.abs(Number(stored.liveAvailableCash ?? -1) - round2(liveAvailableCash)) > 0.01;
    const gapDrifted =
      stored &&
      (Math.abs(Number(stored?.coins?.BTC?.gapQty ?? -1) - liveAutoDecision.coins.BTC.gapQty) > 1e-7 ||
        Math.abs(Number(stored?.coins?.ETH?.gapQty ?? -1) - liveAutoDecision.coins.ETH.gapQty) > 1e-7);
    const regimeChanged = stored && stored.regimeId !== liveAutoDecision.regimeId;
    const ethDeepLineChanged =
      stored &&
      liveAutoDecision.regimeId === 'oversold_dip' &&
      Math.abs(Number(stored?.coins?.ETH?.strikePrice ?? 0) - liveAutoDecision.coins.ETH.strikePrice) > 0.01;

    if (
      !windowChanged &&
      !liveUpgraded &&
      !cashDrifted &&
      !gapDrifted &&
      !regimeChanged &&
      !ethDeepLineChanged
    ) {
      return;
    }

    const prevWindow = auto.lastEvaluatedWindow;
    const evalMs = Date.now();
    const freshDecision = compute8hAutoDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(auto.ethUseDeepWater),
    });

    const persistedAuto = readDualInvestState().autoDecision || {};
    const shouldNotifyRollover =
      windowChanged &&
      auto.notifyEnabled !== false &&
      auto.lastNotifiedRolloverWindow !== slotInfo.slotId &&
      persistedAuto.lastNotifiedRolloverWindow !== slotInfo.slotId &&
      (Boolean(prevWindow) || slotInfo.elapsedMs <= PRE_ROLLOVER_NOTIFY_MS) &&
      claimNotificationSlot(`rollover:${slotInfo.slotId}`);

    skipNextCloudNotifyRef.current = true;
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastEvaluatedWindow: slotInfo.slotId,
        lastEvaluatedAt: freshDecision.evaluatedAt,
        lastNotifiedRolloverWindow: shouldNotifyRollover
          ? slotInfo.slotId
          : prev.autoDecision?.lastNotifiedRolloverWindow || '',
        recommendation: freshDecision,
      },
    }));

    if (shouldNotifyRollover) {
      const title = `🤖 8H 雙幣自動判定完成（${slotInfo.roundLabel}）`;
      const body = `${freshDecision.regimeLabel}｜BTC 目標 ${formatPriceUsd('BTC', freshDecision.coins.BTC.strikePrice)} / ETH 目標 ${formatPriceUsd('ETH', freshDecision.coins.ETH.strikePrice)}`;
      const res = trigger8hRolloverNotification({ title, body });
      if (!res.delivered) {
        const bannerPayload = {
          id: `rollover-${slotInfo.slotId}`,
          type: 'rollover',
          title,
          body,
          slotId: slotInfo.slotId,
        };
        if (typeof onShowDualBanner === 'function') {
          onShowDualBanner(bannerPayload);
        } else {
          setLocalBanner(bannerPayload);
        }
      }
    }
  }, [
    slotInfo.slotId,
    slotInfo.roundLabel,
    slotInfo.elapsedMs,
    dualState.autoDecision,
    prices,
    portfolio,
    radarEvents,
    liveAvailableCash,
    liveAutoDecision.regimeId,
    liveAutoDecision.coins.BTC.gapQty,
    liveAutoDecision.coins.ETH.gapQty,
    liveAutoDecision.coins.ETH.strikePrice,
    onShowDualBanner,
  ]);

  // 5-minute pre-rollover notification (standalone fallback when not hosted inside App.jsx)
  useEffect(() => {
    if (typeof onShowDualBanner === 'function') return;
    const auto = dualState.autoDecision || {};
    if (
      auto.notifyEnabled === false ||
      slotInfo.remainingMs <= 0 ||
      slotInfo.remainingMs > PRE_ROLLOVER_NOTIFY_MS ||
      auto.lastNotifiedPreWindow === slotInfo.slotId ||
      !claimNotificationSlot(`pre:${slotInfo.slotId}`)
    ) {
      return;
    }

    skipNextCloudNotifyRef.current = true;
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastNotifiedPreWindow: slotInfo.slotId,
      },
    }));

    const minsLeft = Math.max(1, Math.ceil(slotInfo.remainingMs / 60000));
    const title = `⏰ 距離 8H 雙幣換倉節點（${slotInfo.nextNodeLabel}）剩餘約 ${minsLeft} 分鐘`;
    const body = '請準備結算本輪 8H 雙幣並檢視下一輪自動點位建議';
    const res = trigger8hRolloverNotification({ title, body });
    if (!res.delivered) {
      setLocalBanner({
        id: `pre-${slotInfo.slotId}`,
        type: 'pre-rollover',
        title,
        body,
        slotId: slotInfo.slotId,
      });
    }
  }, [
    slotInfo.slotId,
    slotInfo.nextNodeLabel,
    slotInfo.remainingMs,
    dualState.autoDecision,
    onShowDualBanner,
  ]);

  const activeDecision = dualState.autoDecision?.recommendation || liveAutoDecision;
  const notifyEnabled = dualState.autoDecision?.notifyEnabled !== false;

  const handleManualReevaluate = () => {
    const evalNowMs = Date.now();
    const curSlot = getNext8hSettlementSlot(evalNowMs);
    const fresh = compute8hAutoDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalNowMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        lastEvaluatedWindow: curSlot.slotId,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(`已完成本輪自動點位重新判定（${fresh.regimeLabel}｜${curSlot.roundLabel}）`);
  };

  const handleToggleNotify = async () => {
    const nextEnabled = !notifyEnabled;
    if (nextEnabled && isBrowserNotificationSupported() && Notification.permission === 'default') {
      try {
        const perm = await Notification.requestPermission();
        setNotifyPerm(perm);
      } catch {
        setNotifyPerm('denied');
      }
    } else if (isBrowserNotificationSupported()) {
      setNotifyPerm(Notification.permission);
    } else {
      setNotifyPerm('unsupported');
    }

    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        notifyEnabled: nextEnabled,
      },
    }));

    if (!nextEnabled) {
      showToast('已關閉 8H 換倉通知');
    } else if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
      const bannerPayload = {
        id: `info-${slotInfo.slotId}`,
        type: 'rollover',
        title: '🔔 8H 換倉通知已開啟（介面頂部提示條備援模式）',
        body: '目前環境未授權或無原生桌面通知，將於換倉前 5 分鐘與整點判定時顯示頂部高亮提示條。',
        slotId: slotInfo.slotId,
      };
      if (typeof onShowDualBanner === 'function') {
        onShowDualBanner(bannerPayload);
      } else {
        setLocalBanner(bannerPayload);
      }
      showToast('已開啟 8H 換倉通知（將以介面頂部高亮提示條提醒）');
    } else {
      showToast('已開啟 8H 換倉瀏覽器通知（整點判定／換倉前 5 分鐘提醒）');
    }
  };

  const handleToggleEthDeepWater = () => {
    const nextOverride = !Boolean(dualState.autoDecision?.ethUseDeepWater);
    const evalNowMs = Date.now();
    const curSlot = getNext8hSettlementSlot(evalNowMs);
    const fresh = compute8hAutoDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalNowMs,
      ethUseDeepWater: nextOverride,
    });
    setDualState((prev) => ({
      ...prev,
      autoDecision: {
        ...(prev.autoDecision || {}),
        ethUseDeepWater: nextOverride,
        lastEvaluatedWindow: curSlot.slotId,
        lastEvaluatedAt: fresh.evaluatedAt,
        recommendation: fresh,
      },
    }));
    showToast(
      nextOverride
        ? 'ETH 建議點位已一鍵切換至 $1,558 深水檔'
        : `ETH 建議點位已切回支撐區 (${formatPriceUsd('ETH', fresh.coins.ETH.strikePrice)})`
    );
  };

  const handleApplyAndOpenAutoDecision = () => {
    const btcRec = activeDecision.coins.BTC;
    const ethRec = activeDecision.coins.ETH;
    const nowIso = new Date().toISOString();
    const curSlot = getNext8hSettlementSlot(Date.now());
    const existingRecords = Array.isArray(dualState.records) ? dualState.records : [];
    const openedList = [];
    const skippedList = [];

    for (const rec of [btcRec, ethRec]) {
      if (rec.principalUsd > 0 && rec.strikePrice > 0) {
        const alreadyOpenSame = existingRecords.some(
          (r) =>
            r.outcome === 'open' &&
            r.nodeLabel === curSlot.slotId &&
            r.symbol === rec.symbol &&
            Math.abs(Number(r.principalUsd) - rec.principalUsd) < 0.01 &&
            Math.abs(Number(r.targetPrice) - rec.strikePrice) < 0.01
        );
        if (alreadyOpenSame) {
          skippedList.push(rec.symbol);
        } else {
          openedList.push(rec.symbol);
        }
      }
    }

    setDualState((prev) => {
      const nextRecords = [...(prev.records || [])];
      const nextState = { ...prev };

      for (const rec of [ethRec, btcRec]) {
        const sym = rec.symbol;
        const key = sym.toLowerCase();
        const nextTier = rec.isDeepWater ? 'deepwater' : 'custom';

        nextState[key] = {
          ...(prev[key] || createDefaultCoinConfig(sym)),
          principalMode: 'custom',
          customPrincipalUsd: rec.principalUsd > 0 ? String(rec.principalUsd) : '0',
          tier: nextTier,
          targetPrice: rec.strikePrice,
          aprPct: rec.suggestedAprPct,
        };

        if (rec.principalUsd > 0 && rec.strikePrice > 0) {
          const alreadyOpenSame = nextRecords.some(
            (r) =>
              r.outcome === 'open' &&
              r.nodeLabel === curSlot.slotId &&
              r.symbol === sym &&
              Math.abs(Number(r.principalUsd) - rec.principalUsd) < 0.01 &&
              Math.abs(Number(r.targetPrice) - rec.strikePrice) < 0.01
          );
          if (!alreadyOpenSame) {
            const rate8h = (rec.suggestedAprPct / 100) * (ROUND_HOURS / HOURS_PER_YEAR);
            const estInterest8h = rec.principalUsd * rate8h;
            const acqQty = (rec.principalUsd + estInterest8h) / rec.strikePrice;
            const effEntry = acqQty > 0 ? rec.principalUsd / acqQty : 0;

            nextRecords.unshift({
              id: `di-${sym.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              symbol: sym,
              nodeLabel: curSlot.slotId,
              roundLabel: curSlot.roundLabel,
              openedAt: nowIso,
              settledAt: '',
              dateKey: curSlot.taipeiDateKey,
              outcome: 'open',
              principalUsd: round2(rec.principalUsd),
              targetPrice: rec.strikePrice,
              aprPct: rec.suggestedAprPct,
              earnedInterestUsd: Number(estInterest8h.toFixed(6)),
              acquiredQty: Number(acqQty.toFixed(8)),
              effectiveEntryPrice: Number(effEntry.toFixed(4)),
              syncedToPortfolio: false,
              portfolioSyncRefId: null,
              note: `8H 自動決策 (${activeDecision.regimeLabel})`,
            });
          }
        }
      }

      return {
        ...nextState,
        records: nextRecords.slice(0, RECORDS_CAP),
      };
    });

    if (openedList.length > 0) {
      showToast(
        `已套用點位並寫入 ${openedList.join(' + ')} 本輪進行中紀錄（${curSlot.roundLabel}）`
      );
    } else if (skippedList.length > 0) {
      showToast(`已套用點位至試算器；${skippedList.join(' + ')} 本輪相同條件紀錄已存在`);
    } else {
      showToast('已套用目標價至試算器（因可用現金保留 $600 定投或缺口為 0，本輪投入 $0）');
    }
  };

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
    if (
      !window.confirm(
        `確定刪除這筆 ${record.symbol} (${record.roundLabel || record.nodeLabel}) 紀錄嗎？\n（若已同步至實盤帳本，將保留帳本既有交易明細，僅移除雙幣追蹤紀錄）`
      )
    ) {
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
    activeDecision.coins.BTC.principalUsd > 0 || activeDecision.coins.ETH.principalUsd > 0;

  return (
    <div className="space-y-4">
      {/* Standalone Fallback Banner (when rendered without App.jsx banner handler) */}
      {effectiveStandaloneBanner && (
        <div
          className="rounded-2xl px-4 py-3 border flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.14)',
            borderColor: 'rgba(245, 158, 11, 0.45)',
          }}
        >
          <div className="flex items-start gap-2">
            <BellRing className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <div className="font-bold">{effectiveStandaloneBanner.title}</div>
              <div style={{ color: 'var(--text-secondary)' }}>{effectiveStandaloneBanner.body}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocalBanner(null);
              onDismissDualBanner?.();
            }}
            className="p-1 rounded-lg hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 0. 🤖 本輪 8H 自動決策看板 */}
      <div
        className="cws-card rounded-2xl p-4 sm:p-5 space-y-4 border-2"
        style={{
          borderColor:
            activeDecision.regimeId === 'event_alert'
              ? 'rgba(244, 63, 94, 0.5)'
              : activeDecision.regimeId === 'oversold_dip'
              ? 'rgba(245, 158, 11, 0.5)'
              : 'var(--border-strong)',
        }}
      >
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs sm:text-sm font-bold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Bot className="w-4 h-4" />
              🤖 本輪 8H 自動決策看板（{slotInfo.roundLabel} 場次）
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                REGIME_BADGE_STYLE[activeDecision.regimeId] || REGIME_BADGE_STYLE.range_yield
              }`}
            >
              {activeDecision.regimeLabel}
            </span>
            <span className="cws-elevated px-2.5 py-1 rounded-lg text-[11px] font-num font-semibold">
              缺口動用比例 {activeDecision.deployRatioPct}%
            </span>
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
              title={
                notifyPerm === 'granted'
                  ? '已授權瀏覽器通知：換倉前 5 分鐘與整點判定自動推送'
                  : '不支援或未授權原生通知時，將於介面頂部顯示高亮提示條'
              }
            >
              {notifyEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>8H 換倉通知：{notifyEnabled ? '開' : '關'}</span>
              {notifyEnabled && (
                <span className="text-[10px] opacity-80">
                  ({notifyPerm === 'granted' ? '桌面通知' : '頂部提示條'})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleManualReevaluate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold cws-elevated border hover:opacity-85"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>重新判定</span>
            </button>
          </div>
        </div>

        {/* Status & Macro Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] cws-elevated rounded-xl px-3 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <span style={{ color: 'var(--text-secondary)' }}>
              下個重大總經事件：
              {nextMacroEvent ? (
                <strong
                  className="ml-1 font-num"
                  style={{ color: nextMacroEvent.isWithin24h ? 'var(--negative)' : 'var(--positive)' }}
                >
                  {nextMacroEvent.title}（
                  {nextMacroEvent.isActive
                    ? '進行中'
                    : `剩餘 ${nextMacroEvent.hoursAway.toFixed(1)} 小時`}
                  ）
                </strong>
              ) : (
                <strong className="ml-1" style={{ color: 'var(--positive)' }}>
                  無 24H 內 NFP / CPI / FOMC 事件
                </strong>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-num" style={{ color: 'var(--text-muted)' }}>
            <span>判定視窗：{dualState.autoDecision?.lastEvaluatedWindow || slotInfo.slotId}</span>
            <span>更新：{evalTimeLabel} CST</span>
          </div>
        </div>

        {/* BTC & ETH Suggested Strike + Principal Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DUAL_SYMBOLS.map((sym) => {
            const rec = activeDecision.coins[sym];
            const isEthSwitchable =
              sym === 'ETH' &&
              activeDecision.regimeId === 'range_yield' &&
              activeDecision.canSwitchEthToDeepWater;

            return (
              <div
                key={sym}
                className="cws-elevated rounded-xl p-3.5 space-y-2.5 border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-lg text-xs font-bold font-num"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {sym} 建議丟錢位置
                    </span>
                    <span className="text-xs font-num" style={{ color: 'var(--text-secondary)' }}>
                      現價 {formatPriceUsd(sym, rec.spot)}
                    </span>
                  </div>
                  <span
                    className="text-xs font-num font-bold"
                    style={{ color: rec.change24h >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    24H {rec.change24h >= 0 ? '+' : ''}
                    {rec.change24h.toFixed(2)}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      建議投入本金
                    </div>
                    <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--accent)' }}>
                      {fmtMoney(rec.principalUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      最佳低買目標價
                    </div>
                    <div className="font-num font-bold text-base mt-0.5">
                      {formatPriceUsd(sym, rec.strikePrice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      距現價折扣
                    </div>
                    <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--positive)' }}>
                      -{rec.discountPct.toFixed(2)}%
                    </div>
                  </div>
                </div>

                <div
                  className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  <span>
                    待補缺口：
                    <strong className="font-num ml-1" style={{ color: 'var(--text-secondary)' }}>
                      {maskValue(privacyMode, `${formatQty(sym, rec.gapQty)} ${sym}`)}
                    </strong>
                    <span className="ml-1.5">
                      (滿補需 {fmtMoney(rec.gapUsdAtStrike)})
                    </span>
                  </span>

                  {isEthSwitchable && (
                    <button
                      type="button"
                      onClick={handleToggleEthDeepWater}
                      className="px-2 py-0.5 rounded-lg font-semibold border transition hover:opacity-85"
                      style={
                        activeDecision.ethUseDeepWater
                          ? {
                              backgroundColor: 'var(--accent)',
                              color: 'var(--accent-contrast)',
                              borderColor: 'var(--accent)',
                            }
                          : {
                              backgroundColor: 'var(--bg-card)',
                              color: 'var(--accent)',
                              borderColor: 'var(--border-strong)',
                            }
                      }
                    >
                      {activeDecision.ethUseDeepWater
                        ? `已切 $1,558 深水檔（切回 ${formatPriceUsd('ETH', activeDecision.ethSupportStrike)}）`
                        : '一鍵切換至 $1,558 深水檔'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Capital Guardrail + Plain-Language Rationale + One-Click Apply */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="cws-elevated rounded-xl px-3 py-2 flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>幣安可用 USDT</span>
            <strong className="font-num" style={{ color: 'var(--positive)' }}>
              {fmtMoney(activeDecision.liveAvailableCash)}
            </strong>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>本輪合計建議投入</span>
            <strong className="font-num" style={{ color: 'var(--accent)' }}>
              {fmtMoney(activeDecision.totalAllocatedUsd)}
            </strong>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>
              保留定投續航（≥ {fmtMoney(DCA_RESERVE_USD, { decimals: 0 })}）
            </span>
            <strong className="font-num">
              {fmtMoney(activeDecision.remainingCashAfterUsd)}
            </strong>
          </div>
        </div>

        <div
          className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <strong className="mr-1.5" style={{ color: 'var(--text-primary)' }}>
            判定理由說明：
          </strong>
          {activeDecision.reasonText}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            套用後將自動更新下方 BTC/ETH 試算本金與買低目標價，並於執行帳本建立「進行中」紀錄。
          </span>
          <button
            type="button"
            disabled={!canApplyAnyOrder}
            onClick={handleApplyAndOpenAutoDecision}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Zap className="w-4 h-4" />
            <span>一鍵套用並寫入本輪紀錄</span>
          </button>
        </div>
      </div>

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
              <strong className="font-num">{fmtMoney(idleCash)}</strong>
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
                高波動警戒：24H 內有重大總經數據（強制深水線＋50% 資金控管）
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
              24H 總經雷達綠燈：未來 24 小時無 NFP / CPI / FOMC 等重大總經事件，可依折價紀律執行 8H 雙幣低買滾動（僅限 BTC &amp; ETH）。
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
              <div
                className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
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
                  <span
                    className="text-[11px] whitespace-nowrap font-num"
                    style={{ color: 'var(--text-muted)' }}
                  >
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
                    相對現價{' '}
                    {d.discountPct >= 0
                      ? `-${d.discountPct.toFixed(2)}%`
                      : `+${Math.abs(d.discountPct).toFixed(2)}%`}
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
                                backgroundColor: isRecommendedAlert
                                  ? 'var(--warning)'
                                  : 'var(--accent)',
                                color: 'var(--accent-contrast)',
                                borderColor: isRecommendedAlert
                                  ? 'var(--warning)'
                                  : 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--bg-elevated)',
                                color: isRiskyAlert
                                  ? 'var(--negative)'
                                  : 'var(--text-secondary)',
                                borderColor: isRecommendedAlert
                                  ? 'var(--warning)'
                                  : 'var(--border-subtle)',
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
                            aprPct:
                              e.target.value === ''
                                ? 0
                                : Math.max(0, Number(e.target.value) || 0),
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

                <div
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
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
                    <div
                      className="font-num font-bold text-sm mt-0.5"
                      style={{ color: 'var(--positive)' }}
                    >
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
                      style={{
                        color: d.netExcessVsFlex8h >= 0 ? 'var(--accent)' : 'var(--warning)',
                      }}
                    >
                      {fmtMoney(d.netExcessVsFlex8h, { signed: true, decimals: 2 })} / 輪
                    </div>
                    <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                      30D 利差 {fmtMoney(d.netExcessVsFlexMonthly, { signed: true, decimals: 2 })} (
                      {d.aprSpreadVsFlex >= 0 ? '+' : ''}
                      {d.aprSpreadVsFlex.toFixed(2)}% APR)
                    </div>
                  </div>
                </div>

                <div
                  className="pt-2 border-t space-y-1"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>
                      對比 0% 純掛限價單 (單輪 / 30D)
                    </span>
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
                      <span style={{ color: 'var(--text-muted)' }}>
                        達標進度變化（目標 {maskValue(privacyMode, String(d.targetGoal))}）
                      </span>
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
              先「記錄本輪開單」或於上方決策看板「一鍵套用並寫入本輪紀錄」，於 00:00 / 08:00 / 16:00 CST 結算時點擊「賺息續滾 USDT」或「行權接幣」，支援冪等自動或手動同步至實盤帳本。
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
            尚無符合條件的 8H 雙幣紀錄。請先在上方決策看板點「一鍵套用並寫入本輪紀錄」或手動「記錄本輪開單」。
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

                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 font-num"
                      style={{ color: 'var(--text-secondary)' }}
                    >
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
                          接幣 +
                          {maskValue(
                            privacyMode,
                            `${formatQty(rec.symbol, rec.acquiredQty)} ${rec.symbol}`
                          )}{' '}
                          @ 等效{' '}
                          {maskValue(
                            privacyMode,
                            formatPriceUsd(rec.symbol, rec.effectiveEntryPrice)
                          )}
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
