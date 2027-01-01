import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Filter,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  FIVE_YEAR_SURVIVORSHIP_TRAPS,
  FIVE_YEAR_THESIS_META,
  PORTFOLIO_5Y_CAPTURE_MAP,
} from '../utils/cryptoBuzzEngine';
import {
  TRACK_TOKENS_SCHEDULE_LABEL,
  ensureTrackRecommendedTokens,
  formatCompactUsd,
  formatSignedPct,
} from '../utils/trackTokensEngine';
import { SlideOverDrawer } from './ui/Primitives';

const TIER_FILTERS = [
  { id: 'all', label: '全部賽道 (6)' },
  { id: 'Tier S', label: 'Tier S 高確信主升 (3)' },
  { id: 'Tier A', label: 'Tier A 範式奇點 (3)' },
];

const TOKEN_TIER_FILTERS = ['全部', '核心龍頭', '成長中堅', '高潛力黑馬'];

const TOKEN_TIER_CLASS = {
  核心龍頭: 'cws-tier-core',
  成長中堅: 'cws-tier-growth',
  高潛力黑馬: 'cws-tier-darkhorse',
};

const RISK_META = {
  低: { dotClass: 'cws-risk-dot-low', badgeClass: 'cws-badge-pos', label: '低風險' },
  中: { dotClass: 'cws-risk-dot-mid', badgeClass: 'cws-badge-info', label: '中風險' },
  高: { dotClass: 'cws-risk-dot-high', badgeClass: 'cws-badge-warn', label: '高風險' },
  極高: { dotClass: 'cws-risk-dot-extreme', badgeClass: 'cws-badge-neg', label: '極高風險' },
};

const RESEARCH_DISCLAIMER =
  '※ 以上代幣清單係依賽道結構與市場數據定期整理，僅供研究追蹤參考，不構成任何投資建議。';

function fmtLivePct(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

const ROTATION_BADGE_META = {
  new_entry: { label: '🆕 新進', cls: 'cws-badge-pos' },
  momentum_up: { label: '⬆️ 升溫', cls: 'cws-badge-info' },
  cooling_watch: { label: '⚠️ 降溫', cls: 'cws-badge-warn' },
};

function getSourceBadgeText(payload) {
  if (!payload) return '基準備援';
  if (payload.isFallback) return '靜態備援';
  if (payload.aiEnriched || String(payload.source || '').includes('AI')) return 'Gemini AI + 動態';
  return '動態規則引擎';
}

export default function FiveYearTrackSection({
  tracks = [],
  selectedNarrativeId = 'all',
  onSelectNarrative,
  defaultExpanded = false,
  trackTokensData = null,
  trackTokensLoading = false,
  trackTokensCooldownSec = 0,
  trackTokensStatusMsg = '',
  onRefreshTrackTokens,
}) {
  const [tierFilter, setTierFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState({});
  const [expandAllOverride, setExpandAllOverride] = useState(null);
  const [showMatrixAndTraps, setShowMatrixAndTraps] = useState(defaultExpanded);
  const [drawerState, setDrawerState] = useState(null);
  const [drawerTierFilter, setDrawerTierFilter] = useState('全部');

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

  const openTrackDrawer = (track, focusSymbol = null) => {
    setDrawerTierFilter('全部');
    setDrawerState(track?.id ? { trackId: track.id, focusSymbol } : null);
  };

  const closeTrackDrawer = () => {
    setDrawerState(null);
  };

  const activeDrawerTrack = useMemo(() => {
    if (!drawerState?.trackId) return null;
    const list = Array.isArray(tracks) ? tracks : [];
    return list.find((t) => t?.id === drawerState.trackId) || null;
  }, [drawerState, tracks]);
  const activeDrawerTokens = useMemo(() => {
    if (!activeDrawerTrack) return [];
    const list = ensureTrackRecommendedTokens(activeDrawerTrack, trackTokensData);
    if (drawerTierFilter === '全部') return list;
    return list.filter((tok) => tok.tier === drawerTierFilter);
  }, [activeDrawerTrack, trackTokensData, drawerTierFilter]);

  const updatedLabel = trackTokensData?.updatedAtLabel || '尚未同步';
  const sourceBadge = getSourceBadgeText(trackTokensData);
  const refreshDisabled = trackTokensLoading || trackTokensCooldownSec > 0 || !onRefreshTrackTokens;

  return (
    <section className="cws-bento p-5 space-y-4" aria-labelledby="five-year-thesis-heading">
      {/* Header with Accent Short Underline + Weekly Update Controls */}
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
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs leading-relaxed pt-0.5" style={{ color: 'var(--text-muted)' }}>
            {FIVE_YEAR_THESIS_META.methodologyNote}
          </p>
        </div>

        {/* Right: Schedule Status + Manual Refresh + Controls */}
        <div className="flex flex-col items-start lg:items-end gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border font-num"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Clock className="w-3 h-3 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>
                {TRACK_TOKENS_SCHEDULE_LABEL}｜上次更新：{updatedLabel}
              </span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                  trackTokensData?.isFallback ? 'cws-badge-warn' : 'cws-badge-pos'
                }`}
              >
                {sourceBadge}
              </span>
            </span>

            <button
              type="button"
              onClick={onRefreshTrackTokens}
              disabled={refreshDisabled}
              className="cws-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${trackTokensLoading ? 'animate-spin' : ''}`} />
              <span>
                {trackTokensLoading
                  ? '更新推薦幣種中...'
                  : trackTokensCooldownSec > 0
                  ? `冷卻中 (${trackTokensCooldownSec}s)`
                  : '立即更新推薦幣種'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleExpandAll}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition hover:opacity-90"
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
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition hover:opacity-90"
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
      </div>

      {trackTokensStatusMsg && (
        <div
          role="status"
          className={`rounded-lg px-3 py-2 text-xs font-medium ${
            trackTokensStatusMsg.includes('失敗') || trackTokensStatusMsg.includes('備援')
              ? 'cws-badge-warn'
              : 'cws-badge-pos'
          }`}
        >
          {trackTokensStatusMsg}
        </div>
      )}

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
          點選任一推薦代幣或「查看推薦佈局詳情」可展開右側滑出抽屜
        </span>
      </div>

      {/* 6 Structural Track Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredTracks.map((track) => {
          const isExpanded =
            expandAllOverride !== null
              ? expandAllOverride
              : Boolean(expandedIds[track.id] ?? defaultExpanded);
          const isNarrativeActive = selectedNarrativeId === track.primaryNarrativeId;
          const tierCls = track.tier === 'Tier S' ? 'cws-badge-pos' : 'cws-badge-warn';
          const recommendedTokens = ensureTrackRecommendedTokens(track, trackTokensData);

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
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-panel)' }}>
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
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-panel)' }}>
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

                {/* Compact 3-Row Recommended Buy Tokens List (100% Track Coverage) */}
                <div
                  className="rounded-xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-panel)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div
                    className="px-3 py-1.5 border-b flex items-center justify-between text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-bold inline-flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <Sparkles className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                      <span>推薦買入代幣（5 年 3 層佈局）</span>
                    </span>
                    <span
                      className="font-num text-[10px] font-semibold px-1.5 py-0.5 rounded-full cws-badge-info"
                    >
                      {recommendedTokens.length} 檔標的
                    </span>
                  </div>

                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {recommendedTokens.slice(0, 3).map((tok) => {
                      const tierBadgeCls = TOKEN_TIER_CLASS[tok.tier] || 'cws-badge-neutral';
                      const riskMeta = RISK_META[tok.riskLevel] || RISK_META['高'];
                      const rotMeta = ROTATION_BADGE_META[tok.rotationStatus];
                      return (
                        <button
                          key={tok.symbol}
                          type="button"
                          onClick={() => openTrackDrawer(track, tok.symbol)}
                          className="cws-table-row w-full px-3 py-2 flex items-center gap-2 text-left text-xs"
                        >
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${tierBadgeCls}`}
                          >
                            {tok.tier}
                          </span>
                          <span className="font-num font-bold text-xs shrink-0" style={{ color: 'var(--text-primary)' }}>
                            {tok.symbol}
                          </span>
                          {rotMeta && (
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${rotMeta.cls}`}
                            >
                              {rotMeta.label}
                            </span>
                          )}
                          {tok.isPortfolioCore && (
                            <span
                              className="hidden sm:inline text-[9px] font-bold px-1 py-0.2 rounded cws-badge-pos shrink-0"
                              title="屬本系統 6 幣實盤底倉"
                            >
                              6幣
                            </span>
                          )}
                          <span
                            className="flex-1 min-w-0 truncate text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {tok.shortNote}
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${riskMeta.dotClass}`}
                            title={`風險等級：${tok.riskLevel}`}
                          />
                          <span className="sr-only">風險：{tok.riskLevel}</span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        </button>
                      );
                    })}
                  </div>
                  {trackTokensData?.trackInsights?.[track.id]?.weeklyPulse && (
                    <div
                      className="px-3 py-1.5 border-t text-[11px] leading-snug truncate"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                      title={trackTokensData.trackInsights[track.id].weeklyPulse}
                    >
                      <strong style={{ color: 'var(--accent)' }}>週評：</strong>
                      {trackTokensData.trackInsights[track.id].weeklyPulse}
                    </div>
                  )}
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
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleTrackExpanded(track.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>{isExpanded ? '收合推演' : '展開深度推演'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openTrackDrawer(track, null)}
                    className="inline-flex items-center gap-1 text-xs font-bold hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    <span>查看推薦佈局詳情</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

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

      {/* Slide-Over Drawer: Full Recommended Tokens Breakdown */}
      <SlideOverDrawer
        isOpen={Boolean(activeDrawerTrack)}
        onClose={closeTrackDrawer}
        ariaLabel={activeDrawerTrack ? `${activeDrawerTrack.title} 推薦買入代幣詳情` : '推薦佈局詳情'}
        title={activeDrawerTrack?.title || ''}
        subtitle={
          activeDrawerTrack
            ? `爆發窗口 ${activeDrawerTrack.horizonWindow} · 長線確信度 ${activeDrawerTrack.convictionScore}/100`
            : ''
        }
        headerBadge={
          activeDrawerTrack && (
            <>
              <span
                className="font-num text-[11px] font-bold px-2 py-0.5 rounded-md"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
              >
                #{activeDrawerTrack.rank}
              </span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                  activeDrawerTrack.tier === 'Tier S' ? 'cws-badge-pos' : 'cws-badge-warn'
                }`}
              >
                {activeDrawerTrack.tier} · {activeDrawerTrack.tierLabel}
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full cws-badge-info">
                推薦佈局 {ensureTrackRecommendedTokens(activeDrawerTrack, trackTokensData).length} 檔標的
              </span>
            </>
          )
        }
        footer={
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {RESEARCH_DISCLAIMER}
          </p>
        }
      >
        {/* Freshness Bar & Tier Pill Filters */}
        <div className="space-y-3">
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 border text-[11px]"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <span className="font-num" style={{ color: 'var(--text-secondary)' }}>
              {TRACK_TOKENS_SCHEDULE_LABEL}｜上次更新：{updatedLabel}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-semibold ${
                trackTokensData?.isFallback ? 'cws-badge-warn' : 'cws-badge-pos'
              }`}
            >
              {getSourceBadgeText(trackTokensData)}
            </span>
          </div>

          {activeDrawerTrack && trackTokensData?.trackInsights?.[activeDrawerTrack.id]?.weeklyPulse && (
            <div
              className="rounded-xl p-3 border text-xs space-y-1"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <div className="font-bold flex items-center justify-between gap-2" style={{ color: 'var(--accent)' }}>
                <span>本週結構週評</span>
                {trackTokensData.trackInsights[activeDrawerTrack.id].removedSymbols?.length > 0 && (
                  <span className="text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
                    移出：{trackTokensData.trackInsights[activeDrawerTrack.id].removedSymbols.join('/')}
                  </span>
                )}
              </div>
              <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                {trackTokensData.trackInsights[activeDrawerTrack.id].weeklyPulse}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="篩選代幣配置層級">
            {TOKEN_TIER_FILTERS.map((tf) => {
              const active = drawerTierFilter === tf;
              return (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDrawerTierFilter(tf)}
                  className="px-3 py-1 rounded-full text-xs font-semibold border transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-contrast)',
                        }
                      : {
                          backgroundColor: 'var(--bg-panel)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  {tf}
                </button>
              );
            })}
          </div>
        </div>

        {/* Detailed Token Cards */}
        <div className="space-y-3">
          {activeDrawerTokens.map((tok) => {
            const isFocused = drawerState?.focusSymbol === tok.symbol;
            const tierBadgeCls = TOKEN_TIER_CLASS[tok.tier] || 'cws-badge-neutral';
            const riskMeta = RISK_META[tok.riskLevel] || RISK_META['高'];
            const m = tok.metrics || {};
            const chg7 = m.change7dPct;
            const chg30 = m.change30dPct;

            return (
              <div
                key={tok.symbol}
                className="cws-card rounded-2xl p-4 space-y-3"
                style={
                  isFocused
                    ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px var(--accent-soft)' }
                    : undefined
                }
              >
                {/* Token Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-num text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                        ${tok.symbol}
                      </span>
                      <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {tok.name}
                      </span>
                      {tok.isPortfolioCore && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full cws-badge-pos">
                          本系統 6 幣底倉
                        </span>
                      )}
                      {ROTATION_BADGE_META[tok.rotationStatus] && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ROTATION_BADGE_META[tok.rotationStatus].cls}`}>
                          {ROTATION_BADGE_META[tok.rotationStatus].label}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${tierBadgeCls}`}>
                      {tok.tier}
                    </span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${riskMeta.badgeClass}`}>
                      {riskMeta.label}
                    </span>
                  </div>
                </div>

                {/* Live Market Metrics Strip */}
                <div
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl p-2.5 border text-xs font-num"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div>
                    <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                      市值層級
                    </div>
                    <div className="font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {m.marketCapUsd ? formatCompactUsd(m.marketCapUsd) : m.marketCapTier || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                      7D 動能
                    </div>
                    <div
                      className="font-bold mt-0.5"
                      style={{
                        color:
                          chg7 === null || chg7 === undefined
                            ? 'var(--text-muted)'
                            : chg7 >= 0
                            ? 'var(--positive)'
                            : 'var(--negative)',
                      }}
                    >
                      {formatSignedPct(chg7)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                      30D 動能
                    </div>
                    <div
                      className="font-bold mt-0.5"
                      style={{
                        color:
                          chg30 === null || chg30 === undefined
                            ? 'var(--text-muted)'
                            : chg30 >= 0
                            ? 'var(--positive)'
                            : 'var(--negative)',
                      }}
                    >
                      {formatSignedPct(chg30)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                      24H 成交量
                    </div>
                    <div className="font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {formatCompactUsd(m.volume24hUsd)}
                    </div>
                  </div>
                </div>

                {/* Buy Thesis & 5Y Catalyst */}
                <div className="space-y-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      <span>買入邏輯</span>
                    </div>
                    <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {tok.buyThesis}
                    </p>
                  </div>

                  <div
                    className="rounded-lg p-2.5 space-y-0.5 border"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="font-bold text-[11px]" style={{ color: 'var(--accent)' }}>
                      5 年爆發催化劑（2026–2031）
                    </div>
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {tok.catalyst5Y}
                    </p>
                  </div>

                  {tok.invalidationRule && (
                    <div className="rounded-lg p-2.5 space-y-0.5 cws-badge-warn">
                      <div className="font-bold text-[11px] flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>邏輯證偽條件（何時認錯不看）</span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {tok.invalidationRule}
                      </p>
                    </div>
                  )}
                </div>

                {/* Bottom Role Strip */}
                <div
                  className="flex items-center justify-between pt-2 border-t text-[11px]"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>
                    建議倉位定位：<strong style={{ color: 'var(--text-primary)' }}>{tok.allocationRole}</strong>
                  </span>
                  {m.tvlUsd && (
                    <span className="font-num" style={{ color: 'var(--text-muted)' }}>
                      協議 TVL {formatCompactUsd(m.tvlUsd)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SlideOverDrawer>
    </section>
  );
}
