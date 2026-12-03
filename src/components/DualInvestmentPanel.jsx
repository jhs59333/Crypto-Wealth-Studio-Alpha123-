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
import {
  BINANCE_FLEX_APR,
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
  claimNotificationSlot,
  computeDailyDualDecision,
  createDefaultCoinConfig,
  createDefaultDualInvestState,
  ensureBuyLowStrike,
  floor2,
  floorToTick,
  getDailySettlementSlot,
  getTickSize,
  isBrowserNotificationSupported,
  isLivePriceSource,
  normalizeDualInvestState,
  readDualInvestState,
  round2,
  settleDualInvestRecord,
  triggerDailyRolloverNotification,
} from '../utils/dualInvestEngine';

export {
  DUAL_INVEST_STORAGE_KEY,
  createDefaultDualInvestState,
  getDailySettlementSlot,
  normalizeDualInvestState,
};

export function DualInvestCountdownBadge() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const slot = getDailySettlementSlot(nowMs);
  return (
    <span
      className="font-num text-[11px] px-1.5 py-0.5 rounded-md border"
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--accent)',
      }}
      title={`${slot.activeCountdownLabel} (${slot.activeNodeLabel})｜可申購：${slot.targetSettlementDisplay}`}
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
  nowMsOverride,
}) {
  const [dualState, setDualState] = useState(readDualInvestState);
  const [nowMs, setNowMs] = useState(() =>
    Number.isFinite(Number(nowMsOverride)) ? Number(nowMsOverride) : Date.now()
  );
  const [feedbackToast, setFeedbackToast] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState('all'); // 'all' | 'open' | 'settled'
  const [localBanner, setLocalBanner] = useState(null);
  const [notifyPerm, setNotifyPerm] = useState(() =>
    isBrowserNotificationSupported() ? Notification.permission : 'unsupported'
  );
  const mountedRef = useRef(false);
  const skipNextLocalPersistRef = useRef(false);
  const skipNextCloudNotifyRef = useRef(false);

  const hasNowOverride = Number.isFinite(Number(nowMsOverride));
  const effectiveNowMs = hasNowOverride ? Number(nowMsOverride) : nowMs;
  const fmtMoney = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    if (hasNowOverride) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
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

  const slotInfo = useMemo(() => getDailySettlementSlot(effectiveNowMs), [effectiveNowMs]);
  const minuteBucket = Math.floor(effectiveNowMs / 60000);

  const fallbackPriceMap = useMemo(() => {
    const out = {};
    for (const c of COINS_CONFIG) {
      out[c.symbol] = Number(c.fallbackPrice || 0);
    }
    return out;
  }, []);

  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);
  const customAprs = useMemo(
    () => ({
      BTC: Number.isFinite(Number(dualState.btc?.aprPct))
        ? Number(dualState.btc.aprPct)
        : DEFAULT_REFERENCE_APR,
      ETH: Number.isFinite(Number(dualState.eth?.aprPct))
        ? Number(dualState.eth.aprPct)
        : DEFAULT_REFERENCE_APR,
    }),
    [dualState.btc?.aprPct, dualState.eth?.aprPct]
  );

  const liveAutoDecision = useMemo(
    () =>
      computeDailyDualDecision({
        prices,
        portfolio,
        radarEvents,
        nowMs: hasNowOverride ? effectiveNowMs : minuteBucket * 60000,
        ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
        customAprs,
      }),
    [
      prices,
      portfolio,
      radarEvents,
      hasNowOverride,
      effectiveNowMs,
      minuteBucket,
      dualState.autoDecision?.ethUseDeepWater,
      customAprs,
    ]
  );

  // Auto-evaluate when crossing 16:00 CST settlement cycle, midnight target date, or live state shift
  useEffect(() => {
    if (hasNowOverride) return;
    const auto = dualState.autoDecision || {};
    const stored = auto.recommendation;
    const cycleChanged = auto.lastEvaluatedSettlementDate !== slotInfo.cycleDateKey || !stored;
    const targetDateChanged =
      stored && stored.settlementDateKey !== slotInfo.targetSettlementDateKey;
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
      !nextWarnChanged &&
      !aprDrifted &&
      !strikeDrifted &&
      !principalDrifted &&
      !spotInvalidOrDrifted
    ) {
      return;
    }

    const prevCycleDate = auto.lastEvaluatedSettlementDate;
    const evalMs = Date.now();
    const freshDecision = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalMs,
      ethUseDeepWater: Boolean(auto.ethUseDeepWater),
      customAprs,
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
      const body = `${freshDecision.regimeLabel}｜BTC 目標 ${formatPriceUsd('BTC', freshDecision.coins.BTC.strikePrice)} / ETH 目標 ${formatPriceUsd('ETH', freshDecision.coins.ETH.strikePrice)}`;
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
    customAprs,
    onShowDualBanner,
  ]);

  // 15:50 CST pre-rollover reminder (standalone fallback when not hosted inside App.jsx)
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
    const body = `請準備結算今日 16:00 雙幣，並檢視下一輪（${slotInfo.targetSettlementDisplay}）點位建議`;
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
    slotInfo.cycleDateKey,
    slotInfo.targetSettlementDisplay,
    slotInfo.activeRemainingMs,
    dualState.autoDecision,
    onShowDualBanner,
  ]);

  const activeDecision = liveAutoDecision;
  const notifyEnabled = dualState.autoDecision?.notifyEnabled !== false;
  const currentMacroAlert = activeDecision.currentRoundMacroEvent || null;
  const nextRoundMacroWarning = activeDecision.nextRoundMacroWarning || null;
  const nextMacroEvent = activeDecision.nextMacro || null;

  const handleManualReevaluate = () => {
    const evalNowMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalNowMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalNowMs,
      ethUseDeepWater: Boolean(dualState.autoDecision?.ethUseDeepWater),
      customAprs,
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
    showToast(`已完成本輪 1 天期點位重算（${fresh.regimeLabel}｜${curSlot.targetSettlementLabel}）`);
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
      showToast('已關閉每日 15:50 CST 換倉提醒');
    } else if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
      const bannerPayload = {
        id: `info-${slotInfo.cycleDateKey}`,
        type: 'rollover',
        title: '🔔 每日 15:50 CST 換倉提醒已開啟（介面頂部提示條備援模式）',
        body: '目前環境未授權或無原生桌面通知，將於每日 15:50 CST 換倉前與 16:00 結算重算時顯示頂部高亮提示條。',
        settlementDate: slotInfo.cycleDateKey,
      };
      if (typeof onShowDualBanner === 'function') {
        onShowDualBanner(bannerPayload);
      } else {
        setLocalBanner(bannerPayload);
      }
      showToast('已開啟每日 15:50 CST 換倉提醒（頂部提示條模式）');
    } else {
      showToast('已開啟每日 15:50 CST 換倉瀏覽器通知（15:50 提醒／16:00 自動重算）');
    }
  };

  const handleToggleEthDeepWater = () => {
    const nextOverride = !Boolean(dualState.autoDecision?.ethUseDeepWater);
    const evalNowMs = hasNowOverride ? effectiveNowMs : Date.now();
    const curSlot = getDailySettlementSlot(evalNowMs);
    const fresh = computeDailyDualDecision({
      prices,
      portfolio,
      radarEvents,
      nowMs: evalNowMs,
      ethUseDeepWater: nextOverride,
      customAprs,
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
        ? 'ETH 建議點位已一鍵切換至 $1,555（對齊 $1,558 深水刻度）'
        : `ETH 建議點位已切回盤口刻度 (${formatPriceUsd('ETH', fresh.coins.ETH.strikePrice)})`
    );
  };

  const handleApplyAndOpenAutoDecision = () => {
    const btcRec = activeDecision.coins.BTC;
    const ethRec = activeDecision.coins.ETH;
    const nowIso = hasNowOverride
      ? new Date(effectiveNowMs).toISOString()
      : new Date().toISOString();
    const settlementLabel = activeDecision.settlementLabel || slotInfo.targetSettlementLabel;
    const settlementDateKey = activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey;
    const existingRecords = Array.isArray(dualState.records) ? dualState.records : [];
    const openedList = [];
    const skippedList = [];

    for (const rec of [btcRec, ethRec]) {
      if (rec.principalUsd >= MIN_ORDER_USD && rec.strikePrice > 0 && rec.strikePrice < rec.spot) {
        const alreadyOpenSame = existingRecords.some(
          (r) =>
            r.outcome === 'open' &&
            (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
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
          customPrincipalUsd: rec.principalUsd >= MIN_ORDER_USD ? String(rec.principalUsd) : '0',
          tier: nextTier,
          targetPrice: rec.strikePrice,
          aprPct: rec.suggestedAprPct,
        };

        if (rec.principalUsd >= MIN_ORDER_USD && rec.strikePrice > 0 && rec.strikePrice < rec.spot) {
          const alreadyOpenSame = nextRecords.some(
            (r) =>
              r.outcome === 'open' &&
              (r.settlementTime === settlementLabel || r.nodeLabel === settlementLabel) &&
              r.symbol === sym &&
              Math.abs(Number(r.principalUsd) - rec.principalUsd) < 0.01 &&
              Math.abs(Number(r.targetPrice) - rec.strikePrice) < 0.01
          );
          if (!alreadyOpenSame) {
            const rate1d = (rec.suggestedAprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
            const estInterest1d = rec.principalUsd * rate1d;
            const acqQty = (rec.principalUsd + estInterest1d) / rec.strikePrice;
            const effEntry = acqQty > 0 ? rec.principalUsd / acqQty : 0;

            nextRecords.unshift({
              id: `di-${sym.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              symbol: sym,
              nodeLabel: settlementLabel,
              roundLabel: '1 天期 (16:00 CST 結算)',
              settlementTime: settlementLabel,
              tenorDays: TENOR_DAYS,
              migratedFrom8h: false,
              openedAt: nowIso,
              settledAt: '',
              dateKey: settlementDateKey,
              outcome: 'open',
              principalUsd: round2(rec.principalUsd),
              targetPrice: rec.strikePrice,
              aprPct: rec.suggestedAprPct,
              earnedInterestUsd: Number(estInterest1d.toFixed(6)),
              acquiredQty: Number(acqQty.toFixed(8)),
              effectiveEntryPrice: Number(effEntry.toFixed(4)),
              syncedToPortfolio: false,
              portfolioSyncRefId: null,
              note: `每日 16:00 自動決策 (${activeDecision.regimeLabel})`,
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
        `已套用點位並記錄 ${openedList.join(' + ')} 本輪申購（${settlementLabel} · 1 天期）`
      );
    } else if (skippedList.length > 0) {
      showToast(`已套用點位至試算器；${skippedList.join(' + ')} 本輪相同條件申購紀錄已存在`);
    } else {
      showToast('已套用參考目標價；因保留定投預備金或低於 $10 門檻，本輪建議跳過申購');
    }
  };

  const rawPendingBtc = Math.max(0, Number(pendingOrdersSummary?.BTC?.pendingTotalUsd) || 0);
  const rawPendingEth = Math.max(0, Number(pendingOrdersSummary?.ETH?.pendingTotalUsd) || 0);
  const rawPendingTotal = rawPendingBtc + rawPendingEth;

  const scaledPending = useMemo(() => {
    const cap = Math.max(0, floor2(liveAvailableCash - DCA_RESERVE_USD));
    if (rawPendingTotal <= cap && rawPendingTotal >= 0) {
      return {
        BTC: round2(rawPendingBtc),
        ETH: round2(rawPendingEth),
        isScaled: false,
      };
    }
    if (cap <= 0 || rawPendingTotal <= 0) {
      return { BTC: 0, ETH: 0, isScaled: rawPendingTotal > 0 };
    }
    const scale = cap / rawPendingTotal;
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
      const tickSize = getTickSize(sym);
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
          const baseDeep = corridorLow > 0 ? corridorLow : lowestPending;
          effTarget = ensureBuyLowStrike(baseDeep, spot, tickSize, sym);
        } else if (TIER_META[cfg.tier]?.discountRate) {
          effTarget = ensureBuyLowStrike(
            spot * (1 - TIER_META[cfg.tier].discountRate),
            spot,
            tickSize,
            sym
          );
        } else {
          effTarget = ensureBuyLowStrike(spot * 0.982, spot, tickSize, sym);
        }
      }

      const apr = Math.max(0, Number(cfg.aprPct) || 0);
      const discountPct = spot > 0 && effTarget > 0 ? ((spot - effTarget) / spot) * 100 : 0;
      const isTargetAboveSpot = spot > 0 && effTarget >= spot;
      const isTickAligned = effTarget > 0 && Math.abs(effTarget % tickSize) < 1e-6;

      // 1-Day Binance Dual Investment Formula: principal * (APR / 100) * (1 / 365)
      const rate1d = (apr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
      const estInterest1d = principal * rate1d;
      const monthlyEstInterest = estInterest1d * ROUNDS_PER_MONTH;
      const monthlyCompoundInterest =
        principal > 0 ? principal * (Math.pow(1 + rate1d, ROUNDS_PER_MONTH) - 1) : 0;

      const flex1d = principal * (BINANCE_FLEX_APR / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
      const flexMonthly = flex1d * ROUNDS_PER_MONTH;
      const netExcessVsFlex1d = estInterest1d - flex1d;
      const netExcessVsFlexMonthly = monthlyEstInterest - flexMonthly;
      const aprSpreadVsFlex = apr - BINANCE_FLEX_APR;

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
        alignedCorridorTick: floorToTick(corridorLow, tickSize),
        lowestPending,
        pendingOrders,
        principal,
        effTarget,
        apr,
        discountPct,
        isTargetAboveSpot,
        isTickAligned,
        estInterest1d,
        monthlyEstInterest,
        monthlyCompoundInterest,
        flex1d,
        flexMonthly,
        netExcessVsFlex1d,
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
  const deployableCashCap = Math.max(0, floor2(liveAvailableCash - DCA_RESERVE_USD));
  const exceedsLiveCash = totalAllocated > deployableCashCap + 0.01;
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
      const baseDeep = d.corridorLow > 0 ? d.corridorLow : d.lowestPending;
      nextTarget = ensureBuyLowStrike(baseDeep, d.spot, d.tickSize, sym);
    } else if (d.spot > 0 && meta.discountRate) {
      nextTarget = ensureBuyLowStrike(d.spot * (1 - meta.discountRate), d.spot, d.tickSize, sym);
    }
    updateCoinConfig(sym, {
      tier: tierId,
      targetPrice: nextTarget,
      aprPct: meta.defaultApr[sym],
    });
  };

  const applyOrderChip = (sym, limitPrice) => {
    const tick = getTickSize(sym);
    const spot = coinData[sym]?.spot || 0;
    const aligned = ensureBuyLowStrike(Number(limitPrice), spot, tick, sym);
    updateCoinConfig(sym, {
      tier: 'deepwater',
      targetPrice: aligned,
      aprPct: TIER_META.deepwater.defaultApr[sym],
    });
  };

  const syncRecordToPortfolio = (record) => {
    if (!record || record.outcome === 'open' || record.syncedToPortfolio === true) return;
    if (typeof onApplyPortfolioUpdate !== 'function') return;

    const interestUsd = Number(record.earnedInterestUsd || 0);
    const principalUsd = Number(record.principalUsd || 0);
    const acqQty = Number(record.acquiredQty || 0);
    if (record.outcome === 'interest' && interestUsd <= 0) return;
    if (record.outcome === 'exercised' && (principalUsd <= 0 || acqQty <= 0)) return;

    onApplyPortfolioUpdate((prev) =>
      applyDualSettlementToPortfolio(prev, record, slotInfo.todayDateKey)
    );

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
    if (d.principal < MIN_ORDER_USD || d.effTarget <= 0) {
      showToast(`${sym} 投入本金須 ≥ $${MIN_ORDER_USD} USDT 且買低目標價須大於 0`);
      return;
    }
    if (d.isTargetAboveSpot) {
      showToast(`${sym} 低買目標價不可高於或等於現價 (${formatPriceUsd(sym, d.spot)})`);
      return;
    }
    const tierLabel = TIER_META[d.cfg.tier]?.label || '自訂';
    const newRec = {
      id: `di-${sym.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol: sym,
      nodeLabel: slotInfo.targetSettlementLabel,
      roundLabel: '1 天期 (16:00 CST 結算)',
      settlementTime: slotInfo.targetSettlementLabel,
      tenorDays: TENOR_DAYS,
      migratedFrom8h: false,
      openedAt: new Date().toISOString(),
      settledAt: '',
      dateKey: slotInfo.targetSettlementDateKey,
      outcome: 'open',
      principalUsd: round2(d.principal),
      targetPrice: d.effTarget,
      aprPct: d.apr,
      earnedInterestUsd: Number(d.estInterest1d.toFixed(6)),
      acquiredQty: Number(d.acquiredQty.toFixed(8)),
      effectiveEntryPrice: Number(d.effectiveEntryPrice.toFixed(4)),
      syncedToPortfolio: false,
      portfolioSyncRefId: null,
      note: `${sym} 1 天期雙幣 (${tierLabel})`,
    };
    setDualState((prev) => ({
      ...prev,
      records: [newRec, ...(prev.records || [])].slice(0, RECORDS_CAP),
    }));
    showToast(`已記錄 ${sym} 本輪 1 天期申購（${slotInfo.targetSettlementLabel} 結算）`);
  };

  const handleSettleRecord = (record, outcome) => {
    if (!record || record.outcome !== 'open') return;
    const sym = record.symbol;
    const settledRec = settleDualInvestRecord(record, outcome, new Date().toISOString());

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
        `確定刪除這筆 ${record.symbol} (${record.settlementTime || record.roundLabel || record.nodeLabel}) 紀錄嗎？\n（若已同步至實盤帳本，將保留帳本既有交易明細，僅移除雙幣追蹤紀錄）`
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
      r.settlementTime || r.roundLabel || r.nodeLabel,
      r.tenorDays || TENOR_DAYS,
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
      'dateKey,settlementTime,tenorDays,symbol,outcome,principalUsd,targetPrice,aprPct,earnedInterestUsd,acquiredQty,effectiveEntryPrice,syncStatus,note';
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
          const val = Number(r.earnedInterestUsd);
          totalUsdtInterest += Number.isFinite(val) ? val : 0;
        } else if (r.outcome === 'exercised') {
          const q = Number(r.acquiredQty);
          if (Number.isFinite(q)) {
            if (r.symbol === 'BTC') btcAcquired += q;
            if (r.symbol === 'ETH') ethAcquired += q;
          }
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
    activeDecision.coins.BTC.principalUsd >= MIN_ORDER_USD ||
    activeDecision.coins.ETH.principalUsd >= MIN_ORDER_USD;

  return (
    <div className="space-y-4">
      {/* Standalone Fallback Banner */}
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

      {/* 0. 🤖 每日 16:00 雙幣自動決策看板 */}
      <div
        className="cws-card rounded-2xl p-4 sm:p-5 space-y-4 border-2"
        style={{
          borderColor:
            activeDecision.regimeId === 'event_alert'
              ? 'rgba(244, 63, 94, 0.55)'
              : activeDecision.regimeId === 'oversold_dip'
              ? 'rgba(245, 158, 11, 0.55)'
              : nextRoundMacroWarning
              ? 'rgba(234, 179, 8, 0.5)'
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
              🤖 每日 16:00 雙幣自動決策看板
            </span>
            <span className="cws-elevated px-2.5 py-1 rounded-lg text-xs font-num font-bold">
              {activeDecision.settlementDisplay}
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
                  ? '已授權瀏覽器通知：每日 15:50 CST 換倉提醒與 16:00 自動重算'
                  : '不支援或未授權原生通知時，將於介面頂部顯示高亮提示條'
              }
            >
              {notifyEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>每日 15:50 CST 換倉提醒：{notifyEnabled ? '開' : '關'}</span>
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
              <span>重算點位</span>
            </button>
          </div>
        </div>

        {/* Settlement Distinction & Macro Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] cws-elevated rounded-xl px-3 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <span style={{ color: 'var(--text-secondary)' }}>
              目前盤口可申購結算日：
              <strong className="ml-1 font-num" style={{ color: 'var(--accent)' }}>
                {activeDecision.settlementDisplay}
              </strong>
              <span className="ml-1 opacity-80">({slotInfo.subscribableHint})</span>
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              進行中單據倒數（{slotInfo.activeCountdownLabel}）：
              <strong className="ml-1 font-num" style={{ color: 'var(--warning)' }}>
                {slotInfo.countdownText}
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-num" style={{ color: 'var(--text-muted)' }}>
            <span>已判定週期：{dualState.autoDecision?.lastEvaluatedSettlementDate || slotInfo.cycleDateKey}</span>
            <span>更新：{evalTimeLabel} CST</span>
          </div>
        </div>

        {/* Scenario A / Scenario B Lock-Window Macro Banners */}
        {currentMacroAlert && (
          <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-500/45 space-y-1 text-xs">
            <div className="font-bold text-rose-300 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                🚨 本輪跨重大數據警戒：鎖倉區間 [now, {activeDecision.settlementLabel} + 2H] 跨過「
                {currentMacroAlert.title}」（{currentMacroAlert.twTime} CST · {currentMacroAlert.countdownText}）
              </span>
            </div>
            <div className="text-[11px] text-rose-200/90">
              強制退守幣安深水刻度檔位（BTC $250 / ETH $5），並將本輪倉位縮減至待補缺口資金的{' '}
              {activeDecision.deployRatioPct}%。
            </div>
          </div>
        )}

        {!currentMacroAlert && nextRoundMacroWarning && (
          <div className="rounded-xl p-3 bg-amber-500/15 border border-amber-500/45 space-y-1 text-xs">
            <div className="font-bold text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{nextRoundMacroWarning.message}</span>
            </div>
            <div className="text-[11px] text-amber-200/90">
              本輪於 {activeDecision.settlementLabel} 安全結算（早於「{nextRoundMacroWarning.title}」
              {nextRoundMacroWarning.twTime} CST 公布時間），因此本輪維持正常策略不誤降倉。
            </div>
          </div>
        )}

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
                      {sym} 1 天期建議（${rec.tickSize} 刻度）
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

                {rec.isSkipped ? (
                  <div className="rounded-lg px-3 py-2 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 font-semibold">
                    {rec.skipReason || '現金保留給定投／本輪建議跳過'}
                  </div>
                ) : null}

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      建議申購 USDT
                    </div>
                    <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--accent)' }}>
                      {rec.isSkipped ? maskValue(privacyMode, '跳過 ($0)') : fmtMoney(rec.principalUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      目標價（${rec.tickSize} 倍數）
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

                  {!rec.isSkipped && (
                    <span className="font-num" style={{ color: 'var(--positive)' }}>
                      1D 參考息 +{fmtMoney(rec.estInterest1d, { decimals: 2 })} ({rec.suggestedAprPct}% APR)
                    </span>
                  )}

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
                        ? `已切 $1,555 深水檔（切回 ${formatPriceUsd('ETH', activeDecision.ethSupportStrike)}）`
                        : '一鍵切換至 $1,555 深水檔'}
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
            <span style={{ color: 'var(--text-muted)' }}>本輪合計建議申購</span>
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
            判定白話說明：
          </strong>
          {activeDecision.reasonText}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            套用後將自動更新下方 BTC/ETH 試算本金與目標價，並於執行帳本建立「進行中（1 天期）」紀錄（最低申購 {fmtMoney(MIN_ORDER_USD, { decimals: 0 })}）。
          </span>
          <button
            type="button"
            disabled={!canApplyAnyOrder}
            onClick={handleApplyAndOpenAutoDecision}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Zap className="w-4 h-4" />
            <span>一鍵套用並記錄本輪申購</span>
          </button>
        </div>
      </div>

      {/* 1. Daily 16:00 Countdown & Macro Status Strip */}
      <div className="cws-card rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Clock className="w-3.5 h-3.5" />
              可申購結算日：{slotInfo.targetSettlementDisplay}
            </span>
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {slotInfo.activeCountdownLabel}（<strong className="font-num">{slotInfo.activeNodeLabel}</strong>）：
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

        {!currentMacroAlert && !nextRoundMacroWarning && (
          <div
            className="rounded-xl px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 cws-elevated"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
              鎖倉區間綠燈：本輪（{slotInfo.targetSettlementLabel} + 2H）與下一輪結算前均無 NFP / CPI / PCE / FOMC 重大總經數據衝擊。
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              結算基準：每日 16:00 CST（1 天期 · 盤口刻度 BTC $250 / ETH $5）
            </span>
          </div>
        )}

        {scaledPending.isScaled && (
          <div className="rounded-xl px-3 py-2 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-300">
            注意：目前 BTC+ETH 待掛深水資金（{fmtMoney(rawPendingTotal)}）大於扣除定投保留金後可動用額度（{fmtMoney(deployableCashCap)}），動態預設本金已按比例縮放以守住定投保留金。
          </div>
        )}

        {exceedsLiveCash && (
          <div className="rounded-xl px-3 py-2 text-xs bg-rose-500/15 border border-rose-500/35 text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              BTC + ETH 配置本金合計（{fmtMoney(totalAllocated)}）已超過扣除定投保留金後的可動用現金上限（{fmtMoney(deployableCashCap)}），請下調自訂金額以保留日常定投續航。
            </span>
          </div>
        )}

        {feedbackToast && (
          <div className="rounded-xl px-3 py-2 text-xs font-semibold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
            ✓ {feedbackToast}
          </div>
        )}
      </div>

      {/* 2. Dual BTC & ETH Interactive 1-Day Calculator Cards */}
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
                    {sym} / USDT · 1 天期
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
                {d.principal > 0 && d.principal < MIN_ORDER_USD && (
                  <div className="text-[11px] text-amber-300 font-semibold">
                    ⚠ 低於幣安雙幣最低申購額（$10 USDT），現金保留給定投／本輪建議跳過
                  </div>
                )}
              </div>

              {/* Target Price & Preset Pills */}
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    買低目標價 (USDT · 每 ${d.tickSize} 一檔)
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
                    深水線 ({formatPriceUsd(sym, d.alignedCorridorTick)})
                  </button>

                  {['conservative', 'balanced', 'aggressive'].map((tierId) => {
                    const meta = TIER_META[tierId];
                    const isSelected = d.cfg.tier === tierId;
                    const isRecommendedAlert = Boolean(currentMacroAlert) && tierId === 'conservative';
                    const isRiskyAlert = Boolean(currentMacroAlert) && tierId === 'aggressive';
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
                            ? '本輪跨重大數據警戒推薦檔位'
                            : isRiskyAlert
                            ? '本輪跨重大數據期間此檔位風險偏高'
                            : `1 天期參考 APR ${meta.hintRange[sym]}`
                        }
                      >
                        {meta.label}
                        {isRecommendedAlert ? ' ★警戒推薦' : ''}
                        {isRiskyAlert ? ' ⚠高風險' : ''}
                      </button>
                    );
                  })}
                </div>

                {/* Multi-order quick chips */}
                {d.pendingOrders.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span style={{ color: 'var(--text-muted)' }}>深水防線對齊快選：</span>
                    {d.pendingOrders.map((po) => {
                      const alignedChip = ensureBuyLowStrike(po.limitPrice, d.spot, d.tickSize, sym);
                      return (
                        <button
                          key={po.id}
                          type="button"
                          onClick={() => applyOrderChip(sym, po.limitPrice)}
                          className="px-2 py-0.5 rounded-md font-num border transition hover:opacity-85"
                          style={
                            Math.abs(d.effTarget - alignedChip) < 0.01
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
                          {formatPriceUsd(sym, alignedChip)}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <input
                      type="number"
                      step={d.tickSize}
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
                        placeholder="手動填入幣安 1 天期 APR (%)"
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
                    1 天期參考 APR（預設 {DEFAULT_REFERENCE_APR}%）：
                    <strong className="font-num ml-1" style={{ color: 'var(--text-secondary)' }}>
                      {activeTierMeta ? activeTierMeta.hintRange[sym] : '120%–250%（依幣安實盤填入）'}
                    </strong>
                  </span>
                  <div className="flex items-center gap-2">
                    {!d.isTickAligned && d.effTarget > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateCoinConfig(sym, {
                            tier: 'custom',
                            targetPrice: ensureBuyLowStrike(d.effTarget, d.spot, d.tickSize, sym),
                          })
                        }
                        className="text-amber-400 underline font-semibold"
                      >
                        對齊 ${d.tickSize} 刻度
                      </button>
                    )}
                    {d.isTargetAboveSpot && (
                      <span className="text-rose-400 font-semibold">
                        ⚠ 買低目標價須低於現價（{formatPriceUsd(sym, d.spot)}）
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Live 1-Day Readouts */}
              <div className="cws-elevated rounded-xl p-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      本輪 1 天預估利息 (÷365)
                    </div>
                    <div
                      className="font-num font-bold text-sm mt-0.5"
                      style={{ color: 'var(--positive)' }}
                    >
                      +{fmtMoney(d.estInterest1d, { decimals: 2 })}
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
                      vs 幣安活期 {BINANCE_FLEX_APR}% 單日增益
                    </div>
                    <div
                      className="font-num font-bold text-sm mt-0.5"
                      style={{
                        color: d.netExcessVsFlex1d >= 0 ? 'var(--accent)' : 'var(--warning)',
                      }}
                    >
                      {fmtMoney(d.netExcessVsFlex1d, { signed: true, decimals: 2 })} / 天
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
                      對比 0% 限價單單日增益 (1D / 30D)
                    </span>
                    <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
                      +{fmtMoney(d.estInterest1d)} / +{fmtMoney(d.monthlyEstInterest)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>若行權接幣（本金+1D息）</span>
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
                disabled={d.principal < MIN_ORDER_USD || d.effTarget <= 0 || d.isTargetAboveSpot}
                onClick={() => handleOpenRound(sym)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <PlusCircle className="w-4 h-4" />
                記錄本輪申購（{slotInfo.targetSettlementDisplay}）
              </button>
            </div>
          );
        })}
      </div>

      {/* 3. Daily 16:00 CST Execution Ledger */}
      <div className="cws-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              每日 16:00 雙幣執行帳本（BTC &amp; ETH 實戰紀錄）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              於 16:00 CST 結算時點擊「賺息續滾 USDT」或「行權接幣」，可自動或手動冪等連動寫入實盤帳本（向下相容保留歷史 8H 累計利息與接幣顆數）。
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
              累計執行輪數（已結算／進行中）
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
            尚無符合條件的雙幣紀錄。請先在上方決策看板點「一鍵套用並記錄本輪申購」或手動「記錄本輪申購」。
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
                        {rec.settlementTime || rec.nodeLabel || `${rec.dateKey} 16:00 CST`}
                      </span>
                      {rec.migratedFrom8h && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-500/20 text-slate-300 border border-slate-500/30">
                          8H 遷移
                        </span>
                      )}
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
                          預估{rec.migratedFrom8h ? ' 8H ' : ' 1D '}息 +{fmtMoney(rec.earnedInterestUsd, { decimals: 2 })}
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
