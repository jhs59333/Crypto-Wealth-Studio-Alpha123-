import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
  Filter,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import {
  FIVE_YEAR_SURVIVORSHIP_TRAPS,
  FIVE_YEAR_THESIS_META,
  PORTFOLIO_5Y_CAPTURE_MAP,
} from '../utils/cryptoBuzzEngine';

const TIER_FILTERS = [
  { id: 'all', label: '全部賽道 (6)' },
  { id: 'Tier S', label: 'Tier S 高確信主升 (3)' },
  { id: 'Tier A', label: 'Tier A 範式奇點 (3)' },
];

function fmtLivePct(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export default function FiveYearTrackSection({
  tracks = [],
  selectedNarrativeId = 'all',
  onSelectNarrative,
  defaultExpanded = false,
}) {
  const [tierFilter, setTierFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState({});
  const [expandAllOverride, setExpandAllOverride] = useState(null);
  const [showMatrixAndTraps, setShowMatrixAndTraps] = useState(defaultExpanded);

  const isAllExpanded = expandAllOverride !== null ? expandAllOverride : defaultExpanded;
  const matrixVisible = defaultExpanded || showMatrixAndTraps;

  const filteredTracks = useMemo(() => {
    const list = Array.isArray(tracks) ? tracks : [];
    if (tierFilter === 'all') return list;
    return list.filter((t) => t.tier === tierFilter);
  }, [tracks, tierFilter]);

  const trackTitleById = useMemo(() => {
    const map = {};
    for (const t of Array.isArray(tracks) ? tracks : []) {
      if (t?.id) map[t.id] = t.title;
    }
    return map;
  }, [tracks]);

  const toggleTrackExpanded = (id) => {
    setExpandAllOverride(null);
    setExpandedIds((prev) => ({ ...prev, [id]: !(prev[id] ?? isAllExpanded) }));
  };

  const handleToggleExpandAll = () => {
    const next = !isAllExpanded;
    setExpandAllOverride(next);
    setExpandedIds({});
  };

  return (
    <section className="cws-bento p-5 space-y-4" aria-labelledby="five-year-thesis-heading">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="w-5 h-5 shrink-0" style={{ color: 'var(--accent)' }} />
            <h3 id="five-year-thesis-heading" className="text-sm sm:text-base font-bold tracking-tight">
              {FIVE_YEAR_THESIS_META.title}
            </h3>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full cws-badge-info">
              6 大長線主軸 · 3 大避坑過濾
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full cws-badge-neutral">
              嚴守 6 幣零槓桿 · 結構採用率推演
            </span>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {FIVE_YEAR_THESIS_META.methodologyNote}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleExpandAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {isAllExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{isAllExpanded ? '收合深度推演' : '展開全部深度推演'}</span>
          </button>

          {!defaultExpanded && (
            <button
              type="button"
              onClick={() => setShowMatrixAndTraps((prev) => !prev)}
              aria-expanded={matrixVisible}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition hover:opacity-90"
              style={
                matrixVisible
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>6 幣承接矩陣 &amp; 避坑清單</span>
            </button>
          )}
        </div>
      </div>

      {/* 3 Screening Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {FIVE_YEAR_THESIS_META.pillars.map((p, idx) => (
          <div
            key={p.id}
            className="rounded-xl px-3.5 py-2.5 border text-xs space-y-0.5"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <span className="font-num text-[11px]" style={{ color: 'var(--accent)' }}>
                0{idx + 1}
              </span>
              <span>{p.label}</span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              {p.detail}
            </p>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="cws-segment-bar" role="group" aria-label="篩選五年爆發賽道分級">
          {TIER_FILTERS.map((tf) => (
            <button
              key={tf.id}
              type="button"
              data-active={tierFilter === tf.id}
              aria-pressed={tierFilter === tf.id}
              onClick={() => setTierFilter(tf.id)}
              className="cws-segment-btn"
            >
              {tf.label}
            </button>
          ))}
        </div>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          即時連動「今日熱度」識別 <strong style={{ color: 'var(--text-secondary)' }}>高確信潛伏</strong> 與{' '}
          <strong style={{ color: 'var(--text-secondary)' }}>雙高共振</strong>
        </span>
      </div>

      {/* 6 Structural Track Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filteredTracks.map((track) => {
          const isExpanded =
            expandAllOverride !== null
              ? expandAllOverride
              : Boolean(expandedIds[track.id] ?? defaultExpanded);
          const isNarrativeActive = selectedNarrativeId === track.primaryNarrativeId;
          const tierCls = track.tier === 'Tier S' ? 'cws-badge-pos' : 'cws-badge-warn';

          return (
            <article
              key={track.id}
              className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-3"
              style={
                isNarrativeActive
                  ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' }
                  : undefined
              }
            >
              <div className="space-y-3">
                {/* Top badges */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="font-num text-[11px] font-bold px-2 py-0.5 rounded-md"
                      style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                    >
                      #{track.rank}
                    </span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${tierCls}`}>
                      {track.tier} · {track.tierLabel}
                    </span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${track.quadrantBadge}`}>
                      {track.quadrantLabel}
                    </span>
                  </div>
                  <span className="font-num text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    爆發窗 {track.horizonWindow}
                  </span>
                </div>

                {/* Title & Tagline */}
                <div className="space-y-1">
                  <h4 className="text-sm sm:text-[15px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                    {track.title}
                  </h4>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {track.tagline}
                  </p>
                </div>

                {/* Dual Metric Bars: Long-term Conviction vs Live Buzz */}
                <div
                  className="grid grid-cols-2 gap-3 rounded-xl p-2.5 border"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--text-muted)' }}>長線確信度</span>
                      <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                        {track.convictionScore}/100
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, track.convictionScore)}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--text-muted)' }}>
                        今日熱度 ({fmtLivePct(track.liveChange24hPct)})
                      </span>
                      <span className="font-num font-bold" style={{ color: 'var(--text-primary)' }}>
                        {track.liveBuzzScore}/100
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, track.liveBuzzScore)}%`,
                          backgroundColor:
                            track.liveBuzzScore >= 65
                              ? 'var(--positive)'
                              : track.liveBuzzScore < 45
                              ? 'var(--info)'
                              : 'var(--warning)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Linked 6-coin holdings */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                    6 幣底倉受惠：
                  </span>
                  {track.linkedPortfolio.map((sym) => (
                    <span key={sym} className="font-num font-bold px-2 py-0.5 rounded-md cws-badge-info">
                      ${sym}
                    </span>
                  ))}
                  {Array.isArray(track.benchmarkTokens) &&
                    track.benchmarkTokens
                      .filter((sym) => !track.linkedPortfolio.includes(sym))
                      .map((sym) => (
                        <span
                          key={sym}
                          className="font-num px-1.5 py-0.5 rounded-md"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                          title="純觀察對標幣（不納入 6 幣實盤）"
                        >
                          觀察 ${sym}
                        </span>
                      ))}
                </div>

                {/* Expanded Deep-Dive Thesis */}
                {isExpanded && (
                  <div
                    className="rounded-xl p-3.5 space-y-3 text-xs border"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      <strong style={{ color: 'var(--accent)' }}>當下象限解讀：</strong>
                      {track.quadrantHint}
                    </p>

                    <div className="space-y-1">
                      <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                        <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        <span>底層爆發邏輯</span>
                      </div>
                      <p className="leading-relaxed text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {track.coreThesis}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                        <Target className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
                        <span>2027–2031 關鍵催化劑</span>
                      </div>
                      <ul className="space-y-1 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {track.catalysts.map((cat, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span style={{ color: 'var(--positive)' }}>•</span>
                            <span>{cat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                        鏈上領先追蹤指標
                      </div>
                      <ul className="space-y-1 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {track.leadingIndicators.map((ind, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span style={{ color: 'var(--info)' }}>▸</span>
                            <span>{ind}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div
                      className="rounded-lg p-2.5 space-y-1 text-[11.5px]"
                      style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="font-bold" style={{ color: 'var(--accent)' }}>
                        本系統 6 幣零槓桿承接定位
                      </div>
                      <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {track.portfolioCapture}
                      </p>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg p-2.5 text-[11.5px] cws-badge-warn">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        <strong>主要風險與證偽條件：</strong>
                        {track.riskAndInvalidation}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Actions (strictly sibling buttons, zero nesting) */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleTrackExpanded(track.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>{isExpanded ? '收合推演' : '展開深度推演'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectNarrative?.(track.primaryNarrativeId)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition hover:opacity-90"
                  style={
                    isNarrativeActive
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-contrast)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }
                  }
                >
                  <Filter className="w-3 h-3" />
                  <span>篩選今日熱議 ({track.matchedDiscussionsCount} 則)</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* 6-Coin Value-Capture Matrix & 3 Survivorship Traps */}
      {matrixVisible && (
        <div
          className="space-y-4 pt-4 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* 6-Coin Matrix */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" style={{ color: 'var(--positive)' }} />
                <span>本系統 6 幣零槓桿底倉 × 未來 5 年賽道價值捕獲對照</span>
              </h4>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                只做這 6 幣現貨承接，不隨短線噪音擴張幣種
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {PORTFOLIO_5Y_CAPTURE_MAP.map((item) => (
                <div
                  key={item.symbol}
                  className="rounded-xl p-3 border space-y-1.5 text-xs"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-num font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
                      ${item.symbol}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full cws-badge-neutral">
                      {item.exchange} · 涵蓋 {item.trackIds.length} 條主軸
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {item.role5y}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {item.trackIds.map((tid) => (
                      <span
                        key={tid}
                        className="text-[10px] px-1.5 py-0.5 rounded"
                        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                      >
                        {(trackTitleById[tid] || tid).split(' × ')[0]}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3 Survivorship Traps */}
          <div className="space-y-2.5">
            <h4 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" style={{ color: 'var(--negative)' }} />
              <span>五年視角：3 大高泡沫／偽需求避坑過濾器</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {FIVE_YEAR_SURVIVORSHIP_TRAPS.map((trap) => (
                <div
                  key={trap.id}
                  className="rounded-xl p-3 border space-y-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--neg-soft)',
                    borderColor: 'var(--neg-border)',
                  }}
                >
                  <div className="font-bold leading-snug" style={{ color: 'var(--neg-ink)' }}>
                    {trap.title}
                  </div>
                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {trap.reason}
                  </p>
                  <p className="text-[11px] leading-snug pt-1 border-t" style={{ borderColor: 'var(--neg-border)', color: 'var(--text-secondary)' }}>
                    <strong>防呆紀律：</strong>
                    {trap.defenseRule}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
