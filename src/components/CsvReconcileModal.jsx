import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { formatMoney } from '../utils/currencyStore';
import {
  DUAL_INVEST_UPDATED_EVENT,
  readDualInvestState,
  saveDualInvestState,
} from '../utils/dualInvestEngine';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';
import {
  applyReconciledDualRows,
  applyReconciledSpotRows,
  parseExchangeCsv,
  reconcileCsvRows,
} from '../utils/exchangeCsvReconciler';

const SOURCE_OPTIONS = [
  { id: 'auto', label: 'Auto 自動偵測' },
  { id: 'binance_spot', label: '幣安現貨 (Binance Spot)' },
  { id: 'binance_dual', label: '幣安雙幣 (Binance Dual)' },
  { id: 'okx_spot', label: 'OKX 現貨 (OKX Spot)' },
];

const FORMAT_LABELS = {
  binance_spot: '幣安現貨成交紀錄',
  binance_dual: '幣安雙幣投資紀錄',
  okx_spot: 'OKX 現貨成交紀錄',
  unknown: '未能辨識格式',
};

const STATUS_BADGE = {
  new: { cls: 'cws-badge-neg', label: '漏記待補' },
  partial_diff: { cls: 'cws-badge-warn', label: '差異需確認' },
  matched: { cls: 'cws-badge-pos', label: '已吻合' },
};

const STATUS_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'new', label: '漏記待補' },
  { id: 'partial_diff', label: '差異需確認' },
  { id: 'matched', label: '已吻合' },
];

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function formatQtyText(qty, symbol) {
  const num = Number(qty || 0);
  if (!Number.isFinite(num) || num === 0) return '0';
  const maxDigits = symbol === 'BTC' ? 6 : symbol === 'ETH' ? 5 : 4;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  });
}

function formatPriceText(price) {
  const num = Number(price || 0);
  if (!Number.isFinite(num) || num <= 0) return '—';
  const decimals = num >= 100 ? 2 : num >= 1 ? 3 : 4;
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export default function CsvReconcileModal({
  onClose,
  portfolio,
  onCommitPortfolio,
  privacyMode,
  currencyPrefs,
}) {
  const [sourceHint, setSourceHint] = useState('auto');
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [dualState, setDualState] = useState(readDualInvestState);
  const [selectedMap, setSelectedMap] = useState({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [markSettledDualSynced, setMarkSettledDualSynced] = useState(true);
  const [importFeedback, setImportFeedback] = useState(null);

  const fileInputRef = useRef(null);
  const prevInputKeyRef = useRef('');

  useEffect(() => {
    const syncDual = (evt) => {
      const next = evt?.detail?.state || readDualInvestState();
      setDualState(next);
    };
    const syncCloud = () => {
      setDualState(readDualInvestState());
    };
    window.addEventListener(DUAL_INVEST_UPDATED_EVENT, syncDual);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncCloud);
    return () => {
      window.removeEventListener(DUAL_INVEST_UPDATED_EVENT, syncDual);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncCloud);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parseResult = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseExchangeCsv(csvText, { sourceHint });
  }, [csvText, sourceHint]);

  const reconcileResult = useMemo(() => {
    if (!parseResult) return null;
    return reconcileCsvRows(parseResult.parsedRows || [], {
      portfolio,
      dualState,
    });
  }, [parseResult, portfolio, dualState]);

  useEffect(() => {
    if (!reconcileResult?.items) {
      setSelectedMap({});
      prevInputKeyRef.current = '';
      return;
    }
    const inputKey = `${sourceHint}::${csvText}`;
    if (prevInputKeyRef.current !== inputKey) {
      prevInputKeyRef.current = inputKey;
      const initial = {};
      for (const item of reconcileResult.items) {
        const key = item.rowHash || item.id;
        initial[key] = Boolean(item.selected);
      }
      setSelectedMap(initial);
      setImportFeedback(null);
    }
  }, [reconcileResult, csvText, sourceHint]);

  const handleLoadFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      setFileName(file.name || 'uploaded.csv');
      setCsvText(text);
      setImportFeedback(null);
    } catch {
      setImportFeedback({
        type: 'neg',
        text: '讀取 CSV 檔案失敗，請確認檔案為 UTF-8 / 純文字 CSV 格式。',
      });
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleLoadFile(file);
  };

  const allItems = reconcileResult?.items || [];

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return allItems;
    return allItems.filter((it) => it.status === statusFilter);
  }, [allItems, statusFilter]);

  const selectedItems = useMemo(
    () => allItems.filter((it) => Boolean(selectedMap[it.rowHash || it.id])),
    [allItems, selectedMap]
  );

  const selectedTotalUsdt = useMemo(
    () =>
      selectedItems.reduce((sum, it) => {
        const val = it.kind === 'dual' ? Number(it.principalUsd || it.amountUsdt || 0) : Number(it.amountUsdt || 0);
        return sum + (Number.isFinite(val) ? val : 0);
      }, 0),
    [selectedItems]
  );

  const toggleRow = (key) => {
    setSelectedMap((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSelectByStatus = (mode) => {
    const next = {};
    for (const item of allItems) {
      const key = item.rowHash || item.id;
      if (mode === 'all') next[key] = true;
      else if (mode === 'new') next[key] = item.status === 'new';
      else next[key] = false;
    }
    setSelectedMap(next);
  };

  const handleApplySelected = () => {
    if (selectedItems.length === 0) {
      setImportFeedback({ type: 'warn', text: '請先勾選至少一筆要匯入的對帳紀錄。' });
      return;
    }

    const spotItems = selectedItems
      .filter((it) => it.kind === 'spot')
      .map((it) => ({ ...it, selected: true }));
    const dualItems = selectedItems
      .filter((it) => it.kind === 'dual')
      .map((it) => ({ ...it, selected: true }));

    let spotApplied = 0;
    let dualApplied = 0;

    if (spotItems.length > 0 && typeof onCommitPortfolio === 'function') {
      onCommitPortfolio((prev) => {
        const res = applyReconciledSpotRows(prev, spotItems);
        spotApplied = Number(res?.appliedCount || 0);
        return res?.nextPortfolio || prev;
      });
    }

    if (dualItems.length > 0) {
      const latestDual = readDualInvestState();
      const dualRes = applyReconciledDualRows(latestDual, dualItems, {
        markSynced: markSettledDualSynced,
      });
      dualApplied = Number(dualRes?.appliedCount || 0);
      if (dualApplied > 0 && dualRes?.nextDualState) {
        const savedDual = saveDualInvestState(dualRes.nextDualState, { origin: 'csv-reconcile' });
        setDualState(savedDual);
        if (!isApplyingRemote()) {
          notifyLocalDataChanged();
        }
      }
    }

    setSelectedMap((prev) => {
      const next = { ...prev };
      for (const item of selectedItems) {
        next[item.rowHash || item.id] = false;
      }
      return next;
    });

    if (spotApplied === 0 && dualApplied === 0) {
      setImportFeedback({
        type: 'warn',
        text: '勾選紀錄已存在於本地帳本中（冪等保護已略過重複寫入）。',
      });
      return;
    }

    setImportFeedback({
      type: 'pos',
      text: `已完成本地對帳匯入：新增 ${spotApplied} 筆現貨成交、${dualApplied} 筆雙幣投資紀錄（已同步本地帳本與雙幣面板）。`,
    });
  };

  const handleResetInput = () => {
    setCsvText('');
    setFileName('');
    setSelectedMap({});
    setImportFeedback(null);
    prevInputKeyRef.current = '';
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="交易所 CSV 本地對帳匯入"
        className="cws-panel rounded-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl"
      >
        {/* Header */}
        <div
          className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h3 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                交易所 CSV 匯入對帳（Binance 現貨 / 雙幣 × OKX 現貨）
              </h3>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold cws-badge-pos">
                <ShieldCheck className="w-3.5 h-3.5" />
                純瀏覽器本地解析・免 API Key・資料不離線外傳
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              僅彙入 6 幣現貨（Binance: BTC/ETH/ADA；OKX: ONDO/HBAR/LINK）與 BTC/ETH 雙幣投資紀錄；其餘幣種自動略過不污染帳本。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉對帳匯入視窗"
            className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
            title="關閉視窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source selector + Drag/Drop & File Upload + Paste Area */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 space-y-3">
            <div className="cws-card rounded-xl p-3 space-y-2">
              <label className="text-xs font-semibold block" style={{ color: 'var(--text-primary)' }}>
                CSV 來源格式
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {SOURCE_OPTIONS.map((opt) => {
                  const active = sourceHint === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSourceHint(opt.id)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-left transition"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="cws-card rounded-xl p-4 text-center cursor-pointer space-y-2 transition"
              style={{
                borderStyle: 'dashed',
                borderColor: isDragging ? 'var(--accent)' : 'var(--border-strong)',
                backgroundColor: isDragging ? 'var(--accent-soft)' : 'var(--bg-card)',
              }}
            >
              <Upload className="w-6 h-6 mx-auto" style={{ color: 'var(--accent)' }} />
              <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                拖放 `.csv` 檔案至此，或點擊選擇檔案
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {fileName ? `已載入：${fileName}` : '支援 UTF-8 BOM、引號千分位逗號與中英文交易所匯出表頭'}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleLoadFile(e.target.files?.[0])}
              />
            </div>
          </div>

          <div className="lg:col-span-7 cws-card rounded-xl p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                或直接貼上 CSV 原始內容
              </label>
              {csvText && (
                <button
                  type="button"
                  onClick={handleResetInput}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RotateCcw className="w-3 h-3" /> 清空
                </button>
              )}
            </div>
            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setFileName('');
              }}
              rows={6}
              placeholder="貼上 Binance 現貨成交紀錄、Binance 雙幣投資匯出、或 OKX 現貨帳單 CSV..."
              className="cws-input font-num w-full rounded-lg p-2.5 text-[11px] flex-1 min-h-[140px]"
            />
          </div>
        </div>

        {/* Parse & Reconcile Summary */}
        {parseResult && reconcileResult && (
          <div className="space-y-3">
            <div className="cws-card rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold cws-badge-info">
                  偵測格式：{FORMAT_LABELS[parseResult.format] || parseResult.format}
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  原始 {parseResult.totalRows} 列 · 納入 {parseResult.parsedRows.length} 筆
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold font-num cws-badge-neg">
                  漏記待補 {reconcileResult.newCount}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold font-num cws-badge-warn">
                  差異需確認 {reconcileResult.diffCount}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold font-num cws-badge-pos">
                  已吻合 {reconcileResult.matchedCount}
                </span>
              </div>
              <div className="font-num text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                待補金額總計：
                <span style={{ color: 'var(--accent)' }}>
                  {maskValue(privacyMode, formatMoney(reconcileResult.totalUsdtDelta, currencyPrefs))}
                </span>
              </div>
            </div>

            {/* Skipped out-of-scope & errors summary */}
            {(parseResult.skippedCount > 0 || (parseResult.errors && parseResult.errors.length > 0)) && (
              <div className="rounded-xl p-3 text-xs space-y-1 cws-badge-warn">
                {parseResult.skippedCount > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      已略過 {parseResult.skippedCount} 筆範圍外／非目標紀錄：
                    </span>
                    <span className="font-normal">
                      {Array.isArray(parseResult.skippedReasons) && parseResult.skippedReasons.length > 0
                        ? parseResult.skippedReasons.slice(0, 5).join('；')
                        : '非 6 幣現貨或非 BTC/ETH 雙幣紀錄'}
                    </span>
                  </div>
                )}
                {Array.isArray(parseResult.errors) && parseResult.errors.length > 0 && (
                  <div className="text-[11px]">
                    解析警示：{parseResult.errors.slice(0, 3).join('；')}
                  </div>
                )}
              </div>
            )}

            {/* Filter & Bulk selection toolbar */}
            {allItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {STATUS_FILTERS.map((f) => {
                    const active = statusFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition"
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
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleSelectByStatus('new')}
                    className="px-2.5 py-1 rounded-lg font-semibold cws-elevated hover:opacity-85"
                    style={{ color: 'var(--accent)' }}
                  >
                    僅選漏記待補
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectByStatus('all')}
                    className="px-2.5 py-1 rounded-lg font-semibold cws-elevated hover:opacity-85"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    全選
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectByStatus('none')}
                    className="px-2.5 py-1 rounded-lg font-semibold cws-elevated hover:opacity-85"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    全部取消
                  </button>
                </div>
                {allItems.some((it) => it.kind === 'dual' && it.outcome !== 'open') && (
                  <label className="w-full flex items-center gap-2 pt-1 text-[11px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={markSettledDualSynced}
                      onChange={(e) => setMarkSettledDualSynced(e.target.checked)}
                    />
                    <span>已結算雙幣僅補記歷史追蹤（不重複改寫實盤餘額）</span>
                  </label>
                )}
              </div>
            )}

            {/* Diff Preview (Mobile Cards + Desktop Table) */}
            {filteredItems.length === 0 ? (
              <div role="status" className="cws-card p-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                {allItems.length === 0
                  ? '目前 CSV 內沒有可對帳的 6 幣現貨或 BTC/ETH 雙幣紀錄。'
                  : '目前篩選狀態下沒有符合的紀錄。'}
              </div>
            ) : (
              <>
                <div className="md:hidden max-h-[340px] overflow-y-auto space-y-2 pr-0.5">
                  {filteredItems.map((item) => {
                    const rowKey = item.rowHash || item.id;
                    const checked = Boolean(selectedMap[rowKey]);
                    const badge = STATUS_BADGE[item.status] || STATUS_BADGE.matched;
                    const isDual = item.kind === 'dual';
                    const displayPrice = isDual ? item.strikePrice : item.price;
                    const displayQty = isDual ? (item.settledQty || item.qty) : item.qty;
                    const displayUsd = isDual ? (item.principalUsd || item.amountUsdt) : item.amountUsdt;

                    return (
                      <div key={rowKey} className="cws-card p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRow(rowKey)}
                              className="rounded accent-teal-600 cursor-pointer"
                            />
                            <span className="font-num font-bold" style={{ color: 'var(--text-primary)' }}>
                              {item.symbol}
                            </span>
                            <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {item.exchange} · {isDual ? '雙幣' : '現貨'} · {item.side}
                            </span>
                          </label>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 font-num text-[11px]">
                          <div className="cws-well px-2 py-1.5">
                            <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>價位</div>
                            <div className="font-semibold truncate">{maskValue(privacyMode, formatPriceText(displayPrice))}</div>
                          </div>
                          <div className="cws-well px-2 py-1.5">
                            <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>數量</div>
                            <div className="font-semibold truncate">
                              {displayQty > 0 ? maskValue(privacyMode, formatQtyText(displayQty, item.symbol)) : '—'}
                            </div>
                          </div>
                          <div className="cws-well px-2 py-1.5">
                            <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>金額</div>
                            <div className="font-bold truncate" style={{ color: 'var(--accent)' }}>
                              {maskValue(privacyMode, formatMoney(displayUsd || 0, currencyPrefs))}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          <span className="font-num shrink-0">{item.dateKey || String(item.timestampIso || '').slice(0, 10) || '—'}</span>
                          <span className="truncate">{item.matchReason || (privacyMode ? '•••••' : item.rawSummary) || '—'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block cws-card overflow-x-auto max-h-[320px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                  <thead>
                    <tr
                      className="border-b sticky top-0"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th className="py-2 px-2.5 font-semibold w-9 text-center">匯入</th>
                      <th className="py-2 px-2.5 font-semibold">對帳狀態</th>
                      <th className="py-2 px-2.5 font-semibold">日期</th>
                      <th className="py-2 px-2.5 font-semibold">來源 / 方向</th>
                      <th className="py-2 px-2.5 font-semibold">幣別</th>
                      <th className="py-2 px-2.5 font-semibold text-right">成交價 / 履約價</th>
                      <th className="py-2 px-2.5 font-semibold text-right">數量</th>
                      <th className="py-2 px-2.5 font-semibold text-right">金額 / 本金</th>
                      <th className="py-2 px-2.5 font-semibold">比對說明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((item) => {
                      const rowKey = item.rowHash || item.id;
                      const checked = Boolean(selectedMap[rowKey]);
                      const badge = STATUS_BADGE[item.status] || STATUS_BADGE.matched;
                      const isDual = item.kind === 'dual';
                      const displayPrice = isDual ? item.strikePrice : item.price;
                      const displayQty = isDual ? (item.settledQty || item.qty) : item.qty;
                      const displayUsd = isDual ? (item.principalUsd || item.amountUsdt) : item.amountUsdt;

                      return (
                        <tr
                          key={rowKey}
                          className="cws-table-row border-b last:border-b-0"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="py-2 px-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRow(rowKey)}
                              className="rounded accent-teal-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-num whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                            {item.dateKey || String(item.timestampIso || '').slice(0, 10) || '—'}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {item.exchange}
                            </span>{' '}
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {isDual ? '雙幣' : '現貨'} · {item.side}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-num font-bold" style={{ color: 'var(--text-primary)' }}>
                            {item.symbol}
                          </td>
                          <td className="py-2 px-2.5 text-right font-num whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                            {maskValue(privacyMode, formatPriceText(displayPrice))}
                          </td>
                          <td className="py-2 px-2.5 text-right font-num whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                            {displayQty > 0
                              ? maskValue(privacyMode, `${formatQtyText(displayQty, item.symbol)} ${item.symbol}`)
                              : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right font-num font-semibold whitespace-nowrap" style={{ color: 'var(--accent)' }}>
                            {maskValue(privacyMode, formatMoney(displayUsd || 0, currencyPrefs))}
                          </td>
                          <td
                            className="py-2 px-2.5 text-[11px] max-w-[240px] truncate"
                            style={{ color: 'var(--text-secondary)' }}
                            title={item.matchReason || (privacyMode ? '•••••' : item.rawSummary) || ''}
                          >
                            {item.matchReason || (privacyMode ? '•••••' : item.rawSummary) || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        )}

        {/* Import Feedback */}
        {importFeedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 ${
              importFeedback.type === 'pos'
                ? 'cws-badge-pos'
                : importFeedback.type === 'neg'
                ? 'cws-badge-neg'
                : 'cws-badge-warn'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importFeedback.text}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-xs font-num" style={{ color: 'var(--text-secondary)' }}>
            已勾選 {selectedItems.length} 筆（合計{' '}
            {maskValue(privacyMode, formatMoney(selectedTotalUsdt, currencyPrefs))}）
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold cws-elevated hover:opacity-85"
              style={{ color: 'var(--text-secondary)' }}
            >
              關閉
            </button>
            <button
              type="button"
              onClick={handleApplySelected}
              disabled={selectedItems.length === 0}
              className="px-4 py-2 rounded-xl text-xs font-bold transition disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              確認匯入勾選紀錄
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
