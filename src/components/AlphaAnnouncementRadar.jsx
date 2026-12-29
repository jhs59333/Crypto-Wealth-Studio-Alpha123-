import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  Radio,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { extractAlphaTokenSymbol } from '../utils/alphaStore';
import { markAlphaAnnouncementsRead } from '../utils/alphaAnnouncementMonitor';

export default function AlphaAnnouncementRadar({
  alphaRadarOpen,
  setAlphaRadarOpen,
  alertConfig,
  freshUnreadIds,
  alphaScanning,
  handleManualAlphaScan,
  onOpenAlertSettings,
  todayAlphaForecast,
  openClaimModalForToday,
  alphaAnnState,
  showAlphaCompetitions,
  setShowAlphaCompetitions,
  competitionCount,
  alphaScanNote,
  visibleAlphaItems,
}) {
  return (
    <div className="cws-panel rounded-2xl p-4 space-y-3 border" style={{ borderColor: 'rgba(16, 185, 129, 0.35)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setAlphaRadarOpen((v) => !v)}
          className="flex flex-wrap items-center gap-2 text-left"
        >
          <Gift className="w-4 h-4" style={{ color: 'var(--positive)' }} />
          <span className="text-sm font-bold">
            幣安 Alpha 官方空投公告即時監控（Binance News 快訊 + 官方代幣清單 + CMS + RSS）
          </span>
          <span
            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
            style={
              alertConfig?.alphaAirdropEnabled !== false
                ? { backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'var(--positive)' }
                : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
            }
          >
            <Radio className="w-3 h-3" />
            {alertConfig?.alphaAirdropEnabled !== false
              ? `監控中 · 每 ${alertConfig?.alphaPollMinutes || 1} 分鐘掃描`
              : '提醒已暫停'}
          </span>
          {freshUnreadIds.length > 0 && (
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full cws-badge-warn">
              {freshUnreadIds.length} 則新空投動態
            </span>
          )}
          {alphaRadarOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={handleManualAlphaScan}
            disabled={alphaScanning}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-semibold hover:opacity-85 disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${alphaScanning ? 'animate-spin' : ''}`} />
            <span>{alphaScanning ? '掃描中...' : '立即掃描'}</span>
          </button>
          {onOpenAlertSettings && (
            <button
              type="button"
              onClick={onOpenAlertSettings}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl cws-elevated hover:opacity-85"
            >
              <Settings className="w-3.5 h-3.5" /> 推播設定
            </button>
          )}
        </div>
      </div>

      {alphaRadarOpen && (
        <div className="space-y-2.5">
          {/* 今日 Alpha 空投早報看板 */}
          <div
            className="cws-card rounded-xl p-3 space-y-2 border"
            style={{
              borderColor: todayAlphaForecast.hasAirdropTodayOrUpcoming
                ? 'rgba(16, 185, 129, 0.45)'
                : 'var(--border-subtle)',
              backgroundColor: todayAlphaForecast.hasAirdropTodayOrUpcoming
                ? 'rgba(16, 185, 129, 0.08)'
                : 'var(--bg-elevated)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="font-bold px-2 py-0.5 rounded-full"
                  style={
                    todayAlphaForecast.hasAirdropTodayOrUpcoming
                      ? { backgroundColor: 'rgba(16, 185, 129, 0.2)', color: 'var(--positive)' }
                      : { backgroundColor: 'var(--bg-panel)', color: 'var(--text-primary)' }
                  }
                >
                  {todayAlphaForecast.statusLabel}
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  日期：{todayAlphaForecast.todayDateCst} (UTC+8)
                </span>
              </div>
              <span
                className="text-[11px] font-num px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                TG 每日 09:30 / 15:00 預報 · 5 分鐘急推
              </span>
            </div>

            <div className="text-xs font-semibold leading-relaxed">
              {todayAlphaForecast.headline}
            </div>

            {todayAlphaForecast.hasAirdropTodayOrUpcoming ? (
              <div className="space-y-1.5">
                {[...todayAlphaForecast.upcomingItems, ...todayAlphaForecast.todayItems]
                  .slice(0, 4)
                  .map((ev) => (
                    <div
                      key={`fc-${ev.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                      style={{ backgroundColor: 'var(--bg-panel)' }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {ev.tokenHint && (
                          <span className="font-num font-bold px-1.5 py-0.5 rounded cws-badge-pos">
                            ${ev.tokenHint}
                          </span>
                        )}
                        {ev.pointsThreshold && (
                          <span className="font-num font-bold px-1.5 py-0.5 rounded cws-badge-warn">
                            門檻 ≥ {ev.pointsThreshold} 分
                          </span>
                        )}
                        <span className="truncate font-medium">{ev.title}</span>
                        <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          ({ev.scheduledAt ? `排程 ${ev.scheduledAt}` : ev.publishedAt} CST)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          markAlphaAnnouncementsRead([ev.id]);
                          openClaimModalForToday({
                            symbol: ev.tokenHint || extractAlphaTokenSymbol({ title: ev.title }),
                            title: ev.title,
                            claimDeductPts: 15,
                          });
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-bold shrink-0"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        登記 (-15分)
                      </button>
                    </div>
                  ))}
              </div>
            ) : (
              todayAlphaForecast.recentAirdrops.length > 0 && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  最近一期歷史空投：
                  {todayAlphaForecast.recentAirdrops[0].tokenHint
                    ? ` [$${todayAlphaForecast.recentAirdrops[0].tokenHint}] `
                    : ' '}
                  {todayAlphaForecast.recentAirdrops[0].title}（
                  {todayAlphaForecast.recentAirdrops[0].scheduledAt ||
                    todayAlphaForecast.recentAirdrops[0].publishedAt}{' '}
                  CST）
                </div>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>
              活躍來源：
              {alphaAnnState.sources?.length > 0
                ? alphaAnnState.sources.join(' / ')
                : '待首次掃描（自動抓 Binance News 快訊 + 官方代幣清單 + CMS + RSS）'}
            </span>
            <span className="font-num">
              {alphaAnnState.lastCheckedAt
                ? `最後檢查：${new Date(alphaAnnState.lastCheckedAt).toLocaleString('zh-TW', {
                    timeZone: 'Asia/Taipei',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  })} (UTC+8)`
                : '尚未掃描'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAlphaCompetitions(false)}
                className="px-2.5 py-1 rounded-full font-semibold transition"
                style={
                  !showAlphaCompetitions
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
                }
              >
                僅看空投／TGE／預告
              </button>
              <button
                type="button"
                onClick={() => setShowAlphaCompetitions(true)}
                className="px-2.5 py-1 rounded-full font-semibold transition"
                style={
                  showAlphaCompetitions
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
                }
              >
                含交易競賽 ({competitionCount})
              </button>
            </div>
            {freshUnreadIds.length > 0 && (
              <button
                type="button"
                onClick={() => markAlphaAnnouncementsRead(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full cws-elevated font-semibold hover:opacity-85"
              >
                <Check className="w-3 h-3" /> 全部標為已讀
              </button>
            )}
          </div>

          {alphaScanNote && (
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              {alphaScanNote}
            </div>
          )}

          {visibleAlphaItems.length === 0 ? (
            <div className="cws-card rounded-xl px-3 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {alphaAnnState.items?.length > 0
                ? '目前篩選下暫無近期空投／TGE／新上線預告（交易競賽已自動摺疊，可點上方「含交易競賽」查看）。'
                : '目前清單尚無追蹤中的 Alpha 空投公告；點擊「立即掃描」或等待系統自動輪詢，偵測到未讀新公告將立刻響鈴＋彈窗＋Webhook 通知。'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {visibleAlphaItems.slice(0, 8).map((item) => {
                const isUnread =
                  (alphaAnnState.unreadIds || []).includes(item.id) &&
                  item.category !== 'trading_competition';
                return (
                  <div
                    key={item.id}
                    className="cws-card rounded-xl px-3 py-2.5 flex items-start justify-between gap-2.5 text-xs"
                    style={
                      isUnread
                        ? { borderColor: 'var(--positive)', backgroundColor: 'rgba(16, 185, 129, 0.08)' }
                        : undefined
                    }
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                          style={{
                            backgroundColor: item.isAirdropConfirmed
                              ? 'rgba(16, 185, 129, 0.16)'
                              : 'var(--accent-soft)',
                            color: item.isAirdropConfirmed ? 'var(--positive)' : 'var(--accent)',
                          }}
                        >
                          {item.categoryLabel}
                        </span>
                        {item.timingStage === 'upcoming_early' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-pos">
                            🚨 搶先預告
                          </span>
                        )}
                        {item.timingStage === 'today_active' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-warn">
                            🔥 今日
                          </span>
                        )}
                        {item.tokenHint && (
                          <span className="font-num px-1.5 py-0.5 rounded text-[10px] font-bold cws-elevated">
                            ${item.tokenHint}
                          </span>
                        )}
                        {item.pointsThreshold && (
                          <span className="font-num px-1.5 py-0.5 rounded text-[10px] font-bold cws-badge-warn">
                            門檻 ≥ {item.pointsThreshold} 分
                          </span>
                        )}
                        {isUnread && (
                          <span className="px-1.5 py-0.5 rounded text-[11px] font-bold cws-badge-warn">
                            NEW
                          </span>
                        )}
                        <span className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {item.scheduledAt ? `排程 ${item.scheduledAt}` : item.publishedAt} · {item.source}
                        </span>
                      </div>
                      <div className="font-semibold leading-snug line-clamp-2">
                        {item.title}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          markAlphaAnnouncementsRead([item.id]);
                          openClaimModalForToday({
                            symbol: item.tokenHint || extractAlphaTokenSymbol({ title: item.title }),
                            title: item.title,
                            claimDeductPts: 15,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        <Gift className="w-3 h-3" />
                        <span>登記領獎 (-15分)</span>
                      </button>
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => markAlphaAnnouncementsRead([item.id])}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg cws-elevated hover:opacity-80 text-[11px]"
                          style={{ color: 'var(--accent)' }}
                        >
                          <span>詳情</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
