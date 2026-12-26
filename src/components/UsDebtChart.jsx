import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Landmark,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { MACRO_ANCHORS } from '../data/marketSnapshot';
import {
  FORCE_REALTIME_SYNC_EVENT,
  isPageVisible,
  MACRO_LIVE_UPDATED_EVENT,
} from '../utils/realtimeBus';
import {
  US_DEBT_API_URL,
  US_DEBT_RANGES,
  alignYieldToDebtRows,
  computeDebtKpis,
  computeRangeStats,
  filterDebtRowsByRange,
  formatDebtAxisTick,
  formatIsoDateTaipei,
  parseFiscalDebtRows,
  readUs10yHistoryCache,
  readUsDebtCache,
  writeUs10yHistoryCache,
  writeUsDebtCache,
} from '../utils/usDebtData';

function parseFallbackUs10y(us10yAnchor) {
  const direct = Number(us10yAnchor?.price);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const rawStr = String(us10yAnchor?.value || '').replace('%', '').trim();
  const parsed = Number(rawStr);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  try {
    if (typeof localStorage !== 'undefined') {
      const cachedRaw = localStorage.getItem('cws_v17_macro_live_cache');
      if (cachedRaw) {
        const cachedMacro = JSON.parse(cachedRaw);
        const cachedAnchor = cachedMacro?.anchors?.us10y;
        const cachedPrice = Number(cachedAnchor?.price);
        if (Number.isFinite(cachedPrice) && cachedPrice > 0) return cachedPrice;
        const cachedVal = Number(String(cachedAnchor?.value || '').replace('%', '').trim());
        if (Number.isFinite(cachedVal) && cachedVal > 0) return cachedVal;
      }
    }
  } catch {
    // ignore cache parse errors
  }
  const snap = MACRO_ANCHORS.find((a) => a.id === 'us10y');
  const snapVal = Number(String(snap?.value || '4.88').replace('%', '').trim());
  return Number.isFinite(snapVal) && snapVal > 0 ? snapVal : 4.88;
}

function formatSignedT(valT) {
  if (!Number.isFinite(valT)) return '—';
  const sign = valT >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(valT).toFixed(2)} T`;
}

function formatSignedPct(pct, decimals = 1) {
  if (!Number.isFinite(pct)) return '—';
  const sign = pct >= 0 ? '+' : '-';
  return `${sign}${Math.abs(pct).toFixed(decimals)}%`;
}

function formatShortMonth(isoDate) {
  const s = String(isoDate || '');
  if (s.length >= 7) return `${s.slice(0, 4)}/${s.slice(5, 7)}`;
  return s;
}

export default function UsDebtChart({ us10yAnchor = null }) {
  const gradId = useId().replace(/:/g, '');
  const [rows, setRows] = useState(() => readUsDebtCache()?.rows || []);
  const [cacheStatus, setCacheStatus] = useState(() => {
    const cached = readUsDebtCache();
    if (!cached) return { mode: 'init', updatedDate: '' };
    return {
      mode: cached.isFresh ? 'fresh-cache' : 'stale-cache',
      updatedDate: cached.updatedDate,
    };
  });
  const [loading, setLoading] = useState(() => !readUsDebtCache());
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [range, setRange] = useState('5Y');
  const [hoverIdx, setHoverIdx] = useState(null);

  // Optional 10Y Treasury Yield dual-axis overlay
  const [show10y, setShow10y] = useState(false);
  const [yieldPoints, setYieldPoints] = useState(() => readUs10yHistoryCache()?.points || []);
  const [yieldLoading, setYieldLoading] = useState(false);
  const [yieldSourceNote, setYieldSourceNote] = useState('');
  const [macroRevision, setMacroRevision] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const latestUs10yScalar = useMemo(
    () => parseFallbackUs10y(us10yAnchor),
    [us10yAnchor, macroRevision]
  );

  const loadDebtData = useCallback(async (force = false) => {
    const nowMs = Date.now();
    const cached = readUsDebtCache(nowMs);
    if (!force && cached?.isFresh) {
      setRows(cached.rows);
      setCacheStatus({ mode: 'fresh-cache', updatedDate: cached.updatedDate });
      setErrorMsg('');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    setRefreshing(true);
    if (cached?.rows?.length > 0) {
      setRows(cached.rows);
      setCacheStatus({ mode: 'stale-cache', updatedDate: cached.updatedDate });
    } else {
      setLoading(true);
    }

    try {
      const res = await fetch(US_DEBT_API_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      const parsed = parseFiscalDebtRows(json?.data);
      if (parsed.length === 0) {
        throw new Error('財政部 API 回傳資料為空');
      }
      const saved = writeUsDebtCache(parsed, Date.now());
      if (!mountedRef.current) return;
      setRows(parsed);
      setCacheStatus({
        mode: 'live',
        updatedDate: saved?.updatedDate || formatIsoDateTaipei(Date.now()),
      });
      setErrorMsg('');
    } catch {
      if (!mountedRef.current) return;
      const fallbackCache = readUsDebtCache(Date.now());
      if (fallbackCache?.rows?.length > 0) {
        setRows(fallbackCache.rows);
        setCacheStatus({
          mode: 'fallback-cache',
          updatedDate: fallbackCache.updatedDate,
        });
        setErrorMsg('');
      } else {
        setErrorMsg('暫時無法連線至美國財政部 Fiscal Data API，請確認網路後重試。');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadDebtData(false);
    const debtTimer = setInterval(() => {
      if (isPageVisible()) {
        loadDebtData(false);
      }
    }, 15 * 60 * 1000);
    const onVisible = () => {
      if (isPageVisible()) {
        loadDebtData(false);
      }
    };
    const onMacroUpdated = () => {
      setMacroRevision((r) => r + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(MACRO_LIVE_UPDATED_EVENT, onMacroUpdated);
    return () => {
      clearInterval(debtTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(MACRO_LIVE_UPDATED_EVENT, onMacroUpdated);
    };
  }, [loadDebtData]);

  const load10yHistory = useCallback(async (force = false) => {
    const nowMs = Date.now();
    const cached = readUs10yHistoryCache(nowMs);
    if (!force && cached?.isFresh && cached.points.length > 0) {
      setYieldPoints(cached.points);
      setYieldSourceNote('歷史走勢 (^TNX)');
      return;
    }
    setYieldLoading(true);
    try {
      const res = await fetch(`/api/macro-live?us10yHistory=1${force ? '&force=1' : ''}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(6500),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (Array.isArray(json?.points) && json.points.length > 0) {
          writeUs10yHistoryCache(json.points, Date.now());
          if (mountedRef.current) {
            setYieldPoints(json.points);
            setYieldSourceNote('歷史走勢 (^TNX)');
          }
          return;
        }
      }
      if (!mountedRef.current) return;
      if (cached?.points?.length > 0) {
        setYieldPoints(cached.points);
        setYieldSourceNote('歷史快取 (^TNX)');
      } else {
        setYieldSourceNote(`即時基準線 (${latestUs10yScalar.toFixed(2)}%)`);
      }
    } catch {
      if (!mountedRef.current) return;
      if (cached?.points?.length > 0) {
        setYieldPoints(cached.points);
        setYieldSourceNote('歷史快取 (^TNX)');
      } else {
        setYieldSourceNote(`即時基準線 (${latestUs10yScalar.toFixed(2)}%)`);
      }
    } finally {
      if (mountedRef.current) setYieldLoading(false);
    }
  }, [latestUs10yScalar]);

  const handleToggle10y = () => {
    const next = !show10y;
    setShow10y(next);
    if (next) {
      const cached = readUs10yHistoryCache(Date.now());
      if (yieldPoints.length === 0 || !cached?.isFresh || !yieldSourceNote) {
        load10yHistory(false);
      }
    }
  };

  useEffect(() => {
    const onForceSync = () => {
      loadDebtData(true);
      if (show10y) load10yHistory(true);
    };
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    if (!show10y) {
      return () => window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    }
    const yTimer = setInterval(() => {
      if (isPageVisible()) load10yHistory(false);
    }, 5 * 60 * 1000);
    return () => {
      clearInterval(yTimer);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [show10y, loadDebtData, load10yHistory]);

  useEffect(() => {
    setHoverIdx(null);
  }, [range, rows.length]);

  const kpis = useMemo(() => computeDebtKpis(rows), [rows]);
  const filteredRows = useMemo(() => filterDebtRowsByRange(rows, range), [rows, range]);
  const rangeStats = useMemo(() => computeRangeStats(filteredRows), [filteredRows]);

  const alignedYields = useMemo(() => {
    if (!show10y) return [];
    return alignYieldToDebtRows(filteredRows, yieldPoints, 21);
  }, [show10y, filteredRows, yieldPoints]);

  const hasYieldSeries = useMemo(
    () => show10y && alignedYields.some((v) => Number.isFinite(v)),
    [show10y, alignedYields]
  );

  // SVG Chart Geometry
  const chartGeom = useMemo(() => {
    const W = 640;
    const H = 250;
    const PAD = { top: 20, right: show10y ? 54 : 18, bottom: 30, left: 64 };
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;

    if (!filteredRows.length) {
      return { W, H, PAD, plotW, plotH, empty: true };
    }

    let minDebt = Infinity;
    let maxDebt = -Infinity;
    for (const r of filteredRows) {
      if (Number.isFinite(r?.debtT)) {
        if (r.debtT < minDebt) minDebt = r.debtT;
        if (r.debtT > maxDebt) maxDebt = r.debtT;
      }
    }
    if (!Number.isFinite(minDebt) || !Number.isFinite(maxDebt)) {
      return { W, H, PAD, plotW, plotH, empty: true };
    }

    const rawSpan = Math.max(0.25, maxDebt - minDebt);
    const minY = Math.max(0, minDebt - rawSpan * 0.08);
    const maxY = maxDebt + rawSpan * 0.08;
    const spanY = Math.max(0.1, maxY - minY);

    const xForIdx = (idx) => {
      if (filteredRows.length <= 1) return PAD.left + plotW / 2;
      return PAD.left + (idx / (filteredRows.length - 1)) * plotW;
    };
    const yForDebt = (debtT) => PAD.top + ((maxY - debtT) / spanY) * plotH;

    // Decimate SVG path points slightly only if > 900 points for crisp rendering while preserving exact endpoints & hover lookup
    const linePts = filteredRows.map((r, i) => ({
      x: xForIdx(i),
      y: yForDebt(r.debtT),
    }));
    const linePath = linePts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      linePts.length >= 2
        ? `${linePath} L ${linePts[linePts.length - 1].x.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} L ${linePts[0].x.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`
        : '';

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const ratio = i / 4;
      const val = maxY - ratio * spanY;
      return {
        val,
        label: formatDebtAxisTick(val, spanY),
        y: PAD.top + ratio * plotH,
      };
    });

    const xTickIndices = [];
    const tickCount = Math.min(5, filteredRows.length);
    if (tickCount === 1) {
      xTickIndices.push(0);
    } else {
      for (let i = 0; i < tickCount; i += 1) {
        xTickIndices.push(Math.round((i / (tickCount - 1)) * (filteredRows.length - 1)));
      }
    }

    // Optional right Y-axis for 10Y Yield
    let yieldGeom = null;
    if (show10y) {
      let minYield = latestUs10yScalar;
      let maxYield = latestUs10yScalar;
      if (hasYieldSeries) {
        minYield = Infinity;
        maxYield = -Infinity;
        for (const v of alignedYields) {
          if (Number.isFinite(v)) {
            if (v < minYield) minYield = v;
            if (v > maxYield) maxYield = v;
          }
        }
      }
      const rawYSpan = Math.max(0.6, maxYield - minYield);
      const yMinPct = Math.max(0, minYield - rawYSpan * 0.12);
      const yMaxPct = maxYield + rawYSpan * 0.12;
      const ySpanPct = Math.max(0.2, yMaxPct - yMinPct);
      const yForYield = (pct) => PAD.top + ((yMaxPct - pct) / ySpanPct) * plotH;

      let yieldPath = '';
      if (hasYieldSeries) {
        for (let i = 0; i < alignedYields.length; i += 1) {
          const val = alignedYields[i];
          if (!Number.isFinite(val)) continue;
          yieldPath += `${yieldPath ? ' L ' : 'M '}${xForIdx(i).toFixed(1)} ${yForYield(val).toFixed(1)}`;
        }
      }

      const rightTicks = Array.from({ length: 5 }, (_, i) => {
        const ratio = i / 4;
        const pct = yMaxPct - ratio * ySpanPct;
        return {
          pct,
          label: `${pct.toFixed(1)}%`,
          y: PAD.top + ratio * plotH,
        };
      });

      yieldGeom = {
        yMinPct,
        yMaxPct,
        yForYield,
        yieldPath,
        rightTicks,
        scalarRefY: yForYield(latestUs10yScalar),
      };
    }

    return {
      W,
      H,
      PAD,
      plotW,
      plotH,
      empty: false,
      minY,
      maxY,
      spanY,
      xForIdx,
      yForDebt,
      linePath,
      areaPath,
      yTicks,
      xTickIndices,
      yieldGeom,
    };
  }, [filteredRows, show10y, hasYieldSeries, alignedYields, latestUs10yScalar]);

  const activeIdx =
    hoverIdx !== null && filteredRows[hoverIdx]
      ? hoverIdx
      : filteredRows.length > 0
      ? filteredRows.length - 1
      : null;
  const activePoint = activeIdx !== null ? filteredRows[activeIdx] : null;
  const activeStartPoint = filteredRows.length > 0 ? filteredRows[0] : null;
  const activeCumDeltaT =
    activePoint && activeStartPoint ? activePoint.debtT - activeStartPoint.debtT : null;
  const activeCumPct =
    activePoint && activeStartPoint && activeStartPoint.debtT > 0
      ? (activeCumDeltaT / activeStartPoint.debtT) * 100
      : null;
  const activeYieldPct =
    activeIdx !== null && show10y
      ? hasYieldSeries
        ? alignedYields[activeIdx]
        : latestUs10yScalar
      : null;

  const updateHoverFromClientX = (clientX, svgEl) => {
    if (!filteredRows.length || chartGeom.empty || !Number.isFinite(clientX)) return;
    const rect = svgEl.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((clientX - rect.left) / rect.width) * chartGeom.W;
    const clamped = Math.max(
      chartGeom.PAD.left,
      Math.min(chartGeom.PAD.left + chartGeom.plotW, relX)
    );
    const ratio = (clamped - chartGeom.PAD.left) / Math.max(1, chartGeom.plotW);
    const idx = Math.min(
      filteredRows.length - 1,
      Math.max(0, Math.round(ratio * (filteredRows.length - 1)))
    );
    if (Number.isInteger(idx)) setHoverIdx(idx);
  };

  const tooltipPos = useMemo(() => {
    if (hoverIdx === null || !filteredRows[hoverIdx] || chartGeom.empty) return null;
    const xSvg = chartGeom.xForIdx(hoverIdx);
    const ySvg = chartGeom.yForDebt(filteredRows[hoverIdx].debtT);
    const xPct = (xSvg / chartGeom.W) * 100;
    const yPct = (ySvg / chartGeom.H) * 100;
    const alignRight = xPct > 58;
    return { xSvg, ySvg, xPct, yPct, alignRight };
  }, [hoverIdx, filteredRows, chartGeom]);

  const showFallbackCacheBadge =
    cacheStatus.mode === 'fallback-cache' || cacheStatus.mode === 'stale-cache';

  return (
    <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <Landmark className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>美國聯邦總國債趨勢（US National Debt · Debt to the Penny）</span>
            </h2>
            {cacheStatus.mode === 'live' || cacheStatus.mode === 'fresh-cache' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold cws-badge-pos">
                <Activity className="w-3 h-3" />
                財政部即時同步 {cacheStatus.updatedDate ? `· ${cacheStatus.updatedDate}` : ''}
              </span>
            ) : null}
          </div>
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
            來源：美國財政部官方 Fiscal Data API（免 Key 每日債務餘額），對照法幣流動性擴張斜率與長期債務壓力。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {showFallbackCacheBadge && cacheStatus.updatedDate && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cws-badge-warn">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              快取數據（更新於 {cacheStatus.updatedDate}）
            </span>
          )}
          <button
            type="button"
            onClick={() => loadDebtData(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-85 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? '更新中...' : '更新國債'}</span>
          </button>
        </div>
      </div>

      {/* Empty / Error State when no cache exists */}
      {errorMsg && rows.length === 0 ? (
        <div className="cws-card rounded-xl p-6 text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--warning)' }}>
            <AlertTriangle className="w-4 h-4" />
            <span>無法載入美國國債數據</span>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {errorMsg}
          </p>
          <button
            type="button"
            onClick={() => loadDebtData(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重新整理</span>
          </button>
        </div>
      ) : loading && rows.length === 0 ? (
        <div className="cws-card rounded-xl p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          正在連線美國財政部 Fiscal Data API 載入國債歷史數據...
        </div>
      ) : (
        <>
          {/* 3-Card KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* KPI 1: Latest Total Debt */}
            <div className="cws-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  最新美國總國債
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {kpis?.latest?.date || '—'}
                </span>
              </div>
              <div className="font-num text-xl sm:text-2xl font-bold" style={{ color: 'var(--accent)' }}>
                {kpis?.latest ? `$${kpis.latest.debtT.toFixed(2)} T` : '—'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                單位：兆美元（Total Public Debt Outstanding）
              </div>
            </div>

            {/* KPI 2: YoY New Debt */}
            <div className="cws-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  近一年新增債務（YoY）
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {kpis?.yoy?.baseDate ? `較 ${kpis.yoy.baseDate}` : '365 天對比'}
                </span>
              </div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span
                  className="font-num text-xl sm:text-2xl font-bold"
                  style={{
                    color:
                      kpis?.yoy?.available && kpis.yoy.deltaT >= 0
                        ? 'var(--negative)'
                        : 'var(--positive)',
                  }}
                >
                  {kpis?.yoy?.available ? formatSignedT(kpis.yoy.deltaT) : '—'}
                </span>
                {kpis?.yoy?.available && (
                  <span
                    className={`font-num text-xs font-bold px-2 py-0.5 rounded-full ${
                      kpis.yoy.deltaT >= 0 ? 'cws-badge-neg' : 'cws-badge-pos'
                    }`}
                  >
                    {formatSignedPct(kpis.yoy.pct, 1)}
                  </span>
                )}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                年度債務擴張規模與同比成長率
              </div>
            </div>

            {/* KPI 3: 90D Daily Expansion Pace */}
            <div className="cws-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  近期日均增債速度
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {kpis?.pace90d?.available ? `近 ${kpis.pace90d.days} 天斜率` : '近 90 天'}
                </span>
              </div>
              <div className="font-num text-xl sm:text-2xl font-bold" style={{ color: 'var(--warning)' }}>
                {kpis?.pace90d?.available
                  ? `${kpis.pace90d.dailyYi >= 0 ? '平均每天新增' : '平均每天縮減'} $${Math.abs(kpis.pace90d.dailyYi).toFixed(1)} 億`
                  : '—'}
              </div>
              <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                {kpis?.pace90d?.available
                  ? `區間變動 ${formatSignedT(kpis.pace90d.deltaT)}（自 ${kpis.pace90d.baseDate}）`
                  : '資料區間不足 14 天'}
              </div>
            </div>
          </div>

          {/* Interactive Chart Card */}
          <div className="cws-card rounded-xl p-3 sm:p-4 space-y-3">
            {/* Range Switcher + 10Y Yield Dual-Axis Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl p-0.5 cws-elevated text-xs">
                {US_DEBT_RANGES.map((r) => {
                  const active = range === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setRange(r.id)}
                      className="px-3 py-1 rounded-lg font-num font-bold transition"
                      style={
                        active
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                          : { color: 'var(--text-secondary)' }
                      }
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {rangeStats && (
                  <span className="font-num text-[11px] px-2.5 py-1 rounded-lg cws-elevated" style={{ color: 'var(--text-secondary)' }}>
                    {range} 區間增幅：
                    <strong style={{ color: 'var(--accent)' }}>
                      {formatSignedT(rangeStats.deltaT)} ({formatSignedPct(rangeStats.pct, 1)})
                    </strong>
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleToggle10y}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition"
                  style={
                    show10y
                      ? {
                          backgroundColor: 'var(--warn-soft)',
                          color: 'var(--warn-ink)',
                          borderColor: 'var(--warn-border)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-secondary)',
                          borderColor: 'var(--border-subtle)',
                        }
                  }
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>{yieldLoading ? '載入 10Y 中...' : '疊加 10Y 殖利率'}</span>
                </button>
              </div>
            </div>

            {/* Active Point HUD Strip (Mobile-friendly exact readout) */}
            {activePoint && (
              <div className="cws-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold" style={{ color: 'var(--accent)' }}>
                    {activePoint.date}
                  </span>
                  <span>
                    總國債：<strong>${activePoint.debtT.toFixed(2)} T</strong>
                  </span>
                  {activeCumDeltaT !== null && (
                    <span style={{ color: activeCumDeltaT >= 0 ? 'var(--warning)' : 'var(--positive)' }}>
                      較區間起點：{formatSignedT(activeCumDeltaT)} ({formatSignedPct(activeCumPct, 1)})
                    </span>
                  )}
                </div>
                {show10y && (
                  <div className="flex items-center gap-2" style={{ color: 'var(--warning)' }}>
                    <span>
                      10Y 殖利率：
                      <strong>
                        {Number.isFinite(activeYieldPct) ? `${activeYieldPct.toFixed(2)}%` : `${latestUs10yScalar.toFixed(2)}%`}
                      </strong>
                    </span>
                    {yieldSourceNote && (
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        ({yieldSourceNote})
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SVG Area Chart + Floating Tooltip */}
            {!chartGeom.empty && (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                  className="w-full h-auto select-none touch-pan-y overflow-visible"
                  onMouseLeave={() => setHoverIdx(null)}
                  onMouseMove={(e) => updateHoverFromClientX(e.clientX, e.currentTarget)}
                  onTouchStart={(e) => {
                    const touch = e.touches?.[0];
                    if (touch) updateHoverFromClientX(touch.clientX, e.currentTarget);
                  }}
                  onTouchMove={(e) => {
                    const touch = e.touches?.[0];
                    if (touch) updateHoverFromClientX(touch.clientX, e.currentTarget);
                  }}
                  onTouchEnd={() => setHoverIdx(null)}
                  onTouchCancel={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal grid + Left Y-axis ($XXT) */}
                  {chartGeom.yTicks.map((t, i) => (
                    <g key={i}>
                      <line
                        x1={chartGeom.PAD.left}
                        x2={chartGeom.PAD.left + chartGeom.plotW}
                        y1={t.y}
                        y2={t.y}
                        stroke="var(--border-subtle)"
                        strokeWidth="0.8"
                        strokeDasharray="3 4"
                      />
                      <text
                        x={chartGeom.PAD.left - 8}
                        y={t.y + 3.5}
                        textAnchor="end"
                        fill="var(--text-muted)"
                        className="font-num text-[14px] sm:text-[9px]"
                      >
                        {t.label}
                      </text>
                    </g>
                  ))}

                  {/* Optional Right Y-axis for 10Y Yield (%) */}
                  {show10y &&
                    chartGeom.yieldGeom?.rightTicks?.map((t, i) => (
                      <text
                        key={`ry-${i}`}
                        x={chartGeom.PAD.left + chartGeom.plotW + 8}
                        y={t.y + 3.5}
                        textAnchor="start"
                        fill="var(--warning)"
                        className="font-num text-[14px] sm:text-[9px]"
                      >
                        {t.label}
                      </text>
                    ))}

                  {/* X-axis date labels */}
                  {chartGeom.xTickIndices.map((idx, i) => {
                    const x = chartGeom.xForIdx(idx);
                    const anchor =
                      i === 0
                        ? 'start'
                        : i === chartGeom.xTickIndices.length - 1
                        ? 'end'
                        : 'middle';
                    return (
                      <text
                        key={`xt-${idx}-${i}`}
                        x={x}
                        y={chartGeom.H - 8}
                        textAnchor={anchor}
                        fill="var(--text-muted)"
                        className="font-num text-[14px] sm:text-[9px]"
                      >
                        {formatShortMonth(filteredRows[idx]?.date)}
                      </text>
                    );
                  })}

                  {/* Debt Area & Line */}
                  {chartGeom.areaPath && <path d={chartGeom.areaPath} fill={`url(#${gradId})`} />}
                  {chartGeom.linePath && (
                    <path
                      d={chartGeom.linePath}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {filteredRows.length === 1 && (
                    <circle
                      cx={chartGeom.xForIdx(0)}
                      cy={chartGeom.yForDebt(filteredRows[0].debtT)}
                      r="4.5"
                      fill="var(--accent)"
                    />
                  )}

                  {/* Optional 10Y Yield Overlay */}
                  {show10y && chartGeom.yieldGeom && (
                    hasYieldSeries && chartGeom.yieldGeom.yieldPath ? (
                      <path
                        d={chartGeom.yieldGeom.yieldPath}
                        fill="none"
                        stroke="var(--warning)"
                        strokeWidth="1.7"
                        strokeDasharray="4 2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.9"
                      />
                    ) : (
                      <g>
                        <line
                          x1={chartGeom.PAD.left}
                          x2={chartGeom.PAD.left + chartGeom.plotW}
                          y1={chartGeom.yieldGeom.scalarRefY}
                          y2={chartGeom.yieldGeom.scalarRefY}
                          stroke="var(--warning)"
                          strokeWidth="1.4"
                          strokeDasharray="5 4"
                          opacity="0.85"
                        />
                        <text
                          x={chartGeom.PAD.left + 8}
                          y={chartGeom.yieldGeom.scalarRefY - 6}
                          fontSize="10"
                          fontWeight="600"
                          fill="var(--warning)"
                          className="font-num"
                        >
                          10Y 現值參考 {latestUs10yScalar.toFixed(2)}%
                        </text>
                      </g>
                    )
                  )}

                  {/* Crosshair & Active Point */}
                  {hoverIdx !== null && activePoint && (
                    <g>
                      <line
                        x1={chartGeom.xForIdx(hoverIdx)}
                        x2={chartGeom.xForIdx(hoverIdx)}
                        y1={chartGeom.PAD.top}
                        y2={chartGeom.PAD.top + chartGeom.plotH}
                        stroke="var(--text-muted)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={chartGeom.xForIdx(hoverIdx)}
                        cy={chartGeom.yForDebt(activePoint.debtT)}
                        r="4.5"
                        fill="var(--accent)"
                        stroke="var(--bg-card)"
                        strokeWidth="1.8"
                      />
                      {hasYieldSeries &&
                        Number.isFinite(alignedYields[hoverIdx]) &&
                        chartGeom.yieldGeom && (
                          <circle
                            cx={chartGeom.xForIdx(hoverIdx)}
                            cy={chartGeom.yieldGeom.yForYield(alignedYields[hoverIdx])}
                            r="3.8"
                            fill="var(--warning)"
                            stroke="var(--bg-card)"
                            strokeWidth="1.5"
                          />
                        )}
                    </g>
                  )}
                </svg>

                {/* Hover Tooltip Overlay */}
                {tooltipPos && activePoint && (
                  <div
                    className="pointer-events-none absolute top-2 z-10 cws-panel rounded-xl px-3 py-2 text-[11px] font-num shadow-lg border space-y-0.5 w-[216px] max-w-[calc(100%-16px)]"
                    style={{
                      borderColor: 'var(--border-strong)',
                      left: `clamp(8px, calc(${tooltipPos.xPct.toFixed(1)}% + ${tooltipPos.alignRight ? '-224px' : '12px'}), calc(100% - 224px))`,
                    }}
                  >
                    <div className="font-bold" style={{ color: 'var(--accent)' }}>
                      {activePoint.date}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span style={{ color: 'var(--text-muted)' }}>當日國債</span>
                      <strong>${activePoint.debtT.toFixed(2)} T</strong>
                    </div>
                    {activeCumDeltaT !== null && (
                      <div className="flex items-center justify-between gap-3">
                        <span style={{ color: 'var(--text-muted)' }}>區間累計</span>
                        <span style={{ color: activeCumDeltaT >= 0 ? 'var(--warning)' : 'var(--positive)' }}>
                          {formatSignedT(activeCumDeltaT)} ({formatSignedPct(activeCumPct, 1)})
                        </span>
                      </div>
                    )}
                    {show10y && Number.isFinite(activeYieldPct) && (
                      <div className="flex items-center justify-between gap-3">
                        <span style={{ color: 'var(--text-muted)' }}>10Y 殖利率</span>
                        <span style={{ color: 'var(--warning)' }}>{activeYieldPct.toFixed(2)}%</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: 'var(--accent)' }} />
                  美國聯邦總國債（左軸 · 兆美元）
                </span>
                {show10y && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: 'var(--warning)' }} />
                    10 年期美債殖利率（右軸 · %）
                  </span>
                )}
              </div>
              <span className="font-num">
                區間資料點：{filteredRows.length.toLocaleString('en-US')} 筆
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
