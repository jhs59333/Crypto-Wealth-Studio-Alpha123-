import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, Brain, Coins, LayoutDashboard } from 'lucide-react';
import HeaderAndRadar from './components/HeaderAndRadar';
import OverviewTab from './components/OverviewTab';
import MacroEtfTab from './components/MacroEtfTab';
import MultiAgentTab from './components/MultiAgentTab';
import AlphaLedgerTab from './components/AlphaLedgerTab';
import { COINS_CONFIG } from './data/marketSnapshot';

const TABS = [
  { id: 'overview', label: '總覽 × 深水掛單', icon: LayoutDashboard },
  { id: 'macro', label: '總經 × 美股 × ETF', icon: BarChart3 },
  { id: 'agents', label: '4-Agent 總經智庫', icon: Brain },
  { id: 'alpha', label: 'Alpha 每日刷量記帳本', icon: Coins },
];

const WS_NODES = [
  'wss://stream.binance.com:9443/stream?streams=',
  'wss://stream.binance.com:443/stream?streams=',
];

function buildInitialPrices() {
  try {
    const cached = localStorage.getItem('cws_v17_price_cache');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.BTC?.price) return parsed;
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

export default function App() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('cws_v17_theme') || 'forest';
  });
  const [privacyMode, setPrivacyMode] = useState(() => {
    return localStorage.getItem('cws_v17_privacy_mode') === 'true';
  });
  const [activeTab, setActiveTab] = useState(() => {
    return localStorage.getItem('cws_v17_active_tab') || 'overview';
  });
  const [prices, setPrices] = useState(buildInitialPrices);
  const [priceFlashes, setPriceFlashes] = useState({});
  const [isPaused, setIsPaused] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [streamStatus, setStreamStatus] = useState({
    mode: 'ws',
    label: 'WS 主節點連線中',
  });

  const wsRef = useRef(null);
  const pollTimerRef = useRef(null);
  const flashTimersRef = useRef({});
  const nodeIndexRef = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('cws_v17_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('cws_v17_privacy_mode', String(privacyMode));
  }, [privacyMode]);

  useEffect(() => {
    localStorage.setItem('cws_v17_active_tab', activeTab);
  }, [activeTab]);

  const applyPriceUpdate = useCallback((symbol, nextPrice, nextChange24h, source) => {
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) return;
    setPrices((prev) => {
      const prevPrice = prev[symbol]?.price ?? nextPrice;
      const dir = nextPrice > prevPrice ? 'up' : nextPrice < prevPrice ? 'down' : null;
      if (dir) {
        setPriceFlashes((f) => ({ ...f, [symbol]: dir }));
        clearTimeout(flashTimersRef.current[symbol]);
        flashTimersRef.current[symbol] = setTimeout(() => {
          setPriceFlashes((f) => {
            const copy = { ...f };
            delete copy[symbol];
            return copy;
          });
        }, 450);
      }
      const next = {
        ...prev,
        [symbol]: {
          price: nextPrice,
          change24h: Number.isFinite(nextChange24h) ? nextChange24h : prev[symbol]?.change24h ?? 0,
          source,
        },
      };
      try {
        localStorage.setItem('cws_v17_price_cache', JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, []);

  const fetchRestTickers = useCallback(async () => {
    const symbolsParam = encodeURIComponent(
      JSON.stringify(COINS_CONFIG.map((c) => c.pair))
    );
    try {
      const res = await fetch(
        `https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`
      );
      if (!res.ok) throw new Error('REST failed');
      const data = await res.json();
      if (Array.isArray(data)) {
        for (const item of data) {
          const coin = COINS_CONFIG.find((c) => c.pair === item.symbol);
          if (!coin) continue;
          applyPriceUpdate(
            coin.symbol,
            parseFloat(item.lastPrice),
            parseFloat(item.priceChangePercent),
            'rest'
          );
        }
        setStreamStatus({ mode: 'rest', label: 'REST 1s 輪詢中' });
      }
    } catch {
      setStreamStatus({ mode: 'fallback', label: '基準報價模式' });
    }
  }, [applyPriceUpdate]);

  useEffect(() => {
    const cleanup = () => {
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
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
      pollTimerRef.current = setInterval(fetchRestTickers, 1000);
    };

    const connectWs = (attemptNodeIdx) => {
      if (cancelled) return;
      const baseUrl = WS_NODES[attemptNodeIdx % WS_NODES.length];
      const nodeLabel = attemptNodeIdx % WS_NODES.length === 0 ? 'WS 主節點 (9443)' : 'WS 備援節點 (443)';
      setStreamStatus({ mode: 'ws', label: `${nodeLabel} 連線中` });

      let ws;
      try {
        ws = new WebSocket(`${baseUrl}${streams}`);
      } catch {
        startRestFallback();
        return;
      }
      wsRef.current = ws;

      const connectTimeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
        }
      }, 4500);

      ws.onopen = () => {
        clearTimeout(connectTimeout);
        if (cancelled) return;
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
          applyPriceUpdate(coin.symbol, last, pct, 'ws');
        } catch {
          // ignore malformed ticker frame
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        if (cancelled) return;
        if (attemptNodeIdx < 1) {
          nodeIndexRef.current = attemptNodeIdx + 1;
          connectWs(attemptNodeIdx + 1);
        } else {
          startRestFallback();
        }
      };
    };

    // Initial REST snapshot for immediate 24h % accuracy + WebSocket 1s stream
    fetchRestTickers();
    connectWs(nodeIndexRef.current % WS_NODES.length);

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [isPaused, reconnectTick, applyPriceUpdate, fetchRestTickers]);

  const handleTogglePause = () => setIsPaused((p) => !p);

  const handleReconnect = () => {
    nodeIndexRef.current = (nodeIndexRef.current + 1) % WS_NODES.length;
    setIsPaused(false);
    setReconnectTick((t) => t + 1);
  };

  const handleResetCache = () => {
    localStorage.removeItem('cws_v17_price_cache');
    localStorage.removeItem('cws_v17_news_date');
    localStorage.removeItem('cws_v17_live_news_cache');
    const fresh = {};
    for (const c of COINS_CONFIG) {
      fresh[c.symbol] = {
        price: c.fallbackPrice,
        change24h: c.fallbackChange24h,
        source: 'baseline',
      };
    }
    setPrices(fresh);
    handleReconnect();
  };

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderAndRadar
        theme={theme}
        setTheme={setTheme}
        privacyMode={privacyMode}
        setPrivacyMode={setPrivacyMode}
        prices={prices}
        priceFlashes={priceFlashes}
        streamStatus={streamStatus}
        isPaused={isPaused}
        onTogglePause={handleTogglePause}
        onReconnect={handleReconnect}
        onResetCache={handleResetCache}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tabs={TABS}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-5">
        {activeTab === 'overview' && <OverviewTab prices={prices} privacyMode={privacyMode} />}
        {activeTab === 'macro' && <MacroEtfTab />}
        {activeTab === 'agents' && <MultiAgentTab />}
        {activeTab === 'alpha' && <AlphaLedgerTab privacyMode={privacyMode} />}
      </main>

      <footer className="border-t py-3 text-center text-xs" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
        Crypto Wealth Studio × Alpha123 (v17 旗艦整合版) ｜ 嚴守 Evidence First 與深水掛單紀律 ｜ 本地資料持久化前綴 <code className="font-num">cws_v17_*</code>
      </footer>
    </div>
  );
}
