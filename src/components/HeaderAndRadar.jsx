import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Moon,
  Trees,
  X,
  Zap,
} from 'lucide-react';
import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS, SNAPSHOT_META } from '../data/marketSnapshot';
import { CLOUD_APPLIED_EVENT } from '../utils/gistSync';
import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from '../utils/portfolioStore';
import {
  requestBrowserNotificationPermission,
  sendAlertNotification,
} from '../utils/priceAlerts';

const THEME_OPTIONS = [
  { id: 'cyber', label: '賽博', icon: Zap },
  { id: 'forest', label: '森綠', icon: Trees },
  { id: 'dark', label: '暖夜', icon: Moon },
  { id: 'paper', label: '暖紙', icon: Sun },
];

function formatCountdown(targetIso, nowMs) {
  const diff = Math.max(0, new Date(targetIso).getTime() - nowMs);
  if (diff === 0) return '進行中 / 已到期';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function CorridorBar({ symbol, price, config }) {
  const { low, high, lowLabel, highLabel } = config;
  const span = high - low;
  const rawPct = span > 0 ? ((price - low) / span) * 100 : 50;
  const clampedPct = Math.max(0, Math.min(100, rawPct));
  const hitLow = price <= low;
  const hitHigh = price >= high;

  return (
    <div className="cws-card rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold tracking-wide text-sm">{symbol}</span>
          <span className="font-num font-semibold text-sm" style={{ color: 'var(--accent)' }}>
            ${price.toLocaleString('en-US', { minimumFractionDigits: symbol === 'BTC' ? 0 : 2, maximumFractionDigits: 2 })}
          </span>
        </div>
        {hitLow ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 animate-pulse">
            <AlertTriangle className="w-3 h-3" /> 觸及深水接針線
          </span>
        ) : hitHigh ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse">
            <AlertTriangle className="w-3 h-3" /> 觸及右側止踏空線
          </span>
        ) : (
          <span className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            走廊位置 {clampedPct.toFixed(1)}%
          </span>
        )}
      </div>

      <div className="relative h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
        <div
          className="absolute inset-y-0 left-0 rounded-full transition-all duration-300"
          style={{
            width: `${clampedPct}%`,
            background: hitLow
              ? 'var(--positive)'
              : hitHigh
              ? 'var(--warning)'
              : 'linear-gradient(90deg, var(--positive), var(--accent), var(--warning))',
          }}
        />
        <div
          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-white shadow transition-all duration-300"
          style={{
            left: `calc(${clampedPct}% - 6px)`,
            backgroundColor: 'var(--accent)',
          }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span>◀ {lowLabel}</span>
        <span>{highLabel} ▶</span>
      </div>
    </div>
  );
}

export default function HeaderAndRadar({
  theme,
  setTheme,
  privacyMode,
  setPrivacyMode,
  prices,
  priceFlashes,
  streamStatus,
  isPaused,
  onTogglePause,
  onReconnect,
  onResetCache,
  activeTab,
  setActiveTab,
  tabs,
  syncState,
  onOpenSyncModal,
  alertConfig,
  onUpdateAlertConfig,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [mobileRadarOpen, setMobileRadarOpen] = useState(false);
  const [isAlertModalOpen, setIsAlertModalOpen] = useState(false);
  const [alertDraft, setAlertDraft] = useState(alertConfig || {});
  const [notifyPerm, setNotifyPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [testAlertStatus, setTestAlertStatus] = useState('');
  const [dcaRates, setDcaRates] = useState(() => {
    const p = readPortfolioState();
    return { binance: p.binanceDailyDca, okx: p.okxDailyDca };
  });

  useEffect(() => {
    const syncRates = () => {
      const p = readPortfolioState();
      setDcaRates({ binance: p.binanceDailyDca, okx: p.okxDailyDca });
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncRates);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncRates);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncRates);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncRates);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const btcPrice = prices.BTC?.price ?? COINS_CONFIG[0].fallbackPrice;
  const ethPrice = prices.ETH?.price ?? COINS_CONFIG[1].fallbackPrice;
  const btcChg = prices.BTC?.change24h ?? COINS_CONFIG[0].fallbackChange24h;
  const ethChg = prices.ETH?.change24h ?? COINS_CONFIG[1].fallbackChange24h;

  return (
    <header
      className="lg:sticky lg:top-0 z-30 border-b"
      style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-3 pb-2 space-y-3">
        {/* Row 1: Brand + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center font-bold shadow-sm"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--border-strong)' }}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight">
                  Crypto Wealth Studio × Alpha123
                </h1>
                <span
                  className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {SNAPSHOT_META.version} 旗艦整合版
                </span>
                <span
                  className="hidden sm:inline-flex items-center gap-1 font-num text-[10px] font-bold tracking-wider px-2 py-0.5 rounded border"
                  style={{
                    borderColor: 'var(--border-strong)',
                    color: 'var(--positive)',
                    backgroundColor: 'rgba(0, 245, 160, 0.08)',
                  }}
                >
                  HUD // ONLINE
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                戰情基準 {SNAPSHOT_META.baselineDate} ｜ 數據同步 {SNAPSHOT_META.updatedAt} ｜ 熊市第 {SNAPSHOT_META.bearMarketDay} 天
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Stream Controls */}
            <div className="cws-card rounded-xl px-2.5 py-1.5 flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Radio
                  className={`w-3.5 h-3.5 ${streamStatus.mode === 'ws' && !isPaused ? 'animate-pulse text-emerald-400' : ''}`}
                  style={{ color: isPaused ? 'var(--text-muted)' : streamStatus.mode === 'ws' ? 'var(--positive)' : 'var(--warning)' }}
                />
                <span>{isPaused ? '已暫停' : streamStatus.label}</span>
              </span>
              <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
              <button
                type="button"
                onClick={onTogglePause}
                title={isPaused ? '恢復串流' : '暫停串流'}
                className="p-1 rounded hover:opacity-80 transition"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onReconnect}
                title="重連刷新"
                className="p-1 rounded hover:opacity-80 transition"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onResetCache}
                title="重設報價與本地快取"
                className="p-1 rounded hover:opacity-80 transition"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Theme Switcher */}
            <div className="cws-card rounded-xl p-1 flex items-center gap-1">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition"
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Cloud Gist Sync */}
            <button
              type="button"
              onClick={onOpenSyncModal}
              title="設定或執行 GitHub 私人 Gist 雲端同步"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={
                syncState?.status === 'error'
                  ? { backgroundColor: 'rgba(251, 113, 133, 0.14)', color: 'var(--negative)', borderColor: 'var(--negative)' }
                  : syncState?.status === 'synced'
                  ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                  : { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-strong)' }
              }
            >
              {syncState?.status === 'syncing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : syncState?.status === 'error' ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              <span>{syncState?.label || '雲端同步'}</span>
            </button>

            {/* Price & Corridor Alerts */}
            <button
              type="button"
              onClick={() => {
                setAlertDraft(alertConfig || {});
                setTestAlertStatus('');
                setIsAlertModalOpen(true);
              }}
              title="設定觸價與深水掛單警報（桌面通知 / 音效 / Webhook）"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={
                alertConfig?.enabled
                  ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                  : { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-strong)' }
              }
            >
              {alertConfig?.enabled ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
              <span>{alertConfig?.enabled ? '警報啟用中' : '價格警報'}</span>
            </button>

            {/* Privacy Mask */}
            <button
              type="button"
              onClick={() => setPrivacyMode((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={
                privacyMode
                  ? { backgroundColor: 'var(--warning)', color: '#1f1600', borderColor: 'var(--warning)' }
                  : { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-strong)' }
              }
            >
              {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{privacyMode ? '隱私遮罩中' : '外出隱私'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Compact Ticker & Radar Toggle (prevents header from filling phone screen) */}
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setMobileRadarOpen((v) => !v)}
            className="w-full cws-card rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap font-num">
              <span>
                <strong>BTC</strong> ${btcPrice.toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                <span style={{ color: btcChg >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  {btcChg >= 0 ? '+' : ''}{Number(btcChg).toFixed(2)}%
                </span>
              </span>
              <span style={{ color: 'var(--border-strong)' }}>|</span>
              <span>
                <strong>ETH</strong> ${ethPrice.toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                <span style={{ color: ethChg >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  {ethChg >= 0 ? '+' : ''}{Number(ethChg).toFixed(2)}%
                </span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1 shrink-0 font-semibold" style={{ color: 'var(--accent)' }}>
              <span>{mobileRadarOpen ? '收合報價雷達' : '6幣・雷達'}</span>
              {mobileRadarOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>
        </div>

        {/* Row 2 & 3: 6-Coin Live Ticker + Tactical Radar (always visible on lg+, toggleable on mobile) */}
        <div className={`${mobileRadarOpen ? 'block' : 'hidden'} lg:block space-y-3`}>
        {/* Row 2: 6-Coin 1s Live Ticker */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {COINS_CONFIG.map((coin) => {
            const live = prices[coin.symbol] || {
              price: coin.fallbackPrice,
              change24h: coin.fallbackChange24h,
              source: 'baseline',
            };
            const flash = priceFlashes[coin.symbol];
            const isUp = live.change24h >= 0;

            return (
              <div
                key={coin.symbol}
                className="cws-card rounded-xl px-3 py-2 flex items-center justify-between transition-colors duration-300"
                style={
                  flash === 'up'
                    ? { borderColor: 'var(--positive)', backgroundColor: 'rgba(52, 211, 153, 0.08)' }
                    : flash === 'down'
                    ? { borderColor: 'var(--negative)', backgroundColor: 'rgba(251, 113, 133, 0.08)' }
                    : undefined
                }
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-xs">{coin.symbol}</span>
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded font-medium"
                      style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                    >
                      {coin.exchange}
                    </span>
                  </div>
                  <div className="font-num font-bold text-sm mt-0.5">
                    ${live.price.toLocaleString('en-US', {
                      minimumFractionDigits: coin.decimals,
                      maximumFractionDigits: coin.decimals,
                    })}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className="font-num text-xs font-semibold"
                    style={{ color: isUp ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {isUp ? '+' : ''}
                    {Number(live.change24h).toFixed(2)}%
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {coin.group}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Row 3: Tactical Radar Band */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          {/* Left: Countdown to Macro Catalysts */}
          <div className="lg:col-span-5 cws-panel rounded-xl p-2.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
                <Clock className="w-3.5 h-3.5" /> 戰術雷達 · 關鍵總經讀秒倒數
              </span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                即時 UTC+8
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {RADAR_EVENTS.map((ev) => (
                <div
                  key={ev.id}
                  title={ev.note}
                  className="cws-elevated rounded-lg px-2.5 py-1.5 flex flex-col justify-between"
                >
                  <div className="text-[10px] font-semibold truncate" style={{ color: 'var(--warning)' }}>
                    {ev.level}
                  </div>
                  <div className="text-xs font-medium truncate mt-0.5">{ev.title}</div>
                  <div className="font-num text-xs font-bold mt-1" style={{ color: 'var(--text-primary)' }}>
                    {formatCountdown(ev.targetIso, nowMs)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Bidirectional Alert Corridors */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <CorridorBar symbol="BTC" price={btcPrice} config={CORRIDOR_THRESHOLDS.BTC} />
            <CorridorBar symbol="ETH" price={ethPrice} config={CORRIDOR_THRESHOLDS.ETH} />
          </div>
        </div>
        </div>

        {/* Row 4: Main Tabs */}
        <nav className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition"
                style={
                  active
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }
                }
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <div className="ml-auto hidden xl:flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Activity className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span>雙線防禦：幣安主流組 ${dcaRates.binance}/天 + OKX RWA 鐵三角 ${dcaRates.okx}/天</span>
          </div>
        </nav>
      </div>

      {/* Price & Corridor Alert Settings Modal */}
      {isAlertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="cws-panel rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold flex items-center gap-2">
                <BellRing className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                觸價與深水掛單警報設定
              </h3>
              <button type="button" onClick={() => setIsAlertModalOpen(false)} className="p-1 rounded hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="cws-card rounded-xl p-3 flex items-center justify-between cursor-pointer">
                <div>
                  <div className="font-bold text-sm">啟用即時觸價警報</div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    監控 BTC/ETH 戰術走廊高低線與 4 筆深水限價單到價
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(alertDraft.enabled)}
                  onChange={(e) => setAlertDraft((d) => ({ ...d, enabled: e.target.checked }))}
                />
              </label>

              <div className="cws-card rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alertDraft.browserNotify !== false}
                      onChange={(e) => setAlertDraft((d) => ({ ...d, browserNotify: e.target.checked }))}
                    />
                    瀏覽器桌面通知 ({notifyPerm === 'granted' ? '已授權' : notifyPerm === 'denied' ? '已封鎖' : '未授權'})
                  </label>
                  {notifyPerm !== 'granted' && notifyPerm !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await requestBrowserNotificationPermission();
                        setNotifyPerm(res);
                      }}
                      className="px-2 py-1 rounded-lg font-semibold"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      授權通知
                    </button>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alertDraft.soundEnabled !== false}
                    onChange={(e) => setAlertDraft((d) => ({ ...d, soundEnabled: e.target.checked }))}
                  />
                  觸發時播放提示音效（Web Audio）
                </label>
              </div>

              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Discord / Slack / Webhook URL（選填，同步推播）
                </label>
                <input
                  type="url"
                  value={alertDraft.webhookUrl || ''}
                  placeholder="https://discord.com/api/webhooks/..."
                  onChange={(e) => setAlertDraft((d) => ({ ...d, webhookUrl: e.target.value }))}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num"
                />
              </div>

              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  同一價格事件冷卻時間（避免重複洗版）
                </label>
                <select
                  value={alertDraft.cooldownMinutes || 15}
                  onChange={(e) => setAlertDraft((d) => ({ ...d, cooldownMinutes: Number(e.target.value) || 15 }))}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num"
                >
                  <option value={5}>5 分鐘</option>
                  <option value={15}>15 分鐘（建議）</option>
                  <option value={30}>30 分鐘</option>
                  <option value={60}>60 分鐘</option>
                </select>
              </div>

              {testAlertStatus && (
                <div
                  className="text-xs font-semibold"
                  style={{
                    color: testAlertStatus.includes('失敗') ? 'var(--warning)' : 'var(--positive)',
                  }}
                >
                  {testAlertStatus}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={async () => {
                  const result = await sendAlertNotification({
                    title: '🔔 Crypto Wealth Studio 測試警報',
                    body: `BTC $${btcPrice.toLocaleString('en-US')} / ETH $${ethPrice.toLocaleString('en-US')} 推播通道測試完成`,
                    config: { ...alertDraft, enabled: true },
                  });
                  if (result?.webhookAttempted && !result.webhookOk) {
                    setTestAlertStatus(
                      `本地測試已觸發，但 Webhook 推播失敗（${result.webhookError || '請檢查 URL / CORS'}）`
                    );
                  } else {
                    setTestAlertStatus('已發送測試警報（音效 / 通知 / Webhook）');
                  }
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold cws-elevated"
              >
                發送測試警報
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsAlertModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cws-elevated"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAlertConfig?.(alertDraft);
                    setIsAlertModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  儲存設定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
