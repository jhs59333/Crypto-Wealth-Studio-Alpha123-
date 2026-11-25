import React from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  CalendarClock,
  Flame,
  Globe,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  ETF_AND_ONCHAIN,
  MACRO_ANCHORS,
  TIMELINE_CATALYSTS,
  US_STOCK_HEADLINES,
} from '../data/marketSnapshot';

export default function MacroEtfTab() {
  const bearProgressPct = Math.min(
    100,
    Math.round((ETF_AND_ONCHAIN.bearMarketDay / ETF_AND_ONCHAIN.bearCycleTotalAvgDays) * 100)
  );

  return (
    <div className="space-y-5">
      {/* Section 1: 6 Major US Stock x Macro Pricing Anchors */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            美股 × 總經 6 大定價錨（Cross-Asset Pricing Anchors）
          </h2>
          <span className="text-xs px-2.5 py-1 rounded-full cws-elevated" style={{ color: 'var(--text-secondary)' }}>
            公開市場基準 · 每日 09:00 同步
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {MACRO_ANCHORS.map((anchor) => (
            <div key={anchor.id} className="cws-card rounded-xl p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {anchor.name}
                </span>
                <span className="font-num text-[11px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                  {anchor.symbol}
                </span>
              </div>
              <div>
                <div className="font-num text-lg font-bold">{anchor.value}</div>
                <div
                  className="font-num text-xs font-semibold mt-0.5 inline-flex items-center gap-1"
                  style={{ color: anchor.positive ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {anchor.positive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {anchor.change}
                </div>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {anchor.note}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Section 2: US Equity Headlines + 72H / Weekly Catalyst Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* US Equity News */}
        <div className="lg:col-span-6 cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            美股焦點新聞快覽
          </h2>
          <div className="space-y-3">
            {US_STOCK_HEADLINES.map((item, idx) => (
              <div key={idx} className="cws-card rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-num font-bold px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    {item.ticker}
                  </span>
                  <span className="font-num" style={{ color: 'var(--text-muted)' }}>
                    {item.time} UTC+8
                  </span>
                </div>
                <p className="text-sm font-medium leading-snug">{item.headline}</p>
                <p className="text-xs leading-relaxed cws-elevated rounded-lg px-2.5 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                  傳導判讀：{item.impact}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 72H / Weekly Catalyst Timeline */}
        <div className="lg:col-span-6 cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
          <h2 className="text-base font-bold flex items-center gap-2">
            <CalendarClock className="w-4 h-4" style={{ color: 'var(--warning)' }} />
            未來 72H / 本週催化劑時間軸
          </h2>
          <div className="space-y-3">
            {TIMELINE_CATALYSTS.map((ev, idx) => (
              <div
                key={idx}
                className="cws-card rounded-xl p-3.5 flex gap-3 items-start"
                style={ev.isHighAlert ? { borderColor: 'var(--warning)' } : undefined}
              >
                <div className="text-center min-w-[76px] cws-elevated rounded-lg px-2 py-1.5">
                  <div className="font-num text-xs font-bold">{ev.date}</div>
                  <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {ev.window}
                  </div>
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">{ev.title}</h3>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                        ev.isHighAlert
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                          : 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                      }`}
                    >
                      {ev.isHighAlert && <AlertOctagon className="w-3 h-3" />}
                      {ev.alertLevel}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {ev.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 3: US Spot ETF Flows + On-Chain & Bear Drawdown Progress */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2">
            <BarChart3 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            美國現貨 BTC / ETH ETF 流向、鏈上流動性與熊市進度
          </h2>
          <span className="text-xs font-num" style={{ color: 'var(--text-muted)' }}>
            本輪熊市第 {ETF_AND_ONCHAIN.bearMarketDay} 天
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* BTC ETF */}
          <div className="cws-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              美國現貨 BTC ETF（11 月累計）
            </div>
            <div className="font-num text-2xl font-bold" style={{ color: 'var(--negative)' }}>
              {ETF_AND_ONCHAIN.btcEtfNovFlow}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              最近單日淨流向：<span className="font-num font-semibold">{ETF_AND_ONCHAIN.btcEtfLatestDay}</span>
            </div>
          </div>

          {/* ETH ETF */}
          <div className="cws-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              美國現貨 ETH ETF（11 月累計）
            </div>
            <div className="font-num text-2xl font-bold" style={{ color: 'var(--negative)' }}>
              {ETF_AND_ONCHAIN.ethEtfNovFlow}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              最近單日淨流向：<span className="font-num font-semibold">{ETF_AND_ONCHAIN.ethEtfLatestDay}</span>
            </div>
          </div>

          {/* Fear & Greed */}
          <div className="cws-card rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                恐懼與貪婪指數
              </span>
              <Flame className="w-4 h-4" style={{ color: 'var(--negative)' }} />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-num text-2xl font-bold" style={{ color: 'var(--negative)' }}>
                {ETF_AND_ONCHAIN.fearGreedIndex}
              </span>
              <span className="text-xs font-semibold" style={{ color: 'var(--warning)' }}>
                {ETF_AND_ONCHAIN.fearGreedLabel}
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
              <div
                className="h-full rounded-full"
                style={{ width: `${ETF_AND_ONCHAIN.fearGreedIndex}%`, backgroundColor: 'var(--negative)' }}
              />
            </div>
          </div>

          {/* USDT & CEX Net Flow */}
          <div className="cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              穩定幣供給 & CEX 7 日淨流向
            </div>
            <div className="text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>USDT 總發行量</span>
                <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                  {ETF_AND_ONCHAIN.usdtSupply}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>CEX 7D BTC 淨流</span>
                <span className="font-num font-bold" style={{ color: 'var(--warning)' }}>
                  {ETF_AND_ONCHAIN.cexNetFlow7d}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bear Cycle Progress Bar */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-sm">
              本輪熊市回撤進度：第 {ETF_AND_ONCHAIN.bearMarketDay} 天 / 歷史均值 ~{ETF_AND_ONCHAIN.bearCycleTotalAvgDays} 天 ({bearProgressPct}%)
            </span>
            <div className="flex items-center gap-4 font-num">
              <span>
                BTC 距 ATH 回撤：<strong style={{ color: 'var(--negative)' }}>{ETF_AND_ONCHAIN.btcDrawdownFromAth}</strong>
              </span>
              <span>
                ETH 距 ATH 回撤：<strong style={{ color: 'var(--negative)' }}>{ETF_AND_ONCHAIN.ethDrawdownFromAth}</strong>
              </span>
            </div>
          </div>
          <div className="h-3 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${bearProgressPct}%`,
                background: 'linear-gradient(90deg, var(--warning), var(--accent))',
              }}
            />
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            熊市進入後段（第 400+ 天）且情緒落至極度恐慌（11）時，歷史上為分批吸籌高勝率區，但仍須防範 ETF 贖回潮引發的最後一跌。
          </p>
        </div>
      </div>
    </div>
  );
}
