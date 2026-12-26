import React from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Compass,
  Minus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { DUAL_SYMBOLS } from '../utils/dualInvestEngine';

const TREND_BADGE_MAP = {
  bear_breakdown: 'cws-badge-neg',
  bear_drift: 'cws-badge-warn',
  range_neutral: 'cws-badge-info',
  bull_rebound: 'cws-badge-pos',
};

function fmtPrice(sym, val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return '—';
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: sym === 'BTC' ? 0 : 2,
    maximumFractionDigits: sym === 'BTC' ? 0 : 2,
  })}`;
}

function fmtSignedPct(val, digits = 2) {
  if (!Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

function TrendIcon({ regimeId }) {
  if (regimeId === 'bear_breakdown') return <TrendingDown className="w-4 h-4 shrink-0" style={{ color: 'var(--negative)' }} />;
  if (regimeId === 'bear_drift') return <ArrowDownRight className="w-4 h-4 shrink-0" style={{ color: 'var(--warning)' }} />;
  if (regimeId === 'bull_rebound') return <TrendingUp className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />;
  return <Minus className="w-4 h-4 shrink-0" style={{ color: 'var(--info)' }} />;
}

function SettlementCorridorBar({ sym, spot, trend, rec }) {
  const bandLow = Number(trend?.expectedRange16h?.bandLow || 0);
  const bandHigh = Number(trend?.expectedRange16h?.bandHigh || 0);
  const mid = Number(trend?.expectedRange16h?.expectedMidPrice || spot);
  const nearStrike = Number(rec?.referenceStrikes?.near?.strikePrice || 0);
  const farStrike = Number(rec?.referenceStrikes?.far?.strikePrice || 0);

  if (!(spot > 0 && bandHigh > bandLow)) return null;

  const minBound = Math.min(bandLow, farStrike > 0 ? farStrike : bandLow) * 0.996;
  const maxBound = Math.max(bandHigh, spot) * 1.004;
  const span = Math.max(1e-6, maxBound - minBound);
  const toPct = (v) => Math.max(2, Math.min(98, ((v - minBound) / span) * 100));

  const bandLeftPct = toPct(bandLow);
  const bandRightPct = toPct(bandHigh);
  const spotPct = toPct(spot);
  const midPct = toPct(mid);
  const farPct = farStrike > 0 ? toPct(farStrike) : null;
  const nearPct = nearStrike > 0 ? toPct(nearStrike) : null;

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
        <span>預期明日 16:00 結算落點區間</span>
        <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {fmtPrice(sym, bandLow)} ～ {fmtPrice(sym, bandHigh)}（中軸 {fmtPrice(sym, mid)}）
        </span>
      </div>

      <div
        className="relative h-5 rounded-lg overflow-hidden border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        {/* 1-sigma 16:00->16:00 predicted band */}
        <div
          className="absolute top-1 bottom-1 rounded"
          style={{
            left: `${bandLeftPct}%`,
            width: `${Math.max(4, bandRightPct - bandLeftPct)}%`,
            backgroundColor: 'var(--accent-soft)',
          }}
          title={`預期結算區間 ${fmtPrice(sym, bandLow)} - ${fmtPrice(sym, bandHigh)}`}
        />

        {/* Far Buy-Low strike marker */}
        {farPct !== null && (
          <div
            className="absolute top-0 bottom-0 w-0.5"
            style={{ left: `${farPct}%`, backgroundColor: 'var(--accent)' }}
            title={`深防買低 ${fmtPrice(sym, farStrike)}`}
          />
        )}

        {/* Near Buy-Low strike marker */}
        {nearPct !== null && (
          <div
            className="absolute top-0.5 bottom-0.5 w-0.5"
            style={{ left: `${nearPct}%`, backgroundColor: 'var(--positive)' }}
            title={`近防買低 ${fmtPrice(sym, nearStrike)}`}
          />
        )}

        {/* Predicted Mid marker */}
        <div
          className="absolute top-1 bottom-1 w-0.5 opacity-70"
          style={{ left: `${midPct}%`, backgroundColor: 'var(--warning)' }}
          title={`預期中軸 ${fmtPrice(sym, mid)}`}
        />

        {/* Live Spot marker */}
        <div
          className="absolute top-0.5 bottom-0.5 w-1.5 rounded-full -translate-x-1/2"
          style={{ left: `${spotPct}%`, backgroundColor: 'var(--text-primary)' }}
          title={`即時現價 ${fmtPrice(sym, spot)}`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: 'var(--accent)' }} />
            深防 {fmtPrice(sym, farStrike)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: 'var(--positive)' }} />
            近防 {fmtPrice(sym, nearStrike)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: 'var(--warning)' }} />
            中軸
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: 'var(--text-primary)' }} />
          現價 {fmtPrice(sym, spot)}（預期偏移 {fmtSignedPct(trend?.expectedRange16h?.expectedBiasPct)}）
        </span>
      </div>
    </div>
  );
}

export default function DualTrendRadar({ activeDecision, slotInfo }) {
  const marketTrend = activeDecision?.marketTrend16h;
  if (!marketTrend) return null;

  const badgeClass = TREND_BADGE_MAP[marketTrend.regimeId] || TREND_BADGE_MAP.range_neutral;

  return (
    <div
      className="cws-card rounded-2xl p-4 sm:p-5 border space-y-3.5"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent)' }}>
              <Compass className="w-4 h-4 shrink-0" />
              每日 16:00 → 隔天 16:00 CST 自動趨勢判讀
            </span>
            <span className="cws-section-underline" aria-hidden="true" />
          </div>
          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeClass}`}>
            <TrendIcon regimeId={marketTrend.regimeId} />
            <span>
              {marketTrend.label}（評分 {marketTrend.trendScore >= 0 ? '+' : ''}
              {marketTrend.trendScore} · 信心 {marketTrend.confidencePct}%）
            </span>
          </span>
        </div>

        <span className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
          結算窗口：{slotInfo?.targetSettlementLabel || activeDecision?.settlementLabel}
        </span>
      </div>

      <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        <strong style={{ color: 'var(--text-primary)' }}>24H 方向策略：</strong>
        {marketTrend.strategyHint}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {DUAL_SYMBOLS.map((sym) => {
          const rec = activeDecision?.coins?.[sym];
          const trend = rec?.trend16h;
          if (!rec || !trend) return null;
          const coinBadge = TREND_BADGE_MAP[trend.regimeId] || TREND_BADGE_MAP.range_neutral;

          return (
            <div
              key={`trend-${sym}`}
              className="cws-elevated rounded-2xl p-3.5 sm:p-4 border space-y-2.5 text-xs"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-num font-bold text-xs px-2 py-0.5 rounded-md" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    {sym} 16:00 趨勢
                  </span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${coinBadge}`}>
                    <TrendIcon regimeId={trend.regimeId} />
                    <span>{trend.label}</span>
                  </span>
                </div>

                <div className="flex items-center gap-2 font-num text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    評分{' '}
                    <strong style={{ color: trend.trendScore >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                      {trend.trendScore >= 0 ? '+' : ''}
                      {trend.trendScore}
                    </strong>
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>信心 {trend.confidencePct}%</span>
                </div>
              </div>

              {/* 4 key telemetry pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-num">
                <div className="cws-elevated rounded-lg px-2 py-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    自 16:00 CST 起
                  </div>
                  <div
                    className="font-bold"
                    style={{
                      color:
                        trend.since16hReturnPct === null
                          ? 'var(--text-muted)'
                          : trend.since16hReturnPct >= 0
                          ? 'var(--positive)'
                          : 'var(--negative)',
                    }}
                  >
                    {fmtSignedPct(trend.since16hReturnPct)}
                  </div>
                  {Number.isFinite(trend.anchor16hPrice) && trend.anchor16hPrice > 0 && (
                    <div className="text-[9px] truncate" style={{ color: 'var(--text-muted)' }}>
                      錨 {fmtPrice(sym, trend.anchor16hPrice)}
                      {Number.isFinite(trend.prevCycleReturnPct)
                        ? ` · 前輪 ${fmtSignedPct(trend.prevCycleReturnPct, 1)}`
                        : ''}
                    </div>
                  )}
                </div>

                <div className="cws-elevated rounded-lg px-2 py-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    4H 結構
                  </div>
                  <div className="font-bold truncate" title={trend.structure4hLabel}>
                    {trend.structure4hLabel}
                  </div>
                </div>

                <div className="cws-elevated rounded-lg px-2 py-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    1H / 4H RSI
                  </div>
                  <div className="font-bold">
                    {Number.isFinite(trend.rsi1h) ? trend.rsi1h.toFixed(0) : '—'} /{' '}
                    {Number.isFinite(trend.rsi4h) ? trend.rsi4h.toFixed(0) : '—'}
                  </div>
                </div>

                <div className="cws-elevated rounded-lg px-2 py-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    折扣防護係數
                  </div>
                  <div className="font-bold" style={{ color: 'var(--accent)' }}>
                    ×{Number(trend.trendDiscountMult || 1).toFixed(2)}
                    {Number(trend.trendDiscountMult || 1) > 1 ? ' (加寬)' : ' (標準)'}
                  </div>
                </div>
              </div>

              <SettlementCorridorBar sym={sym} spot={rec.spot} trend={trend} rec={rec} />

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <Activity className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>{trend.factors.join(' ｜ ')}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
