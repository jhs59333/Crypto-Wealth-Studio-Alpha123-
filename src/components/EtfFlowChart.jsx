import React, { useMemo, useState } from 'react';

function shortDay(dateStr) {
  // '2026-11-25 (三)' -> '11/25'
  const m = String(dateStr).match(/\d{4}-(\d{2})-(\d{2})/);
  return m ? `${m[1]}/${m[2]}` : dateStr;
}

function formatFlowLabel(val, status) {
  if (val === null || val === undefined) return status === '休市' ? '休市' : '待結算';
  if (val === 0) return '$0';
  const sign = val > 0 ? '+' : '-';
  return `${sign}$${Math.abs(val).toFixed(Math.abs(val) >= 100 ? 0 : 1)}M`;
}

export default function EtfFlowChart({ rows, etfTab, formatFlowM, flowColor }) {
  // Reverse so chart reads chronologically left (oldest) -> right (newest)
  const chronoRows = useMemo(() => [...rows].reverse(), [rows]);
  const [selectedDate, setSelectedDate] = useState(() => {
    const latestTrade = rows.find((r) => typeof r.totalM === 'number');
    return latestTrade?.date || rows.find((r) => r.status !== '休市')?.date || rows[0]?.date || '';
  });

  const stats = useMemo(() => {
    let maxInflow = 0;
    let maxOutflow = 0;
    let sum = 0;
    let tradingDays = 0;
    let inflowDays = 0;
    let outflowDays = 0;

    for (const r of chronoRows) {
      if (typeof r.totalM !== 'number') continue;
      tradingDays += 1;
      sum += r.totalM;
      if (r.totalM > 0) {
        inflowDays += 1;
        if (r.totalM > maxInflow) maxInflow = r.totalM;
      } else if (r.totalM < 0) {
        outflowDays += 1;
        if (Math.abs(r.totalM) > maxOutflow) maxOutflow = Math.abs(r.totalM);
      }
    }

    return {
      maxInflow,
      maxOutflow,
      sum,
      tradingDays,
      inflowDays,
      outflowDays,
    };
  }, [chronoRows]);

  const activeRow =
    chronoRows.find((r) => r.date === selectedDate) ||
    chronoRows.find((r) => typeof r.totalM === 'number') ||
    chronoRows.find((r) => r.status !== '休市') ||
    chronoRows[chronoRows.length - 1];

  const col1 = activeRow ? (etfTab === 'btc' ? activeRow.ibitM : activeRow.ethaM) : null;
  const col2 = activeRow ? (etfTab === 'btc' ? activeRow.fbtcM : activeRow.fethM) : null;
  const col3 = activeRow ? (etfTab === 'btc' ? activeRow.grayscaleM : activeRow.etheM) : null;

  // Allocate clean headroom above zero line so green inflows are unmistakable even on outflow-heavy weeks
  const positiveZonePx = 56;
  const negativeZonePx = 152;

  return (
    <div className="space-y-3">
      {/* Mini Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="cws-elevated rounded-xl px-3 py-2">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            區間累計淨流 ({stats.tradingDays} 交易日)
          </div>
          <div className="font-num font-bold text-sm mt-0.5" style={{ color: flowColor(stats.sum) }}>
            {formatFlowM(stats.sum)}
          </div>
        </div>
        <div className="cws-elevated rounded-xl px-3 py-2">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            流入 / 流出天數比
          </div>
          <div className="font-num font-bold text-sm mt-0.5">
            <span style={{ color: 'var(--positive)' }}>{stats.inflowDays} 淨流入</span>
            {' / '}
            <span style={{ color: 'var(--negative)' }}>{stats.outflowDays} 淨流出</span>
          </div>
        </div>
        <div className="cws-elevated rounded-xl px-3 py-2">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            區間單日最高流入
          </div>
          <div className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--positive)' }}>
            {stats.maxInflow > 0 ? `+$${stats.maxInflow.toFixed(1)}M` : '無淨流入日'}
          </div>
        </div>
        <div className="cws-elevated rounded-xl px-3 py-2">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            區間單日最大流出
          </div>
          <div className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--negative)' }}>
            {stats.maxOutflow > 0 ? `-$${stats.maxOutflow.toFixed(1)}M` : '無淨流出日'}
          </div>
        </div>
      </div>

      {/* Diverging Bar Chart */}
      <div className="cws-elevated rounded-xl p-3 sm:p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--positive)' }} />
              淨流入（向上）
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--negative)' }} />
              淨流出（向下）
            </span>
          </div>
          <span>點擊任一柱狀可查看當日發行商明細</span>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[540px]">
            <div className="grid gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `repeat(${chronoRows.length}, minmax(0, 1fr))` }}>
              {chronoRows.map((row) => {
                const isHoliday = row.status === '休市';
                const val = row.totalM;
                const isPending = !isHoliday && typeof val !== 'number';
                const isPos = typeof val === 'number' && val > 0;
                const isNeg = typeof val === 'number' && val < 0;
                const isZero = typeof val === 'number' && val === 0;
                const isSelected = activeRow?.date === row.date;

                const posBarPx = isPos
                  ? Math.max(10, Math.round((val / Math.max(stats.maxInflow, val)) * (positiveZonePx - 22)))
                  : 0;
                const negBarPx = isNeg
                  ? Math.max(8, Math.round((Math.abs(val) / Math.max(stats.maxOutflow, 1)) * (negativeZonePx - 24)))
                  : 0;

                return (
                  <button
                    key={row.date}
                    type="button"
                    onClick={() => setSelectedDate(row.date)}
                    onMouseEnter={() => setSelectedDate(row.date)}
                    className={`group flex flex-col items-center rounded-lg px-1 py-1.5 transition ${
                      isSelected ? 'ring-1' : 'hover:bg-white/[0.03]'
                    }`}
                    style={
                      isSelected
                        ? { backgroundColor: 'var(--bg-card)', boxShadow: '0 0 0 1px var(--accent)' }
                        : undefined
                    }
                  >
                    {/* Upper Zone: Positive Inflows */}
                    <div className="w-full flex flex-col items-center justify-end" style={{ height: `${positiveZonePx}px` }}>
                      {isPos && (
                        <>
                          <span className="font-num text-[10px] font-bold mb-1 whitespace-nowrap" style={{ color: 'var(--positive)' }}>
                            {formatFlowLabel(val, row.status)}
                          </span>
                          <div
                            className="w-6 sm:w-8 rounded-t-md transition-all duration-300"
                            style={{ height: `${posBarPx}px`, backgroundColor: 'var(--positive)' }}
                          />
                        </>
                      )}
                      {isZero && (
                        <span className="font-num text-[10px] font-bold mb-1 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                          $0
                        </span>
                      )}
                      {(isHoliday || isPending) && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded mb-1 border border-dashed whitespace-nowrap"
                          style={{
                            color: isPending ? 'var(--warning)' : 'var(--text-muted)',
                            borderColor: isPending ? 'rgba(245, 158, 11, 0.45)' : 'var(--border-strong)',
                          }}
                        >
                          {isHoliday ? '休市' : '待結算'}
                        </span>
                      )}
                    </div>

                    {/* Zero Baseline */}
                    <div className="w-full h-[2px]" style={{ backgroundColor: 'var(--border-strong)' }} />

                    {/* Lower Zone: Negative Outflows */}
                    <div className="w-full flex flex-col items-center justify-start" style={{ height: `${negativeZonePx}px` }}>
                      {isNeg && (
                        <>
                          <div
                            className="w-6 sm:w-8 rounded-b-md transition-all duration-300"
                            style={{ height: `${negBarPx}px`, backgroundColor: 'var(--negative)' }}
                          />
                          <span className="font-num text-[10px] font-bold mt-1 whitespace-nowrap" style={{ color: 'var(--negative)' }}>
                            {formatFlowLabel(val, row.status)}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Date Axis Label */}
                    <div
                      className="font-num text-[11px] font-semibold mt-1"
                      style={{ color: isSelected ? 'var(--accent)' : 'var(--text-secondary)' }}
                    >
                      {shortDay(row.date)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Interactive Selected Day Inspector */}
        {activeRow && (
          <div className="cws-card rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs border" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {activeRow.date}
              </span>
              <span>
                總淨流：
                <strong className="font-num" style={{ color: flowColor(activeRow.totalM) }}>
                  {activeRow.status === '休市' ? '美股休市 (無交易)' : formatFlowM(activeRow.totalM)}
                </strong>
              </span>
              {activeRow.status !== '休市' && (
                <>
                  <span className="font-num" style={{ color: 'var(--text-secondary)' }}>
                    {etfTab === 'btc' ? 'IBIT' : 'ETHA'}: <strong style={{ color: flowColor(col1) }}>{formatFlowM(col1)}</strong>
                  </span>
                  <span className="font-num" style={{ color: 'var(--text-secondary)' }}>
                    {etfTab === 'btc' ? 'FBTC' : 'FETH'}: <strong style={{ color: flowColor(col2) }}>{formatFlowM(col2)}</strong>
                  </span>
                  <span className="font-num" style={{ color: 'var(--text-secondary)' }}>
                    {etfTab === 'btc' ? 'Grayscale' : 'ETHE'}: <strong style={{ color: flowColor(col3) }}>{formatFlowM(col3)}</strong>
                  </span>
                </>
              )}
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {activeRow.note}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
