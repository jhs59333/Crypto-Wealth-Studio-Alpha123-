import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  Coins,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Gift,
  Layers,
  LayoutDashboard,
  LineChart,
  Moon,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import HeaderAndRadar from './components/HeaderAndRadar';
import OverviewTab from './components/OverviewTab';
import CommandPaletteModal from './components/CommandPaletteModal';
import {
  isChunkLoadError,
  lazyWithChunkRetry,
  triggerFreshReload,
} from './utils/chunkRetry';
const loadDualTabWorkspace = () => import('./components/DualTabWorkspace');
const loadWealthLedgerTab = () => import('./components/WealthLedgerTab');
const loadMarketStructureTab = () => import('./components/MarketStructureTab');
const loadAlphaLedgerTab = () => import('./components/AlphaLedgerTab');
const loadCryptoBuzzTab = () => import('./components/CryptoBuzzTab');
const DualTabWorkspace = lazyWithChunkRetry(loadDualTabWorkspace);
const WealthLedgerTab = lazyWithChunkRetry(loadWealthLedgerTab);
const MarketStructureTab = lazyWithChunkRetry(loadMarketStructureTab);
const AlphaLedgerTab = lazyWithChunkRetry(loadAlphaLedgerTab);
const CryptoBuzzTab = lazyWithChunkRetry(loadCryptoBuzzTab);
const CloudSyncModal = lazyWithChunkRetry(() => import('./components/CloudSyncModal'));
const TAB_PREFETCHERS = {
  dual: loadDualTabWorkspace,
  wealth: loadWealthLedgerTab,
  market: loadMarketStructureTab,
  alpha: loadAlphaLedgerTab,
  buzz: loadCryptoBuzzTab,
};
import { COINS_CONFIG, RADAR_EVENTS } from './data/marketSnapshot';
import {
  readPortfolioState,
  savePortfolioState,
  upsertNetWorthSnapshot,
} from './utils/portfolioStore';
import {
  DEFAULT_REFERENCE_APR,
  PRE_ROLLOVER_NOTIFY_MS,
  claimNotificationSlot,
  computeDailyDualDecision,
  getDailySettlementSlot,
  isLivePriceSource,
  parseSettlementTimeMs,
  readDualInvestState,
  reconcileSettledSeedDualRecords,
  saveDualInvestState,
  triggerDailyRolloverNotification,
} from './utils/dualInvestEngine';
import { computeDualMarketSignals } from './utils/taMetrics';
import { extractAlphaTokenSymbol } from './utils/alphaStore';
import {
  CLOUD_APPLIED_EVENT,
  LOCAL_CHANGED_EVENT,
  SYNC_STATUS_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
  pushToGist,
  readGistConfig,
  safeAutoPushToGist,
  smartSyncWithGist,
} from './utils/gistSync';
import {
  evaluatePriceAlerts,
  readAlertConfig,
  saveAlertConfig,
} from './utils/priceAlerts';
import {
  CURRENCY_UPDATED_EVENT,
  fetchLiveUsdTwdRate,
  readCurrencyPrefs,
  saveCurrencyPrefs,
} from './utils/currencyStore';
import {
  ALPHA_ANN_UPDATED_EVENT,
  markAlphaAnnouncementsRead,
  pollAlphaAnnouncements,
  readAlphaAnnState,
} from './utils/alphaAnnouncementMonitor';
import {
  fetchSettlementTwapPrice,
  readDualTwapCache,
  writeDualTwapCache,
} from './utils/dualTwap';
import {
  broadcastForceRealtimeSync,
  FORCE_REALTIME_SYNC_EVENT,
  isPageVisible,
} from './utils/realtimeBus';

const TABS = [
  { id: 'overview', label: '總覽', shortLabel: '總覽', group: 'core', icon: LayoutDashboard },
  { id: 'dual', label: '16:00 雙幣', shortLabel: '雙幣', group: 'core', icon: Layers },
  { id: 'wealth', label: '資產止盈', shortLabel: '資產', group: 'core', icon: Wallet },
  { id: 'alpha', label: 'Alpha 空投', shortLabel: 'Alpha', group: 'intel', icon: Coins },
  { id: 'market', label: '市場總經', shortLabel: '市場', group: 'intel', icon: LineChart },
  { id: 'buzz', label: '幣圈熱點', shortLabel: '熱點', group: 'intel', icon: Flame },
];

const NAV_GROUPS = [
  { id: 'core', label: '核心作戰' },
  { id: 'intel', label: '情報與套利' },
];

function TabLoadingSkeleton({ label = '載入模組中...' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="cws-bento p-5 sm:p-6 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="cws-skeleton h-5 w-44" />
        <div className="cws-skeleton h-7 w-24" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="cws-skeleton h-20" />
        <div className="cws-skeleton h-20" />
        <div className="cws-skeleton h-20" />
      </div>
      <div className="cws-skeleton h-32" />
      <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
        {label}
      </p>
    </div>
  );
}

const VALID_TAB_IDS = new Set(TABS.map((t) => t.id));

function safeStorageGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key, val) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore storage quota / private mode errors
  }
}

function safeStorageRemove(key) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota / private mode errors
  }
}

function normalizeThemeId(rawTheme) {
  return rawTheme === 'paper' ? 'paper' : 'cyber';
}

function normalizeFontScale(rawScale) {
  return rawScale === 'large' ? 'large' : 'normal';
}

function normalizeTabId(rawTab) {
  if (rawTab === 'wolfy') return 'market';
  return VALID_TAB_IDS.has(rawTab) ? rawTab : 'overview';
}

function DualRailCountdownChip() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const slot = getDailySettlementSlot(nowMs);
  return (
    <span
      className="font-num text-[10px] px-1.5 py-0.5 rounded-md font-semibold"
      style={{
        backgroundColor: slot.entryWindow?.isGoldenWindow ? 'var(--pos-soft)' : 'var(--bg-elevated)',
        color: slot.entryWindow?.isGoldenWindow ? 'var(--pos-ink)' : 'var(--text-muted)',
      }}
      title={slot.activeCountdownLabel}
    >
      {slot.activeCountdownText}
    </span>
  );
}

const WS_NODES = [
  'wss://stream.binance.com:9443/stream?streams=',
  'wss://stream.binance.com:443/stream?streams=',
];

function buildInitialPrices() {
  try {
    const cached = localStorage.getItem('cws_v17_price_cache');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.BTC?.price) {
        const restored = {};
        for (const sym of Object.keys(parsed)) {
          const item = parsed[sym];
          if (item && Number.isFinite(Number(item.price)) && Number(item.price) > 0) {
            const h24 = Number(item.high24h);
            const l24 = Number(item.low24h);
            restored[sym] = {
              price: Number(item.price),
              change24h: Number.isFinite(Number(item.change24h)) ? Number(item.change24h) : 0,
              high24h: Number.isFinite(h24) && h24 > 0 ? h24 : null,
              low24h: Number.isFinite(l24) && l24 > 0 ? l24 : null,
              source: 'cached',
            };
          }
        }
        if (restored.BTC?.price) return restored;
      }
    }
  } catch {
    // ignore
  }
  const init = {};
  for (const c of COINS_CONFIG) {
    init[c.symbol] = {
      price: c.fallbackPrice,
      change24h: c.fallbackChange24h,
      source: 'baseline',
    };
  }
  return init;
}

class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isChunkError: false };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || '未知介面錯誤',
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '', isChunkError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      const { isChunkError, errorMessage } = this.state;
      return (
        <div className="cws-panel rounded-2xl p-6 text-center space-y-3">
          <div className="text-base font-bold" style={{ color: 'var(--negative)' }}>
            {isChunkError ? '偵測到網站已發布新版本' : '此分頁載入時發生錯誤'}
          </div>
          {isChunkError && (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              偵測到網站已發布新版本，舊分頁快取已失效。點擊下方「重新整理載入新版」即可恢復。
            </p>
          )}
          <p className="text-xs font-num" style={{ color: 'var(--text-muted)' }}>
            {errorMessage}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {isChunkError ? (
              <button
                type="button"
                onClick={() => triggerFreshReload({ bypassCooldown: true })}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                重新整理載入新版
              </button>
            ) : (
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '', isChunkError: false })}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                重試載入
              </button>
            )}
            {this.props.onResetCache && (
              <button
                type="button"
                onClick={() => {
                  this.props.onResetCache();
                  if (isChunkError) {
                    triggerFreshReload({ bypassCooldown: true });
                  } else {
                    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
                  }
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold cws-elevated"
              >
                重置快取
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

class ModalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isChunkError: false };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || '未知介面錯誤',
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '', isChunkError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      const { isChunkError, errorMessage } = this.state;
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="cws-panel rounded-2xl w-full max-w-md p-6 text-center space-y-3 shadow-2xl">
            <div className="text-base font-bold" style={{ color: 'var(--negative)' }}>
              {isChunkError ? '偵測到網站已發布新版本' : '同步視窗載入失敗'}
            </div>
            <p className="text-xs font-num" style={{ color: 'var(--text-muted)' }}>
              {errorMessage}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {isChunkError ? (
                <button
                  type="button"
                  onClick={() => triggerFreshReload({ bypassCooldown: true })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  重新整理載入新版
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, errorMessage: '', isChunkError: false })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  重試載入
                </button>
              )}
              <button
                type="button"
                onClick={() => this.props.onClose?.()}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold cws-elevated"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    if (!safeStorageGet('cws_v18_navy_saas_init')) {
      safeStorageSet('cws_v18_navy_saas_init', '1');
      safeStorageSet('cws_v17_theme', 'paper');
      return 'paper';
    }
    return normalizeThemeId(safeStorageGet('cws_v17_theme'));
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return safeStorageGet('cws_v18_sidebar_collapsed') === 'true';
  });
  const [privacyMode, setPrivacyMode] = useState(() => {
    return safeStorageGet('cws_v17_privacy_mode') === 'true';
  });
  const [fontScale, setFontScale] = useState(() => {
    return normalizeFontScale(safeStorageGet('cws_v17_font_scale'));
  });
  const [activeTab, setActiveTab] = useState(() => {
    return normalizeTabId(safeStorageGet('cws_v17_active_tab'));
  });
  const [marketSubTab, setMarketSubTab] = useState(() => {
    return safeStorageGet('cws_v17_active_tab') === 'wolfy' ? 'wolfy' : 'kline';
  });
  const [buzzViewMode, setBuzzViewMode] = useState('all');
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [alertIndex, setAlertIndex] = useState(0);
  const [prices, setPrices] = useState(buildInitialPrices);
  const [isPaused, setIsPaused] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [streamStatus, setStreamStatus] = useState({
    mode: 'ws',
    label: 'WS 主節點連線中',
  });
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [alertConfig, setAlertConfig] = useState(readAlertConfig);
  const [currencyPrefs, setCurrencyPrefs] = useState(readCurrencyPrefs);
  const [dualInvestBanner, setDualInvestBanner] = useState(null);
  const [dualJumpTick, setDualJumpTick] = useState(0);
  const [alphaAlertBanner, setAlphaAlertBanner] = useState(null);
  const [alphaClaimPrefill, setAlphaClaimPrefill] = useState(null);
  const [macroStaleBanner, setMacroStaleBanner] = useState(null);
  const [wealthSellPrefill, setWealthSellPrefill] = useState(null);
  const [openAlertModalTick, setOpenAlertModalTick] = useState(0);
  const [alphaAnnState, setAlphaAnnState] = useState(readAlphaAnnState);
  const [syncState, setSyncState] = useState(() => {
    const cfg = readGistConfig();
    if (!cfg.token || !cfg.gistId) {
      return { status: 'unconfigured', label: '雲端同步' };
    }
    return { status: 'synced', label: '雲端已綁定' };
  });

  const wsRef = useRef(null);
  const pollTimerRef = useRef(null);
  const nodeIndexRef = useRef(0);
  const restInFlightRef = useRef(false);
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const themeMountedRef = useRef(false);
  const privacyMountedRef = useRef(false);
  const pushDebounceRef = useRef(null);
  const syncInFlightRef = useRef(false);
  const pendingPushRef = useRef(false);
  const lastNetWorthCheckRef = useRef({ date: '', atMs: 0 });
  const twapPrefetchRef = useRef(new Set());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'paper' ? '#f5f7fa' : '#090b0f');
    }
    safeStorageSet('cws_v17_theme', theme);
    if (themeMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      themeMountedRef.current = true;
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font-scale', fontScale);
    safeStorageSet('cws_v17_font_scale', fontScale);
  }, [fontScale]);

  useEffect(() => {
    safeStorageSet('cws_v18_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    safeStorageSet('cws_v17_privacy_mode', String(privacyMode));
    if (privacyMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      privacyMountedRef.current = true;
    }
  }, [privacyMode]);

  useEffect(() => {
    safeStorageSet('cws_v17_active_tab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const warm = () => {
      loadDualTabWorkspace().catch(() => {});
      loadWealthLedgerTab().catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 2000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warm, 1500);
    return () => clearTimeout(timer);
  }, []);

  const syncSettledSeedRecords = useCallback(() => {
    const p = readPortfolioState();
    const d = readDualInvestState();
    const res = reconcileSettledSeedDualRecords(p, d);
    if (res.changed) {
      savePortfolioState(res.portfolio);
      saveDualInvestState(res.dualState, { origin: 'app-seed-reconcile' });
      if (!isApplyingRemote()) {
        notifyLocalDataChanged();
      }
    }
  }, []);

  useEffect(() => {
    syncSettledSeedRecords();
  }, [syncSettledSeedRecords]);

  // Listen to cloud sync pulls and update App-level settings
  useEffect(() => {
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (typeof d.cws_v17_theme === 'string' && d.cws_v17_theme) {
        setTheme(normalizeThemeId(d.cws_v17_theme));
      }
      if (typeof d.cws_v17_privacy_mode === 'boolean') {
        setPrivacyMode(d.cws_v17_privacy_mode);
      }
      if (d.cws_v17_alert_config && typeof d.cws_v17_alert_config === 'object') {
        setAlertConfig(saveAlertConfig(d.cws_v17_alert_config));
      }
      if (d.cws_v17_currency_prefs && typeof d.cws_v17_currency_prefs === 'object') {
        setCurrencyPrefs(saveCurrencyPrefs(d.cws_v17_currency_prefs));
      }
      syncSettledSeedRecords();
    };
    const onCurrencyChanged = (evt) => {
      if (evt?.detail) {
        setCurrencyPrefs(evt.detail);
      }
    };
    const onSyncConfigChange = (evt) => {
      const cfg = evt.detail || readGistConfig();
      if (!cfg.token || !cfg.gistId) {
        setSyncState({ status: 'unconfigured', label: '雲端同步' });
      }
    };
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    window.addEventListener(CURRENCY_UPDATED_EVENT, onCurrencyChanged);
    window.addEventListener(SYNC_STATUS_EVENT, onSyncConfigChange);
    return () => {
      window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
      window.removeEventListener(CURRENCY_UPDATED_EVENT, onCurrencyChanged);
      window.removeEventListener(SYNC_STATUS_EVENT, onSyncConfigChange);
    };
  }, [syncSettledSeedRecords]);

  useEffect(() => {
    if (currencyPrefs?.autoRate === false) return undefined;
    const refreshFx = (force = false) => {
      fetchLiveUsdTwdRate(force).then((next) => {
        if (next) setCurrencyPrefs(next);
      });
    };
    refreshFx(false);
    const fxTimer = setInterval(() => {
      if (isPageVisible()) refreshFx(false);
    }, 15 * 60 * 1000);
    const onForceSync = () => refreshFx(true);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    return () => {
      clearInterval(fxTimer);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [currencyPrefs?.autoRate]);

  const scheduleAutoPush = useCallback((delayMs = 1500) => {
    const cfg = readGistConfig();
    if (!cfg.token || !cfg.gistId || !cfg.autoSync) return;
    clearTimeout(pushDebounceRef.current);
    setSyncState({ status: 'syncing', label: '待上傳...' });
    pushDebounceRef.current = setTimeout(async () => {
      const latestCfg = readGistConfig();
      if (!latestCfg.token || !latestCfg.gistId || !latestCfg.autoSync) return;
      if (syncInFlightRef.current) {
        pendingPushRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      setSyncState({ status: 'syncing', label: '合併上傳中...' });
      try {
        const res = await safeAutoPushToGist(latestCfg.token, latestCfg.gistId);
        const timeLabel = new Date().toLocaleTimeString('zh-TW', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        setSyncState({
          status: 'synced',
          label: res?.merged ? `已合併同步 ${timeLabel}` : `已同步 ${timeLabel}`,
        });
      } catch {
        setSyncState({ status: 'error', label: '上傳失敗' });
      } finally {
        syncInFlightRef.current = false;
        if (pendingPushRef.current) {
          pendingPushRef.current = false;
          scheduleAutoPush(400);
        }
      }
    }, delayMs);
  }, []);

  // Auto-pull/smart-sync on startup & when returning to mobile browser/PWA (single-flight mutex)
  const runSmartSync = useCallback(async () => {
    const cfg = readGistConfig();
    if (!cfg.token || !cfg.gistId || !cfg.autoSync) return;
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncState({ status: 'syncing', label: '同步中...' });
    try {
      const res = await smartSyncWithGist(cfg.token, cfg.gistId);
      const timeLabel = new Date().toLocaleTimeString('zh-TW', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      setSyncState({
        status: 'synced',
        label:
          res.action === 'pulled'
            ? `已拉取 ${timeLabel}`
            : res.action === 'pushed'
            ? res.merged
              ? `已合併同步 ${timeLabel}`
              : `已上傳 ${timeLabel}`
            : `已同步 ${timeLabel}`,
      });
    } catch {
      setSyncState({ status: 'error', label: '同步失敗' });
    } finally {
      syncInFlightRef.current = false;
      if (pendingPushRef.current) {
        pendingPushRef.current = false;
        scheduleAutoPush(400);
      }
    }
  }, [scheduleAutoPush]);

  useEffect(() => {
    runSmartSync();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runSmartSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [runSmartSync]);

  // Debounced auto-push on local data edits
  useEffect(() => {
    const onLocalChanged = () => {
      scheduleAutoPush(1500);
    };
    window.addEventListener(LOCAL_CHANGED_EVENT, onLocalChanged);
    return () => {
      window.removeEventListener(LOCAL_CHANGED_EVENT, onLocalChanged);
      clearTimeout(pushDebounceRef.current);
    };
  }, [scheduleAutoPush]);

  const applyPriceUpdate = useCallback((symbol, nextPrice, nextChange24h, source, extras = {}) => {
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
    setPrices((prev) => {
      const nextHigh = Number(extras.high24h);
      const nextLow = Number(extras.low24h);
      return {
        ...prev,
        [symbol]: {
          price: nextPrice,
          change24h: Number.isFinite(nextChange24h) ? nextChange24h : prev[symbol]?.change24h ?? 0,
          high24h: Number.isFinite(nextHigh) && nextHigh > 0 ? nextHigh : prev[symbol]?.high24h ?? null,
          low24h: Number.isFinite(nextLow) && nextLow > 0 ? nextLow : prev[symbol]?.low24h ?? null,
          source,
        },
      };
    });
  }, []);

  // Batch WebSocket ticker frames into <= 1 React render per 350ms
  const pendingWsPricesRef = useRef({});
  const wsFlushTimerRef = useRef(null);

  const flushPendingWsPrices = useCallback(() => {
    wsFlushTimerRef.current = null;
    const batch = pendingWsPricesRef.current;
    const symbols = Object.keys(batch);
    if (symbols.length === 0) return;
    pendingWsPricesRef.current = {};
    setPrices((prev) => {
      let next = prev;
      for (const symbol of symbols) {
        const u = batch[symbol];
        if (!u || !Number.isFinite(u.price) || u.price <= 0) continue;
        if (next === prev) next = { ...prev };
        next[symbol] = {
          price: u.price,
          change24h: Number.isFinite(u.change24h) ? u.change24h : prev[symbol]?.change24h ?? 0,
          high24h: Number.isFinite(u.high24h) && u.high24h > 0 ? u.high24h : prev[symbol]?.high24h ?? null,
          low24h: Number.isFinite(u.low24h) && u.low24h > 0 ? u.low24h : prev[symbol]?.low24h ?? null,
          source: u.source || 'ws',
        };
      }
      return next;
    });
  }, []);

  const queueWsPriceUpdate = useCallback(
    (symbol, nextPrice, nextChange24h, source, extras = {}) => {
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
      pendingWsPricesRef.current[symbol] = {
        price: nextPrice,
        change24h: nextChange24h,
        high24h: Number(extras.high24h),
        low24h: Number(extras.low24h),
        source,
      };
      if (!wsFlushTimerRef.current) {
        wsFlushTimerRef.current = setTimeout(flushPendingWsPrices, 350);
      }
    },
    [flushPendingWsPrices]
  );

  // Throttled persistence for live prices (avoid sync localStorage write on every WS tick)
  const pricePersistTimerRef = useRef(null);
  const latestPricesRef = useRef(prices);
  latestPricesRef.current = prices;

  useEffect(() => {
    if (pricePersistTimerRef.current) return;
    pricePersistTimerRef.current = setTimeout(() => {
      pricePersistTimerRef.current = null;
      try {
        localStorage.setItem('cws_v17_price_cache', JSON.stringify(latestPricesRef.current));
      } catch {
        // ignore quota errors
      }
    }, 3000);
  }, [prices]);

  useEffect(() => {
    return () => {
      if (pricePersistTimerRef.current) {
        clearTimeout(pricePersistTimerRef.current);
      }
    };
  }, []);

  const fetchRestTickers = useCallback(async () => {
    if (restInFlightRef.current || isPausedRef.current) return;
    restInFlightRef.current = true;
    const symbolsParam = encodeURIComponent(
      JSON.stringify(COINS_CONFIG.map((c) => c.pair))
    );
    let updated = false;
    try {
      try {
        const res = await fetch(
          `https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0 && !isPausedRef.current) {
            for (const item of data) {
              const coin = COINS_CONFIG.find((c) => c.pair === item.symbol);
              if (!coin) continue;
              applyPriceUpdate(
                coin.symbol,
                parseFloat(item.lastPrice),
                parseFloat(item.priceChangePercent),
                'rest',
                {
                  high24h: parseFloat(item.highPrice),
                  low24h: parseFloat(item.lowPrice),
                }
              );
            }
            const wsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
            if (!wsOpen) {
              setStreamStatus({ mode: 'rest', label: 'REST 1s 輪詢中' });
            }
            updated = true;
          }
        }
      } catch {
        // fall through to OKX REST fallback
      }

      if (!updated && !isPausedRef.current) {
        try {
          const okxRes = await fetch('https://www.okx.com/api/v5/market/tickers?instType=SPOT', {
            signal: AbortSignal.timeout(5000),
          });
          if (okxRes.ok) {
            const okxJson = await okxRes.json();
            const rows = Array.isArray(okxJson?.data) ? okxJson.data : [];
            let hits = 0;
            for (const coin of COINS_CONFIG) {
              const hit = rows.find((r) => r.instId === `${coin.symbol}-USDT`);
              if (!hit) continue;
              const last = parseFloat(hit.last);
              const open = parseFloat(hit.open24h);
              if (Number.isFinite(last) && last > 0) {
                const pct = Number.isFinite(open) && open > 0 ? ((last - open) / open) * 100 : coin.fallbackChange24h;
                applyPriceUpdate(coin.symbol, last, pct, 'okx-rest', {
                  high24h: parseFloat(hit.high24h),
                  low24h: parseFloat(hit.low24h),
                });
                hits += 1;
              }
            }
            if (hits > 0 && !isPausedRef.current) {
              const wsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
              if (!wsOpen) {
                setStreamStatus({ mode: 'rest', label: 'OKX REST 備援輪詢' });
              }
              updated = true;
            }
          }
        } catch {
          // keep snapshot fallback
        }
      }

      if (!updated && !isPausedRef.current) {
        const wsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
        if (!wsOpen) {
          setStreamStatus({ mode: 'fallback', label: '基準報價模式' });
        }
      }
    } finally {
      restInFlightRef.current = false;
    }
  }, [applyPriceUpdate]);

  useEffect(() => {
    let wsRetryTimer = null;
    let connectTimeoutId = null;

    const closeExistingWs = () => {
      if (connectTimeoutId) {
        clearTimeout(connectTimeoutId);
        connectTimeoutId = null;
      }
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };

    const cleanup = () => {
      closeExistingWs();
      if (wsFlushTimerRef.current) {
        clearTimeout(wsFlushTimerRef.current);
        wsFlushTimerRef.current = null;
      }
      pendingWsPricesRef.current = {};
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (wsRetryTimer) {
        clearInterval(wsRetryTimer);
        wsRetryTimer = null;
      }
    };

    if (isPaused) {
      cleanup();
      return cleanup;
    }

    let cancelled = false;
    const streams = COINS_CONFIG.map((c) => `${c.pair.toLowerCase()}@miniTicker`).join('/');

    const startRestFallback = () => {
      if (cancelled || pollTimerRef.current) return;
      setStreamStatus({ mode: 'rest', label: 'REST 1s 輪詢降級' });
      fetchRestTickers();
      pollTimerRef.current = setInterval(() => {
        if (!document.hidden) {
          fetchRestTickers();
        }
      }, 1000);
      if (!wsRetryTimer) {
        wsRetryTimer = setInterval(() => {
          if (!document.hidden && !cancelled && !wsRef.current) {
            connectWs(nodeIndexRef.current % WS_NODES.length, 0);
          }
        }, 60000);
      }
    };

    const connectWs = (startNodeIdx, attemptCount = 0) => {
      if (cancelled) return;
      closeExistingWs();

      const nodeIdx = (startNodeIdx + attemptCount) % WS_NODES.length;
      const baseUrl = WS_NODES[nodeIdx];
      const nodeLabel = nodeIdx === 0 ? 'WS 主節點 (9443)' : 'WS 備援節點 (443)';
      setStreamStatus({ mode: 'ws', label: `${nodeLabel} 連線中` });

      let ws;
      try {
        ws = new WebSocket(`${baseUrl}${streams}`);
      } catch {
        startRestFallback();
        return;
      }
      wsRef.current = ws;

      connectTimeoutId = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
        }
      }, 4500);

      ws.onopen = () => {
        if (connectTimeoutId) {
          clearTimeout(connectTimeoutId);
          connectTimeoutId = null;
        }
        if (cancelled) return;
        nodeIndexRef.current = nodeIdx;
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        if (wsRetryTimer) {
          clearInterval(wsRetryTimer);
          wsRetryTimer = null;
        }
        setStreamStatus({ mode: 'ws', label: `${nodeLabel} 1s 串流` });
      };

      ws.onmessage = (evt) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(evt.data);
          const payload = msg?.data;
          if (!payload?.s) return;
          const coin = COINS_CONFIG.find((c) => c.pair === payload.s);
          if (!coin) return;
          const last = parseFloat(payload.c);
          const open = parseFloat(payload.o);
          const pct = open > 0 ? ((last - open) / open) * 100 : coin.fallbackChange24h;
          queueWsPriceUpdate(coin.symbol, last, pct, 'ws', {
            high24h: parseFloat(payload.h),
            low24h: parseFloat(payload.l),
          });
        } catch {
          // ignore malformed ticker frame
        }
      };

      ws.onerror = () => {
        if (connectTimeoutId) {
          clearTimeout(connectTimeoutId);
          connectTimeoutId = null;
        }
      };

      ws.onclose = () => {
        if (connectTimeoutId) {
          clearTimeout(connectTimeoutId);
          connectTimeoutId = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (cancelled) return;
        if (attemptCount + 1 < WS_NODES.length) {
          nodeIndexRef.current = (startNodeIdx + attemptCount + 1) % WS_NODES.length;
          connectWs(startNodeIdx, attemptCount + 1);
        } else {
          nodeIndexRef.current = (startNodeIdx + 1) % WS_NODES.length;
          startRestFallback();
        }
      };
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        fetchRestTickers();
        if (
          !wsRef.current ||
          (wsRef.current.readyState !== WebSocket.OPEN &&
            wsRef.current.readyState !== WebSocket.CONNECTING)
        ) {
          connectWs(nodeIndexRef.current % WS_NODES.length, 0);
        }
      }
    };
    const onOnline = () => {
      fetchRestTickers();
      broadcastForceRealtimeSync('online');
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    // Initial REST snapshot for immediate 24h % accuracy + WebSocket 1s stream
    fetchRestTickers();
    connectWs(nodeIndexRef.current % WS_NODES.length, 0);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      cleanup();
    };
  }, [isPaused, reconnectTick, applyPriceUpdate, queueWsPriceUpdate, fetchRestTickers]);

  const handleTogglePause = () => setIsPaused((p) => !p);

  const handleReconnect = () => {
    nodeIndexRef.current = (nodeIndexRef.current + 1) % WS_NODES.length;
    setIsPaused(false);
    setReconnectTick((t) => t + 1);
    broadcastForceRealtimeSync('manual-reconnect');
  };

  const handleResetCache = () => {
    [
      'cws_v17_price_cache',
      'cws_v17_news_date',
      'cws_v17_live_news_cache',
      'cws_v17_news_fetched_at_zh_v2',
      'cws_v17_live_news_cache_zh_v2',
      'cws_v17_macro_live_at',
      'cws_v17_macro_live_cache',
      'cws_v17_fx_cache',
      'cws_v17_derivatives_cache',
      'cws_v17_derivatives_at',
      'cws_v17_derivatives_all_cache',
      'cws_v17_derivatives_all_at',
      'cws_v17_klines_cache',
      'cws_v17_klines_cache_v2',
      'cws_v17_dual_klines_cache',
      'cws_v17_dual_twap_cache',
      'cws_v17_wolfy_wave_cache',
      'cws_us_debt_cache',
      'cws_us10y_history_cache',
      'cws_v17_crypto_buzz_cache',
    ].forEach(safeStorageRemove);
    const fresh = {};
    for (const c of COINS_CONFIG) {
      fresh[c.symbol] = {
        price: c.fallbackPrice,
        change24h: c.fallbackChange24h,
        high24h: null,
        low24h: null,
        source: 'baseline',
      };
    }
    setPrices(fresh);
    handleReconnect();
  };

  const handleUpdateAlertConfig = useCallback((nextCfg) => {
    const saved = saveAlertConfig(nextCfg);
    setAlertConfig(saved);
    notifyLocalDataChanged();
    return saved;
  }, []);

  const handleUpdateCurrencyPrefs = useCallback((patch) => {
    const saved = saveCurrencyPrefs(patch);
    setCurrencyPrefs(saved);
    notifyLocalDataChanged();
    return saved;
  }, []);

  const handlePrefillAlphaClaim = useCallback(({ symbol, title, itemIds } = {}) => {
    const cleanSymbol = extractAlphaTokenSymbol({ symbol, title });
    setAlphaClaimPrefill({
      symbol: cleanSymbol,
      title: String(title || '').trim(),
      claimDeductPts: 15,
      timestamp: Date.now(),
    });
    if (Array.isArray(itemIds) && itemIds.length > 0) {
      markAlphaAnnouncementsRead(itemIds);
    } else {
      markAlphaAnnouncementsRead();
    }
    setAlphaAlertBanner(null);
    setActiveTab('alpha');
  }, []);

  useEffect(() => {
    const onAutopilotNavigate = (evt) => {
      const act = evt?.detail;
      if (!act || typeof act !== 'object') return;
      if (act.section === 'radar' && (!act.tab || act.tab === 'overview')) {
        setActiveTab('overview');
        setMacroStaleBanner({
          id: act.id || 'macro-calendar-stale-14d',
          title: act.title || '總經行事曆將近過期（未來 14 天無 Tier-1 事件）',
          detail:
            act.detail ||
            '請檢查 src/data/marketSnapshot.js 中的 RADAR_EVENTS，補充未來 14 天內 FOMC / NFP / CPI / PCE / PPI 排程後執行 npm run validate。',
        });
        window.scrollTo?.({ top: 0, behavior: 'smooth' });
        return;
      }
      if (act.kind === 'alpha_airdrop_new') {
        const sym = act.payload?.symbol || act.payload?.tokenHint || '';
        const ttl = act.payload?.title || act.title || '';
        if (sym || ttl) {
          handlePrefillAlphaClaim({
            symbol: sym,
            title: ttl,
            itemIds: act.payload?.itemIds,
          });
        } else {
          setActiveTab('alpha');
        }
      }
    };
    window.addEventListener('cws-autopilot-navigate', onAutopilotNavigate);
    return () => window.removeEventListener('cws-autopilot-navigate', onAutopilotNavigate);
  }, [handlePrefillAlphaClaim]);

  const alertConfigRef = useRef(alertConfig);
  alertConfigRef.current = alertConfig;
  const lastAlphaPollMsRef = useRef(0);

  const runAlphaAnnPoll = useCallback(async (force = false) => {
    const cfg = alertConfigRef.current;
    if (!force && cfg?.alphaAirdropEnabled === false) return;
    lastAlphaPollMsRef.current = Date.now();
    try {
      const res = await pollAlphaAnnouncements({ force, alertConfig: cfg });
      if (res?.newItems?.length > 0 && cfg?.alphaAirdropEnabled !== false) {
        const first = res.newItems[0];
        setAlphaAlertBanner({
          id: `alpha-${first.id}`,
          title: res.alertPayload?.title || `🪂 幣安 Alpha 新空投公告：${first.title}`,
          body:
            res.alertPayload?.body ||
            `發布時間：${first.publishedAt} (UTC+8)｜來源：${first.source}`,
          url: res.alertPayload?.url || first.url || '',
          items: res.newItems,
        });
      }
    } catch {
      // swallow background poll errors
    }
  }, []);

  useEffect(() => {
    runAlphaAnnPoll(false);
    const pollMs = Math.max(1, Number(alertConfig?.alphaPollMinutes || 1)) * 60 * 1000;
    const timer = setInterval(() => {
      if (alertConfigRef.current?.alphaAirdropEnabled !== false) {
        runAlphaAnnPoll(false);
      }
    }, pollMs);
    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastAlphaPollMsRef.current >= 30 * 1000
      ) {
        runAlphaAnnPoll(false);
      }
    };
    const onForceSync = () => {
      if (alertConfigRef.current?.alphaAirdropEnabled !== false) {
        runAlphaAnnPoll(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [alertConfig?.alphaPollMinutes, alertConfig?.alphaAirdropEnabled, runAlphaAnnPoll]);

  useEffect(() => {
    const onAlphaUpdated = (evt) => {
      if (evt?.detail) {
        setAlphaAnnState(evt.detail);
      } else {
        setAlphaAnnState(readAlphaAnnState());
      }
    };
    window.addEventListener(ALPHA_ANN_UPDATED_EVENT, onAlphaUpdated);
    return () => window.removeEventListener(ALPHA_ANN_UPDATED_EVENT, onAlphaUpdated);
  }, []);

  useEffect(() => {
    evaluatePriceAlerts(prices, alertConfig);
  }, [prices, alertConfig]);

  useEffect(() => {
    const btc = prices?.BTC;
    const eth = prices?.ETH;
    if (!btc || btc.source === 'baseline' || btc.source === 'cached') return;
    const btcPrice = Number(btc.price);
    const ethPrice = Number(eth?.price);
    if (!Number.isFinite(btcPrice) || btcPrice <= 0 || !Number.isFinite(ethPrice) || ethPrice <= 0) return;
    const nowMs = Date.now();
    const todayDate = new Date(nowMs).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    if (
      lastNetWorthCheckRef.current.date === todayDate &&
      nowMs - lastNetWorthCheckRef.current.atMs < 30000
    ) {
      return;
    }
    lastNetWorthCheckRef.current = { date: todayDate, atMs: nowMs };
    const prev = readPortfolioState();
    const next = upsertNetWorthSnapshot(prev, prices, todayDate);
    if (next !== prev) {
      savePortfolioState(next);
    }
  }, [prices]);

  const dualWatchRef = useRef({ lastCycleDate: '', lastTargetDate: '', lastPreDate: '' });

  const runDualInvestWindowCheck = useCallback(() => {
    if (isApplyingRemote()) return;
    const nowMs = Date.now();
    const slot = getDailySettlementSlot(nowMs);
    const dualState = readDualInvestState();
    const auto = dualState.autoDecision || {};
    const portfolio = readPortfolioState();
    const livePrices = latestPricesRef.current;

    dualWatchRef.current.lastCycleDate = slot.cycleDateKey;
    dualWatchRef.current.lastTargetDate = slot.targetSettlementDateKey;

    const needsRolloverEval =
      auto.lastEvaluatedSettlementDate !== slot.cycleDateKey || !auto.recommendation;
    const needsTargetDateSync =
      !needsRolloverEval &&
      auto.recommendation?.settlementDateKey !== slot.targetSettlementDateKey;
    const hasLiveBtcEth =
      isLivePriceSource(livePrices?.BTC?.source) && isLivePriceSource(livePrices?.ETH?.source);
    const needsLiveUpgrade =
      !needsRolloverEval &&
      !needsTargetDateSync &&
      !isLivePriceSource(auto.recommendation?.priceSource) &&
      hasLiveBtcEth;

    let currentDualState = dualState;
    let currentAuto = auto;

    if (needsRolloverEval || needsTargetDateSync || needsLiveUpgrade) {
      const prevCycleDate = auto.lastEvaluatedSettlementDate;
      const allDualRecords = Array.isArray(dualState.records) ? dualState.records : [];
      const openDualRecords = allDualRecords.filter((r) => r && r.outcome === 'open');
      let cachedSignals = {};
      let cachedDerivatives = {};
      try {
        const rawKlines = localStorage.getItem('cws_v17_dual_klines_cache');
        const parsedKlines = rawKlines ? JSON.parse(rawKlines) : null;
        if (parsedKlines?.coins) {
          cachedSignals = {
            BTC: computeDualMarketSignals(parsedKlines.coins.BTC || {}, livePrices?.BTC || {}, 'BTC', { nowMs }),
            ETH: computeDualMarketSignals(parsedKlines.coins.ETH || {}, livePrices?.ETH || {}, 'ETH', { nowMs }),
          };
        }
        const rawDeriv =
          localStorage.getItem('cws_v17_derivatives_all_cache') ||
          localStorage.getItem('cws_v17_derivatives_cache');
        const parsedDeriv = rawDeriv ? JSON.parse(rawDeriv) : null;
        const dCoins = parsedDeriv?.data?.coins || parsedDeriv?.coins || {};
        cachedDerivatives = { BTC: dCoins.BTC || {}, ETH: dCoins.ETH || {} };
      } catch {
        // ignore cache parse failures
      }
      const recommendation = computeDailyDualDecision({
        prices: livePrices,
        portfolio,
        radarEvents: RADAR_EVENTS,
        nowMs,
        ethUseDeepWater: Boolean(auto.ethUseDeepWater),
        allowTier1DeepOverride: Boolean(auto.allowTier1DeepOverride),
        allowLowGapDeepOverride: Boolean(auto.allowLowGapDeepOverride),
        marketSignals: cachedSignals,
        derivatives: cachedDerivatives,
        openRecords: openDualRecords,
        allRecords: allDualRecords,
        customAprs: {
          BTC: Number.isFinite(Number(dualState.btc?.aprPct))
            ? Number(dualState.btc.aprPct)
            : DEFAULT_REFERENCE_APR,
          ETH: Number.isFinite(Number(dualState.eth?.aprPct))
            ? Number(dualState.eth.aprPct)
            : DEFAULT_REFERENCE_APR,
          sellHigh: {
            BTC: Number.isFinite(Number(dualState.btc?.sellHighAprPct))
              ? Number(dualState.btc.sellHighAprPct)
              : Number.isFinite(Number(dualState.btc?.aprPct))
              ? Number(dualState.btc.aprPct)
              : DEFAULT_REFERENCE_APR,
            ETH: Number.isFinite(Number(dualState.eth?.sellHighAprPct))
              ? Number(dualState.eth.sellHighAprPct)
              : Number.isFinite(Number(dualState.eth?.aprPct))
              ? Number(dualState.eth.aprPct)
              : DEFAULT_REFERENCE_APR,
          },
        },
      });

      const shouldNotifyRollover =
        needsRolloverEval &&
        auto.notifyEnabled !== false &&
        auto.lastNotifiedRolloverDate !== slot.cycleDateKey &&
        (Boolean(prevCycleDate) || slot.activeElapsedMs <= PRE_ROLLOVER_NOTIFY_MS) &&
        claimNotificationSlot(`rollover:${slot.cycleDateKey}`);

      currentAuto = {
        ...auto,
        lastEvaluatedSettlementDate: slot.cycleDateKey,
        lastEvaluatedAt: recommendation.evaluatedAt,
        lastNotifiedRolloverDate: shouldNotifyRollover
          ? slot.cycleDateKey
          : auto.lastNotifiedRolloverDate,
        recommendation,
      };
      currentDualState = saveDualInvestState(
        {
          ...dualState,
          autoDecision: currentAuto,
        },
        { origin: 'app-engine' }
      );
      currentAuto = currentDualState.autoDecision || currentAuto;

      if (shouldNotifyRollover) {
        const title = `🤖 每日 16:00 雙幣自動判定完成（${slot.targetSettlementLabel} 結算）`;
        const btcText = recommendation.coins.BTC.isSkipped
          ? 'BTC 觀望'
          : `BTC $${recommendation.coins.BTC.strikePrice.toLocaleString('en-US')}`;
        const ethText = recommendation.coins.ETH.isSkipped
          ? 'ETH 觀望'
          : `ETH $${recommendation.coins.ETH.strikePrice.toLocaleString('en-US')}`;
        const trendTag = recommendation.marketTrend16h?.shortLabel
          ? `｜16:00趨勢 ${recommendation.marketTrend16h.shortLabel}`
          : '';
        const body = `${recommendation.regimeLabel}${trendTag}｜${btcText} / ${ethText}`;
        const res = triggerDailyRolloverNotification({ title, body });
        if (!res.delivered) {
          setDualInvestBanner({
            id: `rollover-${slot.cycleDateKey}`,
            type: 'rollover',
            title,
            body,
            settlementDate: slot.cycleDateKey,
          });
        }
      }
    }

    if (slot.activeRemainingMs > 0 && slot.activeRemainingMs <= PRE_ROLLOVER_NOTIFY_MS) {
      dualWatchRef.current.lastPreDate = slot.cycleDateKey;
      if (
        currentAuto.notifyEnabled !== false &&
        currentAuto.lastNotifiedPreDate !== slot.cycleDateKey &&
        claimNotificationSlot(`pre:${slot.cycleDateKey}`)
      ) {
        const nextState = {
          ...currentDualState,
          autoDecision: {
            ...currentAuto,
            lastNotifiedPreDate: slot.cycleDateKey,
          },
        };
        saveDualInvestState(nextState, { origin: 'app-engine' });

        const minsLeft = Math.max(1, Math.ceil(slot.activeRemainingMs / 60000));
        const title = `⏰ 15:50 CST 換倉提醒：距離 16:00 結算剩餘約 ${minsLeft} 分鐘`;
        const body = `請準備結算今日 16:00 雙幣並查看下一輪（${slot.targetSettlementDisplay}）自動點位建議`;
        const res = triggerDailyRolloverNotification({ title, body });
        if (res.delivered) {
          // desktop/notification dispatched
        } else {
          setDualInvestBanner({
            id: `pre-${slot.cycleDateKey}`,
            type: 'pre-rollover',
            title,
            body,
            settlementDate: slot.cycleDateKey,
          });
        }
      }
    }

    // Background 16:00 CST TWAP pre-fetch for any overdue open Dual Investment records
    const openRecordsAll = Array.isArray(currentDualState?.records)
      ? currentDualState.records.filter((r) => r && r.outcome === 'open')
      : [];
    const overdueOpen = openRecordsAll.filter((r) => {
      const sMs = parseSettlementTimeMs(r.settlementTime, r.dateKey);
      return Number.isFinite(sMs) && nowMs >= sMs + 60 * 1000;
    });
    if (overdueOpen.length > 0) {
      const cachedTwap = readDualTwapCache();
      for (const rec of overdueOpen.slice(0, 4)) {
        const sym = String(rec.symbol || '').toUpperCase();
        const dateStr = String(rec.dateKey || rec.settlementTime || '').slice(0, 10).replace(/\//g, '-');
        const twapKey = `${sym}:${dateStr}`;
        if (!cachedTwap[twapKey] && !twapPrefetchRef.current.has(twapKey)) {
          twapPrefetchRef.current.add(twapKey);
          fetchSettlementTwapPrice(sym, dateStr)
            .then((twapRes) => {
              if (twapRes?.twapPrice) {
                const latestMap = { ...readDualTwapCache(), [twapKey]: twapRes };
                writeDualTwapCache(latestMap);
              }
            })
            .catch(() => {})
            .finally(() => {
              twapPrefetchRef.current.delete(twapKey);
            });
        }
      }
    }
  }, []);

  useEffect(() => {
    runDualInvestWindowCheck();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const slot = getDailySettlementSlot(Date.now());
      const crossedCycle =
        dualWatchRef.current.lastCycleDate !== slot.cycleDateKey ||
        dualWatchRef.current.lastTargetDate !== slot.targetSettlementDateKey;
      const enteredPreWindow =
        slot.activeRemainingMs > 0 &&
        slot.activeRemainingMs <= PRE_ROLLOVER_NOTIFY_MS &&
        dualWatchRef.current.lastPreDate !== slot.cycleDateKey;
      if (crossedCycle || enteredPreWindow) {
        runDualInvestWindowCheck();
      }
    }, 5000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runDualInvestWindowCheck();
      }
    };
    const onForceSync = () => {
      if (alertConfigRef.current?.alphaAirdropEnabled !== false) {
        runAlphaAnnPoll(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [runDualInvestWindowCheck]);

  useEffect(() => {
    if (isLivePriceSource(prices?.BTC?.source) && isLivePriceSource(prices?.ETH?.source)) {
      runDualInvestWindowCheck();
    }
  }, [prices?.BTC?.source, prices?.ETH?.source, runDualInvestWindowCheck]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onGlobalKey = (e) => {
      const key = String(e.key || '').toLowerCase();
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setIsCommandOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 'p') {
        const tag = String(e.target?.tagName || '').toUpperCase();
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(e.target?.isContentEditable);
        if (isEditable) return;
        e.preventDefault();
        setPrivacyMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  const commandPaletteItems = useMemo(
    () => [
      { id: 'tab-overview', group: '分頁導覽', label: '前往 總覽', hint: '資產與深水掛單', keywords: 'overview home portfolio', icon: LayoutDashboard, onSelect: () => setActiveTab('overview') },
      { id: 'tab-dual', group: '分頁導覽', label: '前往 16:00 雙幣', hint: 'BTC & ETH 動態引擎', keywords: 'dual invest 16:00 twap', icon: Layers, onSelect: () => setActiveTab('dual') },
      { id: 'tab-wealth', group: '分頁導覽', label: '前往 資產止盈', hint: '配置再平衡與交易流水', keywords: 'wealth ledger tp rebalance', icon: Wallet, onSelect: () => setActiveTab('wealth') },
      { id: 'tab-alpha', group: '分頁導覽', label: '前往 Alpha 空投', hint: '積分與官方空投監控', keywords: 'alpha airdrop points', icon: Coins, onSelect: () => setActiveTab('alpha') },
      { id: 'tab-market-kline', group: '分頁導覽', label: '前往 市場總經 · K 線結構 & ETF', hint: 'BMSB 週線支撐帶', keywords: 'market kline etf bmsb', icon: LineChart, onSelect: () => { setMarketSubTab('kline'); setActiveTab('market'); } },
      { id: 'tab-market-funding', group: '分頁導覽', label: '前往 市場總經 · 6 幣資金費率', hint: '永續合約即時串流', keywords: 'funding perp oi derivatives', icon: Radio, onSelect: () => { setMarketSubTab('funding'); setActiveTab('market'); } },
      { id: 'tab-market-macro', group: '分頁導覽', label: '前往 市場總經 · 總經 & 美國國債', hint: '10Y 殖利率雙軸', keywords: 'macro debt us10y treasury', icon: LineChart, onSelect: () => { setMarketSubTab('macro'); setActiveTab('market'); } },
      { id: 'tab-market-wolfy', group: '分頁導覽', label: '前往 市場總經 · 狼波週期 (WWI)', hint: '純區塊四階段模型', keywords: 'wolfy wwi cycle halving', icon: LineChart, onSelect: () => { setMarketSubTab('wolfy'); setActiveTab('market'); } },
      { id: 'tab-buzz', group: '分頁導覽', label: '前往 幣圈熱點', hint: '百萬社群與 10 大賽道', keywords: 'buzz community news ct', icon: Flame, onSelect: () => { setBuzzViewMode('all'); setActiveTab('buzz'); } },
      { id: 'tab-buzz-5y', group: '分頁導覽', label: '前往 5年爆發推演', hint: '2027–2031 結構賽道', keywords: '5y 5年 爆發 rwa stablecoin ai zk', icon: Compass, onSelect: () => { setBuzzViewMode('outlook5y'); setActiveTab('buzz'); } },
      { id: 'act-privacy', group: '快捷設定', label: privacyMode ? '關閉外出隱私遮罩' : '開啟外出隱私遮罩', hint: '遮罩金額與顆數', shortcut: '⌘⇧P', keywords: 'privacy mask 隱私', icon: privacyMode ? Eye : EyeOff, onSelect: () => setPrivacyMode((p) => !p) },
      { id: 'act-theme', group: '快捷設定', label: theme === 'paper' ? '切換為「純黑微光」主題' : '切換為「極簡霧白」主題', hint: '深色 / 淺色外觀', keywords: 'theme dark light 主題', icon: theme === 'paper' ? Moon : Sun, onSelect: () => setTheme((t) => (t === 'paper' ? 'cyber' : 'paper')) },
      { id: 'act-font', group: '快捷設定', label: fontScale === 'large' ? '切回標準字級' : '開啟 A+ 護眼大字', hint: '+12.5% 字級', keywords: 'font large 大字', icon: ShieldCheck, onSelect: () => setFontScale((s) => (s === 'large' ? 'normal' : 'large')) },
      { id: 'act-currency', group: '快捷設定', label: currencyPrefs?.currency === 'TWD' ? '切換顯示幣別為 USD' : '切換顯示幣別為 TWD', hint: '美金 / 新台幣', keywords: 'currency usd twd 匯率', icon: Coins, onSelect: () => handleUpdateCurrencyPrefs({ currency: currencyPrefs?.currency === 'TWD' ? 'USD' : 'TWD' }) },
      { id: 'act-sync', group: '快捷設定', label: '開啟 GitHub Gist 雲端同步', hint: '跨裝置備份合併', keywords: 'sync gist backup 雲端', icon: RefreshCw, onSelect: () => setIsSyncModalOpen(true) },
      { id: 'act-alerts', group: '快捷設定', label: '開啟觸價與空投警報設定', hint: 'Telegram / Discord / Bark', keywords: 'alert webhook notify 警報', icon: BellRing, onSelect: () => setOpenAlertModalTick((t) => t + 1) },
      { id: 'act-reconnect', group: '快捷設定', label: '強制全站即時同步', hint: '重連 WS 與快取刷新', keywords: 'refresh sync reconnect 刷新', icon: RefreshCw, onSelect: handleReconnect },
    ],
    [privacyMode, theme, fontScale, currencyPrefs?.currency, handleUpdateCurrencyPrefs, handleReconnect]
  );

  const activeAlerts = [];
  if (alphaAlertBanner) {
    activeAlerts.push({ kind: 'alpha', banner: alphaAlertBanner });
  }
  if (dualInvestBanner) {
    activeAlerts.push({ kind: 'dual', banner: dualInvestBanner });
  }
  if (macroStaleBanner) {
    activeAlerts.push({ kind: 'macro', banner: macroStaleBanner });
  }
  const safeAlertIdx = activeAlerts.length > 0 ? alertIndex % activeAlerts.length : 0;
  const currentAlert = activeAlerts[safeAlertIdx] || null;
  const alphaUnreadCount = Array.isArray(alphaAnnState?.unreadIds) ? alphaAnnState.unreadIds.length : 0;
  const streamDotColor = isPaused
    ? 'var(--text-muted)'
    : streamStatus?.mode === 'ws'
    ? 'var(--positive)'
    : 'var(--warning)';

  return (
    <div className="min-h-screen flex cws-shell-bg">
      <a href="#main-content" className="cws-skip-link">
        跳至主內容
      </a>
      {/* Desktop Frosted Glass Rail Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col ${
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-[232px]'
        } lg:shrink-0 sticky top-0 h-screen cws-rail border-r justify-between z-40 transition-[width] duration-200`}
      >
        <div className="flex flex-col min-h-0">
          {/* Brand Lockup — aligns with h-14 top bar */}
          <div
            className={`h-14 shrink-0 flex items-center border-b ${
              sidebarCollapsed ? 'justify-center px-2' : 'px-4 gap-2.5'
            }`}
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
                  Crypto Wealth
                </div>
                <div
                  className="text-[10px] font-num truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  v18 Precision Terminal
                </div>
              </div>
            )}
          </div>

          <div className={`py-4 space-y-4 ${sidebarCollapsed ? 'px-2' : 'px-3'}`}>
            {/* Collapse Button */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? '展開側邊選單' : '收合側邊選單'}
              title={sidebarCollapsed ? '展開側邊選單' : '收合側邊選單'}
              className={`w-full flex items-center ${
                sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
              } py-1.5 rounded-full text-xs font-semibold cws-table-row`}
              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
            >
              {!sidebarCollapsed && (
                <span className="inline-flex items-center gap-1.5 truncate">
                  <span
                    className="w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </span>
                  <span>主選單</span>
                </span>
              )}
              {sidebarCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <span
                  className="text-[10px] opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                >
                  收合
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsCommandOpen(true)}
              aria-label="開啟快速指令面板"
              title="快速跳轉 (⌘K)"
              className={`w-full flex items-center ${
                sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
              } py-2 rounded-lg text-xs font-medium cws-table-row`}
              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
            >
              <span className="inline-flex items-center gap-2">
                <Search className="w-3.5 h-3.5 shrink-0" />
                {!sidebarCollapsed && <span>快速跳轉</span>}
              </span>
              {!sidebarCollapsed && (
                <kbd
                  className="font-num text-[10px] px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-muted)',
                  }}
                >
                  ⌘K
                </kbd>
              )}
            </button>

            {/* Grouped Primary Nav Items */}
            <nav className="space-y-4" aria-label="主導覽選單">
              {NAV_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-1">
                  {!sidebarCollapsed && (
                    <div
                      className="text-[10px] font-bold tracking-wider uppercase px-3 pb-1"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {grp.label}
                    </div>
                  )}
                  {TABS.filter((tab) => tab.group === grp.id).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        aria-label={tab.label}
                        title={sidebarCollapsed ? tab.label : undefined}
                        data-active={active ? 'true' : 'false'}
                        onPointerEnter={() => TAB_PREFETCHERS[tab.id]?.().catch?.(() => {})}
                        onTouchStart={() => TAB_PREFETCHERS[tab.id]?.().catch?.(() => {})}
                        onClick={() => setActiveTab(tab.id)}
                        className={`cws-table-row ${active ? 'cws-nav-active-bar' : ''} w-full flex items-center ${
                          sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                        } gap-2 py-2.5 rounded-lg text-[13px] font-semibold`}
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          border: '1px solid transparent',
                        }}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          {Icon && <Icon className="w-4 h-4 shrink-0" />}
                          {!sidebarCollapsed && <span className="truncate">{tab.label}</span>}
                        </span>
                        {!sidebarCollapsed && tab.id === 'dual' && <DualRailCountdownChip />}
                        {!sidebarCollapsed && tab.id === 'alpha' && alphaUnreadCount > 0 && (
                          <span
                            className="font-num text-[10px] px-1.5 py-0.5 rounded-full font-bold"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                          >
                            {alphaUnreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>
        </div>

        {/* Bottom Rail Utility Dock */}
        <div className={sidebarCollapsed ? 'p-2' : 'p-3'}>
          <div
            className="rounded-xl p-2.5 space-y-2 text-xs border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className={`flex items-center gap-1.5 ${
                sidebarCollapsed ? 'justify-center' : 'justify-between'
              }`}
            >
              <span
                className="inline-flex items-center gap-1.5 min-w-0 font-medium text-[11px]"
                style={{ color: 'var(--text-primary)' }}
                title={isPaused ? '串流已暫停' : streamStatus.label}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" style={{ color: streamDotColor }} />
                {!sidebarCollapsed && (
                  <span className="truncate">
                    {isPaused ? '串流已暫停' : streamStatus.label}
                  </span>
                )}
              </span>
            </div>
            <div className={sidebarCollapsed ? 'flex flex-col gap-1.5' : 'grid grid-cols-2 gap-1.5'}>
              <button
                type="button"
                aria-pressed={privacyMode}
                onClick={() => setPrivacyMode((p) => !p)}
                title="快速切換隱私模式 (Ctrl/Cmd + Shift + P)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition"
                style={
                  privacyMode
                    ? { backgroundColor: 'var(--accent-alt)', color: '#1f1600' }
                    : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }
                }
              >
                {privacyMode ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
                {!sidebarCollapsed && <span>{privacyMode ? '隱私中' : '隱私'}</span>}
              </button>
              <button
                type="button"
                aria-label="切換介面外觀主題"
                title={theme === 'paper' ? '切換為深色模式' : '切換為淺色極簡模式'}
                onClick={() => setTheme((t) => (t === 'paper' ? 'cyber' : 'paper'))}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
              >
                {theme === 'paper' ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0" />}
                {!sidebarCollapsed && <span>{theme === 'paper' ? '深色' : '淺色'}</span>}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        <HeaderAndRadar
          theme={theme}
          setTheme={setTheme}
          fontScale={fontScale}
          setFontScale={setFontScale}
          privacyMode={privacyMode}
          setPrivacyMode={setPrivacyMode}
          prices={prices}
          streamStatus={streamStatus}
          isPaused={isPaused}
          onTogglePause={handleTogglePause}
          onReconnect={handleReconnect}
          onResetCache={handleResetCache}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          tabs={TABS}
          syncState={syncState}
          onOpenSyncModal={() => setIsSyncModalOpen(true)}
          alertConfig={alertConfig}
          onUpdateAlertConfig={handleUpdateAlertConfig}
          openAlertModalTick={openAlertModalTick}
          currencyPrefs={currencyPrefs}
          onUpdateCurrencyPrefs={handleUpdateCurrencyPrefs}
          onOpenCommandPalette={() => setIsCommandOpen(true)}
        />

        <main id="main-content" tabIndex={-1} className="flex-1 max-w-[1520px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5 outline-none">
          {/* Single Consolidated Alert Strip */}
          {currentAlert && currentAlert.kind === 'alpha' && (
            <div className="rounded-2xl px-4 py-3 cws-badge-pos flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="flex items-start gap-2.5 min-w-0">
                <Gift className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--positive)' }} />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-sm" style={{ color: 'var(--pos-ink)' }}>
                    {currentAlert.banner.title}
                  </div>
                  <div className="whitespace-pre-line break-words leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {currentAlert.banner.body}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeAlerts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAlertIndex((i) => i + 1)}
                    className="px-2 py-1 rounded-lg text-[11px] font-num font-semibold cws-elevated"
                  >
                    {safeAlertIdx + 1}/{activeAlerts.length} 下一則
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const firstItem = currentAlert.banner.items?.[0];
                    handlePrefillAlphaClaim({
                      symbol: firstItem?.tokenHint || '',
                      title: firstItem?.title || currentAlert.banner.title || '',
                      itemIds: (currentAlert.banner.items || []).map((it) => it.id).filter(Boolean),
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>登記空投 (-15分)</span>
                </button>
                {currentAlert.banner.url && (
                  <a
                    href={currentAlert.banner.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => markAlphaAnnouncementsRead()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-semibold cws-elevated transition hover:opacity-90"
                    style={{ color: 'var(--accent)' }}
                  >
                    <span>開啟官方公告</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('alpha');
                    markAlphaAnnouncementsRead();
                    setAlphaAlertBanner(null);
                  }}
                  className="px-3 py-1.5 rounded-xl font-bold cws-elevated transition hover:opacity-90"
                  style={{ color: 'var(--accent)' }}
                >
                  前往 Alpha 監控
                </button>
                <button
                  type="button"
                  onClick={() => {
                    markAlphaAnnouncementsRead();
                    setAlphaAlertBanner(null);
                  }}
                  title="關閉提醒"
                  aria-label="關閉提醒"
                  className="p-1.5 rounded-lg hover:opacity-75"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {currentAlert && currentAlert.kind === 'dual' && (
            <div
              className={`rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm ${
                currentAlert.banner.type === 'pre-rollover' ? 'cws-badge-warn' : 'cws-badge-info'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <BellRing
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{
                    color:
                      currentAlert.banner.type === 'pre-rollover'
                        ? 'var(--warning)'
                        : 'var(--accent)',
                  }}
                />
                <div className="space-y-0.5">
                  <div className="font-bold text-sm">{currentAlert.banner.title}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{currentAlert.banner.body}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeAlerts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAlertIndex((i) => i + 1)}
                    className="px-2 py-1 rounded-lg text-[11px] font-num font-semibold cws-elevated"
                  >
                    {safeAlertIdx + 1}/{activeAlerts.length} 下一則
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('dual');
                    setDualInvestBanner(null);
                  }}
                  className="px-3 py-1.5 rounded-xl font-bold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  前往 16:00 雙幣看板
                </button>
                <button
                  type="button"
                  onClick={() => setDualInvestBanner(null)}
                  title="關閉提醒"
                  aria-label="關閉提醒"
                  className="p-1.5 rounded-lg hover:opacity-75"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {currentAlert && currentAlert.kind === 'macro' && (
            <div className="rounded-2xl px-4 py-3 cws-badge-warn flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="flex items-start gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warning)' }} />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-sm">{currentAlert.banner.title}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{currentAlert.banner.detail}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeAlerts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAlertIndex((i) => i + 1)}
                    className="px-2 py-1 rounded-lg text-[11px] font-num font-semibold cws-elevated"
                  >
                    {safeAlertIdx + 1}/{activeAlerts.length} 下一則
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMacroStaleBanner(null)}
                  title="關閉提醒"
                  aria-label="關閉提醒"
                  className="p-1.5 rounded-lg hover:opacity-75"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <TabErrorBoundary tabKey={activeTab} onResetCache={handleResetCache}>
            {activeTab === 'overview' && (
              <OverviewTab
                prices={prices}
                privacyMode={privacyMode}
                currencyPrefs={currencyPrefs}
                radarEvents={RADAR_EVENTS}
                dualInvestBanner={dualInvestBanner}
                onDismissDualBanner={() => setDualInvestBanner(null)}
                onShowDualBanner={setDualInvestBanner}
                dualJumpTick={dualJumpTick}
                alphaAnnState={alphaAnnState}
                onJumpToDual={() => setActiveTab('dual')}
                onJumpToAlpha={() => setActiveTab('alpha')}
                onJumpToWealth={(prefill) => {
                  setWealthSellPrefill(prefill || null);
                  setActiveTab('wealth');
                }}
                onJumpToMarket={(subTab) => {
                  setMarketSubTab(subTab || 'kline');
                  setActiveTab('market');
                }}
              />
            )}
            {activeTab === 'dual' && (
              <Suspense fallback={<TabLoadingSkeleton label="載入 16:00 雙幣工作台中..." />}>
                <DualTabWorkspace
                  prices={prices}
                  privacyMode={privacyMode}
                  currencyPrefs={currencyPrefs}
                  radarEvents={RADAR_EVENTS}
                  dualInvestBanner={dualInvestBanner}
                  onDismissDualBanner={() => setDualInvestBanner(null)}
                  onShowDualBanner={setDualInvestBanner}
                />
              </Suspense>
            )}
            {activeTab === 'wealth' && (
              <Suspense fallback={<TabLoadingSkeleton label="載入資產與止盈模組中..." />}>
                <WealthLedgerTab
                  prices={prices}
                  privacyMode={privacyMode}
                  currencyPrefs={currencyPrefs}
                  sellPrefill={wealthSellPrefill}
                  onClearSellPrefill={() => setWealthSellPrefill(null)}
                />
              </Suspense>
            )}
            {activeTab === 'market' && (
              <Suspense fallback={<TabLoadingSkeleton label="載入市場結構與週期模組中..." />}>
                <MarketStructureTab
                  prices={prices}
                  privacyMode={privacyMode}
                  currencyPrefs={currencyPrefs}
                  initialSubTab={marketSubTab}
                  onSubTabChange={setMarketSubTab}
                  onJumpToOverview={() => setActiveTab('overview')}
                />
              </Suspense>
            )}
            {activeTab === 'alpha' && (
              <Suspense fallback={<TabLoadingSkeleton label="載入 Alpha 記帳本模組中..." />}>
                <AlphaLedgerTab
                  privacyMode={privacyMode}
                  syncState={syncState}
                  onOpenSyncModal={() => setIsSyncModalOpen(true)}
                  currencyPrefs={currencyPrefs}
                  alertConfig={alertConfig}
                  onOpenAlertSettings={() => setOpenAlertModalTick((t) => t + 1)}
                  onTriggerAlphaBanner={setAlphaAlertBanner}
                  claimPrefill={alphaClaimPrefill}
                  onConsumeClaimPrefill={() => setAlphaClaimPrefill(null)}
                />
              </Suspense>
            )}
            {activeTab === 'buzz' && (
              <Suspense fallback={<TabLoadingSkeleton label="載入幣圈熱點與熱門賽道模組中..." />}>
                <CryptoBuzzTab privacyMode={privacyMode} initialViewMode={buzzViewMode} />
              </Suspense>
            )}
          </TabErrorBoundary>
        </main>

        <footer className="border-t py-3 px-4 text-center text-xs" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
          Crypto Wealth Studio × Alpha123 (v18 Precision Terminal) ｜ Evidence First & 深水掛單紀律 ｜ 本地資料前綴 <code className="font-num">cws_v17_*</code>
        </footer>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 cws-bottom-nav border-t grid grid-cols-6 px-1 pt-1.5 pb-1"
        aria-label="手機版主導覽"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onPointerEnter={() => TAB_PREFETCHERS[tab.id]?.().catch?.(() => {})}
              onTouchStart={() => TAB_PREFETCHERS[tab.id]?.().catch?.(() => {})}
              onClick={() => setActiveTab(tab.id)}
              className="relative flex flex-col items-center justify-center gap-0.5 min-h-[52px] py-1.5 rounded-xl text-[11px] font-semibold transition"
              style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              {active && <span className="cws-nav-pill-indicator" aria-hidden="true" />}
              <span
                className="p-1.5 rounded-xl transition"
                style={active ? { backgroundColor: 'var(--accent-soft)' } : undefined}
              >
                {Icon && <Icon className="w-4 h-4" />}
              </span>
              <span>{tab.shortLabel || tab.label}</span>
              {tab.id === 'alpha' && alphaUnreadCount > 0 && (
                <span
                  className="absolute top-1.5 right-3.5 w-2 h-2 rounded-full"
                  style={{ backgroundColor: 'var(--positive)' }}
                />
              )}
            </button>
          );
        })}
      </nav>

      <CommandPaletteModal
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        commands={commandPaletteItems}
      />

      {isSyncModalOpen && (
        <ModalErrorBoundary resetKey={isSyncModalOpen} onClose={() => setIsSyncModalOpen(false)}>
          <Suspense fallback={null}>
            <CloudSyncModal
              isOpen={isSyncModalOpen}
              onClose={() => setIsSyncModalOpen(false)}
              syncState={syncState}
              onSyncSuccess={(dir) => {
                const timeLabel = new Date().toLocaleTimeString('zh-TW', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                });
                setSyncState({
                  status: 'synced',
                  label: dir === 'downloaded' ? `已拉取 ${timeLabel}` : `已同步 ${timeLabel}`,
                });
              }}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}
    </div>
  );
}
