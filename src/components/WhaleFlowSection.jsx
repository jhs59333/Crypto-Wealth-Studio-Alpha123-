import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

const DIRECTION_FILTERS = [
  { id: 'all', label: '全部異動' },
  { id: 'core6', label: '僅看 6 幣底倉' },
  { id: 'exchange_inflow', label: '轉入交易所（賣壓）' },
  { id: 'exchange_outflow', label: '提幣出所（吸籌）' },
  { id: 'whale_accumulation', label: '巨鯨買入' },
  { id: 'stablecoin_mint', label: '穩定幣鑄造' },
];

function isSafeHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

export default function WhaleFlowSection({
  whaleFlow = null,
  loading = false,
  onRefresh,
}) {
  const [filter, setFilter] = useState('all');

  const events = useMemo(() => (Array.isArray(whaleFlow?.events) ? whaleFlow.events : []), [whaleFlow]);
  const stats = whaleFlow?.stats || {
    totalCount: 0,
    inflowCount: 0,
    outflowCount: 0,
    accumulationCount: 0,
    mintCount: 0,
    core6Count: 0,
    netBiasLabel: '中性均衡',
  };
  const stableFlow = whaleFlow?.stablecoinFlow || null;

  const filteredEvents = useMemo(() => {
    if (filter === 'all') return events;
    if (filter === 'core6') return events.filter((e) => e.isCore6);
    return events.filter((e) => e.direction === filter);
  }, [events, filter]);

  return (
    <section className="cws-bento p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
            <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>巨鯨與鏈上流向雷達（免費多源整合）</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full cws-badge-neutral">
              {stats.netBiasLabel}
            </span>
          </h3>
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            彙整 Lookonchain、Ai姨鏈上、餘燼 EmberCN、Whale Alert 公開頻道與 DeFiLlama 穩定幣 7D 淨流（純情報觀察，不改動 6 幣零槓桿倉位與雙幣風控公式）。
          </p>
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated border hover:opacity-85 disabled:opacity-60"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} style={{ color: 'var(--accent)' }} />
            <span>{loading ? '同步中...' : '刷新流向'}</span>
          </button>
        )}
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="cws-elevated rounded-xl p-3 space-y-0.5">
          <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <ArrowDownLeft className="w-3.5 h-3.5" style={{ color: 'var(--negative)' }} />
            轉入交易所（賣壓）
          </div>
          <div className="font-num text-lg font-bold" style={{ color: 'var(--negative)' }}>
            {stats.inflowCount} 筆
          </div>
        </div>

        <div className="cws-elevated rounded-xl p-3 space-y-0.5">
          <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <ArrowUpRight className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
            提幣出所（吸籌）
          </div>
          <div className="font-num text-lg font-bold" style={{ color: 'var(--positive)' }}>
            {stats.outflowCount} 筆
          </div>
        </div>

        <div className="cws-elevated rounded-xl p-3 space-y-0.5">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            巨鯨買入 / 穩定幣鑄造
          </div>
          <div className="font-num text-lg font-bold" style={{ color: 'var(--accent)' }}>
            {stats.accumulationCount} / {stats.mintCount}
          </div>
        </div>

        <div className="cws-elevated rounded-xl p-3 space-y-0.5">
          <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
            6 幣底倉直連異動
          </div>
          <div className="font-num text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
            {stats.core6Count} 筆
          </div>
        </div>
      </div>

      {/* DeFiLlama Stablecoin 7D Net Flow Strip */}
      {stableFlow && (
        <div
          className="rounded-xl p-3 border flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
              全網穩定幣供給（DeFiLlama）：
            </span>
            <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
              {stableFlow.totalCirculatingLabel}
            </span>
            <span
              className={`font-num font-bold px-2 py-0.5 rounded-full ${
                stableFlow.change7dUsd >= 0 ? 'cws-badge-pos' : 'cws-badge-neg'
              }`}
            >
              7D {stableFlow.change7dLabel} ({stableFlow.change7dPct >= 0 ? '+' : ''}
              {stableFlow.change7dPct}%)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-num text-[11px]">
            {(stableFlow.topAssets || []).map((a) => (
              <span
                key={a.symbol}
                className="px-2 py-0.5 rounded-full cws-card border"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                {a.symbol} {a.circulatingLabel} ({a.change7dPct >= 0 ? '+' : ''}
                {a.change7dPct}%)
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="篩選巨鯨流向類型">
        {DIRECTION_FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.id)}
              className="px-3 py-1 rounded-full text-xs font-semibold border transition"
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Event Stream */}
      {filteredEvents.length === 0 ? (
        <div
          className="cws-elevated rounded-xl py-8 px-4 text-center text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          {events.length === 0
            ? '暫無捕捉到巨鯨大額鏈上異動，可點擊右上角「刷新流向」或稍候自動同步。'
            : '目前篩選條件下無對應巨鯨異動紀錄。'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filteredEvents.map((ev) => (
            <article
              key={ev.id}
              className="cws-card rounded-xl p-3.5 border space-y-2 text-xs flex flex-col justify-between"
              style={{ borderColor: ev.isCore6 ? 'var(--border-strong)' : 'var(--border-subtle)' }}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ev.badgeClass}`}>
                      {ev.directionLabel}
                    </span>
                    {ev.usdLabel && (
                      <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full cws-badge-info">
                        {ev.usdLabel}
                      </span>
                    )}
                    {ev.portfolioSymbols.map((sym) => (
                      <span
                        key={sym}
                        className="font-num text-[10px] font-bold px-1.5 py-0.5 rounded cws-badge-pos"
                      >
                        ${sym}
                      </span>
                    ))}
                  </div>
                  <span className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {ev.publishedAt}
                  </span>
                </div>

                <h4 className="font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {ev.title}
                </h4>
                {ev.excerpt && ev.excerpt !== ev.title && (
                  <p className="text-[11px] leading-relaxed line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                    {ev.excerpt}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  {ev.source}
                  {ev.viewsBadge ? ` · ${ev.viewsBadge} 瀏覽` : ''}
                </span>
                {isSafeHttpUrl(ev.url) && (
                  <a
                    href={ev.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    <span>檢視原文</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
