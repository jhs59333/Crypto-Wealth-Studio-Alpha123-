import React, { useEffect, useState } from 'react';
import { Clock, ExternalLink, Rocket } from 'lucide-react';
import { BINANCE_ALPHA_UPCOMING } from '../data/marketSnapshot';

const STATUS_BADGE = {
  待官方公告: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  即將上線: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  '今日進行中 / 已開放': 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  今日事件: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  明日截止: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

function formatShortCountdown(iso, nowMs) {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - nowMs;
  if (!Number.isFinite(diff)) return null;
  if (diff <= 0) return '已到點 / 進行中';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export default function BinanceAlphaRadarCard({ compact = false }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const items = BINANCE_ALPHA_UPCOMING?.items || [];
  const hasCountdown = items.some((it) => Boolean(it.countdownIso));

  useEffect(() => {
    if (!hasCountdown) return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasCountdown]);

  const visibleItems = compact ? items.slice(0, 3) : items;

  return (
    <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Rocket className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            幣安 Alpha 新幣上線預告＆時間表（UTC+8）
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            每日 09:00 自動巡檢更新（最近檢查：{BINANCE_ALPHA_UPCOMING?.checkedAt || 'Insufficient Data'}）；未公告時間者標記 Insufficient Data
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href="https://alpha123.uk"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85 font-semibold"
          >
            alpha123.uk <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://www.binance.com/en/support/announcement"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-semibold hover:opacity-85"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            幣安官方公告 <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3`}>
        {visibleItems.map((item) => {
          const countdown = formatShortCountdown(item.countdownIso, nowMs);
          const badgeClass = STATUS_BADGE[item.status] || 'bg-slate-500/15 text-slate-300 border-slate-500/30';
          return (
            <div key={item.id} className="cws-card rounded-xl p-3.5 space-y-2 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-num text-xs font-bold px-2 py-0.5 rounded-lg" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                      {item.symbol}
                    </span>
                    <span className="text-sm font-bold">{item.token}</span>
                  </div>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badgeClass}`}>
                    {item.status}
                  </span>
                </div>

                <div className="cws-elevated rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--warning)' }}>
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-num">{item.launchTimeUtc8}</span>
                  </span>
                  {countdown && (
                    <span className="font-num font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                      倒數 {countdown}
                    </span>
                  )}
                </div>

                <div className="text-xs space-y-1 pt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>積分門檻：</strong>
                    {item.pointsThreshold}
                  </div>
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>領取／規則：</strong>
                    {item.mechanism}
                  </div>
                </div>
              </div>

              <div className="text-[11px] pt-1.5 border-t flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <span>來源：{item.source}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
