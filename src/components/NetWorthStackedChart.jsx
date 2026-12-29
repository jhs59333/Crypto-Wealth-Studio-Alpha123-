import React, { useMemo, useState } from 'react';
import { formatMoney } from '../utils/currencyStore';
import { computeCashflowAdjustedNetWorthStats } from '../utils/portfolioStore';

function maskText(privacyMode, text, placeholder = '•••••') {
  return privacyMode ? placeholder : text;
}

export default function NetWorthStackedChart({
  history,
  tradeHistory = [],
  alphaSeries,
  showAlphaOverlay,
  currencyPrefs,
  privacyMode,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const chartData = useMemo(() => {
    const sorted = [...(Array.isArray(history) ? history : [])]
      .filter((pt) => pt && typeof pt.date === 'string' && Number.isFinite(Number(pt.totalUsd)))
      .sort((a, b) => a.date.localeCompare(b.date));

    const alphaSorted = [...(Array.isArray(alphaSeries) ? alphaSeries : [])].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );

    let alphaCursor = 0;
    let currentAlphaCum = 0;

    return sorted.map((pt) => {
      while (
        alphaCursor < alphaSorted.length &&
        String(alphaSorted[alphaCursor].date || '') <= pt.date
      ) {
        currentAlphaCum = Number(alphaSorted[alphaCursor].cumulativeNet || 0);
        alphaCursor += 1;
      }
      const total = Math.max(0, Number(pt.totalUsd || 0));
      const hasSplit =
        Number.isFinite(Number(pt.binanceSpotUsd)) ||
        Number.isFinite(Number(pt.okxSpotUsd)) ||
        Number.isFinite(Number(pt.cashUsd));
      const cash = hasSplit ? Math.max(0, Number(pt.cashUsd || 0)) : 0;
      const okx = hasSplit ? Math.max(0, Number(pt.okxSpotUsd || 0)) : 0;
      const binance = hasSplit ? Math.max(0, Number(pt.binanceSpotUsd || 0)) : total;
      const stackedSum = cash + okx + binance;
      return {
        date: pt.date,
        totalUsd: total,
        cashUsd: cash,
        okxSpotUsd: okx,
        binanceSpotUsd: binance,
        stackedSum: stackedSum > 0 ? stackedSum : total,
        alphaCumNet: Number(currentAlphaCum.toFixed(2)),
      };
    });
  }, [history, alphaSeries]);

  const stats = useMemo(() => {
    if (chartData.length === 0) {
      return { maxDrawdownPct: 0, peakUsd: 0, peakToCurrentUsd: 0, peakToCurrentPct: 0, periodDeltaUsd: 0 };
    }
    let peak = 0;
    let maxDd = 0;
    for (const pt of chartData) {
      if (pt.totalUsd > peak) peak = pt.totalUsd;
      if (peak > 0) {
        const dd = ((pt.totalUsd - peak) / peak) * 100;
        if (dd < maxDd) maxDd = dd;
      }
    }
    const latest = chartData[chartData.length - 1];
    const first = chartData[0];
    const peakToCurrentUsd = latest.totalUsd - peak;
    const peakToCurrentPct = peak > 0 ? (peakToCurrentUsd / peak) * 100 : 0;
    const twrStats = computeCashflowAdjustedNetWorthStats(chartData, tradeHistory);
    return {
      maxDrawdownPct: maxDd,
      twrMaxDrawdownPct: twrStats.twrMaxDrawdownPct,
      adjustedPnlUsd: twrStats.adjustedPnlUsd,
      netCashflowUsd: twrStats.netCashflowUsd,
      peakUsd: peak,
      peakToCurrentUsd,
      peakToCurrentPct,
      periodDeltaUsd: latest.totalUsd - first.totalUsd,
    };
  }, [chartData, tradeHistory]);

  if (chartData.length === 0) {
    return (
      <div
        className="cws-card rounded-xl p-6 text-center space-y-2"
        style={{ borderStyle: 'dashed' }}
      >
        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          尚無 90 日淨值快照紀錄
        </div>
        <p className="text-xs max-w-lg mx-auto" style={{ color: 'var(--text-muted)' }}>
          系統會在即時報價連線後，自動依台北時區每日寫入一筆雙帳戶總資產快照（Binance 現貨 + OKX RWA 現貨 + 可用 USDT 現金），累積滿 2 天後即會繪製三層堆疊資產曲線。
        </p>
      </div>
    );
  }

  if (chartData.length === 1) {
    const only = chartData[0];
    return (
      <div className="cws-card rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            已收錄首筆基準快照（{only.date}）— 累積滿 2 日自動展開 90 日堆疊曲線
          </div>
          <span
            className="text-[11px] font-num px-2 py-0.5 rounded-full border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent)' }}
          >
            1 / 90 天
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="cws-elevated rounded-lg p-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Spot + Cash 總淨值</div>
            <div className="font-num font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
              {maskText(privacyMode, formatMoney(only.totalUsd, currencyPrefs))}
            </div>
          </div>
          <div className="cws-elevated rounded-lg p-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Binance 現貨</div>
            <div className="font-num font-semibold mt-0.5" style={{ color: 'var(--accent)' }}>
              {maskText(privacyMode, formatMoney(only.binanceSpotUsd, currencyPrefs))}
            </div>
          </div>
          <div className="cws-elevated rounded-lg p-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>OKX RWA 現貨</div>
            <div className="font-num font-semibold mt-0.5" style={{ color: 'var(--positive)' }}>
              {maskText(privacyMode, formatMoney(only.okxSpotUsd, currencyPrefs))}
            </div>
          </div>
          <div className="cws-elevated rounded-lg p-2.5">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>可用現金儲備</div>
            <div className="font-num font-semibold mt-0.5" style={{ color: 'var(--warning)' }}>
              {maskText(privacyMode, formatMoney(only.cashUsd, currencyPrefs))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const W = 760;
  const H = 250;
  const padL = 62;
  const padR = showAlphaOverlay ? 62 : 20;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxStacked = Math.max(
    1,
    ...chartData.map((d) => Math.max(d.totalUsd, d.stackedSum))
  );
  const yMax = maxStacked * 1.1;

  const alphaValues = chartData.map((d) => d.alphaCumNet);
  const alphaMinRaw = Math.min(0, ...alphaValues);
  const alphaMaxRaw = Math.max(0, ...alphaValues);
  const alphaSpan = Math.max(10, alphaMaxRaw - alphaMinRaw);
  const alphaMin = alphaMinRaw - alphaSpan * 0.08;
  const alphaMax = alphaMaxRaw + alphaSpan * 0.12;

  const xAt = (idx) =>
    chartData.length <= 1 ? padL + plotW / 2 : padL + (idx / (chartData.length - 1)) * plotW;
  const yAt = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;
  const yAlphaAt = (val) =>
    padT + plotH - ((val - alphaMin) / Math.max(1, alphaMax - alphaMin)) * plotH;

  const pts = chartData.map((d, idx) => {
    const x = xAt(idx);
    const l1 = d.cashUsd;
    const l2 = d.cashUsd + d.okxSpotUsd;
    const l3 = d.cashUsd + d.okxSpotUsd + d.binanceSpotUsd;
    return {
      ...d,
      idx,
      x,
      y0: yAt(0),
      y1: yAt(l1),
      y2: yAt(l2),
      y3: yAt(l3),
      yTotal: yAt(d.totalUsd),
      yAlpha: yAlphaAt(d.alphaCumNet),
    };
  });

  const buildBandPath = (topKey, bottomKey) => {
    const forward = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p[topKey].toFixed(1)}`).join(' ');
    const backward = [...pts]
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p[bottomKey].toFixed(1)}`)
      .join(' ');
    return `${forward} ${backward} Z`;
  };

  const totalLinePath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yTotal.toFixed(1)}`)
    .join(' ');
  const alphaLinePath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yAlpha.toFixed(1)}`)
    .join(' ');

  const activePoint =
    hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : pts[pts.length - 1];

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    val: yMax * ratio,
    y: yAt(yMax * ratio),
  }));

  const xLabelIndices =
    pts.length <= 4
      ? pts.map((_, i) => i)
      : [0, Math.floor((pts.length - 1) / 3), Math.floor(((pts.length - 1) * 2) / 3), pts.length - 1];

  const handleSvgMove = (evt) => {
    const rect = evt.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((evt.clientX - rect.left) / rect.width) * W;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const dist = Math.abs(pts[i].x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  return (
    <div className="space-y-3">
      {/* Metrics summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="cws-card rounded-xl p-3">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>區間淨值變化 ({chartData.length}D)</div>
          <div
            className="text-sm font-bold font-num mt-0.5"
            style={{ color: stats.periodDeltaUsd >= 0 ? 'var(--positive)' : 'var(--negative)' }}
          >
            {maskText(privacyMode, formatMoney(stats.periodDeltaUsd, currencyPrefs, { signed: true }))}
          </div>
        </div>
        <div className="cws-card rounded-xl p-3">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>最大回撤 (TWR 校正)</div>
          <div
            className="text-sm font-bold font-num mt-0.5"
            style={{ color: stats.twrMaxDrawdownPct < 0 ? 'var(--negative)' : 'var(--positive)' }}
          >
            {stats.twrMaxDrawdownPct.toFixed(2)}%
          </div>
          {stats.netCashflowUsd !== 0 && (
            <div className="text-[10px] font-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
              投資損益 {maskText(privacyMode, formatMoney(stats.adjustedPnlUsd, currencyPrefs, { signed: true }))}
            </div>
          )}
        </div>
        <div className="cws-card rounded-xl p-3">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>區間峰值至今落差</div>
          <div
            className="text-sm font-bold font-num mt-0.5"
            style={{ color: stats.peakToCurrentUsd >= 0 ? 'var(--positive)' : 'var(--warning)' }}
          >
            {maskText(
              privacyMode,
              `${formatMoney(stats.peakToCurrentUsd, currencyPrefs, { signed: true })} (${stats.peakToCurrentPct.toFixed(2)}%)`
            )}
          </div>
        </div>
        <div className="cws-card rounded-xl p-3">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {hoverIdx !== null ? `游標日 (${activePoint.date})` : `最新日 (${activePoint.date})`}
          </div>
          <div className="text-sm font-bold font-num mt-0.5" style={{ color: 'var(--text-primary)' }}>
            {maskText(privacyMode, formatMoney(activePoint.totalUsd, currencyPrefs))}
          </div>
        </div>
      </div>

      {/* Interactive SVG Stacked Area Chart */}
      <div className="cws-card rounded-xl p-3 sm:p-4 relative">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--accent)' }} />
              Binance 現貨
            </span>
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--positive)' }} />
              OKX RWA 現貨
            </span>
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--warning)' }} />
              可用現金
            </span>
            {showAlphaOverlay && (
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <span
                  className="w-3.5 h-0.5 inline-block border-t-2 border-dashed"
                  style={{ borderColor: 'var(--accent-alt, #f472b6)' }}
                />
                Alpha 累計淨利（右軸）
              </span>
            )}
          </div>
          <div className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            滑鼠移動可檢視單日構成明細
          </div>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-56 sm:h-64 select-none cursor-crosshair"
          onMouseMove={handleSvgMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((t, i) => (
            <g key={i}>
              <line
                x1={padL}
                y1={t.y}
                x2={W - padR}
                y2={t.y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={t.y + 3.5}
                textAnchor="end"
                fontSize="10"
                className="font-num"
                fill="var(--text-muted)"
              >
                {privacyMode
                  ? '••••'
                  : formatMoney(t.val, currencyPrefs, { decimals: 0, showUnit: false })}
              </text>
            </g>
          ))}

          {showAlphaOverlay &&
            [0, 0.5, 1].map((ratio, idx) => {
              const val = alphaMin + (alphaMax - alphaMin) * ratio;
              const y = yAlphaAt(val);
              return (
                <text
                  key={`ar-${idx}`}
                  x={W - padR + 8}
                  y={y + 3.5}
                  textAnchor="start"
                  fontSize="10"
                  className="font-num"
                  fill="var(--accent-alt, #f472b6)"
                >
                  {privacyMode
                    ? '••••'
                    : formatMoney(val, currencyPrefs, { decimals: 0, showUnit: false })}
                </text>
              );
            })}

          <path d={buildBandPath('y1', 'y0')} fill="var(--warning)" fillOpacity="0.28" />
          <path d={buildBandPath('y2', 'y1')} fill="var(--positive)" fillOpacity="0.28" />
          <path d={buildBandPath('y3', 'y2')} fill="var(--accent)" fillOpacity="0.28" />

          <path
            d={totalLinePath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {showAlphaOverlay && (
            <path
              d={alphaLinePath}
              fill="none"
              stroke="var(--accent-alt, #f472b6)"
              strokeWidth="2"
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {xLabelIndices.map((idx) => {
            const p = pts[idx];
            if (!p) return null;
            return (
              <text
                key={`x-${p.date}-${idx}`}
                x={p.x}
                y={H - 8}
                textAnchor={idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle'}
                fontSize="10"
                className="font-num"
                fill="var(--text-muted)"
              >
                {p.date.slice(5)}
              </text>
            );
          })}

          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={padT}
                x2={activePoint.x}
                y2={padT + plotH}
                stroke="var(--text-secondary)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.yTotal}
                r="4.5"
                fill="var(--accent)"
                stroke="var(--bg-card)"
                strokeWidth="1.5"
              />
              {showAlphaOverlay && (
                <circle
                  cx={activePoint.x}
                  cy={activePoint.yAlpha}
                  r="4"
                  fill="var(--accent-alt, #f472b6)"
                  stroke="var(--bg-card)"
                  strokeWidth="1.5"
                />
              )}
            </g>
          )}
        </svg>

        {activePoint && (
          <div
            className="mt-2 pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="font-num font-semibold" style={{ color: 'var(--text-primary)' }}>
              {activePoint.date}
            </span>
            <div className="flex flex-wrap items-center gap-3 font-num">
              <span style={{ color: 'var(--accent)' }}>
                Binance: {maskText(privacyMode, formatMoney(activePoint.binanceSpotUsd, currencyPrefs))}
              </span>
              <span style={{ color: 'var(--positive)' }}>
                OKX: {maskText(privacyMode, formatMoney(activePoint.okxSpotUsd, currencyPrefs))}
              </span>
              <span style={{ color: 'var(--warning)' }}>
                現金: {maskText(privacyMode, formatMoney(activePoint.cashUsd, currencyPrefs))}
              </span>
              {showAlphaOverlay && (
                <span style={{ color: 'var(--accent-alt, #f472b6)' }}>
                  Alpha 累計: {maskText(privacyMode, formatMoney(activePoint.alphaCumNet, currencyPrefs, { signed: true }))}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
