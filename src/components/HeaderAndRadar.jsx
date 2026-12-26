import React, { useEffect, useMemo, useState } from 'react';
import {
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
  Gift,
  Loader2,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { COINS_CONFIG, RADAR_EVENTS, SNAPSHOT_META } from '../data/marketSnapshot';
import { fetchLiveUsdTwdRate } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT, notifyLocalDataChanged } from '../utils/gistSync';
import {
  PORTFOLIO_UPDATED_EVENT,
  createDefaultCorridorThresholds,
  readPortfolioState,
  savePortfolioState,
} from '../utils/portfolioStore';
import {
  ALERT_HISTORY_UPDATED_EVENT,
  clearAlertHistory,
  readAlertHistory,
  requestBrowserNotificationPermission,
  sendAlertNotification,
} from '../utils/priceAlerts';
import { triggerTestAlphaAnnouncementAlert } from '../utils/alphaAnnouncementMonitor';
import { ModalShell } from './ui/Primitives';

const THEME_OPTIONS = [
  { id: 'cyber', label: '純黑微光', icon: Moon },
  { id: 'paper', label: '極簡霧白', icon: Sun },
];

const CONDITION_LABELS = {
  below: '<= 目標價',
  above: '>= 目標價',
  pctUp: '24h 漲 >= %',
  pctDown: '24h 跌 <= -%',
};

function formatCountdown(targetIso, nowMs) {
  const targetMs = new Date(targetIso).getTime();
  const diff = targetMs - nowMs;
  if (diff <= 0) return diff > -2 * 3600 * 1000 ? '進行中' : '已結束';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function CorridorBar({ symbol, price, config }) {
  const safeConfig = config && typeof config === 'object' ? config : {};
  const low = Number.isFinite(Number(safeConfig.low)) ? Number(safeConfig.low) : 0;
  const high = Number.isFinite(Number(safeConfig.high)) ? Number(safeConfig.high) : Math.max(low + 1, 1);
  const lowLabel = safeConfig.lowLabel || `$${low.toLocaleString('en-US')}`;
  const highLabel = safeConfig.highLabel || `$${high.toLocaleString('en-US')}`;
  const safePrice = Number.isFinite(Number(price)) ? Number(price) : 0;
  const span = high - low;
  const rawPct = span > 0 ? ((safePrice - low) / span) * 100 : 50;
  const clampedPct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 50;
  const hitLow = safePrice > 0 && safePrice <= low;
  const hitHigh = safePrice >= high;

  return (
    <div className="cws-card rounded-xl px-3.5 py-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold tracking-wide text-xs">{symbol}</span>
          <span className="font-num font-bold text-xs sm:text-sm" style={{ color: 'var(--accent)' }}>
            ${safePrice.toLocaleString('en-US', { minimumFractionDigits: symbol === 'BTC' ? 0 : 2, maximumFractionDigits: 2 })}
          </span>
        </div>
        {hitLow ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold cws-badge-pos">
            <AlertTriangle className="w-3 h-3" /> 觸及深水接針線
          </span>
        ) : hitHigh ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold cws-badge-warn">
            <AlertTriangle className="w-3 h-3" /> 觸及右側止踏空線
          </span>
        ) : (
          <span className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            走廊位置 {clampedPct.toFixed(1)}%
          </span>
        )}
      </div>

      <div className="relative h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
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
          className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-white shadow transition-all duration-300"
          style={{
            left: `calc(${clampedPct}% - 5px)`,
            backgroundColor: 'var(--accent)',
          }}
        />
      </div>

      <div className="flex items-center justify-between text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
        <span>◀ {lowLabel}</span>
        <span>{highLabel} ▶</span>
      </div>
    </div>
  );
}

const MacroCountdownChip = React.memo(function MacroCountdownChip({ events }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }, 1000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);
  const sorted = useMemo(
    () =>
      [...(Array.isArray(events) ? events : [])].sort(
        (a, b) => new Date(a.targetIso).getTime() - new Date(b.targetIso).getTime()
      ),
    [events]
  );
  const nextRadarEvent =
    sorted.find((ev) => new Date(ev.targetIso).getTime() > nowMs - 2 * 3600 * 1000) ||
    sorted[sorted.length - 1] ||
    null;
  if (!nextRadarEvent) return null;
  return (
    <>
      <span className="hidden xl:inline opacity-40">·</span>
      <span className="hidden xl:inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        <Clock className="w-3 h-3" style={{ color: 'var(--warning)' }} />
        <span className="truncate max-w-[155px]">{nextRadarEvent.title}</span>
        <strong className="font-num" style={{ color: 'var(--accent)' }}>{formatCountdown(nextRadarEvent.targetIso, nowMs)}</strong>
      </span>
    </>
  );
});

export default function HeaderAndRadar({
  theme,
  setTheme,
  fontScale = 'normal',
  setFontScale,
  privacyMode,
  setPrivacyMode,
  prices,
  streamStatus = { mode: 'ws', label: '即時串流' },
  isPaused,
  onTogglePause,
  onReconnect,
  onResetCache,
  activeTab,
  tabs = [],
  syncState,
  onOpenSyncModal,
  alertConfig,
  onUpdateAlertConfig,
  openAlertModalTick = 0,
  currencyPrefs,
  onUpdateCurrencyPrefs,
  onOpenCommandPalette,
}) {
  const [radarExpanded, setRadarExpanded] = useState(() => {
    try {
      const saved = localStorage.getItem('cws_v17_header_radar_open');
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAlertModalOpen, setIsAlertModalOpen] = useState(false);
  const [corridorError, setCorridorError] = useState('');
  const [manualRateDraft, setManualRateDraft] = useState('');
  const [fxBusy, setFxBusy] = useState(false);
  const [alertDraft, setAlertDraft] = useState(alertConfig || {});
  const [corridorDraft, setCorridorDraft] = useState(createDefaultCorridorThresholds);
  const [newRuleDraft, setNewRuleDraft] = useState({
    symbol: 'BTC',
    condition: 'below',
    target: '',
    note: '',
  });
  const [alertHistory, setAlertHistory] = useState(readAlertHistory);
  const [notifyPerm, setNotifyPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [testAlertStatus, setTestAlertStatus] = useState('');
  const [portfolioMeta, setPortfolioMeta] = useState(() => {
    const p = readPortfolioState();
    return {
      corridorThresholds: p.corridorThresholds || createDefaultCorridorThresholds(),
    };
  });

  useEffect(() => {
    const syncMeta = () => {
      const p = readPortfolioState();
      setPortfolioMeta({
        corridorThresholds: p.corridorThresholds || createDefaultCorridorThresholds(),
      });
    };
    const syncHistory = (evt) => {
      setAlertHistory(Array.isArray(evt?.detail) ? evt.detail : readAlertHistory());
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncMeta);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncMeta);
    window.addEventListener(ALERT_HISTORY_UPDATED_EVENT, syncHistory);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncMeta);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncMeta);
      window.removeEventListener(ALERT_HISTORY_UPDATED_EVENT, syncHistory);
    };
  }, []);

  useEffect(() => {
    if (!isSettingsOpen && !isAlertModalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsSettingsOpen(false);
        setIsAlertModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, isAlertModalOpen]);

  useEffect(() => {
    if (openAlertModalTick > 0) {
      setAlertDraft(alertConfig || {});
      setCorridorDraft(readPortfolioState().corridorThresholds || createDefaultCorridorThresholds());
      setCorridorError('');
      setAlertHistory(readAlertHistory());
      setTestAlertStatus('');
      setIsAlertModalOpen(true);
    }
  }, [openAlertModalTick]);

  const rawBtcPrice = Number(prices?.BTC?.price);
  const rawEthPrice = Number(prices?.ETH?.price);
  const rawBtcChg = Number(prices?.BTC?.change24h);
  const rawEthChg = Number(prices?.ETH?.change24h);
  const btcPrice = Number.isFinite(rawBtcPrice) && rawBtcPrice > 0 ? rawBtcPrice : COINS_CONFIG[0].fallbackPrice;
  const ethPrice = Number.isFinite(rawEthPrice) && rawEthPrice > 0 ? rawEthPrice : COINS_CONFIG[1].fallbackPrice;
  const btcChg = Number.isFinite(rawBtcChg) ? rawBtcChg : COINS_CONFIG[0].fallbackChange24h;
  const ethChg = Number.isFinite(rawEthChg) ? rawEthChg : COINS_CONFIG[1].fallbackChange24h;
  const ethBtcRatio = btcPrice > 0 ? ethPrice / btcPrice : 0;

  const isTwd = currencyPrefs?.currency === 'TWD';
  const fxRate = Number(currencyPrefs?.usdTwdRate || 32.5);
  const activeTabObj = (Array.isArray(tabs) ? tabs : []).find((t) => t.id === activeTab);
  const activeTabLabel = activeTabObj?.label || 'Crypto Wealth';

  const handleToggleCurrency = () => {
    onUpdateCurrencyPrefs?.({ currency: isTwd ? 'USD' : 'TWD' });
  };

  const handleRefreshFx = async () => {
    setFxBusy(true);
    try {
      const updated = await fetchLiveUsdTwdRate(true);
      if (updated) {
        setManualRateDraft(String(updated.usdTwdRate));
      }
    } finally {
      setFxBusy(false);
    }
  };

  const toggleRadarExpanded = () => {
    setRadarExpanded((v) => {
      const next = !v;
      try {
        localStorage.setItem('cws_v17_header_radar_open', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openAlertModal = () => {
    setAlertDraft(alertConfig || {});
    setCorridorDraft(readPortfolioState().corridorThresholds || createDefaultCorridorThresholds());
    setCorridorError('');
    setAlertHistory(readAlertHistory());
    setTestAlertStatus('');
    setIsSettingsOpen(false);
    setIsAlertModalOpen(true);
  };

  const handleAddCustomRule = () => {
    const targetVal = Number(newRuleDraft.target);
    if (!Number.isFinite(targetVal) || targetVal <= 0) return;
    const rule = {
      id: `rule-${Date.now()}`,
      symbol: newRuleDraft.symbol,
      condition: newRuleDraft.condition,
      target: targetVal,
      enabled: true,
      note: newRuleDraft.note.trim(),
    };
    setAlertDraft((d) => ({
      ...d,
      customRules: [...(Array.isArray(d.customRules) ? d.customRules : []), rule],
    }));
    setNewRuleDraft((r) => ({ ...r, target: '', note: '' }));
  };

  const handleRemoveCustomRule = (id) => {
    setAlertDraft((d) => ({
      ...d,
      customRules: (Array.isArray(d.customRules) ? d.customRules : []).filter((r) => r.id !== id),
    }));
  };

  const handleSaveAlertSettings = () => {
    const currPortfolio = readPortfolioState();
    const nextCorridors = {};
    for (const sym of ['BTC', 'ETH']) {
      const def = currPortfolio.corridorThresholds?.[sym] || createDefaultCorridorThresholds()[sym];
      const draft = corridorDraft?.[sym] || {};
      const low = Number(draft.low);
      const high = Number(draft.high);
      if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || low >= high) {
        setCorridorError(`${sym} 走廊低位線必須大於 0 且小於高位線。`);
        return;
      }
      nextCorridors[sym] = {
        ...def,
        low,
        high,
        lowLabel: `$${low.toLocaleString('en-US')} 接針線`,
        highLabel: `$${high.toLocaleString('en-US')} 止踏空線`,
      };
    }
    setCorridorError('');
    onUpdateAlertConfig?.(alertDraft);
    savePortfolioState({
      ...currPortfolio,
      corridorThresholds: nextCorridors,
    });
    notifyLocalDataChanged();
    setIsAlertModalOpen(false);
  };

  const streamDotColor = isPaused
    ? 'var(--text-muted)'
    : streamStatus?.mode === 'ws'
    ? 'var(--positive)'
    : 'var(--warning)';

  return (
    <header className="relative z-30">
      {/* Clean Translucent Top Bar */}
      <div className="border-b backdrop-blur-md" style={{ backgroundColor: 'var(--bg-glass)', borderColor: 'var(--border-subtle)' }}>
        <div className="max-w-[1520px] mx-auto px-3 sm:px-6 lg:px-8">
          <div className="h-14 flex items-center justify-between gap-2 sm:gap-3">
            {/* Left: Page Context + Live BTC/ETH Tape + Macro Countdown */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div
                className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2 shrink-0 min-w-0">
                <h1 className="text-xs sm:text-sm font-bold tracking-tight truncate max-w-[96px] sm:max-w-[160px] lg:max-w-none" style={{ color: 'var(--text-primary)' }}>
                  {activeTabLabel}
                </h1>
                <span
                  className="hidden lg:inline text-[11px] font-num px-2 py-0.5 rounded-full font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  熊市 D{SNAPSHOT_META.bearMarketDay}
                </span>
              </div>

              <div className="hidden lg:block h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border-strong)' }} />

              {/* Compact Live Market Ticker + Expand Toggle */}
              <button
                type="button"
                onClick={toggleRadarExpanded}
                aria-expanded={radarExpanded}
                title={radarExpanded ? '收合 6 幣報價與走廊' : '展開 6 幣報價與戰術走廊'}
                className="cws-ctrl inline-flex items-center gap-1.5 sm:gap-2.5 px-2 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-num min-w-0 overflow-hidden"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: isPaused ? 'var(--text-muted)' : streamStatus?.mode === 'ws' ? 'var(--positive)' : 'var(--warning)' }}
                  title={isPaused ? '串流已暫停' : streamStatus?.label}
                />
                <span className="whitespace-nowrap">
                  <strong style={{ color: 'var(--text-primary)' }}>BTC</strong>{' '}
                  <span style={{ color: 'var(--text-primary)' }}>${btcPrice.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>{' '}
                  <span style={{ color: btcChg >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                    {btcChg >= 0 ? '+' : ''}{Number(btcChg).toFixed(1)}%
                  </span>
                </span>
                <span className="hidden sm:inline opacity-40">/</span>
                <span className="hidden sm:inline truncate">
                  <strong style={{ color: 'var(--text-primary)' }}>ETH</strong>{' '}
                  <span style={{ color: 'var(--text-primary)' }}>${ethPrice.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>{' '}
                  <span style={{ color: ethChg >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                    {ethChg >= 0 ? '+' : ''}{Number(ethChg).toFixed(1)}%
                  </span>
                </span>
                <MacroCountdownChip events={RADAR_EVENTS} />
                {radarExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                )}
              </button>
            </div>

            {/* Right: Theme-aware Action Controls */}
            <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
              {onOpenCommandPalette && (
                <>
                  <button
                    type="button"
                    onClick={onOpenCommandPalette}
                    title="開啟快速跳轉與指令面板"
                    aria-label="開啟快速指令面板"
                    className="sm:hidden cws-ctrl inline-flex items-center justify-center min-h-[34px] min-w-[34px] rounded-lg"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCommandPalette}
                    title="開啟快速跳轉與指令面板 (Ctrl/Cmd + K)"
                    aria-label="開啟快速跳轉指令面板"
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cws-ctrl"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">快速跳轉</span>
                    <kbd
                      className="font-num text-[10px] px-1 py-0.5 rounded"
                      style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                    >
                      ⌘K
                    </kbd>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onOpenSyncModal}
                title="GitHub Gist 雲端同步與備份"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition"
                style={
                  syncState?.status === 'error'
                    ? { backgroundColor: 'var(--neg-soft)', color: 'var(--neg-ink)', borderColor: 'var(--neg-border)' }
                    : syncState?.status === 'synced'
                    ? { backgroundColor: 'var(--pos-soft)', color: 'var(--pos-ink)', borderColor: 'var(--pos-border)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                }
              >
                {syncState?.status === 'syncing' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : syncState?.status === 'error' ? (
                  <CloudOff className="w-3.5 h-3.5" />
                ) : (
                  <Cloud className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline font-num">{syncState?.label || '同步'}</span>
              </button>

              {setTheme && (
                <button
                  type="button"
                  onClick={() => setTheme((t) => (t === 'paper' ? 'cyber' : 'paper'))}
                  title={theme === 'paper' ? '切換為深色模式' : '切換為淺色極簡模式'}
                  aria-label="切換深色或淺色模式"
                  className="cws-ctrl inline-flex items-center justify-center min-h-[34px] min-w-[34px] rounded-lg"
                >
                  {theme === 'paper' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                </button>
              )}

              <button
                type="button"
                aria-pressed={privacyMode}
                onClick={() => setPrivacyMode?.((p) => !p)}
                title={privacyMode ? '關閉外出隱私遮罩' : '開啟外出隱私遮罩'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition"
                style={
                  privacyMode
                    ? { backgroundColor: 'var(--accent-alt)', color: '#1f1600', borderColor: 'var(--accent-alt)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                }
              >
                {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{privacyMode ? '隱私中' : '隱私'}</span>
              </button>

              <button
                type="button"
                aria-expanded={isSettingsOpen}
                aria-haspopup="dialog"
                onClick={() => {
                  setManualRateDraft(String(fxRate));
                  setIsSettingsOpen((v) => !v);
                }}
                title="外觀主題、幣別匯率、串流與警報設定"
                aria-label="開啟設定與警報選單"
                className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition"
                style={
                  isSettingsOpen
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'var(--accent)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                }
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">設定</span>
                {alertConfig?.enabled && (
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--positive)' }}
                    title="警報啟用中"
                  />
                )}
              </button>

            {/* Unified Settings & Quick Controls Popover */}
            {isSettingsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  aria-hidden="true"
                  onClick={() => setIsSettingsOpen(false)}
                />
              <div
                role="dialog"
                aria-label="系統與顯示設定"
                className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-16 sm:top-full sm:mt-2 sm:w-80 max-h-[calc(100vh-5rem)] overflow-y-auto cws-bento p-4 space-y-3.5 shadow-2xl z-50 border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
              >
                <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span className="text-xs font-bold tracking-wide">系統與顯示設定</span>
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    aria-label="關閉設定選單"
                    className="p-1 rounded-lg hover:opacity-75"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Theme & Font Scale */}
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>介面外觀</span>
                    <div className="cws-elevated rounded-xl p-0.5 flex items-center gap-0.5">
                      {THEME_OPTIONS.map((opt) => {
                        const Icon = opt.icon;
                        const active = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTheme?.(opt.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition"
                            style={
                              active
                                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                                : { color: 'var(--text-secondary)' }
                            }
                          >
                            <Icon className="w-3 h-3" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>字級縮放</span>
                    <button
                      type="button"
                      onClick={() => setFontScale?.((s) => (s === 'large' ? 'normal' : 'large'))}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition"
                      style={
                        fontScale === 'large'
                          ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                          : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                      }
                    >
                      {fontScale === 'large' ? 'A+ 護眼大字 (開啟)' : '標準字級 (切換大字)'}
                    </button>
                  </div>
                </div>

                {/* Currency & FX Rate */}
                <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>顯示幣別</span>
                    <button
                      type="button"
                      onClick={handleToggleCurrency}
                      className="px-2.5 py-1 rounded-lg font-num font-bold"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {isTwd ? 'NT$ TWD' : '$ USD'} · 1U≈{fxRate.toFixed(2)}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      value={manualRateDraft}
                      onChange={(e) => setManualRateDraft(e.target.value)}
                      className="cws-input rounded-lg px-2 py-1 text-xs font-num w-full"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = Number(manualRateDraft);
                        if (Number.isFinite(val) && val > 10 && val < 100) {
                          onUpdateCurrencyPrefs?.({ usdTwdRate: Number(val.toFixed(2)), autoRate: false });
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      套用
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshFx}
                      disabled={fxBusy}
                      aria-label="自動抓最新匯率"
                      title="自動抓最新匯率 (open.er-api)"
                      className="p-1.5 rounded-lg cws-elevated hover:opacity-85 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${fxBusy ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Live WS Stream Controls */}
                <div className="cws-card rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Radio className="w-3.5 h-3.5 shrink-0" style={{ color: streamDotColor }} />
                    <span className="truncate font-medium">
                      {isPaused ? '已暫停串流' : streamStatus?.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={onTogglePause}
                      aria-label={isPaused ? '恢復串流' : '暫停串流'}
                      title={isPaused ? '恢復串流' : '暫停串流'}
                      className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={onReconnect}
                      aria-label="重連刷新"
                      title="重連刷新"
                      className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onResetCache}
                      aria-label="重設報價與本地快取"
                      title="重設報價與本地快取"
                      className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Alerts & Radar Quick Links */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={openAlertModal}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-semibold border transition"
                    style={
                      alertConfig?.enabled
                        ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                        : { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }
                    }
                  >
                    {alertConfig?.enabled ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                    <span>{alertConfig?.enabled ? '警報啟用中' : '警報設定'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleRadarExpanded();
                      setIsSettingsOpen(false);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-semibold cws-elevated"
                  >
                    <span>{radarExpanded ? '收合 6 幣走廊' : '展開 6 幣走廊'}</span>
                  </button>
                </div>
              </div>
              </>
            )}
            </div>
          </div>
        </div>
      </div>

      {/* Default-Expanded Compact 6-Coin Live Ticker + Bidirectional Corridors Strip */}
      {radarExpanded && (
        <div
          className="border-b"
          style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="max-w-[1520px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                6 幣即時報價與戰術走廊
              </span>
              <button
                type="button"
                onClick={toggleRadarExpanded}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold cws-elevated hover:opacity-85"
                style={{ color: 'var(--accent)' }}
              >
                <span>收合</span>
                <ChevronUp className="w-3 h-3" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {COINS_CONFIG.map((coin) => {
                const rawLive = prices?.[coin.symbol];
                const safePrice = Number.isFinite(Number(rawLive?.price)) && Number(rawLive?.price) > 0
                  ? Number(rawLive.price)
                  : coin.fallbackPrice;
                const safeChg = Number.isFinite(Number(rawLive?.change24h))
                  ? Number(rawLive.change24h)
                  : coin.fallbackChange24h;
                const live = {
                  price: safePrice,
                  change24h: safeChg,
                  high24h: Number.isFinite(Number(rawLive?.high24h)) ? Number(rawLive.high24h) : null,
                  low24h: Number.isFinite(Number(rawLive?.low24h)) ? Number(rawLive.low24h) : null,
                  source: rawLive?.source || 'baseline',
                };
                const isUp = live.change24h >= 0;
                const hasRange =
                  Number.isFinite(live.high24h) &&
                  Number.isFinite(live.low24h) &&
                  live.high24h > live.low24h;
                const rangePct = hasRange
                  ? Math.max(0, Math.min(100, ((live.price - live.low24h) / (live.high24h - live.low24h)) * 100))
                  : null;

                return (
                  <div
                    key={coin.symbol}
                    className="cws-card rounded-xl px-2.5 py-2 flex flex-col gap-1"
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-xs">{coin.symbol}</span>
                          <span
                            className="text-[10px] px-1 rounded font-medium"
                            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                          >
                            {coin.exchange}
                          </span>
                        </div>
                        <div className="font-num font-bold text-xs sm:text-[13px] leading-tight mt-0.5">
                          ${live.price.toLocaleString('en-US', {
                            minimumFractionDigits: coin.decimals,
                            maximumFractionDigits: coin.decimals,
                          })}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className="font-num text-[11px] font-bold"
                          style={{ color: isUp ? 'var(--positive)' : 'var(--negative)' }}
                        >
                          {isUp ? '+' : ''}
                          {Number(live.change24h).toFixed(2)}%
                        </div>
                        <div className="text-[10px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                          {coin.symbol === 'ETH' ? `Ratio ${ethBtcRatio.toFixed(4)}` : coin.group}
                        </div>
                      </div>
                    </div>
                    {hasRange && (
                      <div className="space-y-0.5">
                        <div className="relative h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                          <div
                            className="absolute top-0 bottom-0 left-0 rounded-full"
                            style={{ width: `${rangePct}%`, backgroundColor: 'var(--accent)' }}
                          />
                        </div>
                        <div className="flex justify-between font-num text-[10px] leading-none" style={{ color: 'var(--text-muted)' }}>
                          <span>L ${live.low24h.toLocaleString('en-US', { maximumFractionDigits: coin.decimals })}</span>
                          <span>H ${live.high24h.toLocaleString('en-US', { maximumFractionDigits: coin.decimals })}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <CorridorBar symbol="BTC" price={btcPrice} config={portfolioMeta.corridorThresholds.BTC} />
              <CorridorBar symbol="ETH" price={ethPrice} config={portfolioMeta.corridorThresholds.ETH} />
            </div>
          </div>
        </div>
      )}

      {/* Price, Custom Rules & Corridor Alert Settings Modal */}
      {isAlertModalOpen && (
        <ModalShell
          isOpen={isAlertModalOpen}
          onClose={() => setIsAlertModalOpen(false)}
          ariaLabel="觸價與警報設定"
          maxWidthClass="max-w-xl"
          className="p-5 space-y-4"
        >
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold flex items-center gap-2">
                <BellRing className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                觸價、波動與自訂掛單警報設定
              </h3>
              <button
                type="button"
                onClick={() => setIsAlertModalOpen(false)}
                aria-label="關閉警報設定"
                className="p-1 rounded hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="cws-card rounded-xl p-3 flex items-center justify-between cursor-pointer">
                <div>
                  <div className="font-bold text-sm">啟用即時觸價警報</div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    監控 BTC/ETH 走廊、全部深水限價單及自訂價格／±% 規則（需保持網頁或 PWA 開啟）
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

                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer block">
                  <input
                    type="checkbox"
                    checked={alertDraft.soundEnabled !== false}
                    onChange={(e) => setAlertDraft((d) => ({ ...d, soundEnabled: e.target.checked }))}
                  />
                  觸發時播放提示音效（Web Audio）
                </label>

                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer block">
                  <input
                    type="checkbox"
                    checked={alertDraft.useProxy !== false}
                    onChange={(e) => setAlertDraft((d) => ({ ...d, useProxy: e.target.checked }))}
                  />
                  經 <code className="font-num">/api/send-alert</code> 安全代理推播（避開 CORS，支援 Discord / Slack / Telegram / Bark）
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Discord / Slack / Telegram / Bark Webhook URL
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
                    事件冷卻時間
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
              </div>

              <div
                className="cws-card rounded-xl p-3 space-y-2 border"
                style={{ borderColor: 'var(--pos-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--positive)' }}>
                    <Gift className="w-4 h-4" />
                    幣安 Alpha 空投公告即時提醒（自動多源監控）
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await triggerTestAlphaAnnouncementAlert(alertDraft);
                      setAlertHistory(readAlertHistory());
                      if (res?.notifyRes?.webhookAttempted && !res.notifyRes.webhookOk) {
                        setTestAlertStatus(
                          `Alpha 測試已觸發，但 Webhook 推播失敗（${res.notifyRes.webhookError || '請檢查網址'}）`
                        );
                      } else {
                        setTestAlertStatus('已發送 Alpha 空投測試提醒（音效 / 瀏覽器通知 / Webhook）');
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85"
                    style={{ color: 'var(--positive)' }}
                  >
                    測試 Alpha 空投推播
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer block">
                  <input
                    type="checkbox"
                    checked={alertDraft.alphaAirdropEnabled !== false}
                    onChange={(e) =>
                      setAlertDraft((d) => ({ ...d, alphaAirdropEnabled: e.target.checked }))
                    }
                  />
                  啟用幣安 Alpha 空投公告即時監控（獨立於價格警報，偵測新公告立即響鈴＋彈窗＋Webhook）
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-2 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(alertDraft.alphaOnlyConfirmedAirdrops)}
                      onChange={(e) =>
                        setAlertDraft((d) => ({ ...d, alphaOnlyConfirmedAirdrops: e.target.checked }))
                      }
                    />
                    <span>僅通知明確空投／Alpha 積分／TGE（略過一般 Alpha 上線預告）</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                    <span>掃描間隔</span>
                    <select
                      value={alertDraft.alphaPollMinutes || 3}
                      onChange={(e) =>
                        setAlertDraft((d) => ({
                          ...d,
                          alphaPollMinutes: Number(e.target.value) || 3,
                        }))
                      }
                      className="cws-input rounded-lg px-2 py-1 font-num"
                    >
                      <option value={1}>1 分鐘</option>
                      <option value={3}>3 分鐘（建議）</option>
                      <option value={5}>5 分鐘</option>
                      <option value={10}>10 分鐘</option>
                    </select>
                  </label>
                </div>

                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  關掉網頁也要收通知？專案已內建 24/7 GitHub Actions（<code className="font-num">.github/workflows/alpha-airdrop-watch.yml</code>）與本機背景守護腳本，綁定上方 Webhook / Telegram / Bark 即全天候推播。
                </div>
              </div>

              <div className="cws-card rounded-xl p-3 space-y-2">
                <div className="font-bold">BTC / ETH 戰術走廊門檻微調 (USDT)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>BTC 低位線</span>
                    <input
                      type="number"
                      value={corridorDraft?.BTC?.low ?? 52650}
                      onChange={(e) =>
                        setCorridorDraft((c) => ({ ...c, BTC: { ...c.BTC, low: e.target.value } }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>BTC 高位線</span>
                    <input
                      type="number"
                      value={corridorDraft?.BTC?.high ?? 64500}
                      onChange={(e) =>
                        setCorridorDraft((c) => ({ ...c, BTC: { ...c.BTC, high: e.target.value } }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>ETH 低位線</span>
                    <input
                      type="number"
                      value={corridorDraft?.ETH?.low ?? 1558}
                      onChange={(e) =>
                        setCorridorDraft((c) => ({ ...c, ETH: { ...c.ETH, low: e.target.value } }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>ETH 高位線</span>
                    <input
                      type="number"
                      value={corridorDraft?.ETH?.high ?? 1830}
                      onChange={(e) =>
                        setCorridorDraft((c) => ({ ...c, ETH: { ...c.ETH, high: e.target.value } }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                </div>
                {corridorError && (
                  <div className="text-xs font-semibold pt-1" style={{ color: 'var(--negative)' }}>
                    {corridorError}
                  </div>
                )}
              </div>

              <div className="cws-card rounded-xl p-3 space-y-2">
                <div className="font-bold">自訂 6 幣價格／24h 波動規則</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  <select
                    value={newRuleDraft.symbol}
                    onChange={(e) => setNewRuleDraft((r) => ({ ...r, symbol: e.target.value }))}
                    className="cws-input rounded-lg px-2 py-1.5 font-num font-bold"
                  >
                    {COINS_CONFIG.map((c) => (
                      <option key={c.symbol} value={c.symbol}>{c.symbol}</option>
                    ))}
                  </select>
                  <select
                    value={newRuleDraft.condition}
                    onChange={(e) => setNewRuleDraft((r) => ({ ...r, condition: e.target.value }))}
                    className="cws-input rounded-lg px-2 py-1.5"
                  >
                    <option value="below">&lt;= 目標價</option>
                    <option value="above">&gt;= 目標價</option>
                    <option value="pctUp">24h 漲幅 &gt;= %</option>
                    <option value="pctDown">24h 跌幅 &lt;= -%</option>
                  </select>
                  <input
                    type="number"
                    step="any"
                    placeholder="門檻數值"
                    value={newRuleDraft.target}
                    onChange={(e) => setNewRuleDraft((r) => ({ ...r, target: e.target.value }))}
                    className="cws-input rounded-lg px-2 py-1.5 font-num"
                  />
                  <input
                    type="text"
                    placeholder="備註 (選填)"
                    value={newRuleDraft.note}
                    onChange={(e) => setNewRuleDraft((r) => ({ ...r, note: e.target.value }))}
                    className="cws-input rounded-lg px-2 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomRule}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> 新增
                  </button>
                </div>

                {(alertDraft.customRules || []).length > 0 && (
                  <div className="space-y-1 pt-1">
                    {(alertDraft.customRules || []).map((rule) => (
                      <div key={rule.id} className="cws-elevated rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-num">
                          <strong>{rule.symbol}</strong> {CONDITION_LABELS[rule.condition] || rule.condition}{' '}
                          <strong>{rule.target}</strong>
                          {rule.note ? ` · ${rule.note}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomRule(rule.id)}
                          aria-label="刪除規則"
                          className="p-0.5 hover:opacity-75"
                          style={{ color: 'var(--negative)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="cws-card rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold">最近觸發紀錄 ({alertHistory.length})</span>
                  {alertHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAlertHistory(clearAlertHistory())}
                      className="text-[11px] hover:underline"
                      style={{ color: 'var(--negative)' }}
                    >
                      清除紀錄
                    </button>
                  )}
                </div>
                {alertHistory.length === 0 ? (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    尚無觸發紀錄。
                  </div>
                ) : (
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {alertHistory.slice(0, 10).map((h) => (
                      <div key={h.id} className="cws-elevated rounded-lg px-2.5 py-1 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate">{h.title}</span>
                        <span className="font-num shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {new Date(h.triggeredAt).toLocaleString('zh-TW', {
                            timeZone: 'Asia/Taipei',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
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
                  onClick={handleSaveAlertSettings}
                  className="px-4 py-2 rounded-xl text-xs font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  儲存設定
                </button>
              </div>
            </div>
        </ModalShell>
      )}
    </header>
  );
}
