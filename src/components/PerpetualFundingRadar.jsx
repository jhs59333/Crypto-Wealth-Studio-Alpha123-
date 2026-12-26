import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, RefreshCw } from 'lucide-react';
import { COINS_CONFIG } from '../data/marketSnapshot';
import { FORCE_REALTIME_SYNC_EVENT } from '../utils/realtimeBus';
import {
  BINANCE_MARK_PRICE_WS_URL,
  DERIV_ALL_AT_KEY,
  DERIV_ALL_CACHE_KEY,
  fetchBinanceFuturesDirectSnapshot,
  fetchOkxDirectFallbackSnapshot,
  fmtClockWithSeconds,
  formatFundingCountdown,
  mergeWsMarkPriceIntoCoin,
  parseBinanceMarkPriceWsMessage,
  toFiniteNumberOrNull,
} from '../utils/derivativesRealtime';

const REST_POLL_LIVE_MS = 30 * 1000;
const REST_POLL_FALLBACK_MS = 10 * 1000;
const CACHE_WRITE_INTERVAL_MS = 15 * 1000;

function fmtCompactUsd(val) {
  const n = toFiniteNumberOrNull(val);
  if (n === null || n <= 0) return '—';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function getRiskStyle(risk) {
  const tone = risk?.tone || 'muted';
  if (tone === 'negative') {
    return { color: 'var(--negative)', bg: 'rgba(244, 63, 94, 0.14)', border: 'rgba(244, 63, 94, 0.35)' };
  }
  if (tone === 'positive') {
    return { color: 'var(--positive)', bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.35)' };
  }
  if (tone === 'info') {
    return { color: 'var(--info)', bg: 'var(--accent-soft)', border: 'var(--border-subtle)' };
  }
  return { color: 'var(--text-muted)', bg: 'var(--bg-elevated)', border: 'var(--border-subtle)' };
}

function readCachedSnapshot() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DERIV_ALL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.coins || Object.keys(parsed.coins).length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedSnapshot(payload, atMs = Date.now()) {
  try {
    if (typeof localStorage === 'undefined' || !payload?.coins) return;
    localStorage.setItem(DERIV_ALL_CACHE_KEY, JSON.stringify(payload));
    localStorage.setItem(DERIV_ALL_AT_KEY, String(atMs));
  } catch {
    // ignore storage quota errors
  }
}

function PerpetualFundingRadar({ syncTrigger = 0 }) {
  const [derivatives, setDerivatives] = useState(() => readCachedSnapshot());
  const [wsState, setWsState] = useState('connecting'); // 'connecting' | 'live' | 'reconnecting' | 'polling'
  const [lastSyncMs, setLastSyncMs] = useState(() => {
    try {
      const at = Number(localStorage.getItem(DERIV_ALL_AT_KEY) || '0');
      return Number.isFinite(at) && at > 0 ? at : 0;
    } catch {
      return 0;
    }
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const mountedRef = useRef(true);
  const wsRef = useRef(null);
  const wsPendingRef = useRef({});
  const intervalMapRef = useRef({});
  const wsStateRef = useRef(wsState);
  wsStateRef.current = wsState;
  const lastCacheWriteRef = useRef(0);
  const reconnectTimerRef = useRef(null);
  const connectTimeoutRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const inflightSyncRef = useRef(false);
  const syncSeqRef = useRef(0);

  const syncRestSnapshot = useCallback(async (force = false) => {
    if (inflightSyncRef.current && !force) return;
    inflightSyncRef.current = true;
    const seq = ++syncSeqRef.current;
    setSyncing(true);
    try {
      let json = null;

      // 1. Primary: Browser-direct Binance USDS-M Futures REST (zero proxy delay, matches Binance UI)
      try {
        json = await fetchBinanceFuturesDirectSnapshot();
      } catch {
        // fallback below
      }

      // 2. Secondary: Vercel API route (Binance primary -> OKX fallback)
      if (!json) {
        try {
          const url = `/api/derivatives-live?scope=all${force ? '&force=1' : ''}`;
          const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const parsed = await res.json();
            if (parsed?.coins && Object.keys(parsed.coins).length > 0) {
              json = parsed;
            }
          }
        } catch {
          // fallback below
        }
      }

      // 3. Tertiary: OKX public REST direct
      if (!json) {
        json = await fetchOkxDirectFallbackSnapshot();
      }

      if (!mountedRef.current || seq !== syncSeqRef.current || !json?.coins) return;

      // Update per-symbol funding interval map (e.g. ONDO 4H vs BTC/ETH/ADA/HBAR/LINK 8H)
      const nextIntervals = { ...intervalMapRef.current };
      for (const [sym, coin] of Object.entries(json.coins)) {
        const iv = toFiniteNumberOrNull(coin?.fundingIntervalHours);
        if (iv !== null && iv > 0) nextIntervals[sym] = iv;
      }
      intervalMapRef.current = nextIntervals;

      const syncAt = Date.now();
      setDerivatives((prev) => {
        const prevCoins = prev?.coins || {};
        const mergedCoins = { ...prevCoins };
        for (const [sym, freshCoin] of Object.entries(json.coins)) {
          const prevCoin = prevCoins[sym];
          // Preserve slightly newer WS funding tick if REST snapshot arrived right after a WS frame
          const keepNewerWsRate =
            prevCoin?.provider === 'Binance Futures WS' &&
            Number(prevCoin?.updatedAtMs || 0) > syncAt - 2500 &&
            toFiniteNumberOrNull(prevCoin?.fundingRatePct) !== null &&
            String(freshCoin?.provider || '').includes('Binance');

          if (keepNewerWsRate) {
            mergedCoins[sym] = {
              ...freshCoin,
              provider: prevCoin.provider,
              fundingRatePct: prevCoin.fundingRatePct,
              annualizedPct: prevCoin.annualizedPct,
              markPrice: prevCoin.markPrice ?? freshCoin.markPrice,
              nextFundingTimeMs: prevCoin.nextFundingTimeMs ?? freshCoin.nextFundingTimeMs,
              nextFundingTime: prevCoin.nextFundingTime || freshCoin.nextFundingTime,
              updatedAtMs: prevCoin.updatedAtMs,
              risk: prevCoin.risk,
            };
          } else {
            mergedCoins[sym] = freshCoin;
          }
        }

        const nextPayload = {
          ...json,
          coins: mergedCoins,
        };
        writeCachedSnapshot(nextPayload, syncAt);
        lastCacheWriteRef.current = syncAt;
        return nextPayload;
      });

      setLastSyncMs(syncAt);
      setErrorMsg('');
      if (wsStateRef.current !== 'live') {
        setWsState('polling');
      }
    } catch {
      if (mountedRef.current && seq === syncSeqRef.current) {
        setErrorMsg('永續合約即時端點暫時無回應');
      }
    } finally {
      if (seq === syncSeqRef.current) {
        inflightSyncRef.current = false;
        if (mountedRef.current) setSyncing(false);
      }
    }
  }, []);

  const connectMarkPriceWs = useCallback(() => {
    if (!mountedRef.current || typeof WebSocket === 'undefined') return;

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (connectTimeoutRef.current) {
      clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }

    const prevWs = wsRef.current;
    if (prevWs && (prevWs.readyState === WebSocket.OPEN || prevWs.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      setWsState((prev) => (prev === 'live' ? 'live' : 'connecting'));
      const ws = new WebSocket(BINANCE_MARK_PRICE_WS_URL);
      wsRef.current = ws;

      connectTimeoutRef.current = setTimeout(() => {
        connectTimeoutRef.current = null;
        if (ws.readyState !== WebSocket.OPEN) {
          try {
            ws.close();
          } catch {
            // ignore close error
          }
        }
      }, 6000);

      ws.onopen = () => {
        if (connectTimeoutRef.current) {
          clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        if (!mountedRef.current) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;
        const parsed = parseBinanceMarkPriceWsMessage(event?.data);
        if (!parsed) return;
        wsPendingRef.current[parsed.symbol] = parsed;
        if (wsStateRef.current !== 'live') {
          setWsState('live');
          setErrorMsg('');
        }
      };

      const scheduleReconnect = () => {
        if (connectTimeoutRef.current) {
          clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        if (!mountedRef.current) return;
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = attempt + 1;
        const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(attempt, 4)));
        setWsState('reconnecting');
        if (!reconnectTimerRef.current) {
          reconnectTimerRef.current = setTimeout(() => {
            reconnectTimerRef.current = null;
            connectMarkPriceWs();
          }, delayMs);
        }
      };

      ws.onerror = () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          try {
            ws.close();
          } catch {
            // ignore close error
          }
        }
      };

      ws.onclose = scheduleReconnect;
    } catch {
      setWsState('polling');
    }
  }, []);

  // Lifecycle: initial REST snapshot + 1s Binance Futures WebSocket
  useEffect(() => {
    mountedRef.current = true;
    syncRestSnapshot(true);
    connectMarkPriceWs();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (connectTimeoutRef.current) {
        clearTimeout(connectTimeoutRef.current);
        connectTimeoutRef.current = null;
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // ignore close error
        }
      }
    };
  }, [syncRestSnapshot, connectMarkPriceWs]);

  // Respond to parent manual refresh trigger without lifting 1s state
  useEffect(() => {
    if (syncTrigger > 0) {
      syncRestSnapshot(true);
      connectMarkPriceWs();
    }
  }, [syncTrigger, syncRestSnapshot, connectMarkPriceWs]);

  // Single 1-second loop: drives live settlement countdowns AND flushes batched 1s WS ticks
  useEffect(() => {
    const timer = setInterval(() => {
      const currentMs = Date.now();
      setNowMs(currentMs);

      const pending = wsPendingRef.current;
      const keys = Object.keys(pending);
      if (keys.length === 0) return;

      wsPendingRef.current = {};
      setDerivatives((prev) => {
        const prevCoins = prev?.coins || {};
        const nextCoins = { ...prevCoins };
        for (const sym of keys) {
          nextCoins[sym] = mergeWsMarkPriceIntoCoin(
            prevCoins[sym],
            pending[sym],
            intervalMapRef.current
          );
        }
        const nextPayload = {
          ok: true,
          scope: 'all',
          fetchedAt: new Date(currentMs).toISOString(),
          sources: ['Binance Futures WS'],
          coins: nextCoins,
        };
        if (currentMs - lastCacheWriteRef.current >= CACHE_WRITE_INTERVAL_MS) {
          writeCachedSnapshot(nextPayload, currentMs);
          lastCacheWriteRef.current = currentMs;
        }
        return nextPayload;
      });
      setLastSyncMs(currentMs);
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Adaptive REST refresh for OI, Long/Short ratio, and fundingIntervalHours (30s live / 10s fallback)
  useEffect(() => {
    const pollMs = wsState === 'live' ? REST_POLL_LIVE_MS : REST_POLL_FALLBACK_MS;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncRestSnapshot(false);
    }, pollMs);
    return () => clearInterval(timer);
  }, [wsState, syncRestSnapshot]);

  // Instant sync & WS recovery when tab becomes visible again
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncRestSnapshot(false);
        connectMarkPriceWs();
      }
    };
    const onForceSync = () => {
      syncRestSnapshot(true);
      connectMarkPriceWs();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [syncRestSnapshot, connectMarkPriceWs]);

  const clockLabel = fmtClockWithSeconds(lastSyncMs);
  const primaryCoin = derivatives?.coins?.BTC || derivatives?.coins?.ETH || null;
  const activeProviderLabel =
    wsState === 'live'
      ? 'Binance Futures WS (1s)'
      : primaryCoin?.provider || (derivatives?.sources?.length ? derivatives.sources[0] : 'Binance Futures');

  const isStreamingLive = wsState === 'live';

  return (
    <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
            <Flame className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            6 幣永續合約風控雷達
          </h3>
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            即時每秒串流 Binance 永續資金費率、動態年化成本、未平倉量 (OI)、多空帳戶比與結算倒數，對齊交易所實盤面板。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-num border"
            style={{
              backgroundColor: isStreamingLive ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-elevated)',
              borderColor: isStreamingLive ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-subtle)',
              color: isStreamingLive ? 'var(--positive)' : 'var(--text-muted)',
            }}
          >
            <span className="relative flex h-2 w-2">
              {isStreamingLive && (
                <span
                  className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                  style={{ backgroundColor: 'var(--positive)' }}
                />
              )}
              <span
                className="relative inline-flex rounded-full h-2 w-2"
                style={{
                  backgroundColor: isStreamingLive
                    ? 'var(--positive)'
                    : errorMsg
                    ? 'var(--negative)'
                    : 'var(--warning)',
                }}
              />
            </span>
            <span>
              {errorMsg
                ? errorMsg
                : isStreamingLive
                ? `即時串流 1s · ${activeProviderLabel}${clockLabel ? ` · ${clockLabel}` : ''}`
                : clockLabel
                ? `即時輪詢 (${wsState === 'reconnecting' ? '重連 WS 中' : '10s'}) · ${activeProviderLabel} · ${clockLabel}`
                : '連線 Binance 永續串流中...'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              syncRestSnapshot(true);
              connectMarkPriceWs();
            }}
            disabled={syncing}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
            立即同步
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {COINS_CONFIG.map((cfg) => {
          const d = derivatives?.coins?.[cfg.symbol] || null;
          const riskStyle = getRiskStyle(d?.risk);
          const fr = toFiniteNumberOrNull(d?.fundingRatePct);
          const ann = toFiniteNumberOrNull(d?.annualizedPct);
          const oiUsd = toFiniteNumberOrNull(d?.openInterestUsd);
          const lsr = toFiniteNumberOrNull(d?.longShortRatio);
          const intervalHours = toFiniteNumberOrNull(d?.fundingIntervalHours) || 8;
          const isBinance = String(d?.provider || 'Binance Futures').includes('Binance');
          const pairTitle = isBinance ? `${cfg.symbol}USDT 永續` : `${cfg.symbol}-USDT-SWAP`;
          const countdown = formatFundingCountdown(d?.nextFundingTimeMs, nowMs);

          return (
            <div key={cfg.symbol} className="cws-card rounded-2xl p-4 space-y-2.5 text-xs transition hover:opacity-95">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-sm">{pairTitle}</span>
                  <div className="text-[10px] font-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {d?.provider || 'Binance Futures'} · 結算倒數 {countdown}
                  </div>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0"
                  style={{
                    color: riskStyle.color,
                    backgroundColor: riskStyle.bg,
                    borderColor: riskStyle.border,
                  }}
                >
                  {d?.risk?.label || '數據不足'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="cws-elevated rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    資金費率 ({intervalHours}H)
                  </div>
                  <div
                    className="font-num font-bold text-sm mt-0.5"
                    style={{
                      color:
                        fr === null
                          ? 'var(--text-muted)'
                          : fr < 0
                          ? 'var(--positive)'
                          : fr >= 0.03
                          ? 'var(--negative)'
                          : 'var(--text-primary)',
                    }}
                  >
                    {fr !== null ? `${fr >= 0 ? '+' : ''}${fr.toFixed(4)}%` : '—'}
                  </div>
                </div>

                <div className="cws-elevated rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>年化資金費率</div>
                  <div className="font-num font-bold text-sm mt-0.5">
                    {ann !== null ? `${ann >= 0 ? '+' : ''}${ann.toFixed(2)}%` : '—'}
                  </div>
                </div>

                <div className="cws-elevated rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>未平倉量 (OI)</div>
                  <div className="font-num font-bold text-sm mt-0.5">
                    {fmtCompactUsd(oiUsd)}
                  </div>
                </div>

                <div className="cws-elevated rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>多空帳戶比</div>
                  <div className="font-num font-bold text-sm mt-0.5">
                    {lsr !== null ? lsr.toFixed(2) : '—'}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default React.memo(PerpetualFundingRadar);
