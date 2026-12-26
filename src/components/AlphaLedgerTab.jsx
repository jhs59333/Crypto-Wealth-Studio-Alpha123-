import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  Coins,
  Download,
  Edit3,
  ExternalLink,
  Gift,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Table,
  Target,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { formatMoney } from '../utils/currencyStore';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';
import {
  ALPHA_ACTIVE_ACC_KEY,
  ALPHA_AUTO_BAL_KEY,
  ALPHA_STORAGE_KEY,
  ALPHA_UTC_CUTOFF_KEY,
  ALPHA_UPDATED_EVENT,
  calcTradePts,
  computeAccountRolling15,
  computeEntryDayNet,
  extractAlphaTokenSymbol,
  getEntryAirdrops,
} from '../utils/alphaStore';
import {
  ALPHA_ANN_UPDATED_EVENT,
  markAlphaAnnouncementsRead,
  pollAlphaAnnouncements,
  readAlphaAnnState,
} from '../utils/alphaAnnouncementMonitor';
import { buildTodayAlphaForecast } from '../utils/alphaAnnouncementCore';
import { ConfirmDialog, ModalShell, StatusToast } from './ui/Primitives';

const POWER2_AMOUNTS = [4096, 8192, 16384, 32768, 65536, 131072, 262144];
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function NumericCellInput({
  value,
  onCommit,
  emptyWhenZero = false,
  className = '',
  style,
  ...rest
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const displayed = focused
    ? draft
    : emptyWhenZero && Number(value) === 0
    ? ''
    : String(value ?? '');

  return (
    <input
      {...rest}
      type="number"
      value={displayed}
      onFocus={() => {
        const initText = emptyWhenZero && Number(value) === 0 ? '' : String(value ?? '');
        setDraft(initText);
        setFocused(true);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw === '') {
          onCommit(0);
        } else if (/^\d+(\.\d+)?$/.test(raw.trim())) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onCommit(Math.max(0, parsed));
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft);
        const nextVal = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        const prevVal = Number(value || 0);
        if (Math.abs(nextVal - prevVal) > 1e-9) {
          onCommit(nextVal);
        }
      }}
      className={className}
      style={style}
    />
  );
}

function getLatestNonZeroEntry(acc) {
  const entries = acc?.entries || {};
  const keys = Object.keys(entries).sort((a, b) => b.localeCompare(a));
  for (const k of keys) {
    const e = entries[k];
    if (e && Number(e.actualVolume || 0) > 0) {
      return { dateKey: k, entry: e };
    }
  }
  return null;
}

function computeRecent7dAvg(acc) {
  const entries = acc?.entries || {};
  const keys = Object.keys(entries)
    .filter((k) => Number(entries[k]?.actualVolume || 0) > 0)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 7);
  if (keys.length === 0) {
    return {
      avgPts: 16 + Number(acc?.defaultBalancePts ?? 2),
      avgWearUsd: 3.4,
      avgWearBps: 0,
      sampleDays: 0,
    };
  }
  let sumPts = 0;
  let sumWear = 0;
  let sumActual = 0;
  for (const k of keys) {
    const e = entries[k];
    const actual = safeNum(e.actualVolume);
    const mult = safeNum(e.multiplier, 1) || 1;
    const tPts = calcTradePts(actual * mult);
    const bPts = safeNum(e.balancePts ?? acc?.defaultBalancePts, 2);
    sumPts += tPts + bPts;
    sumWear += safeNum(e.wearCost);
    sumActual += actual;
  }
  return {
    avgPts: Number((sumPts / keys.length).toFixed(1)),
    avgWearUsd: Number((sumWear / keys.length).toFixed(2)),
    avgWearBps: sumActual > 0 ? (sumWear / sumActual) * 10000 : 0,
    sampleDays: keys.length,
  };
}

function getDaysInMonth(year, month1Based) {
  return new Date(year, month1Based, 0).getDate();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateKey(year, month1Based, day) {
  return `${year}-${pad2(month1Based)}-${pad2(day)}`;
}

function formatUtcResetCountdown(nowMs) {
  const now = new Date(nowMs);
  const nextUtcMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const diff = Math.max(0, nextUtcMidnightMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

function getCurrentDateKey(nowMs, useUtcCutoff) {
  const d = new Date(nowMs);
  if (useUtcCutoff) {
    return formatDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return formatDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

function createInitialAccounts() {
  return [
    {
      id: 'acc-main',
      name: '主號 (Main)',
      defaultBalancePts: 2,
      entries: {},
    },
  ];
}

function UtcResetCountdown() {
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <strong style={{ color: 'var(--accent)' }}>{formatUtcResetCountdown(tickNow)}</strong>;
}

function safeAlphaStorageGet(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeAlphaStorageSet(key, value) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export default function AlphaLedgerTab({
  privacyMode,
  syncState,
  onOpenSyncModal,
  currencyPrefs,
  alertConfig,
  onOpenAlertSettings,
  onTriggerAlphaBanner,
  claimPrefill = null,
  onConsumeClaimPrefill,
}) {
  const [useUtcCutoff, setUseUtcCutoff] = useState(() => {
    const saved = safeAlphaStorageGet(ALPHA_UTC_CUTOFF_KEY);
    return saved === null ? true : saved === 'true';
  });
  const [todayKey, setTodayKey] = useState(() => getCurrentDateKey(Date.now(), useUtcCutoff));

  useEffect(() => {
    const syncKey = () => {
      const next = getCurrentDateKey(Date.now(), useUtcCutoff);
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    syncKey();
    const timer = setInterval(syncKey, 30000);
    return () => clearInterval(timer);
  }, [useUtcCutoff]);

  const utcMountedRef = useRef(false);
  useEffect(() => {
    safeAlphaStorageSet(ALPHA_UTC_CUTOFF_KEY, String(useUtcCutoff));
    if (utcMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      utcMountedRef.current = true;
    }
  }, [useUtcCutoff]);

  const [accounts, setAccounts] = useState(() => {
    try {
      const raw = safeAlphaStorageGet(ALPHA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return createInitialAccounts();
  });

  const [activeAccId, setActiveAccId] = useState(() => {
    return safeAlphaStorageGet(ALPHA_ACTIVE_ACC_KEY) || 'acc-main';
  });

  const [selectedMonth, setSelectedMonth] = useState(() => {
    return todayKey.slice(0, 7);
  });

  const [viewMode, setViewMode] = useState('calendar');
  const [modalDay, setModalDay] = useState(null);
  const [newAccName, setNewAccName] = useState('');
  const [showNewAccForm, setShowNewAccForm] = useState(false);
  const [renamingAccId, setRenamingAccId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [autoBalanceUnlogged, setAutoBalanceUnlogged] = useState(() => {
    return safeAlphaStorageGet(ALPHA_AUTO_BAL_KEY) === 'true';
  });
  const [matrixOpen, setMatrixOpen] = useState(() => accounts.length > 1);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [targetThreshold, setTargetThreshold] = useState(225);
  const [thresholdDraft, setThresholdDraft] = useState('225');
  const [assumedDailyInput, setAssumedDailyInput] = useState('');
  const [simulateClaimToday, setSimulateClaimToday] = useState(false);
  const [quickCheckin, setQuickCheckin] = useState(null); // { accId, actualVolume, multiplier, balancePts, wearCost }
  const [batchCheckinNotice, setBatchCheckinNotice] = useState('');
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [alphaToast, setAlphaToast] = useState(null);
  const alphaToastTimerRef = useRef(null);
  const showAlphaToast = (message, tone = 'info', ms = 3500) => {
    if (alphaToastTimerRef.current) clearTimeout(alphaToastTimerRef.current);
    setAlphaToast({ message, tone });
    alphaToastTimerRef.current = setTimeout(() => {
      alphaToastTimerRef.current = null;
      setAlphaToast(null);
    }, ms);
  };
  useEffect(() => () => {
    if (alphaToastTimerRef.current) clearTimeout(alphaToastTimerRef.current);
  }, []);
  const [alphaAnnState, setAlphaAnnState] = useState(readAlphaAnnState);
  const [alphaRadarOpen, setAlphaRadarOpen] = useState(true);
  const [alphaScanning, setAlphaScanning] = useState(false);
  const [alphaScanNote, setAlphaScanNote] = useState('');
  const [showAlphaCompetitions, setShowAlphaCompetitions] = useState(false);

  const todayAlphaForecast = useMemo(
    () => alphaAnnState.forecast || buildTodayAlphaForecast(alphaAnnState.items),
    [alphaAnnState]
  );

  const { visibleAlphaItems, competitionCount, freshUnreadIds } = useMemo(() => {
    const all = Array.isArray(alphaAnnState.items) ? alphaAnnState.items : [];
    const compCount = all.filter((it) => it?.category === 'trading_competition').length;
    const filtered = showAlphaCompetitions
      ? all
      : all.filter((it) => it?.category !== 'trading_competition');
    const unreadSet = new Set(Array.isArray(alphaAnnState.unreadIds) ? alphaAnnState.unreadIds : []);
    const freshIds = all
      .filter((it) => it?.id && unreadSet.has(it.id) && it.category !== 'trading_competition')
      .map((it) => it.id);
    return {
      visibleAlphaItems: filtered,
      competitionCount: compCount,
      freshUnreadIds: freshIds,
    };
  }, [alphaAnnState, showAlphaCompetitions]);

  useEffect(() => {
    const syncAlphaAnn = (evt) => {
      setAlphaAnnState(evt?.detail || readAlphaAnnState());
    };
    window.addEventListener(ALPHA_ANN_UPDATED_EVENT, syncAlphaAnn);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncAlphaAnn);
    return () => {
      window.removeEventListener(ALPHA_ANN_UPDATED_EVENT, syncAlphaAnn);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncAlphaAnn);
    };
  }, []);

  const handleManualAlphaScan = async () => {
    setAlphaScanning(true);
    setAlphaScanNote('');
    try {
      const res = await pollAlphaAnnouncements({ force: true, alertConfig });
      setAlphaAnnState(res.state);
      if (res.newItems?.length > 0) {
        onTriggerAlphaBanner?.({
          id: `alpha-${res.newItems[0].id}`,
          title: res.alertPayload?.title || res.newItems[0].title,
          body: res.alertPayload?.body || '',
          url: res.alertPayload?.url || res.newItems[0].url || '',
          items: res.newItems,
        });
        setAlphaScanNote(`發現 ${res.newItems.length} 則新 Alpha 空投／上線公告並已推播！`);
      } else if (res.ok) {
        setAlphaScanNote(`掃描完成（共 ${res.state.items.length} 則相關公告，暫無未讀新增）`);
      } else {
        setAlphaScanNote('掃描連線逾時，請稍後再試');
      }
    } finally {
      setAlphaScanning(false);
    }
  };

  const fileInputRef = useRef(null);
  const accountsMountedRef = useRef(false);
  const activeAccMountedRef = useRef(false);
  const autoBalMountedRef = useRef(false);

  const mask = (text) => (privacyMode ? '•••••' : text);
  const maskMoney = (usd, opts) => mask(formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    safeAlphaStorageSet(ALPHA_AUTO_BAL_KEY, String(autoBalanceUnlogged));
    if (autoBalMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      autoBalMountedRef.current = true;
    }
  }, [autoBalanceUnlogged]);

  useEffect(() => {
    safeAlphaStorageSet(ALPHA_STORAGE_KEY, JSON.stringify(accounts));
    window.dispatchEvent(new CustomEvent(ALPHA_UPDATED_EVENT));
    if (accountsMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      accountsMountedRef.current = true;
    }
  }, [accounts]);

  useEffect(() => {
    safeAlphaStorageSet(ALPHA_ACTIVE_ACC_KEY, activeAccId);
    if (activeAccMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      activeAccMountedRef.current = true;
    }
  }, [activeAccId]);

  useEffect(() => {
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (Array.isArray(d.cws_v17_alpha_accounts) && d.cws_v17_alpha_accounts.length > 0) {
        setAccounts(d.cws_v17_alpha_accounts);
      }
      if (typeof d.cws_v17_alpha_active_account === 'string' && d.cws_v17_alpha_active_account) {
        setActiveAccId(d.cws_v17_alpha_active_account);
      }
      if (typeof d.cws_v17_alpha_auto_balance === 'boolean') {
        setAutoBalanceUnlogged(d.cws_v17_alpha_auto_balance);
      }
      if (typeof d.cws_v17_alpha_utc_cutoff === 'boolean') {
        setUseUtcCutoff(d.cws_v17_alpha_utc_cutoff);
      }
    };
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    return () => window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
  }, []);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccId) || accounts[0],
    [accounts, activeAccId]
  );

  const [yearNum, monthNum] = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const [ty, tm] = todayKey.split('-').map(Number);
    return [y || ty, m || tm];
  }, [selectedMonth, todayKey]);

  const validDaysInMonth = getDaysInMonth(yearNum, monthNum);

  const daySlots31 = useMemo(() => {
    return Array.from({ length: 31 }, (_, i) => {
      const day = i + 1;
      const isValid = day <= validDaysInMonth;
      const dateKey = isValid ? formatDateKey(yearNum, monthNum, day) : null;
      const weekday = isValid ? WEEKDAY_LABELS[new Date(yearNum, monthNum - 1, day).getDay()] : '-';
      const entry = dateKey ? activeAccount.entries[dateKey] || null : null;
      const multiplier = safeNum(entry?.multiplier, 4) || 4;
      const actualVolume = safeNum(entry?.actualVolume);
      const effectiveVolume = actualVolume * multiplier;
      const tradePts = calcTradePts(effectiveVolume);
      const balancePts = entry ? safeNum(entry.balancePts ?? activeAccount.defaultBalancePts) : 0;
      const grossPts = entry && actualVolume > 0 ? tradePts + balancePts : entry ? balancePts : 0;
      const claimDeductPts = entry ? safeNum(entry.claimDeductPts) : 0;
      const totalPts = grossPts - claimDeductPts;
      const wearCost = safeNum(entry?.wearCost);
      const airdrops = getEntryAirdrops(entry);
      const airdropIncome = airdrops.length > 0
        ? airdrops.reduce((s, a) => s + safeNum(a.income), 0)
        : safeNum(entry?.airdropIncome);
      const airdropName = airdrops.length > 0
        ? airdrops.map((a) => a.name).filter(Boolean).join(' + ')
        : entry?.airdropName || '';
      const netProfit = airdropIncome - wearCost;

      return {
        day,
        isValid,
        dateKey,
        weekday,
        isToday: dateKey === todayKey,
        entry,
        multiplier,
        actualVolume,
        effectiveVolume,
        tradePts,
        balancePts,
        grossPts,
        claimDeductPts,
        totalPts,
        wearCost,
        airdrops,
        airdropIncome,
        airdropName,
        netProfit,
      };
    });
  }, [yearNum, monthNum, validDaysInMonth, activeAccount, todayKey]);

  const monthlyStats = useMemo(() => {
    let totalActualVol = 0;
    let totalEffectiveVol = 0;
    let totalPts = 0;
    let totalDeductedPts = 0;
    let totalWear = 0;
    let totalAirdrop = 0;
    let airdropCount = 0;

    for (const slot of daySlots31) {
      if (!slot.isValid) continue;
      totalActualVol += slot.actualVolume;
      totalEffectiveVol += slot.effectiveVolume;
      totalPts += slot.totalPts;
      totalDeductedPts += slot.claimDeductPts;
      totalWear += slot.wearCost;
      totalAirdrop += slot.airdropIncome;
      if (slot.airdrops.length > 0 || slot.airdropIncome > 0 || slot.airdropName || slot.claimDeductPts > 0) {
        airdropCount += Math.max(1, slot.airdrops.length);
      }
    }

    const wearBps = totalActualVol > 0 ? (totalWear / totalActualVol) * 10000 : 0;
    const netProfit = totalAirdrop - totalWear;

    return {
      totalActualVol,
      totalEffectiveVol,
      totalPts,
      totalDeductedPts,
      totalWear,
      wearBps,
      totalAirdrop,
      airdropCount,
      netProfit,
    };
  }, [daySlots31]);

  const rolling15Info = useMemo(() => {
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const isCurrentMonth = yearNum === ty && monthNum === tm;
    const anchorDate = isCurrentMonth
      ? new Date(yearNum, monthNum - 1, td)
      : new Date(yearNum, monthNum - 1, validDaysInMonth);
    const anchorDateKey = formatDateKey(
      anchorDate.getFullYear(),
      anchorDate.getMonth() + 1,
      anchorDate.getDate()
    );
    const stats = computeAccountRolling15(activeAccount, anchorDate, autoBalanceUnlogged);
    return {
      ...stats,
      anchorDateKey,
      isCurrentMonth,
    };
  }, [activeAccount, yearNum, monthNum, validDaysInMonth, autoBalanceUnlogged, todayKey]);

  const activeRecent7d = useMemo(() => computeRecent7dAvg(activeAccount), [activeAccount]);

  // 15-day future rolling points forecast + dual-layer breakeven analysis
  const sandboxForecast = useMemo(() => {
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const todayAnchor = new Date(ty, tm - 1, td);
    const dailyPts = assumedDailyInput !== '' && Number.isFinite(Number(assumedDailyInput))
      ? Math.max(0, Number(assumedDailyInput))
      : activeRecent7d.avgPts;

    const entries = activeAccount?.entries || {};
    const forecastDays = [];

    for (let dAhead = 0; dAhead < 15; dAhead += 1) {
      const projAnchor = new Date(todayAnchor);
      projAnchor.setDate(todayAnchor.getDate() + dAhead);
      const projKey = formatDateKey(
        projAnchor.getFullYear(),
        projAnchor.getMonth() + 1,
        projAnchor.getDate()
      );

      let rollingNet = 0;
      for (let back = 0; back < 15; back += 1) {
        const winDate = new Date(projAnchor);
        winDate.setDate(projAnchor.getDate() - back);
        const wKey = formatDateKey(winDate.getFullYear(), winDate.getMonth() + 1, winDate.getDate());
        if (wKey > todayKey) {
          rollingNet += dailyPts;
        } else {
          const { dayGross, dayDeduct } = computeEntryDayNet(
            activeAccount,
            wKey,
            entries[wKey],
            autoBalanceUnlogged
          );
          const simExtraDeduct = wKey === todayKey && simulateClaimToday ? 15 : 0;
          rollingNet += dayGross - dayDeduct - simExtraDeduct;
        }
      }
      forecastDays.push({
        dAhead,
        dateKey: projKey,
        shortDate: projKey.slice(5),
        pts: Math.round(rollingNet),
      });
    }

    const firstReach = forecastDays.find((d) => d.pts >= targetThreshold) || null;
    const minPts = Math.min(...forecastDays.map((d) => d.pts));
    const maxPts = Math.max(...forecastDays.map((d) => d.pts));

    // Dual-layer real breakeven cost calculation (15-day rolling threshold aware)
    let allTimeWear = 0;
    let allTimeDeducted = 0;
    let allTimeAirdropCount = 0;
    let allTimeAirdropUsd = 0;
    for (const e of Object.values(entries)) {
      allTimeWear += safeNum(e?.wearCost);
      allTimeDeducted += safeNum(e?.claimDeductPts);
      const drops = getEntryAirdrops(e);
      allTimeAirdropUsd += drops.reduce((s, a) => s + safeNum(a.income), 0);
      if (drops.length > 0 || safeNum(e?.claimDeductPts) > 0) {
        allTimeAirdropCount += Math.max(1, drops.length);
      }
    }

    const historicalClaimUnits =
      allTimeDeducted > 0 ? allTimeDeducted / 15 : allTimeAirdropCount;
    const historicalRealCostPerClaim =
      historicalClaimUnits > 0 ? allTimeWear / historicalClaimUnits : null;

    const surplus15 = Math.max(0, 15 * dailyPts - targetThreshold);
    const sustainableClaimsPer15d = Math.floor(surplus15 / 15);
    const est15dWear = activeRecent7d.avgWearUsd * 15;
    const thresholdMarginalBreakeven =
      sustainableClaimsPer15d > 0 ? est15dWear / sustainableClaimsPer15d : est15dWear;

    return {
      dailyPts,
      forecastDays,
      firstReach,
      minPts,
      maxPts,
      allTimeWear,
      allTimeAirdropUsd,
      historicalClaimUnits,
      historicalRealCostPerClaim,
      sustainableClaimsPer15d,
      est15dWear,
      thresholdMarginalBreakeven,
    };
  }, [activeAccount, todayKey, assumedDailyInput, activeRecent7d, autoBalanceUnlogged, simulateClaimToday, targetThreshold]);

  // All-account matrix + cumulative all-time ROI + 3-day reachable score
  const allAccountMatrix = useMemo(() => {
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const todayAnchor = new Date(ty, tm - 1, td);
    const proj3Anchor = new Date(todayAnchor);
    proj3Anchor.setDate(todayAnchor.getDate() + 3);
    const monthPrefix = `${yearNum}-${pad2(monthNum)}-`;

    const rows = accounts.map((acc) => {
      const entries = acc.entries || {};
      const todayEntry = entries[todayKey];
      const todayDone = Boolean(todayEntry && Number(todayEntry.actualVolume || 0) > 0);
      const r15 = computeAccountRolling15(acc, todayAnchor, autoBalanceUnlogged);
      const latestRec = getLatestNonZeroEntry(acc);
      const r7 = computeRecent7dAvg(acc);

      let rolling3dMax = 0;
      for (let back = 0; back < 15; back += 1) {
        const w = new Date(proj3Anchor);
        w.setDate(proj3Anchor.getDate() - back);
        const wKey = formatDateKey(w.getFullYear(), w.getMonth() + 1, w.getDate());
        if (wKey > todayKey || (wKey === todayKey && !todayDone)) {
          rolling3dMax += r7.avgPts;
        } else {
          const { dayGross, dayDeduct } = computeEntryDayNet(acc, wKey, entries[wKey], autoBalanceUnlogged);
          rolling3dMax += dayGross - dayDeduct;
        }
      }

      let monthNetProfit = 0;
      let allTimeWear = 0;
      let allTimeAirdrop = 0;
      let allTimeAirdropCount = 0;

      for (const [dk, e] of Object.entries(entries)) {
        const wear = safeNum(e?.wearCost);
        const drops = getEntryAirdrops(e);
        const drop = drops.length > 0
          ? drops.reduce((s, a) => s + safeNum(a.income), 0)
          : safeNum(e?.airdropIncome);
        allTimeWear += wear;
        allTimeAirdrop += drop;
        if (drops.length > 0 || drop > 0 || safeNum(e?.claimDeductPts) > 0) {
          allTimeAirdropCount += Math.max(1, drops.length);
        }
        if (dk.startsWith(monthPrefix)) {
          monthNetProfit += drop - wear;
        }
      }

      return {
        id: acc.id,
        name: acc.name,
        todayDone,
        rolling15Net: r15.netPts,
        rolling3dMax: Math.round(rolling3dMax),
        expiringTomorrow: r15.expiringTomorrowPts,
        latestRec,
        monthNetProfit,
        allTimeWear,
        allTimeAirdrop,
        allTimeAirdropCount,
        allTimeNetProfit: allTimeAirdrop - allTimeWear,
      };
    });

    const totals = rows.reduce(
      (acc, r) => ({
        todayDoneCount: acc.todayDoneCount + (r.todayDone ? 1 : 0),
        monthNetProfit: acc.monthNetProfit + r.monthNetProfit,
        allTimeWear: acc.allTimeWear + r.allTimeWear,
        allTimeAirdrop: acc.allTimeAirdrop + r.allTimeAirdrop,
        allTimeAirdropCount: acc.allTimeAirdropCount + r.allTimeAirdropCount,
        allTimeNetProfit: acc.allTimeNetProfit + r.allTimeNetProfit,
      }),
      {
        todayDoneCount: 0,
        monthNetProfit: 0,
        allTimeWear: 0,
        allTimeAirdrop: 0,
        allTimeAirdropCount: 0,
        allTimeNetProfit: 0,
      }
    );

    return { rows, totals };
  }, [accounts, yearNum, monthNum, todayKey, autoBalanceUnlogged]);

  const updateEntry = (dateKey, patch, targetAccId = activeAccount.id) => {
    if (!dateKey) return;
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== targetAccId) return acc;
        const existing = acc.entries[dateKey] || {
          actualVolume: 0,
          multiplier: 4,
          balancePts: acc.defaultBalancePts ?? 2,
          wearCost: 0,
          claimDeductPts: 0,
          airdropName: '',
          airdropIncome: 0,
        };
        const merged = { ...existing, ...patch };
        if (Object.prototype.hasOwnProperty.call(patch, 'airdropName') || Object.prototype.hasOwnProperty.call(patch, 'airdropIncome')) {
          if (!Object.prototype.hasOwnProperty.call(patch, 'airdrops')) {
            delete merged.airdrops;
          }
        }
        return {
          ...acc,
          entries: {
            ...acc.entries,
            [dateKey]: merged,
          },
        };
      })
    );
  };

  const deleteEntry = (dateKey, targetAccId = activeAccount.id) => {
    if (!dateKey) return;
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== targetAccId) return acc;
        const nextEntries = { ...acc.entries };
        delete nextEntries[dateKey];
        return { ...acc, entries: nextEntries };
      })
    );
  };

  const setDefaultBalancePts = (pts) => {
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === activeAccount.id ? { ...acc, defaultBalancePts: pts } : acc
      )
    );
  };

  const handleAddAccount = (e) => {
    e.preventDefault();
    const trimmed = newAccName.trim();
    if (!trimmed) return;
    const newAcc = {
      id: `acc-${Date.now()}`,
      name: trimmed,
      defaultBalancePts: 2,
      entries: {},
    };
    setAccounts((prev) => [...prev, newAcc]);
    setActiveAccId(newAcc.id);
    setNewAccName('');
    setShowNewAccForm(false);
  };

  const handleDeleteAccount = (id) => {
    if (accounts.length <= 1) return;
    const targetAcc = accounts.find((a) => a.id === id);
    setConfirmDialog({
      title: '刪除 Alpha 帳號',
      message: `確定要刪除帳號「${targetAcc?.name || id}」及其所有記帳紀錄嗎？此動作會同步更新雲端備份。`,
      confirmLabel: '確定刪除',
      tone: 'danger',
      onConfirm: () => {
        const remaining = accounts.filter((a) => a.id !== id);
        setAccounts(remaining);
        if (activeAccId === id) setActiveAccId(remaining[0].id);
      },
    });
  };

  const handleRenameSubmit = (e) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed || !renamingAccId) {
      setRenamingAccId(null);
      return;
    }
    setAccounts((prev) =>
      prev.map((acc) => (acc.id === renamingAccId ? { ...acc, name: trimmed } : acc))
    );
    setRenamingAccId(null);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(accounts, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alpha123-backup-${selectedMonth}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || ''));
        const isValid =
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every(
            (acc) =>
              acc &&
              typeof acc.id === 'string' &&
              typeof acc.name === 'string' &&
              acc.entries &&
              typeof acc.entries === 'object' &&
              !Array.isArray(acc.entries)
          );
        if (!isValid) {
          showAlphaToast('JSON 格式不符：必須為包含 id、name、entries 的帳號陣列。', 'neg', 4500);
          return;
        }
        const entryCount = parsed.reduce(
          (sum, acc) => sum + Object.keys(acc.entries || {}).length,
          0
        );
        setConfirmDialog({
          title: '還原 Alpha 備份 JSON',
          message: `確定要還原這份備份嗎？（共 ${parsed.length} 個帳號、${entryCount} 筆紀錄，將取代目前本機所有帳號資料）`,
          confirmLabel: '確定還原',
          tone: 'danger',
          onConfirm: () => {
            setAccounts(parsed);
            setActiveAccId(parsed[0].id);
            showAlphaToast(`已還原 ${parsed.length} 個帳號、${entryCount} 筆 Alpha 紀錄`, 'pos');
          },
        });
      } catch {
        showAlphaToast('無法解析 JSON 檔案，請確認備份檔未損毀。', 'neg', 4500);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportCsv = () => {
    const header = [
      '日期',
      '星期',
      '倍率',
      '實刷額',
      '有效刷量',
      '交易分',
      '餘額分',
      '領獎扣分',
      '淨積分',
      '磨損U',
      '空投項目',
      '空投收入U',
      '當日淨利U',
    ];
    const rows = daySlots31
      .filter((s) => s.isValid)
      .map((s) => [
        s.dateKey,
        s.weekday,
        `${s.multiplier}x`,
        s.actualVolume,
        s.effectiveVolume,
        s.tradePts,
        s.balancePts,
        s.claimDeductPts,
        s.totalPts,
        s.wearCost,
        s.airdropName,
        s.airdropIncome,
        s.netProfit.toFixed(2),
      ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alpha123-${activeAccount.name}-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Modal state helper
  const activeModalSlot = modalDay ? daySlots31[modalDay - 1] : null;
  const [modalDraft, setModalDraft] = useState(null);
  const [claimContextNote, setClaimContextNote] = useState('');

  useEffect(() => {
    if (!modalDay) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setModalDay(null);
        setClaimContextNote('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalDay]);

  const openModalForDay = (slot) => {
    if (!slot.isValid) return;
    const initAirdrops = slot.airdrops.length > 0
      ? slot.airdrops.map((a) => ({ name: a.name, income: String(a.income || 0) }))
      : [];
    setClaimContextNote('');
    setModalDay(slot.day);
    setModalDraft({
      actualVolume: String(slot.entry ? Number(slot.entry.actualVolume ?? 0) : 16384),
      multiplier: slot.multiplier || 4,
      balancePts: slot.entry ? slot.balancePts : activeAccount.defaultBalancePts ?? 2,
      wearCost: String(slot.wearCost || 0),
      claimDeductPts: slot.entry ? Number(slot.entry.claimDeductPts || 0) : 0,
      airdrops: initAirdrops,
      airdropName: slot.airdropName || '',
      airdropIncome: String(slot.airdropIncome || 0),
    });
  };

  const openClaimModalForToday = ({ symbol = '', title = '', claimDeductPts = 15 } = {}) => {
    const todayMonth = todayKey.slice(0, 7);
    const todayDay = Number(todayKey.slice(8, 10));
    if (!Number.isInteger(todayDay) || todayDay < 1 || todayDay > 31) return;
    if (selectedMonth !== todayMonth) {
      setSelectedMonth(todayMonth);
    }

    const cleanSymbol = extractAlphaTokenSymbol({ symbol, title });
    const deduct =
      Number.isFinite(Number(claimDeductPts)) && Number(claimDeductPts) > 0
        ? Number(claimDeductPts)
        : 15;
    const todayEntry = activeAccount?.entries?.[todayKey] || null;
    const existingDrops = getEntryAirdrops(todayEntry);
    const existingDeduct = Number(todayEntry?.claimDeductPts || 0);
    const alreadyHasToken =
      cleanSymbol &&
      existingDrops.some((d) => String(d.name || '').trim().toUpperCase() === cleanSymbol);

    let nextAirdrops = [];
    let nextAirdropName = cleanSymbol;
    let nextAirdropIncome = String(todayEntry?.airdropIncome || 0);
    let nextDeduct = existingDeduct > 0 ? existingDeduct : deduct;

    if (existingDrops.length > 0) {
      nextAirdrops = existingDrops.map((a) => ({
        name: a.name,
        income: String(a.income || 0),
      }));
      if (!alreadyHasToken) {
        nextAirdrops.push({ name: cleanSymbol, income: '' });
        nextDeduct = existingDeduct + deduct;
      }
      nextAirdropName = '';
      nextAirdropIncome = '0';
    }

    setClaimContextNote(String(title || '').trim());
    setModalDay(todayDay);
    setModalDraft({
      actualVolume: String(todayEntry ? Number(todayEntry.actualVolume ?? 0) : 16384),
      multiplier: todayEntry?.multiplier || 4,
      balancePts: todayEntry
        ? Number(todayEntry.balancePts ?? activeAccount.defaultBalancePts ?? 2)
        : activeAccount.defaultBalancePts ?? 2,
      wearCost: String(todayEntry?.wearCost || 0),
      claimDeductPts: nextDeduct,
      airdrops: nextAirdrops,
      airdropName: nextAirdropName,
      airdropIncome: nextAirdropIncome,
    });
  };

  useEffect(() => {
    if (!claimPrefill) return;
    openClaimModalForToday({
      symbol: claimPrefill.symbol,
      title: claimPrefill.title,
      claimDeductPts: claimPrefill.claimDeductPts ?? 15,
    });
    onConsumeClaimPrefill?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimPrefill]);

  const saveModalDraft = () => {
    if (!activeModalSlot || !modalDraft) return;
    const cleanedAirdrops = (modalDraft.airdrops || [])
      .map((a) => ({
        name: String(a.name || '').trim(),
        income: Number(a.income || 0) || 0,
      }))
      .filter((a) => a.name || a.income > 0);

    const legacyName =
      cleanedAirdrops.length > 0
        ? cleanedAirdrops.map((a) => a.name || '空投').join(' + ')
        : String(modalDraft.airdropName || '').trim();
    const legacyIncome =
      cleanedAirdrops.length > 0
        ? Number(cleanedAirdrops.reduce((s, a) => s + a.income, 0).toFixed(2))
        : Number(modalDraft.airdropIncome) || 0;

    updateEntry(activeModalSlot.dateKey, {
      actualVolume: Number(modalDraft.actualVolume) || 0,
      multiplier: Number(modalDraft.multiplier) || 1,
      balancePts: Number(modalDraft.balancePts) || 0,
      wearCost: Number(modalDraft.wearCost) || 0,
      claimDeductPts: Number(modalDraft.claimDeductPts) || 0,
      airdrops: cleanedAirdrops.length > 0 ? cleanedAirdrops : undefined,
      airdropName: legacyName,
      airdropIncome: legacyIncome,
    });
    setModalDay(null);
    setClaimContextNote('');
  };

  // Forecast SVG chart path coordinates
  const forecastSvg = useMemo(() => {
    const pts = sandboxForecast.forecastDays;
    const w = 520;
    const h = 110;
    const vals = [...pts.map((p) => p.pts), targetThreshold];
    const minY = Math.min(...vals) - 8;
    const maxY = Math.max(...vals) + 8;
    const span = Math.max(10, maxY - minY);
    const toY = (v) => h - 18 - ((v - minY) / span) * (h - 30);
    const coords = pts.map((p, idx) => ({
      ...p,
      x: 16 + (idx / Math.max(1, pts.length - 1)) * (w - 32),
      y: toY(p.pts),
    }));
    const pathD = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const thresholdY = toY(targetThreshold);
    return { w, h, coords, pathD, thresholdY };
  }, [sandboxForecast, targetThreshold]);

  const handleBatchCarryForwardCheckin = () => {
    const eligible = allAccountMatrix.rows.filter((r) => !r.todayDone && r.latestRec);
    if (eligible.length === 0) return;
    const targets = new Map(eligible.map((r) => [r.id, r.latestRec.entry]));
    setAccounts((prev) =>
      prev.map((acc) => {
        const last = targets.get(acc.id);
        if (!last) return acc;
        const existingToday = (acc.entries && acc.entries[todayKey]) || {};
        return {
          ...acc,
          entries: {
            ...(acc.entries || {}),
            [todayKey]: {
              ...existingToday,
              actualVolume: Number(last.actualVolume || 0),
              multiplier: Number(last.multiplier || 4),
              balancePts: Number(last.balancePts ?? acc.defaultBalancePts ?? 2),
              wearCost: Number(last.wearCost ?? 0),
              claimDeductPts: Number(existingToday.claimDeductPts || 0),
              airdropName: String(existingToday.airdropName || ''),
              airdropIncome: Number(existingToday.airdropIncome || 0),
              ...(Array.isArray(existingToday.airdrops) ? { airdrops: existingToday.airdrops } : {}),
            },
          },
        };
      })
    );
    setBatchCheckinNotice(`已為 ${eligible.length} 個帳號沿用昨日配置完成今日打卡！`);
    setTimeout(() => setBatchCheckinNotice(''), 3200);
  };

  const modalWearBps = useMemo(() => {
    if (!modalDraft) return 0;
    const actual = Number(modalDraft.actualVolume || 0);
    const wear = Number(modalDraft.wearCost || 0);
    return Number.isFinite(actual) && Number.isFinite(wear) && actual > 0 ? (wear / actual) * 10000 : 0;
  }, [modalDraft]);

  return (
    <div className="space-y-5">
      {/* Top Bar: Accounts + UTC Reset Countdown + Month + Actions */}
      <div className="cws-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent)' }}>
            <Users className="w-4 h-4" /> 多帳號記帳：
          </span>
          {accounts.map((acc) => (
            <div key={acc.id} className="inline-flex items-center">
              {renamingAccId === acc.id ? (
                <form onSubmit={handleRenameSubmit} className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    autoFocus
                    className="cws-input rounded-lg px-2 py-1 text-xs w-28"
                  />
                  <button
                    type="submit"
                    title="確認更名"
                    className="p-1 rounded"
                    style={{ color: 'var(--positive)' }}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingAccId(null)}
                    className="p-1 rounded"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveAccId(acc.id)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold transition"
                    style={
                      acc.id === activeAccount.id
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                        : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                    }
                  >
                    {acc.name}
                  </button>
                  {acc.id === activeAccount.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingAccId(acc.id);
                        setRenameDraft(acc.name);
                      }}
                      title="重新命名此帳號"
                      className="ml-1 p-1 rounded hover:opacity-75"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {accounts.length > 1 && acc.id === activeAccount.id && (
                    <button
                      type="button"
                      onClick={() => handleDeleteAccount(acc.id)}
                      title="刪除此帳號"
                      className="ml-0.5 p-1 rounded hover:opacity-75"
                      style={{ color: 'var(--negative)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {showNewAccForm ? (
            <form onSubmit={handleAddAccount} className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                placeholder="輸入帳號名稱"
                className="cws-input rounded-lg px-2 py-1 text-xs w-28"
              />
              <button type="submit" className="px-2 py-1 rounded-lg text-xs font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}>
                新增
              </button>
              <button type="button" onClick={() => setShowNewAccForm(false)} className="p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewAccForm(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs cws-elevated hover:opacity-80"
            >
              <UserPlus className="w-3.5 h-3.5" /> 新增小號
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl cws-elevated font-num"
            title="幣安 Alpha 每日結算時間為 UTC 00:00（台灣時間每日 08:00）"
          >
            <Clock className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span style={{ color: 'var(--text-muted)' }}>08:00 截單倒數</span>
            <UtcResetCountdown />
          </div>
          <label
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl cws-elevated cursor-pointer"
            title="開啟後「今日」依幣安 UTC 00:00（台灣 08:00）切日，避免半夜 00:00–07:59 刷單記錯日期"
          >
            <input
              type="checkbox"
              checked={useUtcCutoff}
              onChange={(e) => setUseUtcCutoff(e.target.checked)}
            />
            <span>UTC 08:00 切日 ({todayKey.slice(5)})</span>
          </label>
          <label
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl cws-elevated cursor-pointer"
            title="開啟後，近 15 日滾動積分中未手動存檔的日子會自動計入該帳號預設餘額分"
          >
            <input
              type="checkbox"
              checked={autoBalanceUnlogged}
              onChange={(e) => setAutoBalanceUnlogged(e.target.checked)}
            />
            <span>未登錄日補預設餘額分</span>
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                setSelectedMonth(e.target.value);
              }
            }}
            className="cws-input rounded-xl px-2.5 py-1.5 font-num font-semibold"
          />
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-80"
          >
            <Download className="w-3.5 h-3.5" /> JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-80"
          >
            <Upload className="w-3.5 h-3.5" /> 還原
          </button>
          <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-80"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={onOpenSyncModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-semibold hover:opacity-90"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Cloud className="w-3.5 h-3.5" /> {syncState?.label || '雲端同步'}
          </button>
        </div>
      </div>

      {/* Official Binance Alpha Airdrop Announcement Radar */}
      <div className="cws-panel rounded-2xl p-4 space-y-3 border" style={{ borderColor: 'rgba(16, 185, 129, 0.35)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setAlphaRadarOpen((v) => !v)}
            className="flex flex-wrap items-center gap-2 text-left"
          >
            <Gift className="w-4 h-4" style={{ color: 'var(--positive)' }} />
            <span className="text-sm font-bold">
              幣安 Alpha 官方空投公告即時監控（Binance News 快訊 + 官方代幣清單 + CMS + RSS）
            </span>
            <span
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
              style={
                alertConfig?.alphaAirdropEnabled !== false
                  ? { backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'var(--positive)' }
                  : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
              }
            >
              <Radio className="w-3 h-3" />
              {alertConfig?.alphaAirdropEnabled !== false
                ? `監控中 · 每 ${alertConfig?.alphaPollMinutes || 1} 分鐘掃描`
                : '提醒已暫停'}
            </span>
            {freshUnreadIds.length > 0 && (
              <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full cws-badge-warn">
                {freshUnreadIds.length} 則新空投動態
              </span>
            )}
            {alphaRadarOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={handleManualAlphaScan}
              disabled={alphaScanning}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-semibold hover:opacity-85 disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${alphaScanning ? 'animate-spin' : ''}`} />
              <span>{alphaScanning ? '掃描中...' : '立即掃描'}</span>
            </button>
            {onOpenAlertSettings && (
              <button
                type="button"
                onClick={onOpenAlertSettings}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl cws-elevated hover:opacity-85"
              >
                <Settings className="w-3.5 h-3.5" /> 推播設定
              </button>
            )}
          </div>
        </div>

        {alphaRadarOpen && (
          <div className="space-y-2.5">
            {/* 今日 Alpha 空投早報看板 */}
            <div
              className="cws-card rounded-xl p-3 space-y-2 border"
              style={{
                borderColor: todayAlphaForecast.hasAirdropTodayOrUpcoming
                  ? 'rgba(16, 185, 129, 0.45)'
                  : 'var(--border-subtle)',
                backgroundColor: todayAlphaForecast.hasAirdropTodayOrUpcoming
                  ? 'rgba(16, 185, 129, 0.08)'
                  : 'var(--bg-elevated)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="font-bold px-2 py-0.5 rounded-full"
                    style={
                      todayAlphaForecast.hasAirdropTodayOrUpcoming
                        ? { backgroundColor: 'rgba(16, 185, 129, 0.2)', color: 'var(--positive)' }
                        : { backgroundColor: 'var(--bg-panel)', color: 'var(--text-primary)' }
                    }
                  >
                    {todayAlphaForecast.statusLabel}
                  </span>
                  <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    日期：{todayAlphaForecast.todayDateCst} (UTC+8)
                  </span>
                </div>
                <span
                  className="text-[11px] font-num px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  TG 每日 09:30 / 15:00 預報 · 5 分鐘急推
                </span>
              </div>

              <div className="text-xs font-semibold leading-relaxed">
                {todayAlphaForecast.headline}
              </div>

              {todayAlphaForecast.hasAirdropTodayOrUpcoming ? (
                <div className="space-y-1.5">
                  {[...todayAlphaForecast.upcomingItems, ...todayAlphaForecast.todayItems]
                    .slice(0, 4)
                    .map((ev) => (
                      <div
                        key={`fc-${ev.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                        style={{ backgroundColor: 'var(--bg-panel)' }}
                      >
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          {ev.tokenHint && (
                            <span className="font-num font-bold px-1.5 py-0.5 rounded cws-badge-pos">
                              ${ev.tokenHint}
                            </span>
                          )}
                          {ev.pointsThreshold && (
                            <span className="font-num font-bold px-1.5 py-0.5 rounded cws-badge-warn">
                              門檻 ≥ {ev.pointsThreshold} 分
                            </span>
                          )}
                          <span className="truncate font-medium">{ev.title}</span>
                          <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            ({ev.scheduledAt ? `排程 ${ev.scheduledAt}` : ev.publishedAt} CST)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            markAlphaAnnouncementsRead([ev.id]);
                            openClaimModalForToday({
                              symbol: ev.tokenHint || extractAlphaTokenSymbol({ title: ev.title }),
                              title: ev.title,
                              claimDeductPts: 15,
                            });
                          }}
                          className="px-2 py-0.5 rounded text-[11px] font-bold shrink-0"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                        >
                          登記 (-15分)
                        </button>
                      </div>
                    ))}
                </div>
              ) : (
                todayAlphaForecast.recentAirdrops.length > 0 && (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    最近一期歷史空投：
                    {todayAlphaForecast.recentAirdrops[0].tokenHint
                      ? ` [$${todayAlphaForecast.recentAirdrops[0].tokenHint}] `
                      : ' '}
                    {todayAlphaForecast.recentAirdrops[0].title}（
                    {todayAlphaForecast.recentAirdrops[0].scheduledAt ||
                      todayAlphaForecast.recentAirdrops[0].publishedAt}{' '}
                    CST）
                  </div>
                )
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span>
                活躍來源：
                {alphaAnnState.sources?.length > 0
                  ? alphaAnnState.sources.join(' / ')
                  : '待首次掃描（自動抓 Binance News 快訊 + 官方代幣清單 + CMS + RSS）'}
              </span>
              <span className="font-num">
                {alphaAnnState.lastCheckedAt
                  ? `最後檢查：${new Date(alphaAnnState.lastCheckedAt).toLocaleString('zh-TW', {
                      timeZone: 'Asia/Taipei',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })} (UTC+8)`
                  : '尚未掃描'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAlphaCompetitions(false)}
                  className="px-2.5 py-1 rounded-full font-semibold transition"
                  style={
                    !showAlphaCompetitions
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
                  }
                >
                  僅看空投／TGE／預告
                </button>
                <button
                  type="button"
                  onClick={() => setShowAlphaCompetitions(true)}
                  className="px-2.5 py-1 rounded-full font-semibold transition"
                  style={
                    showAlphaCompetitions
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
                  }
                >
                  含交易競賽 ({competitionCount})
                </button>
              </div>
              {freshUnreadIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => markAlphaAnnouncementsRead(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cws-elevated font-semibold hover:opacity-85"
                >
                  <Check className="w-3 h-3" /> 全部標為已讀
                </button>
              )}
            </div>

            {alphaScanNote && (
              <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                {alphaScanNote}
              </div>
            )}

            {visibleAlphaItems.length === 0 ? (
              <div className="cws-card rounded-xl px-3 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {alphaAnnState.items?.length > 0
                  ? '目前篩選下暫無近期空投／TGE／新上線預告（交易競賽已自動摺疊，可點上方「含交易競賽」查看）。'
                  : '目前清單尚無追蹤中的 Alpha 空投公告；點擊「立即掃描」或等待系統自動輪詢，偵測到未讀新公告將立刻響鈴＋彈窗＋Webhook 通知。'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {visibleAlphaItems.slice(0, 8).map((item) => {
                  const isUnread =
                    (alphaAnnState.unreadIds || []).includes(item.id) &&
                    item.category !== 'trading_competition';
                  return (
                    <div
                      key={item.id}
                      className="cws-card rounded-xl px-3 py-2.5 flex items-start justify-between gap-2.5 text-xs"
                      style={
                        isUnread
                          ? { borderColor: 'var(--positive)', backgroundColor: 'rgba(16, 185, 129, 0.08)' }
                          : undefined
                      }
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{
                              backgroundColor: item.isAirdropConfirmed
                                ? 'rgba(16, 185, 129, 0.16)'
                                : 'var(--accent-soft)',
                              color: item.isAirdropConfirmed ? 'var(--positive)' : 'var(--accent)',
                            }}
                          >
                            {item.categoryLabel}
                          </span>
                          {item.timingStage === 'upcoming_early' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-pos">
                              🚨 搶先預告
                            </span>
                          )}
                          {item.timingStage === 'today_active' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-warn">
                              🔥 今日
                            </span>
                          )}
                          {item.tokenHint && (
                            <span className="font-num px-1.5 py-0.5 rounded text-[10px] font-bold cws-elevated">
                              ${item.tokenHint}
                            </span>
                          )}
                          {item.pointsThreshold && (
                            <span className="font-num px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-warn">
                              門檻 ≥ {item.pointsThreshold} 分
                            </span>
                          )}
                          {isUnread && (
                            <span className="px-1.5 py-0.5 rounded text-[11px] font-bold cws-badge-warn">
                              NEW
                            </span>
                          )}
                          <span className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {item.scheduledAt ? `排程 ${item.scheduledAt}` : item.publishedAt} · {item.source}
                          </span>
                        </div>
                        <div className="font-semibold leading-snug line-clamp-2">
                          {item.title}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            markAlphaAnnouncementsRead([item.id]);
                            openClaimModalForToday({
                              symbol: item.tokenHint || extractAlphaTokenSymbol({ title: item.title }),
                              title: item.title,
                              claimDeductPts: 15,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition hover:opacity-90"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                        >
                          <Gift className="w-3 h-3" />
                          <span>登記領獎 (-15分)</span>
                        </button>
                        {item.url && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => markAlphaAnnouncementsRead([item.id])}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg cws-elevated hover:opacity-80 text-[11px]"
                            style={{ color: 'var(--accent)' }}
                          >
                            <span>詳情</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* All-Account Overview Matrix + Quick Check-in + 3-Day Reachable */}
      <div className="cws-panel rounded-2xl p-4 space-y-3">
        <button
          type="button"
          onClick={() => setMatrixOpen((v) => !v)}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              全帳號總覽矩陣 & 極速打卡（{accounts.length} 帳號）
            </span>
            <span className="font-num text-xs px-2 py-0.5 rounded-full cws-elevated">
              今日已刷 {allAccountMatrix.totals.todayDoneCount}/{accounts.length}
            </span>
            <span
              className="font-num text-xs font-bold px-2 py-0.5 rounded-full"
              style={{
                backgroundColor:
                  allAccountMatrix.totals.allTimeNetProfit >= 0
                    ? 'rgba(52, 211, 153, 0.14)'
                    : 'rgba(251, 113, 133, 0.14)',
                color:
                  allAccountMatrix.totals.allTimeNetProfit >= 0
                    ? 'var(--positive)'
                    : 'var(--negative)',
              }}
            >
              歷史累計總淨利 {maskMoney(allAccountMatrix.totals.allTimeNetProfit, { signed: true })}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {matrixOpen ? '收合矩陣' : '展開矩陣'}
            {matrixOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {matrixOpen && (
          <div className="space-y-2.5">
            {allAccountMatrix.rows.some((r) => !r.todayDone && r.latestRec) && (
              <div className="flex flex-wrap items-center justify-between gap-2 cws-card rounded-xl px-3 py-2 text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>
                  尚有 {allAccountMatrix.rows.filter((r) => !r.todayDone && r.latestRec).length} 個帳號有歷史配置可一鍵沿用今日刷量與磨損設定
                </span>
                <button
                  type="button"
                  onClick={handleBatchCarryForwardCheckin}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl font-bold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Zap className="w-3.5 h-3.5" />
                  一鍵沿用昨日配置打卡 ({allAccountMatrix.rows.filter((r) => !r.todayDone && r.latestRec).length})
                </button>
              </div>
            )}
            {batchCheckinNotice && (
              <div className="rounded-xl px-3 py-2 text-xs font-semibold cws-badge-pos">
                ✓ {batchCheckinNotice}
              </div>
            )}

            {/* Mobile account matrix cards */}
            <div className="md:hidden space-y-2.5">
              {allAccountMatrix.rows.map((r) => {
                const isActive = r.id === activeAccount.id;
                const reachTarget = r.rolling3dMax >= targetThreshold;
                return (
                  <div
                    key={r.id}
                    className="cws-card rounded-xl p-3 space-y-2 text-xs border"
                    style={
                      isActive
                        ? { backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }
                        : { borderColor: 'var(--border-subtle)' }
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveAccId(r.id)}
                        className="font-bold text-sm text-left flex items-center gap-1.5 min-h-[32px]"
                      >
                        <span>{r.name}</span>
                        {isActive && <span className="text-[10px]" style={{ color: 'var(--accent)' }}>●</span>}
                      </button>
                      {r.todayDone ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-pos">
                          今日已刷
                        </span>
                      ) : (
                        <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-warn">
                          待刷
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 font-num text-[11px]">
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>15日淨分</div>
                        <div className="font-bold" style={{ color: 'var(--accent)' }}>{r.rolling15Net} 分</div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>3日可達</div>
                        <div className="font-semibold" style={{ color: reachTarget ? 'var(--positive)' : 'var(--text-secondary)' }}>
                          {r.rolling3dMax} 分 {reachTarget ? '✓' : ''}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-muted)' }}>T-14 過期</div>
                        <div
                          style={{
                            color:
                              r.expiringTomorrow > 0
                                ? 'var(--warning)'
                                : r.expiringTomorrow < 0
                                ? 'var(--positive)'
                                : 'var(--text-muted)',
                          }}
                        >
                          {r.expiringTomorrow > 0
                            ? `-${r.expiringTomorrow} 分`
                            : r.expiringTomorrow < 0
                            ? `+${Math.abs(r.expiringTomorrow)} 分`
                            : '0'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-num text-[11px] pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>{selectedMonth} 淨利：</span>
                        <span className="font-semibold" style={{ color: r.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                          {maskMoney(r.monthNetProfit, { signed: true })}
                        </span>
                      </div>
                      <div className="text-right">
                        <span style={{ color: 'var(--text-muted)' }}>總淨利：</span>
                        <span className="font-bold" style={{ color: r.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                          {maskMoney(r.allTimeNetProfit, { signed: true })}
                        </span>
                      </div>
                    </div>

                    {!r.todayDone && (
                      <div className="pt-1">
                        {quickCheckin?.accId === r.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              updateEntry(
                                todayKey,
                                {
                                  actualVolume: Number(quickCheckin.actualVolume) || 0,
                                  multiplier: Number(quickCheckin.multiplier) || 4,
                                  balancePts: Number(quickCheckin.balancePts) || 0,
                                  wearCost: Number(quickCheckin.wearCost) || 0,
                                },
                                r.id
                              );
                              setQuickCheckin(null);
                            }}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {mask(`$${Number(quickCheckin.actualVolume).toLocaleString('en-US')}×${quickCheckin.multiplier}x`)} 磨損
                            </span>
                            <input
                              type={privacyMode ? 'password' : 'number'}
                              step="any"
                              min="0"
                              autoFocus
                              value={quickCheckin.wearCost}
                              onChange={(e) =>
                                setQuickCheckin((q) => ({ ...q, wearCost: e.target.value }))
                              }
                              className="cws-input rounded-lg px-2.5 py-2 min-h-[40px] w-24 text-right font-num"
                            />
                            <button
                              type="submit"
                              className="px-3 py-2 min-h-[40px] rounded-lg font-bold"
                              style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
                            >
                              儲存
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickCheckin(null)}
                              className="px-3 py-2 min-h-[40px] rounded-lg cws-elevated"
                            >
                              取消
                            </button>
                          </form>
                        ) : (
                          r.latestRec && (
                            <button
                              type="button"
                              onClick={() =>
                                setQuickCheckin({
                                  accId: r.id,
                                  actualVolume: r.latestRec.entry.actualVolume,
                                  multiplier: r.latestRec.entry.multiplier || 4,
                                  balancePts: r.latestRec.entry.balancePts ?? 2,
                                  wearCost: String(r.latestRec.entry.wearCost ?? 3.4),
                                })
                              }
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl font-semibold cws-elevated"
                              style={{ color: 'var(--accent)' }}
                            >
                              <Zap className="w-3.5 h-3.5" /> 沿用昨日配置打卡
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop 9-col table */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                  <th className="py-2.5 px-3 text-left font-semibold">帳號</th>
                  <th className="py-2.5 px-3 text-center font-semibold">今日進度 / 極速打卡</th>
                  <th className="py-2.5 px-3 text-right font-semibold">今日 15 日淨積分</th>
                  <th className="py-2.5 px-3 text-right font-semibold">3 日可達分</th>
                  <th className="py-2.5 px-3 text-right font-semibold">明日過期 (T-14)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{selectedMonth} 淨利</th>
                  <th className="py-2.5 px-3 text-right font-semibold">累計空投</th>
                  <th className="py-2.5 px-3 text-right font-semibold">累計磨損</th>
                  <th className="py-2.5 px-3 text-right font-semibold">歷史總淨利</th>
                </tr>
              </thead>
              <tbody>
                {allAccountMatrix.rows.map((r) => {
                  const isActive = r.id === activeAccount.id;
                  const reachTarget = r.rolling3dMax >= targetThreshold;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setActiveAccId(r.id)}
                      className="cws-table-row cursor-pointer border-b last:border-b-0"
                      style={isActive ? { borderColor: 'var(--border-subtle)', backgroundColor: 'var(--accent-soft)' } : { borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2 px-2 font-semibold">
                        {r.name} {isActive && <span className="text-[10px] ml-1" style={{ color: 'var(--accent)' }}>●</span>}
                      </td>
                      <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                        {r.todayDone ? (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-pos">
                            今日已刷
                          </span>
                        ) : quickCheckin?.accId === r.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              updateEntry(
                                todayKey,
                                {
                                  actualVolume: Number(quickCheckin.actualVolume) || 0,
                                  multiplier: Number(quickCheckin.multiplier) || 4,
                                  balancePts: Number(quickCheckin.balancePts) || 0,
                                  wearCost: Number(quickCheckin.wearCost) || 0,
                                },
                                r.id
                              );
                              setQuickCheckin(null);
                            }}
                            className="inline-flex items-center gap-1"
                          >
                            <span className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {mask(`$${Number(quickCheckin.actualVolume).toLocaleString('en-US')}×${quickCheckin.multiplier}x`)} 磨
                            </span>
                            <input
                              type={privacyMode ? 'password' : 'number'}
                              step="any"
                              min="0"
                              autoFocus
                              value={quickCheckin.wearCost}
                              onChange={(e) =>
                                setQuickCheckin((q) => ({ ...q, wearCost: e.target.value }))
                              }
                              className="cws-input rounded px-1.5 py-0.5 w-14 text-right font-num"
                            />
                            <button
                              type="submit"
                              className="px-1.5 py-0.5 rounded font-semibold"
                              style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
                            >
                              存
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickCheckin(null)}
                              className="px-1 text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              ×
                            </button>
                          </form>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-warn">
                              待刷
                            </span>
                            {r.latestRec && (
                              <button
                                type="button"
                                title={
                                  privacyMode
                                    ? `沿用 ${r.latestRec.dateKey} 昨日配置`
                                    : `沿用 ${r.latestRec.dateKey}：實刷 $${r.latestRec.entry.actualVolume} (${r.latestRec.entry.multiplier}x)`
                                }
                                onClick={() =>
                                  setQuickCheckin({
                                    accId: r.id,
                                    actualVolume: r.latestRec.entry.actualVolume,
                                    multiplier: r.latestRec.entry.multiplier || 4,
                                    balancePts: r.latestRec.entry.balancePts ?? 2,
                                    wearCost: String(r.latestRec.entry.wearCost ?? 3.4),
                                  })
                                }
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold cws-elevated hover:opacity-85"
                                style={{ color: 'var(--accent)' }}
                              >
                                <Zap className="w-2.5 h-2.5" /> 沿用
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                        {r.rolling15Net} 分
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-semibold"
                        style={{ color: reachTarget ? 'var(--positive)' : 'var(--text-secondary)' }}
                      >
                        {r.rolling3dMax} 分 {reachTarget ? '✓' : ''}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num"
                        style={{
                          color:
                            r.expiringTomorrow > 0
                              ? 'var(--warning)'
                              : r.expiringTomorrow < 0
                              ? 'var(--positive)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {r.expiringTomorrow > 0
                          ? `-${r.expiringTomorrow} 分`
                          : r.expiringTomorrow < 0
                          ? `+${Math.abs(r.expiringTomorrow)} 分 (回補)`
                          : '0'}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-semibold"
                        style={{ color: r.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {maskMoney(r.monthNetProfit, { signed: true })}
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                        {maskMoney(r.allTimeAirdrop, { signed: true })} ({r.allTimeAirdropCount}次)
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                        {maskMoney(-Math.abs(r.allTimeWear))}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-bold"
                        style={{ color: r.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {maskMoney(r.allTimeNetProfit, { signed: true })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {accounts.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 font-bold" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}>
                    <td className="py-2 px-2">全帳號合計</td>
                    <td className="py-2 px-2 text-center font-num">{allAccountMatrix.totals.todayDoneCount}/{accounts.length}</td>
                    <td colSpan={3} />
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {maskMoney(allAccountMatrix.totals.monthNetProfit, { signed: true })}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                      {maskMoney(allAccountMatrix.totals.allTimeAirdrop, { signed: true })}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                      {maskMoney(-Math.abs(allAccountMatrix.totals.allTimeWear))}
                    </td>
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {maskMoney(allAccountMatrix.totals.allTimeNetProfit, { signed: true })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
            </div>
          </div>
        )}
      </div>

      {/* Top 5 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="cws-card rounded-2xl p-4 space-y-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {rolling15Info.isCurrentMonth
              ? '近 15 日滾動淨積分'
              : `15 日滾動淨積分 (截至 ${rolling15Info.anchorDateKey})`}
          </div>
          <div className="font-num text-2xl font-bold" style={{ color: 'var(--accent)' }}>
            {rolling15Info.netPts} <span className="text-xs font-normal">分</span>
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            毛分 {rolling15Info.grossPts} · 領獎扣 -{rolling15Info.totalDeducted} ｜ 明日過期{' '}
            <span
              style={{
                color:
                  rolling15Info.expiringTomorrowPts > 0
                    ? 'var(--warning)'
                    : rolling15Info.expiringTomorrowPts < 0
                    ? 'var(--positive)'
                    : 'inherit',
              }}
            >
              {rolling15Info.expiringTomorrowPts > 0
                ? `-${rolling15Info.expiringTomorrowPts}`
                : rolling15Info.expiringTomorrowPts < 0
                ? `+${Math.abs(rolling15Info.expiringTomorrowPts)} (回補)`
                : '0'}{' '}
              分
            </span>
          </div>
        </div>

        <div className="cws-card rounded-2xl p-4 space-y-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            本月總刷量（實刷 / 有效）
          </div>
          <div className="font-num text-xl font-bold">
            {mask(`$${monthlyStats.totalActualVol.toLocaleString('en-US')}`)}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            加成有效量：{mask(`$${monthlyStats.totalEffectiveVol.toLocaleString('en-US')}`)}
          </div>
        </div>

        <div className="cws-card rounded-2xl p-4 space-y-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            本月總磨損（含磨損率 ‱）
          </div>
          <div className="font-num text-xl font-bold" style={{ color: 'var(--negative)' }}>
            {maskMoney(-Math.abs(monthlyStats.totalWear))}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            平均磨損率：{monthlyStats.wearBps.toFixed(2)} ‱（萬分比）
          </div>
        </div>

        <div className="cws-card rounded-2xl p-4 space-y-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            本月空投總收入
          </div>
          <div className="font-num text-xl font-bold" style={{ color: 'var(--positive)' }}>
            {maskMoney(monthlyStats.totalAirdrop, { signed: true })}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            本月領取空投次數：{monthlyStats.airdropCount} 次
          </div>
        </div>

        <div className="cws-card rounded-2xl p-4 space-y-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            本月淨利潤（空投 - 磨損）
          </div>
          <div
            className="font-num text-2xl font-bold"
            style={{ color: monthlyStats.netProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
          >
            {maskMoney(monthlyStats.netProfit, { signed: true })}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            本月累計總積分：{monthlyStats.totalPts} 分
          </div>
        </div>
      </div>

      {/* 15-Day Rolling Forecast Sandbox + Real Dual-Layer Airdrop Breakeven */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSandboxOpen((v) => !v)}
            className="flex flex-wrap items-center gap-2 text-left"
          >
            <Target className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span className="text-sm sm:text-base font-bold">
              {activeAccount.name} · 未來 15 日積分沙盤 × 真實空投保本線
            </span>
            {!sandboxOpen && (
              <span className="font-num text-[11px] px-2 py-0.5 rounded-full cws-elevated" style={{ color: 'var(--text-secondary)' }}>
                {sandboxForecast.firstReach
                  ? `最快 ${sandboxForecast.firstReach.shortDate} 達 ${targetThreshold} 分`
                  : `峰值 ${sandboxForecast.maxPts} 分`}
                {' · '}保本線 {maskMoney(sandboxForecast.thresholdMarginalBreakeven)}
              </span>
            )}
            {sandboxOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {sandboxOpen && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>目標門檻：</span>
              {[210, 220, 230, 240].map((th) => (
                <button
                  key={th}
                  type="button"
                  className="px-2 py-1 rounded-lg font-num font-bold"
                  onClick={() => {
                    setTargetThreshold(th);
                    setThresholdDraft(String(th));
                  }}
                  style={
                    targetThreshold === th
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                  }
                >
                  {th}
                </button>
              ))}
              <input
                type="number"
                min="100"
                max="400"
                value={thresholdDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setThresholdDraft(raw);
                  const n = Number(raw);
                  if (Number.isFinite(n) && n >= 100 && n <= 400) {
                    setTargetThreshold(n);
                  }
                }}
                onBlur={() => {
                  const n = Number(thresholdDraft);
                  const clamped = Number.isFinite(n) && n >= 100 && n <= 400 ? n : 225;
                  setTargetThreshold(clamped);
                  setThresholdDraft(String(clamped));
                }}
                className="cws-input rounded-lg px-2 py-1 w-16 text-center font-num"
              />
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg cws-elevated cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateClaimToday}
                  onChange={(e) => setSimulateClaimToday(e.target.checked)}
                />
                <span>模擬今日領獎 (-15)</span>
              </label>
            </div>
          )}
        </div>

        {sandboxOpen && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 7 cols: 15-day Rolling Points Forecast SVG */}
            <div className="lg:col-span-7 cws-card rounded-xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span style={{ color: 'var(--text-muted)' }}>預估日刷毛分：</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    placeholder={String(activeRecent7d.avgPts)}
                    value={assumedDailyInput}
                    onChange={(e) => setAssumedDailyInput(e.target.value)}
                    className="cws-input rounded-lg px-2 py-0.5 w-16 text-center font-num font-bold"
                  />
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    (近7日均值 {activeRecent7d.avgPts}分)
                  </span>
                </div>
                <div className="font-num font-bold" style={{ color: sandboxForecast.firstReach ? 'var(--positive)' : 'var(--warning)' }}>
                  {sandboxForecast.firstReach
                    ? `最快達標：${sandboxForecast.firstReach.shortDate} (${sandboxForecast.firstReach.dAhead === 0 ? '今日' : `${sandboxForecast.firstReach.dAhead}天後`})`
                    : `未來 15 日峰值 ${sandboxForecast.maxPts} 分（未達 ${targetThreshold}）`}
                </div>
              </div>

              <svg viewBox={`0 0 ${forecastSvg.w} ${forecastSvg.h}`} className="w-full h-28 overflow-visible">
                <line
                  x1="12"
                  x2={forecastSvg.w - 12}
                  y1={forecastSvg.thresholdY}
                  y2={forecastSvg.thresholdY}
                  stroke="var(--warning)"
                  strokeDasharray="4 3"
                  strokeWidth="1.2"
                />
                <text
                  x={forecastSvg.w - 14}
                  y={Math.max(11, forecastSvg.thresholdY - 4)}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--warning)"
                >
                  門檻 {targetThreshold}
                </text>
                <path
                  d={forecastSvg.pathD}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {forecastSvg.coords.map((c) => {
                  const above = c.pts >= targetThreshold;
                  return (
                    <g key={c.dateKey}>
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={c.dAhead === 0 ? 4 : 3}
                        fill={above ? 'var(--positive)' : 'var(--accent)'}
                      >
                        <title>{c.dateKey}: {c.pts} 分</title>
                      </circle>
                      {(c.dAhead === 0 || c.dAhead % 3 === 0 || c.dAhead === 14) && (
                        <text
                          x={c.x}
                          y={forecastSvg.h - 2}
                          textAnchor="middle"
                          fontSize="9.5"
                          fill="var(--text-muted)"
                        >
                          {c.dAhead === 0 ? '今' : c.shortDate}
                        </text>
                      )}
                      {(c.dAhead === 0 || c.dAhead === 14) && (
                        <text
                          x={c.x}
                          y={Math.max(10, c.y - 6)}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="bold"
                          fill={above ? 'var(--positive)' : 'var(--text-primary)'}
                        >
                          {c.pts}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Right 5 cols: Dual-Layer Real Airdrop Breakeven */}
            <div className="lg:col-span-5 cws-card rounded-xl p-3.5 space-y-2.5 text-xs">
              <div className="font-bold flex items-center justify-between">
                <span>真實空投保本線（雙層口徑）</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="cws-elevated rounded-lg p-2.5 space-y-0.5">
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    ① 歷史實戰單次成本
                  </div>
                  <div className="font-num text-base font-bold" style={{ color: 'var(--warning)' }}>
                    {sandboxForecast.historicalRealCostPerClaim !== null
                      ? maskMoney(sandboxForecast.historicalRealCostPerClaim)
                      : '待累積'}
                  </div>
                  <div className="text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
                    總磨損 {maskMoney(sandboxForecast.allTimeWear)} ÷ {sandboxForecast.historicalClaimUnits.toFixed(1)} 次
                  </div>
                </div>

                <div className="cws-elevated rounded-lg p-2.5 space-y-0.5">
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    ② {targetThreshold}門檻邊際保本線
                  </div>
                  <div className="font-num text-base font-bold" style={{ color: 'var(--accent)' }}>
                    {maskMoney(sandboxForecast.thresholdMarginalBreakeven)}
                  </div>
                  <div className="text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
                    15日可領 {sandboxForecast.sustainableClaimsPer15d} 次（預估磨 {maskMoney(sandboxForecast.est15dWear, { decimals: 0 })}）
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* View Switcher & 1..31 Forced Ledger */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Coins className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {selectedMonth} 每日刷量記帳本（強制完整顯示 1～31 號）
            </h2>
            <span className="cws-section-underline" aria-hidden="true" />
            <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
              支援「月曆格子」快速彈窗（含單日多空投明細與磨損異常警訊），或切換「1~31 明細表」即時編輯。公式：交易分 = floor(log2(實刷 × 倍率))
            </p>
          </div>
          <div className="cws-card rounded-xl p-1 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition"
              style={
                viewMode === 'calendar'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              <Calendar className="w-3.5 h-3.5" /> 月曆格子 (1~31)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition"
              style={
                viewMode === 'table'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              <Table className="w-3.5 h-3.5" /> 1~31 明細表（即時編輯）
            </button>
          </div>
        </div>

        {viewMode === 'calendar' ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
            {daySlots31.map((slot) => {
              if (!slot.isValid) {
                return (
                  <div
                    key={slot.day}
                    className="rounded-xl p-3 border border-dashed opacity-45 flex flex-col justify-between min-h-[122px] cursor-not-allowed"
                    style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)' }}
                  >
                    <div className="flex items-center justify-between text-xs font-num" style={{ color: 'var(--text-muted)' }}>
                      <span>{slot.day} 號</span>
                      <span>--</span>
                    </div>
                    <div className="text-[11px] text-center py-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                      非本月日期
                    </div>
                  </div>
                );
              }

              const hasData = Boolean(slot.entry);
              return (
                <button
                  key={slot.day}
                  type="button"
                  onClick={() => openModalForDay(slot)}
                  className="cws-card rounded-xl p-2.5 text-left flex flex-col justify-between min-h-[126px] transition hover:border-emerald-400/60"
                  style={
                    slot.isToday
                      ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between text-xs w-full">
                    <span className="font-num font-bold flex items-center gap-1">
                      <span>{slot.day}</span>
                      <span className="font-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        ({slot.weekday})
                      </span>
                    </span>
                    {slot.isToday ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded font-bold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}>
                        今日
                      </span>
                    ) : hasData ? (
                      <span className="font-num text-[10px] px-1.5 py-0.5 rounded font-semibold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                        {slot.multiplier}x
                      </span>
                    ) : (
                      <Plus className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                    )}
                  </div>

                  {hasData ? (
                    <div className="space-y-1 text-[11px] mt-1.5 w-full">
                      <div className="flex justify-between font-num">
                        <span style={{ color: 'var(--text-muted)' }}>實刷</span>
                        <span className="font-semibold">{mask(`$${slot.actualVolume.toLocaleString('en-US')}`)}</span>
                      </div>
                      <div className="flex justify-between font-num">
                        <span style={{ color: 'var(--text-muted)' }}>積分</span>
                        <span className="font-bold" style={{ color: 'var(--accent)' }}>
                          {slot.tradePts}+{slot.balancePts}
                          {slot.claimDeductPts > 0 && (
                            <span style={{ color: 'var(--negative)' }}>-{slot.claimDeductPts}</span>
                          )}
                          ={slot.totalPts}
                        </span>
                      </div>
                      <div className="flex justify-between font-num">
                        <span style={{ color: 'var(--text-muted)' }}>磨損</span>
                        <span style={{ color: 'var(--negative)' }}>{maskMoney(-Math.abs(slot.wearCost))}</span>
                      </div>
                      {(slot.airdropIncome > 0 || slot.airdropName || slot.airdrops.length > 0) && (
                        <div className="truncate font-semibold" style={{ color: 'var(--positive)' }}>
                          🎁 {slot.airdropName || '空投'}{' '}
                          {slot.airdropIncome > 0 ? maskMoney(slot.airdropIncome, { signed: true, decimals: 1 }) : '待記金額'}
                        </div>
                      )}
                      <div
                        className="pt-1 border-t flex justify-between font-num font-bold"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: slot.netProfit >= 0 ? 'var(--positive)' : 'var(--negative)',
                        }}
                      >
                        <span>淨利</span>
                        <span>{maskMoney(slot.netProfit, { signed: true })}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-center my-auto py-2" style={{ color: 'var(--text-muted)' }}>
                      點擊快速記帳
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                  <th className="py-2.5 px-3 text-left font-semibold">日</th>
                  <th className="py-2.5 px-3 text-center font-semibold">週</th>
                  <th className="py-2.5 px-3 text-center font-semibold">倍率</th>
                  <th className="py-2.5 px-3 text-right font-semibold">實刷額 (U)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">有效刷量</th>
                  <th className="py-2.5 px-3 text-center font-semibold">交易+餘額分</th>
                  <th className="py-2.5 px-3 text-center font-semibold">領獎扣分</th>
                  <th className="py-2.5 px-3 text-right font-semibold">磨損 (U)</th>
                  <th className="py-2.5 px-3 text-left font-semibold">空投項目</th>
                  <th className="py-2.5 px-3 text-right font-semibold">空投收入 (U)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">當日淨利</th>
                  <th className="py-2.5 px-3 text-center font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {daySlots31.map((slot) => {
                  if (!slot.isValid) {
                    return (
                      <tr key={slot.day} className="opacity-45 border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)' }}>
                        <td className="py-2.5 px-3 font-num font-bold">{slot.day}</td>
                        <td colSpan={11} className="py-2.5 px-3 text-center" style={{ color: 'var(--text-muted)' }}>
                          非本月日期（鎖定）
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr
                      key={slot.day}
                      className="cws-table-row border-b last:border-b-0"
                      style={slot.isToday ? { borderColor: 'var(--border-subtle)', backgroundColor: 'var(--accent-soft)' } : { borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-1.5 px-2 font-num font-bold">
                        {slot.day} {slot.isToday && <span className="text-[11px]" style={{ color: 'var(--positive)' }}>●</span>}
                      </td>
                      <td className="py-1.5 px-2 text-center">{slot.weekday}</td>
                      <td className="py-1.5 px-2 text-center">
                        <select
                          value={slot.multiplier}
                          onChange={(e) => updateEntry(slot.dateKey, { multiplier: Number(e.target.value) })}
                          className="cws-input rounded px-1.5 py-0.5 font-num"
                        >
                          <option value={1}>1x</option>
                          <option value={2}>2x</option>
                          <option value={4}>4x</option>
                        </select>
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        {privacyMode ? (
                          <span className="font-num text-xs" style={{ color: 'var(--text-muted)' }}>
                            •••••
                          </span>
                        ) : (
                          <NumericCellInput
                            min="0"
                            step="any"
                            value={slot.actualVolume}
                            emptyWhenZero
                            placeholder="0"
                            onCommit={(val) => updateEntry(slot.dateKey, { actualVolume: val })}
                            className="cws-input rounded px-2 py-0.5 w-24 text-right font-num"
                          />
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right font-num">
                        {mask(`$${slot.effectiveVolume.toLocaleString('en-US')}`)}
                      </td>
                      <td className="py-1.5 px-2 text-center font-num font-semibold" style={{ color: 'var(--accent)' }}>
                        <div className="inline-flex items-center gap-1">
                          <span>{slot.tradePts} +</span>
                          <NumericCellInput
                            min="0"
                            max="10"
                            value={slot.entry ? slot.balancePts : activeAccount.defaultBalancePts}
                            onCommit={(val) => updateEntry(slot.dateKey, { balancePts: val })}
                            className="cws-input rounded px-1 py-0.5 w-10 text-center font-num"
                          />
                          {slot.claimDeductPts > 0 && (
                            <span style={{ color: 'var(--negative)' }}>-{slot.claimDeductPts}</span>
                          )}
                          <span>= {slot.entry ? slot.totalPts : activeAccount.defaultBalancePts}</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <NumericCellInput
                          min="0"
                          step="15"
                          value={slot.claimDeductPts}
                          emptyWhenZero
                          placeholder="0"
                          onCommit={(val) => updateEntry(slot.dateKey, { claimDeductPts: val })}
                          className="cws-input rounded px-1.5 py-0.5 w-14 text-center font-num"
                          style={slot.claimDeductPts > 0 ? { color: 'var(--negative)' } : undefined}
                        />
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        {privacyMode ? (
                          <span className="font-num text-xs" style={{ color: 'var(--text-muted)' }}>
                            •••••
                          </span>
                        ) : (
                          <NumericCellInput
                            step="any"
                            min="0"
                            value={slot.wearCost}
                            emptyWhenZero
                            placeholder="0"
                            onCommit={(val) => updateEntry(slot.dateKey, { wearCost: val })}
                            className="cws-input rounded px-2 py-0.5 w-20 text-right font-num"
                          />
                        )}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={slot.airdropName}
                          placeholder="代幣名"
                          onChange={(e) => updateEntry(slot.dateKey, { airdropName: e.target.value })}
                          className="cws-input rounded px-2 py-0.5 w-24"
                        />
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        {privacyMode ? (
                          <span className="font-num text-xs" style={{ color: 'var(--text-muted)' }}>
                            •••••
                          </span>
                        ) : (
                          <NumericCellInput
                            step="any"
                            min="0"
                            value={slot.airdropIncome}
                            emptyWhenZero
                            placeholder="0"
                            onCommit={(val) => updateEntry(slot.dateKey, { airdropIncome: val })}
                            className="cws-input rounded px-2 py-0.5 w-20 text-right font-num"
                          />
                        )}
                      </td>
                      <td
                        className="py-1.5 px-2 text-right font-num font-bold"
                        style={{ color: slot.netProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {maskMoney(slot.netProfit, { signed: true })}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => openModalForDay(slot)} title="快速彈窗" className="p-1 hover:opacity-75">
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {slot.entry && (
                            <button type="button" onClick={() => deleteEntry(slot.dateKey)} title="清除該日" className="p-1 hover:opacity-75" style={{ color: 'var(--negative)' }}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-bold" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}>
                  <td colSpan={3} className="py-2.5 px-2">本月結算 (1~{validDaysInMonth} 號)</td>
                  <td className="py-2.5 px-2 text-right font-num">{mask(`$${monthlyStats.totalActualVol.toLocaleString('en-US')}`)}</td>
                  <td className="py-2.5 px-2 text-right font-num">{mask(`$${monthlyStats.totalEffectiveVol.toLocaleString('en-US')}`)}</td>
                  <td className="py-2.5 px-2 text-center font-num" style={{ color: 'var(--accent)' }}>{monthlyStats.totalPts} 分</td>
                  <td className="py-2.5 px-2 text-center font-num" style={{ color: 'var(--negative)' }}>
                    {monthlyStats.totalDeductedPts > 0 ? `-${monthlyStats.totalDeductedPts}` : '0'}
                  </td>
                  <td className="py-2.5 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                    {maskMoney(-Math.abs(monthlyStats.totalWear))} ({monthlyStats.wearBps.toFixed(2)}‱)
                  </td>
                  <td className="py-2.5 px-2">{monthlyStats.airdropCount} 筆空投</td>
                  <td className="py-2.5 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                    {maskMoney(monthlyStats.totalAirdrop, { signed: true })}
                  </td>
                  <td
                    className="py-2.5 px-2 text-right font-num"
                    style={{ color: monthlyStats.netProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {maskMoney(monthlyStats.netProfit, { signed: true })}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Quick Entry Modal (with Multi-Airdrop & Wear-Bps Anomaly Alert) */}
      {modalDay && modalDraft && activeModalSlot && (
        <ModalShell
          isOpen
          onClose={() => {
            setModalDay(null);
            setClaimContextNote('');
          }}
          ariaLabel="Alpha 每日快速記帳"
          maxWidthClass="max-w-lg"
          className="p-5 space-y-4"
        >
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold">
                快速記帳 · {activeModalSlot.dateKey} (週{activeModalSlot.weekday})
              </h3>
              <button
                type="button"
                aria-label="關閉快速記帳視窗"
                onClick={() => {
                  setModalDay(null);
                  setClaimContextNote('');
                }}
                className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {claimContextNote && (
              <div className="rounded-xl px-3 py-2 text-xs cws-badge-pos flex items-start gap-2">
                <Gift className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold">已帶入空投領獎預填（-{modalDraft.claimDeductPts} 分）：</span>
                  <span className="break-words">{claimContextNote}</span>
                </div>
              </div>
            )}

            {/* Multiplier */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                交易量加成倍率
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 4].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModalDraft((d) => ({ ...d, multiplier: m }))}
                    className="py-2 rounded-xl text-xs font-bold transition"
                    style={
                      modalDraft.multiplier === m
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                        : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                    }
                  >
                    {m}x {m === 4 ? '(BSC 4倍)' : m === 2 ? '(限價 2倍)' : '(原倍)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Powers of 2 Quick Effective Volume Buttons */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                目標有效刷量（2 的次方快捷換算實刷額）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {POWER2_AMOUNTS.map((eff) => {
                  const pts = calcTradePts(eff);
                  const neededActual = eff / modalDraft.multiplier;
                  return (
                    <button
                      key={eff}
                      type="button"
                      onClick={() =>
                        setModalDraft((d) => ({
                          ...d,
                          actualVolume: String(neededActual),
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-num font-semibold cws-elevated hover:border-emerald-400"
                    >
                      ${eff.toLocaleString('en-US')} ({pts}分)
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Actual Volume & Live Score Preview */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  實刷金額 (USDT)
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  min="0"
                  step="any"
                  value={modalDraft.actualVolume}
                  onChange={(e) => setModalDraft((d) => ({ ...d, actualVolume: e.target.value }))}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold"
                />
              </div>
              <div className="cws-elevated rounded-xl p-2.5 flex flex-col justify-center">
                <span style={{ color: 'var(--text-muted)' }}>有效刷量 & 交易分</span>
                <span className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--accent)' }}>
                  {mask(`$${((Number(modalDraft.actualVolume) || 0) * (Number(modalDraft.multiplier) || 1)).toLocaleString('en-US')}`)} ➔{' '}
                  {calcTradePts((Number(modalDraft.actualVolume) || 0) * (Number(modalDraft.multiplier) || 1))} 分
                </span>
              </div>
            </div>

            {/* Balance Points + Set Default */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  餘額積分（目前預設：{activeAccount.defaultBalancePts} 分）
                </span>
                <button
                  type="button"
                  onClick={() => setDefaultBalancePts(Number(modalDraft.balancePts) || 0)}
                  className="text-[11px] underline"
                  style={{ color: 'var(--accent)' }}
                >
                  設為每日預設餘額分
                </button>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {[0, 1, 2, 3, 4].map((bp) => (
                  <button
                    key={bp}
                    type="button"
                    onClick={() => setModalDraft((d) => ({ ...d, balancePts: bp }))}
                    className="py-1.5 rounded-xl font-num text-xs font-bold"
                    style={
                      modalDraft.balancePts === bp
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                        : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                    }
                  >
                    +{bp} 分
                  </button>
                ))}
              </div>
            </div>

            {/* Wear & Claim Deduction + Live Wear Bps Alert */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  當日磨損 (U) · 即時 {modalWearBps.toFixed(2)} ‱
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  min="0"
                  step="any"
                  value={modalDraft.wearCost}
                  onChange={(e) => setModalDraft((d) => ({ ...d, wearCost: e.target.value }))}
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  領獎扣分
                </label>
                <div className="flex gap-1">
                  {[0, 15, 30].map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      onClick={() => setModalDraft((d) => ({ ...d, claimDeductPts: pts }))}
                      className="flex-1 py-2 rounded-xl font-num font-bold text-xs"
                      style={
                        modalDraft.claimDeductPts === pts
                          ? { backgroundColor: pts > 0 ? 'var(--negative)' : 'var(--accent)', color: pts > 0 ? '#fff' : 'var(--accent-contrast)' }
                          : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                      }
                    >
                      {pts === 0 ? '0' : `-${pts}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {activeRecent7d.avgWearBps > 0 && modalWearBps > activeRecent7d.avgWearBps * 1.5 && (
              <div className="rounded-xl px-3 py-2 text-xs flex items-center gap-2 cws-badge-warn">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  磨損異常提示：今日磨損率 <strong>{modalWearBps.toFixed(2)}‱</strong> 高於近 7 日均值（{activeRecent7d.avgWearBps.toFixed(2)}‱）逾 1.5 倍，請留意盤口滑點或夾子！
                </span>
              </div>
            )}

            {/* Multi-Airdrop Support (backward compatible with legacy single entry) */}
            <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold">當日空投收益明細（支援單日多筆分開記）</span>
                <button
                  type="button"
                  onClick={() =>
                    setModalDraft((d) => {
                      const prevDrops = d.airdrops || [];
                      if (prevDrops.length === 0 && (d.airdropName || Number(d.airdropIncome) > 0)) {
                        return {
                          ...d,
                          airdrops: [
                            { name: d.airdropName || '', income: String(d.airdropIncome || '') },
                            { name: '', income: '' },
                          ],
                          airdropName: '',
                          airdropIncome: '',
                        };
                      }
                      return {
                        ...d,
                        airdrops: [...prevDrops, { name: '', income: '' }],
                      };
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Plus className="w-3 h-3" /> 新增空投筆數
                </button>
              </div>
              {(modalDraft.airdrops || []).length === 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={modalDraft.airdropName}
                    placeholder="空投項目（例如 SIGN）"
                    onChange={(e) => setModalDraft((d) => ({ ...d, airdropName: e.target.value }))}
                    className="cws-input rounded-xl px-2.5 py-1.5"
                  />
                  <input
                    type={privacyMode ? 'password' : 'number'}
                    min="0"
                    step="any"
                    value={modalDraft.airdropIncome}
                    placeholder="空投收入 (U)"
                    onChange={(e) => setModalDraft((d) => ({ ...d, airdropIncome: e.target.value }))}
                    className="cws-input rounded-xl px-2.5 py-1.5 font-num"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  {modalDraft.airdrops.map((drop, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="代幣名稱"
                        value={drop.name}
                        onChange={(e) =>
                          setModalDraft((d) => ({
                            ...d,
                            airdrops: d.airdrops.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                          }))
                        }
                        className="cws-input rounded-lg px-2.5 py-1.5 flex-1"
                      />
                      <input
                        type={privacyMode ? 'password' : 'number'}
                        step="any"
                        min="0"
                        placeholder="金額 U"
                        value={drop.income}
                        onChange={(e) =>
                          setModalDraft((d) => ({
                            ...d,
                            airdrops: d.airdrops.map((x, i) => (i === idx ? { ...x, income: e.target.value } : x)),
                          }))
                        }
                        className="cws-input rounded-lg px-2.5 py-1.5 w-24 font-num text-right"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setModalDraft((d) => {
                            const nextDrops = d.airdrops.filter((_, i) => i !== idx);
                            return {
                              ...d,
                              airdrops: nextDrops,
                              ...(nextDrops.length === 0 ? { airdropName: '', airdropIncome: '0' } : {}),
                            };
                          })
                        }
                        className="p-1 hover:opacity-75"
                        style={{ color: 'var(--negative)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              {activeModalSlot.entry ? (
                <button
                  type="button"
                  onClick={() => {
                    deleteEntry(activeModalSlot.dateKey);
                    setModalDay(null);
                    setClaimContextNote('');
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold"
                  style={{ color: 'var(--negative)' }}
                >
                  刪除本日紀錄
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalDay(null);
                    setClaimContextNote('');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cws-elevated"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={saveModalDraft}
                  className="px-4 py-2 rounded-xl text-xs font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  儲存記帳
                </button>
              </div>
            </div>
        </ModalShell>
      )}
      {alphaToast && (
        <div className="fixed bottom-24 lg:bottom-6 right-4 z-50 max-w-sm">
          <StatusToast
            message={alphaToast.message}
            tone={alphaToast.tone}
            onDismiss={() => setAlphaToast(null)}
          />
        </div>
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
