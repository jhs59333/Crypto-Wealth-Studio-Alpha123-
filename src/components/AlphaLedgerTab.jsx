import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Coins,
  Download,
  Edit3,
  Plus,
  Sparkles,
  Table,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';

const STORAGE_KEY = 'cws_v17_alpha_accounts';
const ACTIVE_ACC_KEY = 'cws_v17_alpha_active_account';
const AUTO_BAL_KEY = 'cws_v17_alpha_auto_balance';

const POWER2_AMOUNTS = [4096, 8192, 16384, 32768, 65536, 131072, 262144];
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
        onCommit(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
      }}
      className={className}
      style={style}
    />
  );
}

function computeAccountRolling15(acc, anchorDate, autoBalanceUnlogged) {
  const entries = acc?.entries || {};
  const hasAnyEntry = Object.keys(entries).length > 0;
  let grossPts = 0;
  let totalDeducted = 0;
  let expiringTomorrowPts = 0;

  for (let offset = 0; offset < 15; offset += 1) {
    const d = new Date(anchorDate);
    d.setDate(anchorDate.getDate() - offset);
    const key = formatDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
    const e = entries[key];
    let dayGross = 0;
    let dayDeduct = 0;

    if (e) {
      const eff = Number(e.actualVolume || 0) * (Number(e.multiplier) || 1);
      const tPts = calcTradePts(eff);
      const bPts = Number(e.balancePts ?? acc.defaultBalancePts ?? 0);
      dayGross = eff > 0 ? tPts + bPts : bPts;
      dayDeduct = Number(e.claimDeductPts || 0);
    } else if (autoBalanceUnlogged && hasAnyEntry) {
      dayGross = Number(acc.defaultBalancePts ?? 0);
    }

    grossPts += dayGross;
    totalDeducted += dayDeduct;
    if (offset === 14) {
      expiringTomorrowPts = dayGross - dayDeduct;
    }
  }

  return {
    netPts: grossPts - totalDeducted,
    grossPts,
    totalDeducted,
    expiringTomorrowPts,
  };
}

function getDaysInMonth(year, month1Based) {
  return new Date(year, month1Based, 0).getDate();
}

function calcTradePts(effectiveVol) {
  if (!effectiveVol || effectiveVol < 2) return 0;
  return Math.floor(Math.log2(effectiveVol));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateKey(year, month1Based, day) {
  return `${year}-${pad2(month1Based)}-${pad2(day)}`;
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

function buildDemoEntries(year, month1Based) {
  const prevMonthDate = new Date(year, month1Based - 2, 1);
  const py = prevMonthDate.getFullYear();
  const pm = prevMonthDate.getMonth() + 1;
  const prevDays = getDaysInMonth(py, pm);

  const entries = {};
  // Late previous month entries for cross-month 15-day rolling test
  for (let d = Math.max(1, prevDays - 5); d <= prevDays; d++) {
    const key = formatDateKey(py, pm, d);
    entries[key] = {
      actualVolume: 16384,
      multiplier: 4,
      balancePts: 2,
      wearCost: 3.4,
      claimDeductPts: d === prevDays ? 15 : 0,
      airdropName: d === prevDays ? 'ALPHA-INIT' : '',
      airdropIncome: d === prevDays ? 48.0 : 0,
    };
  }

  const maxD = getDaysInMonth(year, month1Based);
  const sampleDays = Math.min(25, maxD);
  for (let d = 1; d <= sampleDays; d++) {
    const key = formatDateKey(year, month1Based, d);
    const mult = d % 3 === 0 ? 2 : 4;
    const actualVol = mult === 4 ? 16384 : 32768;
    const isDrop = d === 6 || d === 14 || d === 22;
    entries[key] = {
      actualVolume: actualVol,
      multiplier: mult,
      balancePts: 2,
      wearCost: Number((actualVol * 0.00021).toFixed(2)),
      claimDeductPts: isDrop ? 15 : 0,
      airdropName: isDrop ? (d === 6 ? 'SIGN' : d === 14 ? 'PORT3' : 'SOON') : '',
      airdropIncome: isDrop ? (d === 22 ? 68.5 : 54.0) : 0,
    };
  }
  return entries;
}

export default function AlphaLedgerTab({ privacyMode, syncState, onOpenSyncModal }) {
  const now = new Date();
  const todayKey = formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const [accounts, setAccounts] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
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
    return localStorage.getItem(ACTIVE_ACC_KEY) || 'acc-main';
  });

  const [selectedMonth, setSelectedMonth] = useState(() => {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  });

  const [viewMode, setViewMode] = useState('calendar'); // 'calendar' | 'table'
  const [modalDay, setModalDay] = useState(null);
  const [newAccName, setNewAccName] = useState('');
  const [showNewAccForm, setShowNewAccForm] = useState(false);
  const [renamingAccId, setRenamingAccId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [autoBalanceUnlogged, setAutoBalanceUnlogged] = useState(() => {
    return localStorage.getItem(AUTO_BAL_KEY) === 'true';
  });
  const [matrixOpen, setMatrixOpen] = useState(() => accounts.length > 1);
  const fileInputRef = useRef(null);
  const accountsMountedRef = useRef(false);
  const activeAccMountedRef = useRef(false);
  const autoBalMountedRef = useRef(false);

  useEffect(() => {
    localStorage.setItem(AUTO_BAL_KEY, String(autoBalanceUnlogged));
    if (autoBalMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      autoBalMountedRef.current = true;
    }
  }, [autoBalanceUnlogged]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
    if (accountsMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      accountsMountedRef.current = true;
    }
  }, [accounts]);

  useEffect(() => {
    localStorage.setItem(ACTIVE_ACC_KEY, activeAccId);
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
    return [y || now.getFullYear(), m || now.getMonth() + 1];
  }, [selectedMonth]);

  const validDaysInMonth = getDaysInMonth(yearNum, monthNum);

  // Build fixed 1..31 slots
  const daySlots31 = useMemo(() => {
    return Array.from({ length: 31 }, (_, i) => {
      const day = i + 1;
      const isValid = day <= validDaysInMonth;
      const dateKey = isValid ? formatDateKey(yearNum, monthNum, day) : null;
      const weekday = isValid ? WEEKDAY_LABELS[new Date(yearNum, monthNum - 1, day).getDay()] : '-';
      const entry = dateKey ? activeAccount.entries[dateKey] || null : null;
      const multiplier = entry?.multiplier ?? 4;
      const actualVolume = Number(entry?.actualVolume || 0);
      const effectiveVolume = actualVolume * multiplier;
      const tradePts = calcTradePts(effectiveVolume);
      const balancePts = entry ? Number(entry.balancePts ?? activeAccount.defaultBalancePts) : 0;
      const grossPts = entry && actualVolume > 0 ? tradePts + balancePts : entry ? balancePts : 0;
      const claimDeductPts = entry ? Number(entry.claimDeductPts || 0) : 0;
      const totalPts = grossPts - claimDeductPts;
      const wearCost = Number(entry?.wearCost || 0);
      const airdropIncome = Number(entry?.airdropIncome || 0);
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
        airdropIncome,
        airdropName: entry?.airdropName || '',
        netProfit,
      };
    });
  }, [yearNum, monthNum, validDaysInMonth, activeAccount, todayKey]);

  // Monthly aggregates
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
      if (slot.airdropIncome > 0 || slot.airdropName || slot.claimDeductPts > 0) airdropCount += 1;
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

  // Cross-month 15-day rolling points calculation (with -15 claim deduction & T-14 expiring warning)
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

  // All-account matrix + cumulative all-time ROI
  const allAccountMatrix = useMemo(() => {
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const todayAnchor = new Date(ty, tm - 1, td);
    const monthPrefix = `${yearNum}-${pad2(monthNum)}-`;
    const rows = accounts.map((acc) => {
      const entries = acc.entries || {};
      const todayEntry = entries[todayKey];
      const todayDone = Boolean(todayEntry && Number(todayEntry.actualVolume || 0) > 0);
      const r15 = computeAccountRolling15(acc, todayAnchor, autoBalanceUnlogged);

      let monthNetProfit = 0;
      let allTimeWear = 0;
      let allTimeAirdrop = 0;
      let allTimeAirdropCount = 0;

      for (const [dk, e] of Object.entries(entries)) {
        const wear = Number(e?.wearCost || 0);
        const drop = Number(e?.airdropIncome || 0);
        allTimeWear += wear;
        allTimeAirdrop += drop;
        if (drop > 0 || e?.airdropName || Number(e?.claimDeductPts || 0) > 0) {
          allTimeAirdropCount += 1;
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
        expiringTomorrow: r15.expiringTomorrowPts,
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

  const updateEntry = (dateKey, patch) => {
    if (!dateKey) return;
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== activeAccount.id) return acc;
        const existing = acc.entries[dateKey] || {
          actualVolume: 0,
          multiplier: 4,
          balancePts: acc.defaultBalancePts ?? 2,
          wearCost: 0,
          claimDeductPts: 0,
          airdropName: '',
          airdropIncome: 0,
        };
        return {
          ...acc,
          entries: {
            ...acc.entries,
            [dateKey]: { ...existing, ...patch },
          },
        };
      })
    );
  };

  const deleteEntry = (dateKey) => {
    if (!dateKey) return;
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== activeAccount.id) return acc;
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
    if (
      !window.confirm(
        `確定要刪除帳號「${targetAcc?.name || id}」及其所有記帳紀錄嗎？此動作會同步更新雲端備份。`
      )
    ) {
      return;
    }
    const remaining = accounts.filter((a) => a.id !== id);
    setAccounts(remaining);
    if (activeAccId === id) setActiveAccId(remaining[0].id);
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

  const handleLoadDemo = () => {
    if (
      !window.confirm(
        `確定要在「${activeAccount.name}」載入 ${selectedMonth} 示範數據嗎？這會覆蓋本月及上月底對應日期的紀錄。`
      )
    ) {
      return;
    }
    const demo = buildDemoEntries(yearNum, monthNum);
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === activeAccount.id
          ? { ...acc, entries: { ...acc.entries, ...demo } }
          : acc
      )
    );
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
          window.alert('JSON 格式不符：必須為包含 id、name、entries 的帳號陣列。');
          return;
        }
        const entryCount = parsed.reduce(
          (sum, acc) => sum + Object.keys(acc.entries || {}).length,
          0
        );
        if (
          !window.confirm(
            `確定要還原這份備份嗎？（共 ${parsed.length} 個帳號、${entryCount} 筆紀錄，將取代目前本機所有帳號資料）`
          )
        ) {
          return;
        }
        setAccounts(parsed);
        setActiveAccId(parsed[0].id);
      } catch {
        window.alert('無法解析 JSON 檔案，請確認備份檔未損毀。');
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

  const mask = (text) => (privacyMode ? '•••••' : text);

  // Modal state helper
  const activeModalSlot = modalDay ? daySlots31[modalDay - 1] : null;
  const [modalDraft, setModalDraft] = useState(null);

  const openModalForDay = (slot) => {
    if (!slot.isValid) return;
    setModalDay(slot.day);
    setModalDraft({
      actualVolume: String(slot.entry ? Number(slot.entry.actualVolume ?? 0) : 16384),
      multiplier: slot.multiplier || 4,
      balancePts: slot.entry ? slot.balancePts : activeAccount.defaultBalancePts ?? 2,
      wearCost: String(slot.wearCost || 0),
      claimDeductPts: slot.entry ? Number(slot.entry.claimDeductPts || 0) : 0,
      airdropName: slot.airdropName || '',
      airdropIncome: String(slot.airdropIncome || 0),
    });
  };

  const saveModalDraft = () => {
    if (!activeModalSlot || !modalDraft) return;
    updateEntry(activeModalSlot.dateKey, {
      actualVolume: Number(modalDraft.actualVolume) || 0,
      multiplier: Number(modalDraft.multiplier) || 1,
      balancePts: Number(modalDraft.balancePts) || 0,
      wearCost: Number(modalDraft.wearCost) || 0,
      claimDeductPts: Number(modalDraft.claimDeductPts) || 0,
      airdropName: modalDraft.airdropName || '',
      airdropIncome: Number(modalDraft.airdropIncome) || 0,
    });
    setModalDay(null);
  };

  return (
    <div className="space-y-5">
      {/* Top Bar: Accounts + Month + Actions */}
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
            onClick={handleLoadDemo}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-80 font-semibold"
          >
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--warning)' }} />
            載入示範數據
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-80"
          >
            <Download className="w-3.5 h-3.5" /> JSON 備份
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
            <Download className="w-3.5 h-3.5" /> 匯出 CSV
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

      {/* All-Account Overview Matrix & Cumulative All-Time ROI */}
      <div className="cws-panel rounded-2xl p-4 space-y-3">
        <button
          type="button"
          onClick={() => setMatrixOpen((v) => !v)}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              全帳號總覽矩陣 & 歷史累計 ROI（{accounts.length} 帳號）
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
              歷史累計總淨利 {mask(`${allAccountMatrix.totals.allTimeNetProfit >= 0 ? '+' : ''}$${allAccountMatrix.totals.allTimeNetProfit.toFixed(2)} U`)}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {matrixOpen ? '收合矩陣' : '展開矩陣'}
            {matrixOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {matrixOpen && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-2 text-left">帳號</th>
                  <th className="py-2 px-2 text-center">今日進度</th>
                  <th className="py-2 px-2 text-right">今日 15 日淨積分</th>
                  <th className="py-2 px-2 text-right">明日過期 (T-14)</th>
                  <th className="py-2 px-2 text-right">{selectedMonth} 淨利</th>
                  <th className="py-2 px-2 text-right">累計空投</th>
                  <th className="py-2 px-2 text-right">累計磨損</th>
                  <th className="py-2 px-2 text-right">歷史累計總淨利</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {allAccountMatrix.rows.map((r) => {
                  const isActive = r.id === activeAccount.id;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setActiveAccId(r.id)}
                      className="cursor-pointer hover:bg-white/[0.03] transition"
                      style={isActive ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                    >
                      <td className="py-2 px-2 font-semibold">
                        {r.name} {isActive && <span className="text-[10px] ml-1" style={{ color: 'var(--accent)' }}>● 當前</span>}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                            r.todayDone
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {r.todayDone ? '今日已刷' : '待刷'}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                        {r.rolling15Net} 分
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
                        {mask(`${r.monthNetProfit >= 0 ? '+' : ''}$${r.monthNetProfit.toFixed(2)}`)}
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                        {mask(`+$${r.allTimeAirdrop.toFixed(2)}`)} ({r.allTimeAirdropCount}次)
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                        {mask(`-$${r.allTimeWear.toFixed(2)}`)}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-bold"
                        style={{ color: r.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {mask(`${r.allTimeNetProfit >= 0 ? '+' : ''}$${r.allTimeNetProfit.toFixed(2)} U`)}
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
                    <td colSpan={2} />
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {mask(`${allAccountMatrix.totals.monthNetProfit >= 0 ? '+' : ''}$${allAccountMatrix.totals.monthNetProfit.toFixed(2)}`)}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                      {mask(`+$${allAccountMatrix.totals.allTimeAirdrop.toFixed(2)}`)}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                      {mask(`-$${allAccountMatrix.totals.allTimeWear.toFixed(2)}`)}
                    </td>
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {mask(`${allAccountMatrix.totals.allTimeNetProfit >= 0 ? '+' : ''}$${allAccountMatrix.totals.allTimeNetProfit.toFixed(2)} U`)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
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
            {mask(privacyMode ? '' : `$${monthlyStats.totalActualVol.toLocaleString('en-US')}`)}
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
            {mask(`-$${monthlyStats.totalWear.toFixed(2)} U`)}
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
            {mask(`+$${monthlyStats.totalAirdrop.toFixed(2)} U`)}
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
            {mask(`${monthlyStats.netProfit >= 0 ? '+' : ''}$${monthlyStats.netProfit.toFixed(2)} U`)}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            本月累計總積分：{monthlyStats.totalPts} 分
          </div>
        </div>
      </div>

      {/* View Switcher & 1..31 Forced Ledger */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Coins className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {selectedMonth} 每日刷量記帳本（強制完整顯示 1～31 號）
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              支援「月曆格子」快速彈窗記帳，或切換「1~31 明細表」直接在表格內即時編輯。公式：交易分 = floor(log2(實刷 × 倍率))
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
                        <span style={{ color: 'var(--negative)' }}>{mask(`-$${slot.wearCost.toFixed(2)}`)}</span>
                      </div>
                      {(slot.airdropIncome > 0 || slot.airdropName) && (
                        <div className="truncate font-semibold text-emerald-400">
                          🎁 {slot.airdropName || '空投'}{' '}
                          {slot.airdropIncome > 0 ? mask(`+$${slot.airdropIncome.toFixed(1)}`) : '待記金額'}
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
                        <span>{mask(`${slot.netProfit >= 0 ? '+' : ''}${slot.netProfit.toFixed(2)}`)}</span>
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
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-2 text-left">日</th>
                  <th className="py-2 px-2 text-center">週</th>
                  <th className="py-2 px-2 text-center">倍率</th>
                  <th className="py-2 px-2 text-right">實刷額 (U)</th>
                  <th className="py-2 px-2 text-right">有效刷量</th>
                  <th className="py-2 px-2 text-center">交易+餘額分</th>
                  <th className="py-2 px-2 text-center">領獎扣分</th>
                  <th className="py-2 px-2 text-right">磨損 (U)</th>
                  <th className="py-2 px-2 text-left">空投項目</th>
                  <th className="py-2 px-2 text-right">空投收入 (U)</th>
                  <th className="py-2 px-2 text-right">當日淨利</th>
                  <th className="py-2 px-2 text-center">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {daySlots31.map((slot) => {
                  if (!slot.isValid) {
                    return (
                      <tr key={slot.day} className="opacity-45" style={{ backgroundColor: 'var(--bg-input)' }}>
                        <td className="py-2 px-2 font-num font-bold">{slot.day}</td>
                        <td colSpan={11} className="py-2 px-2 text-center" style={{ color: 'var(--text-muted)' }}>
                          非本月日期（鎖定）
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr
                      key={slot.day}
                      style={slot.isToday ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                    >
                      <td className="py-1.5 px-2 font-num font-bold">
                        {slot.day} {slot.isToday && <span className="text-[10px] text-emerald-400">●</span>}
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
                        {mask(`${slot.netProfit >= 0 ? '+' : ''}${slot.netProfit.toFixed(2)}`)}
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
                    {mask(`-$${monthlyStats.totalWear.toFixed(2)}`)} ({monthlyStats.wearBps.toFixed(2)}‱)
                  </td>
                  <td className="py-2.5 px-2">{monthlyStats.airdropCount} 筆空投</td>
                  <td className="py-2.5 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                    {mask(`+$${monthlyStats.totalAirdrop.toFixed(2)}`)}
                  </td>
                  <td
                    className="py-2.5 px-2 text-right font-num"
                    style={{ color: monthlyStats.netProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {mask(`${monthlyStats.netProfit >= 0 ? '+' : ''}$${monthlyStats.netProfit.toFixed(2)}`)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Quick Entry Modal */}
      {modalDay && modalDraft && activeModalSlot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="cws-panel rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold">
                快速記帳 · {activeModalSlot.dateKey} (週{activeModalSlot.weekday})
              </h3>
              <button type="button" onClick={() => setModalDay(null)} className="p-1 rounded hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>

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
                  type="number"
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
                  ${((Number(modalDraft.actualVolume) || 0) * (Number(modalDraft.multiplier) || 1)).toLocaleString('en-US')} ➔{' '}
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

            {/* Wear, Claim Deduction & Airdrop */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  當日磨損 (U)
                </label>
                <input
                  type="number"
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
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  空投項目
                </label>
                <input
                  type="text"
                  value={modalDraft.airdropName}
                  placeholder="例如 SIGN"
                  onChange={(e) => setModalDraft((d) => ({ ...d, airdropName: e.target.value }))}
                  className="cws-input rounded-xl px-2.5 py-2 w-full"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  空投收入 (U)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={modalDraft.airdropIncome}
                  onChange={(e) => setModalDraft((d) => ({ ...d, airdropIncome: e.target.value }))}
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              {activeModalSlot.entry ? (
                <button
                  type="button"
                  onClick={() => {
                    deleteEntry(activeModalSlot.dateKey);
                    setModalDay(null);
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
                  onClick={() => setModalDay(null)}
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
          </div>
        </div>
      )}
    </div>
  );
}
