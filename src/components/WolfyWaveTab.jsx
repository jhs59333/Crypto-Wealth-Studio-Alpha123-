import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  Waves,
} from 'lucide-react';
import { COINS_CONFIG } from '../data/marketSnapshot';
import { CLOUD_APPLIED_EVENT } from '../utils/gistSync';
import { isLivePriceSource } from '../utils/dualInvestEngine';
import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from '../utils/portfolioStore';
import { FORCE_REALTIME_SYNC_EVENT, isPageVisible } from '../utils/realtimeBus';
import {
  BLOCK_BUCKETS,
  BEAR_BLOCKS,
  CYCLE_BLOCKS,
  HALF_BULL_BLOCKS,
  WOLFY_HISTORICAL_CYCLES,
  WOLFY_LINKS,
  buildWolfyChartSeries,
  computeCycleEchoes,
  computeWolfyWave,
  estimateFallbackTipHeight,
  getWwiColor,
  heightToTimestampMs,
  timestampMsToHeight,
} from '../utils/wolfyWaveEngine';

const WOLFY_CACHE_KEY = 'cws_v17_wolfy_wave_cache';
const WOLFY_CACHE_VERSION = 2;
const TIP_TTL_MS = 30 * 1000;
const CANDLES_TTL_MS = 3 * 60 * 1000;

const CHART_RANGES = [
  { id: 'all', label: '全歷史 (2011–2030)', minH: 105000, maxH: 1181250 },
  { id: 'c1', label: '第 1 輪 (11–15)', minH: 105000, maxH: 360000 },
  { id: 'c2', label: '第 2 輪 (15–19)', minH: 330000, maxH: 575000 },
  { id: 'c3', label: '第 3 輪 (18–23)', minH: 540000, maxH: 785000 },
  { id: 'c4_5', label: '第 4–5 輪實戰 (22–30)', minH: 745000, maxH: 1181250 },
];

const BUCKET_OPTIONS = [
  { id: 'day', label: '日 144塊', size: BLOCK_BUCKETS.day },
  { id: 'week', label: '週 1,008塊', size: BLOCK_BUCKETS.week },
  { id: 'month', label: '月 4,368塊', size: BLOCK_BUCKETS.month },
];

const SIMULATOR_PRESETS = [
  { id: 'live', label: '今日實盤', height: null },
  { id: 'h4', label: '第4次減半 840k', height: 840000 },
  { id: 'p4', label: '第4輪理論牛頂 918.75k', height: 918750 },
  { id: 'b4', label: '第4輪理論熊底 971.25k', height: 971250 },
  { id: 'h5', label: '第5次減半 1,050k', height: 1050000 },
  { id: 'p5', label: '第5輪理論牛頂 1,128.75k', height: 1128750 },
];

function createEmptyLiveState() {
  return {
    version: WOLFY_CACHE_VERSION,
    tipHeight: null,
    tipTimestampMs: Date.now(),
    tipProvider: null,
    tipFetchedMs: 0,
    candles: [],
    candleProvider: null,
    candleGranularity: null,
    candlesFetchedMs: 0,
  };
}

function readWolfyCache() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(WOLFY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== WOLFY_CACHE_VERSION) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeWolfyCache(payload) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      WOLFY_CACHE_KEY,
      JSON.stringify({ ...payload, version: WOLFY_CACHE_VERSION })
    );
  } catch {
    // ignore storage quota errors
  }
}

function dedupeAndSort(rows) {
  const byTs = new Map();
  for (const r of rows) {
    if (r && Number.isFinite(r.ts) && r.close > 0 && r.high > 0 && r.low > 0) {
      byTs.set(r.ts, r);
    }
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

async function fetchDirectTipHeight() {
  const blockApis = [
    { url: 'https://mempool.space/api/blocks', name: 'mempool.space' },
    { url: 'https://blockstream.info/api/blocks', name: 'blockstream.info' },
  ];
  for (const src of blockApis) {
    try {
      const res = await fetch(src.url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const blocks = await res.json();
        const top = Array.isArray(blocks) ? blocks[0] : null;
        const h = Number(top?.height);
        const tsSec = Number(top?.timestamp);
        if (Number.isFinite(h) && h > 800000) {
          return {
            tipHeight: Math.floor(h),
            tipTimestampMs: Number.isFinite(tsSec) && tsSec > 0 ? tsSec * 1000 : Date.now(),
            tipProvider: `${src.name} Direct`,
          };
        }
      }
    } catch {
      // try next
    }
  }

  const textApis = [
    { url: 'https://mempool.space/api/blocks/tip/height', name: 'mempool.space' },
    { url: 'https://blockstream.info/api/blocks/tip/height', name: 'blockstream.info' },
  ];
  for (const src of textApis) {
    try {
      const res = await fetch(src.url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const n = Number((await res.text()).trim());
        if (Number.isFinite(n) && n > 800000) {
          return {
            tipHeight: Math.floor(n),
            tipTimestampMs: Date.now(),
            tipProvider: `${src.name} Direct`,
          };
        }
      }
    } catch {
      // try next
    }
  }

  return { tipHeight: null, tipTimestampMs: null, tipProvider: null };
}

async function fetchDirectBitstampDaily() {
  const startSec = 1356998400; // 2013-01-01T00:00:00Z
  const nowSec = Math.floor(Date.now() / 1000);
  const chunkSpanSec = 1000 * 86400;
  const chunks = [];
  for (let s = startSec; s < nowSec; s += chunkSpanSec) {
    chunks.push({ start: s, end: Math.min(nowSec, s + chunkSpanSec - 1) });
  }

  const results = await Promise.allSettled(
    chunks.map(async ({ start, end }) => {
      const url = `https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=${start}&end=${end}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`Bitstamp HTTP ${res.status}`);
      const json = await res.json();
      const rows = json?.data?.ohlc;
      if (!Array.isArray(rows)) return [];
      return rows.map((r) => ({
        ts: Number(r.timestamp) * 1000,
        open: Number(r.open),
        high: Number(r.high),
        low: Number(r.low),
        close: Number(r.close),
      }));
    })
  );

  const collected = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) collected.push(...r.value);
  }
  const parsed = dedupeAndSort(collected);
  if (parsed.length < 200) throw new Error('Bitstamp Direct insufficient');
  return { candles: parsed, candleProvider: 'Bitstamp Direct', candleGranularity: '1d' };
}

async function fetchDirectCoinbaseDaily() {
  const startSec = Math.floor(Date.parse('2015-07-20T00:00:00Z') / 1000);
  const nowSec = Math.floor(Date.now() / 1000);
  const chunkSpanSec = 300 * 86400;
  const slices = [];
  for (let s = startSec; s < nowSec; s += chunkSpanSec) {
    slices.push({
      startIso: new Date(s * 1000).toISOString(),
      endIso: new Date(Math.min(nowSec, s + chunkSpanSec) * 1000).toISOString(),
    });
  }

  const collected = [];
  for (let i = 0; i < slices.length; i += 4) {
    const batch = slices.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map(async ({ startIso, endIso }) => {
        const url = `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
        if (!res.ok) throw new Error(`Coinbase HTTP ${res.status}`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return [];
        // Coinbase format: [timeSec, low, high, open, close, volume]
        return rows.map((r) => ({
          ts: Number(r[0]) * 1000,
          open: Number(r[3]),
          high: Number(r[2]),
          low: Number(r[1]),
          close: Number(r[4]),
        }));
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) collected.push(...r.value);
    }
  }

  const parsed = dedupeAndSort(collected);
  if (parsed.length < 100) throw new Error('Coinbase Direct insufficient');
  return { candles: parsed, candleProvider: 'Coinbase Direct', candleGranularity: '1d' };
}

async function fetchDirectBinanceWeekly() {
  const res = await fetch(
    'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1w&limit=1000',
    { signal: AbortSignal.timeout(5500) }
  );
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Binance empty');
  const parsed = dedupeAndSort(
    rows.map((r) => ({
      ts: Number(r[0]),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
    }))
  );
  if (parsed.length === 0) throw new Error('Binance invalid');
  return { candles: parsed, candleProvider: 'Binance Direct', candleGranularity: '1w' };
}

async function fetchDirectCandles() {
  try {
    return await fetchDirectBitstampDaily();
  } catch {
    // fallback Coinbase
  }
  try {
    return await fetchDirectCoinbaseDaily();
  } catch {
    // fallback Binance
  }
  try {
    return await fetchDirectBinanceWeekly();
  } catch {
    return { candles: [], candleProvider: null, candleGranularity: null };
  }
}

async function fetchDirectBrowserFallback({ needTip, needCandles }) {
  const [tipMeta, candleMeta] = await Promise.all([
    needTip ? fetchDirectTipHeight() : Promise.resolve({ tipHeight: null, tipTimestampMs: null, tipProvider: null }),
    needCandles ? fetchDirectCandles() : Promise.resolve({ candles: [], candleProvider: null, candleGranularity: null }),
  ]);

  return {
    tipHeight: tipMeta.tipHeight,
    tipTimestampMs: tipMeta.tipTimestampMs,
    tipProvider: tipMeta.tipProvider,
    candles: candleMeta.candles,
    candleProvider: candleMeta.candleProvider,
    candleGranularity: candleMeta.candleGranularity,
  };
}

function formatPriceAxis(val) {
  if (!Number.isFinite(val) || val <= 0) return '$0';
  if (val >= 1000) return `$${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}K`;
  if (val >= 1) return `$${val.toFixed(0)}`;
  return `$${val.toFixed(2)}`;
}

function formatBlockLabel(h) {
  if (h >= 1000000) return `${(h / 1000000).toFixed(2)}M`;
  return `${Math.round(h / 1000)}K`;
}

export default function WolfyWaveTab({ prices, privacyMode }) {
  const [liveData, setLiveData] = useState(() => readWolfyCache() || createEmptyLiveState());
  const [loading, setLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  // Chart Display States
  const [chartMode, setChartMode] = useState('wave'); // 'wave' | 'candles' | 'line'
  const [scaleMode, setScaleMode] = useState('log'); // 'log' | 'linear'
  const [bucketKey, setBucketKey] = useState('week'); // 'day' | 'week' | 'month'
  const [rangeId, setRangeId] = useState('all');
  const [showBgBands, setShowBgBands] = useState(true);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showCycleEcho, setShowCycleEcho] = useState(true);
  const [showAvgCost, setShowAvgCost] = useState(true);
  const [hoverHeight, setHoverHeight] = useState(null);

  // Simulator state (null = tracks live tip)
  const [simHeightOverride, setSimHeightOverride] = useState(null);
  const [simInputText, setSimInputText] = useState('');
  const [showTheoryDrawer, setShowTheoryDrawer] = useState(false);

  const svgPriceRef = useRef(null);
  const svgWwiRef = useRef(null);

  const btcFallback = useMemo(
    () => Number(COINS_CONFIG.find((c) => c.symbol === 'BTC')?.fallbackPrice || 59300),
    []
  );
  const verifiedLiveBtcSpot =
    Number(prices?.BTC?.price) > 0 && isLivePriceSource(prices?.BTC?.source) && prices?.BTC?.source !== 'fallback'
      ? Number(prices.BTC.price)
      : null;

  const [portfolio, setPortfolio] = useState(readPortfolioState);
  useEffect(() => {
    const syncPortfolio = () => setPortfolio(readPortfolioState());
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncPortfolio);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncPortfolio);
    };
  }, []);
  const btcAvgCost = Number(portfolio?.positions?.BTC?.avgPrice || 0);

  const refreshInflightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshLive = useCallback(async (force = false) => {
    if (refreshInflightRef.current && !force) return;
    const cached = readWolfyCache();
    const now = Date.now();
    const tipFresh = Boolean(
      cached?.tipHeight > 0 && cached?.tipFetchedMs > 0 && now - cached.tipFetchedMs < TIP_TTL_MS
    );
    const candlesFresh = Boolean(
      Array.isArray(cached?.candles) &&
        cached.candles.length >= 20 &&
        cached?.candlesFetchedMs > 0 &&
        now - cached.candlesFetchedMs < CANDLES_TTL_MS
    );

    if (!force && tipFresh && candlesFresh) {
      if (mountedRef.current) setLiveData(cached);
      return;
    }

    refreshInflightRef.current = true;
    if (mountedRef.current) setLoading(true);
    try {
      let nextTipHeight = cached?.tipHeight || null;
      let nextTipTsMs = cached?.tipTimestampMs || Date.now();
      let nextTipProvider = cached?.tipProvider || null;
      let nextTipFetchedMs = cached?.tipFetchedMs || 0;

      let nextCandles = Array.isArray(cached?.candles) ? cached.candles : [];
      let nextCandleProvider = cached?.candleProvider || null;
      let nextCandleGranularity = cached?.candleGranularity || null;
      let nextCandlesFetchedMs = cached?.candlesFetchedMs || 0;

      try {
        const res = await fetch(`/api/wolfy-wave-live${force ? '?force=1' : ''}`, {
          signal: AbortSignal.timeout(7500),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          const apiNow = Date.now();
          if (Number(json?.tipHeight) > 0) {
            nextTipHeight = Math.floor(Number(json.tipHeight));
            nextTipTsMs = Number(json.tipTimestampMs) || apiNow;
            nextTipProvider = json.tipProvider || 'API';
            nextTipFetchedMs = apiNow;
          }
          if (Array.isArray(json?.candles) && json.candles.length >= 20) {
            nextCandles = json.candles;
            nextCandleProvider = json.candleProvider || 'API';
            nextCandleGranularity = json.candleGranularity || null;
            nextCandlesFetchedMs = apiNow;
          }
        }
      } catch {
        // fallback to direct browser endpoints
      }

      const needTip = !(nextTipHeight > 0) || (force && nextTipFetchedMs < now);
      const needCandles =
        !(nextCandles.length >= 20) || (nextCandlesFetchedMs < now && (force || !candlesFresh));
      if (needTip || needCandles) {
        const fb = await fetchDirectBrowserFallback({ needTip, needCandles });
        const fbNow = Date.now();
        if (needTip && fb.tipHeight > 0) {
          nextTipHeight = fb.tipHeight;
          nextTipTsMs = fb.tipTimestampMs || fbNow;
          nextTipProvider = fb.tipProvider || 'Direct';
          nextTipFetchedMs = fbNow;
        }
        if (needCandles && Array.isArray(fb.candles) && fb.candles.length >= 20) {
          nextCandles = fb.candles;
          nextCandleProvider = fb.candleProvider || 'Direct';
          nextCandleGranularity = fb.candleGranularity || null;
          nextCandlesFetchedMs = fbNow;
        }
      }

      const applyCached = (prev) => {
        const prevTip = Number(prev?.tipHeight || 0);
        const mergedTip = Math.max(prevTip, Number(nextTipHeight || 0)) || null;
        const keepPrevTipMeta = prevTip > Number(nextTipHeight || 0) && prev?.tipProvider;
        const updated = {
          version: WOLFY_CACHE_VERSION,
          tipHeight: mergedTip,
          tipTimestampMs: keepPrevTipMeta ? prev.tipTimestampMs : nextTipTsMs,
          tipProvider: keepPrevTipMeta ? prev.tipProvider : nextTipProvider,
          tipFetchedMs: keepPrevTipMeta ? prev.tipFetchedMs : nextTipFetchedMs,
          candles: nextCandles,
          candleProvider: nextCandleProvider,
          candleGranularity: nextCandleGranularity,
          candlesFetchedMs: nextCandlesFetchedMs,
        };
        writeWolfyCache(updated);
        return updated;
      };

      if (mountedRef.current) {
        setLiveData(applyCached);
      } else {
        applyCached(cached);
      }
    } finally {
      refreshInflightRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshLive(false);
    const pollId = setInterval(() => {
      if (isPageVisible()) {
        refreshLive(false);
      }
    }, 30 * 1000);
    const onVisible = () => {
      if (isPageVisible()) {
        refreshLive(false);
      }
    };
    const onForceSync = () => {
      refreshLive(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    return () => {
      clearInterval(pollId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    };
  }, [refreshLive]);

  // Live mempool.space WebSocket with capped exponential backoff; updates ONLY tip fields (preserves candlesFetchedMs)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return undefined;
    let ws = null;
    let retryTimer = null;
    let closed = false;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket('wss://mempool.space/api/v1/ws');
        ws.onopen = () => {
          if (closed) return;
          attempt = 0;
          setWsConnected(true);
          try {
            ws.send(JSON.stringify({ action: 'want', data: ['blocks'] }));
          } catch {
            // ignore send errors
          }
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            const h = Number(msg?.block?.height);
            const blockTsSec = Number(msg?.block?.timestamp);
            if (Number.isFinite(h) && h > 800000) {
              const nowMs = Date.now();
              const resolvedTs =
                Number.isFinite(blockTsSec) && blockTsSec > 0 ? blockTsSec * 1000 : nowMs;
              setLiveData((prev) => {
                const updated = {
                  ...prev,
                  version: WOLFY_CACHE_VERSION,
                  tipHeight: Math.max(Number(prev?.tipHeight || 0), Math.floor(h)),
                  tipTimestampMs: resolvedTs,
                  tipProvider: 'mempool.space WS',
                  tipFetchedMs: nowMs,
                };
                writeWolfyCache(updated);
                return updated;
              });
            }
          } catch {
            // ignore malformed WS frames
          }
        };
        ws.onerror = () => {
          if (!closed) setWsConnected(false);
        };
        ws.onclose = () => {
          if (closed) return;
          setWsConnected(false);
          if (attempt < 5) {
            const delayMs = Math.min(30000, 3000 * 2 ** attempt);
            attempt += 1;
            retryTimer = setTimeout(connect, delayMs);
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      try {
        if (ws) {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          if (ws.readyState < 2) ws.close();
          ws = null;
        }
      } catch {
        // ignore
      }
    };
  }, []);

  const isTipEstimated = !(Number(liveData?.tipHeight) > 0);
  const tipHeight = !isTipEstimated
    ? Number(liveData.tipHeight)
    : estimateFallbackTipHeight();
  const liveAnchor = useMemo(
    () => ({ height: tipHeight, tsMs: Number(liveData?.tipTimestampMs) || Date.now() }),
    [tipHeight, liveData?.tipTimestampMs]
  );

  const liveWave = useMemo(() => computeWolfyWave(tipHeight, liveAnchor), [tipHeight, liveAnchor]);
  const simHeight = simHeightOverride !== null ? simHeightOverride : tipHeight;
  const simWave = useMemo(() => computeWolfyWave(simHeight, liveAnchor), [simHeight, liveAnchor]);

  useEffect(() => {
    setSimInputText(String(simHeight));
  }, [simHeight]);

  const bucketSize = BLOCK_BUCKETS[bucketKey] || BLOCK_BUCKETS.week;
  const series = useMemo(
    () =>
      buildWolfyChartSeries(liveData?.candles || [], liveAnchor, verifiedLiveBtcSpot, {
        bucketSize,
        candleGranularity: liveData?.candleGranularity || null,
      }),
    [liveData?.candles, liveData?.candleGranularity, liveAnchor, verifiedLiveBtcSpot, bucketSize]
  );

  const isCandlesDegraded = series.isDegraded;
  const displayBtcSpot =
    verifiedLiveBtcSpot ||
    (series.pricePoints.length > 0 ? series.pricePoints[series.pricePoints.length - 1].close : null) ||
    btcFallback;

  const rangeBounds = useMemo(
    () => CHART_RANGES.find((r) => r.id === rangeId) || CHART_RANGES[0],
    [rangeId]
  );

  const activeEchoTargetHeight = hoverHeight !== null ? hoverHeight : tipHeight;
  const cycleEchoes = useMemo(
    () =>
      computeCycleEchoes(
        activeEchoTargetHeight,
        series.pricePoints,
        liveAnchor,
        Math.max(4500, bucketSize * 2)
      ),
    [activeEchoTargetHeight, series.pricePoints, liveAnchor, bucketSize]
  );

  // Compute SVG geometry for synchronized dual-pane charts (Price + WWI)
  const chartGeom = useMemo(() => {
    const W = 960;
    const H_PRICE = 310;
    const H_WWI = 135;
    const PAD = { left: 54, right: 20, top: 18, bottom: 24 };
    const plotW = W - PAD.left - PAD.right;
    const plotHPrice = H_PRICE - PAD.top - PAD.bottom;
    const plotHWwi = H_WWI - 14 - 22;

    const minH = rangeBounds.minH;
    const maxH = rangeBounds.maxH;
    const spanH = Math.max(1, maxH - minH);
    const toX = (h) => PAD.left + ((h - minH) / spanH) * plotW;

    const visPrices = series.pricePoints.filter((p) => p.height >= minH && p.height <= maxH);

    // Ensure WWI curve always touches both minH and maxH range borders cleanly
    const rawVisWwi = series.wwiCurve.filter((p) => p.height >= minH && p.height <= maxH);
    const visWwi = [...rawVisWwi];
    if (visWwi.length === 0 || visWwi[0].height > minH) {
      const startW = computeWolfyWave(minH, liveAnchor);
      visWwi.unshift({
        height: minH,
        wwi: startW.wwi,
        phase: startW.phase,
        colorHex: startW.colorHex,
        dateStr: startW.blockDateStr,
        isFuture: minH > tipHeight,
      });
    }
    if (visWwi[visWwi.length - 1].height < maxH) {
      const endW = computeWolfyWave(maxH, liveAnchor);
      visWwi.push({
        height: maxH,
        wwi: endW.wwi,
        phase: endW.phase,
        colorHex: endW.colorHex,
        dateStr: endW.blockDateStr,
        isFuture: maxH > tipHeight,
      });
    }

    let minP = Infinity;
    let maxP = -Infinity;
    for (const p of visPrices) {
      if (Number.isFinite(p.low) && p.low > 0 && p.low < minP) minP = p.low;
      if (Number.isFinite(p.high) && p.high > 0 && p.high > maxP) maxP = p.high;
    }
    if (!privacyMode && showAvgCost && btcAvgCost > 0 && rangeId !== 'c1' && rangeId !== 'c2') {
      minP = Math.min(minP, btcAvgCost);
      maxP = Math.max(maxP, btcAvgCost);
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || minP <= 0 || maxP <= minP) {
      minP = 1;
      maxP = 120000;
    }

    const paddedMinP = scaleMode === 'log' ? minP * 0.78 : Math.max(0, minP * 0.9);
    const paddedMaxP = scaleMode === 'log' ? maxP * 1.25 : maxP * 1.08;

    const toYPrice = (price) => {
      const p = Math.max(0.05, Number(price) || 0.05);
      if (scaleMode === 'log') {
        const lMin = Math.log10(paddedMinP);
        const lMax = Math.log10(paddedMaxP);
        const frac = (Math.log10(p) - lMin) / Math.max(0.0001, lMax - lMin);
        return PAD.top + plotHPrice * (1 - Math.max(0, Math.min(1, frac)));
      }
      const frac = (p - paddedMinP) / Math.max(0.0001, paddedMaxP - paddedMinP);
      return PAD.top + plotHPrice * (1 - Math.max(0, Math.min(1, frac)));
    };

    const toYWwi = (wwi) => 14 + plotHWwi * (1 - Math.max(0, Math.min(1, Number(wwi) || 0)));

    // Price gridlines
    const priceGridValues =
      scaleMode === 'log'
        ? [0.5, 1, 5, 10, 50, 100, 500, 1000, 5000, 10000, 30000, 60000, 100000, 200000].filter(
            (v) => v >= paddedMinP * 0.95 && v <= paddedMaxP * 1.02
          )
        : Array.from({ length: 5 }, (_, idx) => paddedMinP + ((paddedMaxP - paddedMinP) * idx) / 4);

    // Cycle bands inside [minH, maxH]
    const bands = [];
    for (let k = 0; k <= 6; k += 1) {
      const bullStart = k * CYCLE_BLOCKS - HALF_BULL_BLOCKS;
      const halving = k * CYCLE_BLOCKS;
      const bullEnd = halving + HALF_BULL_BLOCKS;
      const bearEnd = bullEnd + BEAR_BLOCKS;

      const clampBand = (start, end, type) => {
        const s = Math.max(minH, start);
        const e = Math.min(maxH, end);
        if (e > s) {
          bands.push({ x: toX(s), w: toX(e) - toX(s), type, start: s, end: e });
        }
      };
      clampBand(bullStart, bullEnd, 'bull');
      clampBand(bullEnd, bearEnd, 'bear');
    }

    // Halving, Peak, Bottom markers
    const markers = [];
    for (let k = 1; k <= 5; k += 1) {
      const hHalv = k * CYCLE_BLOCKS;
      const hPeak = hHalv + HALF_BULL_BLOCKS;
      const hBot = hPeak + BEAR_BLOCKS;
      if (hHalv >= minH && hHalv <= maxH) {
        markers.push({ height: hHalv, x: toX(hHalv), kind: 'halving', label: `減半 #${k}` });
      }
      if (hPeak >= minH && hPeak <= maxH) {
        markers.push({ height: hPeak, x: toX(hPeak), kind: 'peak', label: `頂 #${k}` });
      }
      if (hBot >= minH && hBot <= maxH) {
        markers.push({ height: hBot, x: toX(hBot), kind: 'bottom', label: `底 #${k}` });
      }
    }

    // X-Axis block labels
    const stepH = spanH > 600000 ? 150000 : 50000;
    const xTicks = [];
    for (let h = Math.ceil(minH / stepH) * stepH; h <= maxH; h += stepH) {
      xTicks.push({ height: h, x: toX(h), label: formatBlockLabel(h) });
    }

    // Segmented polylines for Wolfy Wave coloring on price
    const priceSegments = [];
    for (let i = 0; i < visPrices.length - 1; i += 1) {
      const a = visPrices[i];
      const b = visPrices[i + 1];
      priceSegments.push({
        x1: toX(a.height),
        y1: toYPrice(a.close),
        x2: toX(b.height),
        y2: toYPrice(b.close),
        color: getWwiColor((a.wwi + b.wwi) / 2),
      });
    }

    const wwiPastSegments = [];
    const wwiFutureSegments = [];
    for (let i = 0; i < visWwi.length - 1; i += 1) {
      const a = visWwi[i];
      const b = visWwi[i + 1];
      const seg = {
        x1: toX(a.height),
        y1: toYWwi(a.wwi),
        x2: toX(b.height),
        y2: toYWwi(b.wwi),
        color: getWwiColor((a.wwi + b.wwi) / 2),
      };
      if (b.height <= tipHeight) wwiPastSegments.push(seg);
      else wwiFutureSegments.push(seg);
    }

    const echoMarkers = showCycleEcho
      ? cycleEchoes
          .filter((e) => e.height >= minH && e.height <= maxH)
          .map((e) => ({
            ...e,
            x: toX(e.height),
            yWwi: toYWwi(e.wwi),
            yPrice: e.price !== null ? toYPrice(e.price) : null,
          }))
      : [];

    const tipInRange = tipHeight >= minH && tipHeight <= maxH;
    const tipX = toX(Math.max(minH, Math.min(maxH, tipHeight)));
    const tipPriceY = toYPrice(displayBtcSpot);
    const tipWwiY = toYWwi(liveWave.wwi);

    return {
      W,
      H_PRICE,
      H_WWI,
      PAD,
      plotW,
      plotHPrice,
      plotHWwi,
      minH,
      maxH,
      toX,
      toYPrice,
      toYWwi,
      visPrices,
      priceGridValues,
      bands,
      markers,
      xTicks,
      priceSegments,
      wwiPastSegments,
      wwiFutureSegments,
      echoMarkers,
      tipInRange,
      tipX,
      tipPriceY,
      tipWwiY,
    };
  }, [
    series,
    rangeBounds,
    scaleMode,
    tipHeight,
    displayBtcSpot,
    liveAnchor,
    liveWave.wwi,
    privacyMode,
    showAvgCost,
    btcAvgCost,
    rangeId,
    showCycleEcho,
    cycleEchoes,
  ]);

  const handleSvgPointerMove = (evt, refObj) => {
    const svgEl = refObj?.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0]?.clientX : evt.clientX;
    if (!Number.isFinite(clientX) || rect.width <= 0) return;

    const svgX = ((clientX - rect.left) / rect.width) * chartGeom.W;
    const clampedX = Math.max(chartGeom.PAD.left, Math.min(chartGeom.W - chartGeom.PAD.right, svgX));
    const frac = (clampedX - chartGeom.PAD.left) / Math.max(1, chartGeom.plotW);
    const h = Math.round(chartGeom.minH + frac * (chartGeom.maxH - chartGeom.minH));
    setHoverHeight(h);
  };

  const hoverSnapshot = useMemo(() => {
    if (hoverHeight === null) return null;
    const wave = computeWolfyWave(hoverHeight, liveAnchor);
    let matchedPoint = null;
    const maxSnapDist = Math.max(bucketSize * 2, 3000);
    if (hoverHeight <= tipHeight && chartGeom.visPrices.length > 0) {
      let bestDist = Infinity;
      for (const pt of chartGeom.visPrices) {
        const d = Math.abs(pt.height - hoverHeight);
        if (d < bestDist) {
          bestDist = d;
          matchedPoint = pt;
        }
      }
      if (bestDist > maxSnapDist) matchedPoint = null;
    }
    return {
      ...wave,
      matchedPrice: matchedPoint ? matchedPoint.close : null,
      matchedDate: matchedPoint ? matchedPoint.dateStr : wave.blockDateStr,
      isFuture: hoverHeight > tipHeight,
      x: chartGeom.toX(Math.max(chartGeom.minH, Math.min(chartGeom.maxH, hoverHeight))),
      yWwi: chartGeom.toYWwi(wave.wwi),
      yPrice: matchedPoint ? chartGeom.toYPrice(matchedPoint.close) : null,
    };
  }, [hoverHeight, liveAnchor, tipHeight, chartGeom, bucketSize]);

  const simDateValue = useMemo(() => {
    const ms = heightToTimestampMs(simHeight, liveAnchor);
    const clamped = Math.max(Date.parse('2011-01-01T00:00:00Z'), Math.min(Date.parse('2032-12-31T00:00:00Z'), ms));
    return new Date(clamped).toISOString().slice(0, 10);
  }, [simHeight, liveAnchor]);

  const trailingMinPerBlock = ((series.trailingBlockMs || 600000) / 60000).toFixed(2);
  const activeBucketLabel = BUCKET_OPTIONS.find((b) => b.id === bucketKey)?.label || '週 1,008塊';

  return (
    <div className="space-y-5">
      {/* 1. Hero Header & Real-Time Wolfy Wave Index Terminal */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Waves className="w-4 h-4" />
                Wolfy Wave Index (WWI) · 狼波純區塊週期論
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border"
                style={{
                  borderColor: wsConnected ? 'rgba(16,185,129,0.45)' : 'var(--border-subtle)',
                  backgroundColor: wsConnected ? 'rgba(16,185,129,0.12)' : 'var(--bg-elevated)',
                  color: wsConnected ? 'var(--positive)' : 'var(--text-secondary)',
                }}
              >
                <Radio className="w-3 h-3" />
                {wsConnected
                  ? 'mempool.space 即時區塊串流'
                  : liveData?.tipProvider
                  ? `${liveData.tipProvider} 區塊同步`
                  : '區塊時間軸推算 (估算)'}
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-num border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)',
                }}
              >
                {liveData?.candleProvider
                  ? `${liveData.candleProvider} ${liveData.candleGranularity === '1d' ? '日線' : '週線'} → ${activeBucketLabel}聚合`
                  : '內建早期基準點（尚未同步即時 K 線）'}
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              完整復刻 @WolfyXBT（殺破狼）純區塊制比特幣四年減半週期模型：僅以區塊高度為橫軸（牛 157,500 塊 / 熊 52,500 塊），等寬區塊桶聚合。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={WOLFY_LINKS.site}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl cws-elevated hover:opacity-85"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>原作者網站</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => refreshLive(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border hover:opacity-85 disabled:opacity-60"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? '同步區塊與 K 線...' : '重整鏈上數據'}</span>
            </button>
          </div>
        </div>

        {/* Degraded / Estimated Warning Banner */}
        {(isTipEstimated || isCandlesDegraded) && (
          <div
            className="rounded-xl px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border"
            style={{
              borderColor: 'rgba(245, 158, 11, 0.45)',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              color: 'var(--warning)',
            }}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {isTipEstimated && '鏈上即時區塊高度未連線，目前由最近驗證錨點 #971,250 推算估算高度。'}
                {isTipEstimated && isCandlesDegraded && ' '}
                {isCandlesDegraded && '歷史 BTC/USD K 線尚未載入，目前僅顯示早期靜態基準點，走勢可能失真。'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => refreshLive(true)}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg font-semibold border hover:opacity-85"
              style={{ borderColor: 'rgba(245, 158, 11, 0.5)', color: 'var(--warning)' }}
            >
              立即重試連線
            </button>
          </div>
        )}

        {/* 4 Core KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              當前比特幣區塊高度 · 週期編號
            </div>
            <div className="font-num text-2xl font-bold" style={{ color: 'var(--accent)' }}>
              #{tipHeight.toLocaleString('en-US')}
              {isTipEstimated && (
                <span className="ml-1.5 text-[10px] font-semibold align-middle" style={{ color: 'var(--warning)' }}>
                  (推算)
                </span>
              )}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              第 {liveWave.cycleNumber} 輪減半週期 · 相位 {liveWave.phaseOffset.toLocaleString('en-US')} / 210,000
            </div>
          </div>

          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Wolfy Wave Index (WWI) 即時讀數
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-num text-3xl font-bold" style={{ color: liveWave.colorHex }}>
                {liveWave.wwi.toFixed(4)}
              </span>
              <span className="font-num text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                ({liveWave.wwiPct.toFixed(2)}%)
              </span>
            </div>
            <div className="text-[11px] font-semibold" style={{ color: liveWave.colorHex }}>
              {liveWave.phaseLabel}
            </div>
          </div>

          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              下一個週期拐點倒數
            </div>
            <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
              {liveWave.nextMilestone.label}
            </div>
            <div className="font-num text-xs font-semibold" style={{ color: 'var(--warning)' }}>
              剩 {liveWave.blocksToNextMilestone.toLocaleString('en-US')} 塊（約 {liveWave.estDaysToNextMilestone} 天）
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
              預估時間：{liveWave.estNextMilestoneDate} · 目標塊 #{liveWave.nextMilestone.height.toLocaleString('en-US')}
            </div>
          </div>

          <div className="cws-card rounded-xl p-3.5 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              週期戰術定位（連動零槓桿紀律）
            </div>
            <div className="text-xs font-bold" style={{ color: liveWave.colorHex }}>
              {liveWave.zone.label}
            </div>
            <div className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {liveWave.zone.summary}
            </div>
          </div>
        </div>

        {/* Upstream 6-Stop Blue -> Red Semantic Spectrum Gauge */}
        <div className="cws-card rounded-xl p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold">WWI 藍 → 紅語意光譜條（0.00 理論熊底 ⇄ 0.50 減半中點 ⇄ 1.00 理論牛頂）</span>
            <span className="font-num font-bold" style={{ color: liveWave.colorHex }}>
              {liveWave.zone.actionBadge}
            </span>
          </div>
          <div
            className="relative h-4 rounded-full overflow-visible"
            style={{
              background:
                'linear-gradient(90deg, rgb(38, 60, 219) 0%, rgb(62, 196, 233) 25%, rgb(72, 190, 80) 50%, rgb(214, 223, 56) 70%, rgb(246, 156, 28) 85%, rgb(236, 38, 38) 100%)',
            }}
          >
            {/* Halving center marker at 50% */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white/80"
              style={{ left: '50%' }}
              title="減半點 WWI = 0.5000"
            />
            {/* Live needle */}
            <div
              className="absolute top-1/2 -translate-y-1/2 w-4 h-6 rounded-md border-2 border-white shadow-md transition-all"
              style={{
                left: `calc(${Math.max(0, Math.min(100, liveWave.wwi * 100))}% - 8px)`,
                backgroundColor: liveWave.colorHex,
              }}
              title={`當前 WWI = ${liveWave.wwi.toFixed(4)}`}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            <span>0.00 冰點熊底（藍色累積）</span>
            <span>0.25</span>
            <span style={{ color: 'rgb(72, 190, 80)' }}>0.50 減半中點</span>
            <span>0.70</span>
            <span>0.85</span>
            <span>1.00 過熱牛頂（紅色派發）</span>
          </div>
        </div>
      </div>

      {/* 2. Synchronized Dual-Pane Block-Height Interactive Chart */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              比特幣純區塊高度歷史走勢 × WWI 週期雙窗圖（Block Height X-Axis）
            </h2>
            <span className="cws-section-underline" aria-hidden="true" />
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="inline-flex rounded-xl p-0.5 cws-elevated">
              {BUCKET_OPTIONS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBucketKey(b.id)}
                  className="px-2 py-1 rounded-lg font-semibold transition"
                  style={
                    bucketKey === b.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-xl p-0.5 cws-elevated">
              {[
                { id: 'wave', label: '狼波著色' },
                { id: 'candles', label: 'K 線' },
                { id: 'line', label: '折線' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMode(m.id)}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    chartMode === m.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-xl p-0.5 cws-elevated">
              {[
                { id: 'log', label: 'LOG 對數' },
                { id: 'linear', label: 'LINEAR 線性' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScaleMode(s.id)}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    scaleMode === s.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Range + Overlay Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHART_RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRangeId(r.id)}
                className="px-2.5 py-1 rounded-lg font-semibold cws-elevated transition hover:opacity-85"
                style={
                  rangeId === r.id
                    ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--border-strong)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showBgBands} onChange={(e) => setShowBgBands(e.target.checked)} />
              <span>牛熊區間底色</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showAnchors} onChange={(e) => setShowAnchors(e.target.checked)} />
              <span>減半／頂底錨線</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showCycleEcho} onChange={(e) => setShowCycleEcho(e.target.checked)} />
              <span>往期同位共振 (Cycle Echo)</span>
            </label>
            {!privacyMode && btcAvgCost > 0 && (
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={showAvgCost} onChange={(e) => setShowAvgCost(e.target.checked)} />
                <span>我的 BTC 均價線</span>
              </label>
            )}
          </div>
        </div>

        {/* Crosshair HUD Strip + Cycle Echo Row */}
        <div
          className="cws-elevated rounded-xl px-3.5 py-2 text-xs font-num space-y-1.5"
          style={{ color: 'var(--text-secondary)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hoverSnapshot ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    <strong style={{ color: 'var(--accent)' }}>#{hoverSnapshot.blockHeight.toLocaleString('en-US')}</strong>
                    {' '}({hoverSnapshot.matchedDate}{hoverSnapshot.isFuture ? ' 推演' : ''})
                  </span>
                  <span>
                    WWI：<strong style={{ color: hoverSnapshot.colorHex }}>{hoverSnapshot.wwi.toFixed(4)}</strong>
                  </span>
                  <span>{hoverSnapshot.phase === 'bull' ? '牛市段' : '熊市段'}（第 {hoverSnapshot.cycleNumber} 輪）</span>
                  {hoverSnapshot.matchedPrice !== null && (
                    <span>
                      BTC：<strong>${hoverSnapshot.matchedPrice.toLocaleString('en-US', { maximumFractionDigits: hoverSnapshot.matchedPrice >= 100 ? 0 : 2 })}</strong>
                    </span>
                  )}
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {hoverSnapshot.zone.actionBadge}
                </span>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    即時實盤：<strong style={{ color: 'var(--accent)' }}>#{tipHeight.toLocaleString('en-US')}</strong> ({liveWave.blockDateStr})
                  </span>
                  <span>
                    BTC 參考價：<strong>${displayBtcSpot.toLocaleString('en-US', { maximumFractionDigits: 0 })}</strong>
                    {verifiedLiveBtcSpot ? '' : ' (最近收盤/預設)'}
                  </span>
                  <span>
                    WWI：<strong style={{ color: liveWave.colorHex }}>{liveWave.wwi.toFixed(4)}</strong>
                  </span>
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  移動滑鼠／手指於圖表上可檢視任一區塊高度與未來 2030 週期路徑
                </span>
              </>
            )}
          </div>

          {showCycleEcho && cycleEchoes.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-2 pt-1.5 border-t text-[11px]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                往期同一周期位置 (h - 210k×k)：
              </span>
              {cycleEchoes.map((e) => (
                <span
                  key={e.cycleNumber}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded cws-card"
                >
                  <span>第 {e.cycleNumber} 輪</span>
                  <strong style={{ color: 'var(--text-primary)' }}>#{e.height.toLocaleString('en-US')}</strong>
                  <span>({e.dateStr})</span>
                  {e.price !== null && (
                    <strong style={{ color: e.colorHex }}>
                      ${e.price.toLocaleString('en-US', { maximumFractionDigits: e.price >= 100 ? 0 : 2 })}
                    </strong>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Dual Synchronized SVG Charts */}
        <div
          className="cws-card rounded-xl p-2 sm:p-3 space-y-2 select-none"
          onMouseLeave={() => setHoverHeight(null)}
          onTouchEnd={() => setHoverHeight(null)}
          onTouchCancel={() => setHoverHeight(null)}
        >
          {/* Main Pane: BTC/USD Price on Block-Height X-Axis */}
          <svg
            ref={svgPriceRef}
            viewBox={`0 0 ${chartGeom.W} ${chartGeom.H_PRICE}`}
            className="w-full h-auto cursor-crosshair block touch-none"
            onMouseMove={(e) => handleSvgPointerMove(e, svgPriceRef)}
            onTouchMove={(e) => handleSvgPointerMove(e, svgPriceRef)}
          >
            {/* Bull/Bear background bands */}
            {showBgBands &&
              chartGeom.bands.map((b, idx) => (
                <rect
                  key={`${b.type}-${idx}`}
                  x={b.x}
                  y={chartGeom.PAD.top}
                  width={b.w}
                  height={chartGeom.plotHPrice}
                  fill={b.type === 'bull' ? 'rgba(72, 190, 80, 0.06)' : 'rgba(236, 38, 38, 0.06)'}
                />
              ))}

            {/* Future projection shading (> tipHeight) */}
            {chartGeom.maxH > tipHeight && (
              <rect
                x={chartGeom.toX(Math.max(chartGeom.minH, tipHeight))}
                y={chartGeom.PAD.top}
                width={Math.max(0, chartGeom.toX(chartGeom.maxH) - chartGeom.toX(Math.max(chartGeom.minH, tipHeight)))}
                height={chartGeom.plotHPrice}
                fill="rgba(62, 196, 233, 0.05)"
              />
            )}

            {/* Price gridlines */}
            {chartGeom.priceGridValues.map((val) => {
              const y = chartGeom.toYPrice(val);
              return (
                <g key={val}>
                  <line
                    x1={chartGeom.PAD.left}
                    y1={y}
                    x2={chartGeom.W - chartGeom.PAD.right}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chartGeom.PAD.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--text-muted)"
                    className="font-num"
                  >
                    {formatPriceAxis(val)}
                  </text>
                </g>
              );
            })}

            {/* Halving, Peak, Bottom markers */}
            {showAnchors &&
              chartGeom.markers.map((m) => (
                <g key={`${m.kind}-${m.height}`}>
                  <line
                    x1={m.x}
                    y1={chartGeom.PAD.top}
                    x2={m.x}
                    y2={chartGeom.H_PRICE - chartGeom.PAD.bottom}
                    stroke={
                      m.kind === 'halving'
                        ? 'rgba(72, 190, 80, 0.65)'
                        : m.kind === 'peak'
                        ? 'rgba(236, 38, 38, 0.45)'
                        : 'rgba(38, 60, 219, 0.45)'
                    }
                    strokeDasharray={m.kind === 'halving' ? '5 3' : '2 3'}
                    strokeWidth={m.kind === 'halving' ? 1.3 : 1}
                  />
                  <text
                    x={m.x + 3}
                    y={m.kind === 'bottom' ? chartGeom.H_PRICE - chartGeom.PAD.bottom - 5 : chartGeom.PAD.top + 11}
                    fontSize="9.5"
                    fontWeight="bold"
                    fill={
                      m.kind === 'halving'
                        ? 'rgb(72, 190, 80)'
                        : m.kind === 'peak'
                        ? 'rgb(236, 38, 38)'
                        : 'rgb(62, 196, 233)'
                    }
                  >
                    {m.label}
                  </text>
                </g>
              ))}

            {/* Cycle Echo vertical guides + hollow echo dots */}
            {chartGeom.echoMarkers.map((em) => (
              <g key={`echo-p-${em.height}`}>
                <line
                  x1={em.x}
                  y1={chartGeom.PAD.top}
                  x2={em.x}
                  y2={chartGeom.H_PRICE - chartGeom.PAD.bottom}
                  stroke="rgba(168, 85, 247, 0.6)"
                  strokeDasharray="3 3"
                  strokeWidth="1.2"
                />
                <text
                  x={em.x + 3}
                  y={chartGeom.PAD.top + 22}
                  fontSize="9"
                  fontWeight="bold"
                  fill="rgb(192, 132, 252)"
                >
                  同位 #C{em.cycleNumber}
                </text>
                {em.yPrice !== null && (
                  <circle
                    cx={em.x}
                    cy={em.yPrice}
                    r="4"
                    fill="transparent"
                    stroke="rgb(192, 132, 252)"
                    strokeWidth="2"
                  />
                )}
              </g>
            ))}

            {/* User's BTC Average Cost Overlay (STRICTLY hidden under Privacy Mode; left-aligned below top anchors to avoid Cycle #5 collision) */}
            {!privacyMode && showAvgCost && btcAvgCost > 0 && rangeId !== 'c1' && rangeId !== 'c2' && (() => {
              const avgY = chartGeom.toYPrice(btcAvgCost);
              const badgeY = avgY < chartGeom.PAD.top + 30 ? avgY + 4 : avgY - 17;
              return (
                <g>
                  <line
                    x1={chartGeom.PAD.left}
                    y1={avgY}
                    x2={chartGeom.W - chartGeom.PAD.right}
                    y2={avgY}
                    stroke="var(--info)"
                    strokeDasharray="6 4"
                    strokeWidth="1.2"
                  />
                  <rect
                    x={chartGeom.PAD.left + 8}
                    y={badgeY}
                    width="148"
                    height="15"
                    rx="3"
                    fill="var(--bg-panel)"
                    fillOpacity="0.9"
                    stroke="var(--info)"
                    strokeOpacity="0.35"
                    strokeWidth="0.6"
                  />
                  <text
                    x={chartGeom.PAD.left + 14}
                    y={badgeY + 11}
                    textAnchor="start"
                    fontSize="10.5"
                    fontWeight="bold"
                    fill="var(--info)"
                    className="font-num"
                  >
                    我的持倉均價 ${btcAvgCost.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </text>
                </g>
              );
            })()}

            {/* Price Curve / Candles */}
            {chartMode === 'wave' &&
              chartGeom.priceSegments.map((seg, idx) => (
                <line
                  key={idx}
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke={seg.color}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                />
              ))}

            {chartMode === 'line' && chartGeom.visPrices.length > 1 && (
              <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                points={chartGeom.visPrices
                  .map((p) => `${chartGeom.toX(p.height).toFixed(1)},${chartGeom.toYPrice(p.close).toFixed(1)}`)
                  .join(' ')}
              />
            )}

            {chartMode === 'candles' &&
              chartGeom.visPrices.map((p, idx) => {
                const x = chartGeom.toX(p.height);
                const yH = chartGeom.toYPrice(p.high);
                const yL = chartGeom.toYPrice(p.low);
                const yO = chartGeom.toYPrice(p.open);
                const yC = chartGeom.toYPrice(p.close);
                const barW = Math.max(1.4, Math.min(5, (chartGeom.plotW / Math.max(40, chartGeom.visPrices.length)) * 0.7));
                const col = getWwiColor(p.wwi);
                return (
                  <g key={idx}>
                    <line x1={x} y1={yH} x2={x} y2={yL} stroke={col} strokeWidth="1" />
                    <rect
                      x={x - barW / 2}
                      y={Math.min(yO, yC)}
                      width={barW}
                      height={Math.max(1.5, Math.abs(yC - yO))}
                      fill={col}
                    />
                  </g>
                );
              })}

            {/* Live Tip Dot */}
            {chartGeom.tipInRange && (
              <g>
                <line
                  x1={chartGeom.tipX}
                  y1={chartGeom.PAD.top}
                  x2={chartGeom.tipX}
                  y2={chartGeom.H_PRICE - chartGeom.PAD.bottom}
                  stroke="var(--accent)"
                  strokeDasharray="3 2"
                  strokeOpacity="0.55"
                />
                <circle
                  cx={chartGeom.tipX}
                  cy={chartGeom.tipPriceY}
                  r="4.5"
                  fill={liveWave.colorHex}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
              </g>
            )}

            {/* Interactive Hover Crosshair */}
            {hoverSnapshot && (
              <g>
                <line
                  x1={hoverSnapshot.x}
                  y1={chartGeom.PAD.top}
                  x2={hoverSnapshot.x}
                  y2={chartGeom.H_PRICE - chartGeom.PAD.bottom}
                  stroke="var(--text-primary)"
                  strokeOpacity="0.45"
                  strokeDasharray="2 2"
                />
                {hoverSnapshot.yPrice !== null && (
                  <circle
                    cx={hoverSnapshot.x}
                    cy={hoverSnapshot.yPrice}
                    r="4"
                    fill="#fff"
                    stroke={hoverSnapshot.colorHex}
                    strokeWidth="2"
                  />
                )}
              </g>
            )}
          </svg>

          {/* Sub-Pane: Synchronized WWI 0 -> 1 -> 0 Sawtooth Index */}
          <svg
            ref={svgWwiRef}
            viewBox={`0 0 ${chartGeom.W} ${chartGeom.H_WWI}`}
            className="w-full h-auto cursor-crosshair block touch-none border-t pt-1"
            style={{ borderColor: 'var(--border-subtle)' }}
            onMouseMove={(e) => handleSvgPointerMove(e, svgWwiRef)}
            onTouchMove={(e) => handleSvgPointerMove(e, svgWwiRef)}
          >
            {[0, 0.5, 1].map((lv) => {
              const y = chartGeom.toYWwi(lv);
              return (
                <g key={lv}>
                  <line
                    x1={chartGeom.PAD.left}
                    y1={y}
                    x2={chartGeom.W - chartGeom.PAD.right}
                    y2={y}
                    stroke={lv === 0.5 ? 'rgba(72, 190, 80, 0.45)' : 'var(--border-subtle)'}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chartGeom.PAD.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill={lv === 1 ? 'rgb(236, 38, 38)' : lv === 0.5 ? 'rgb(72, 190, 80)' : 'rgb(62, 196, 233)'}
                    className="font-num"
                  >
                    {lv.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {chartGeom.wwiPastSegments.map((seg, idx) => (
              <line
                key={`p-${idx}`}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke={seg.color}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            ))}

            {chartGeom.wwiFutureSegments.map((seg, idx) => (
              <line
                key={`f-${idx}`}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke={seg.color}
                strokeWidth="1.9"
                strokeDasharray="4 3"
                strokeOpacity="0.8"
              />
            ))}

            {/* Cycle Echo markers on WWI pane */}
            {chartGeom.echoMarkers.map((em) => (
              <g key={`echo-w-${em.height}`}>
                <line
                  x1={em.x}
                  y1={10}
                  x2={em.x}
                  y2={chartGeom.H_WWI - 20}
                  stroke="rgba(168, 85, 247, 0.5)"
                  strokeDasharray="3 3"
                  strokeWidth="1.1"
                />
                <circle
                  cx={em.x}
                  cy={em.yWwi}
                  r="3.5"
                  fill="transparent"
                  stroke="rgb(192, 132, 252)"
                  strokeWidth="2"
                />
              </g>
            ))}

            {chartGeom.xTicks.map((t) => (
              <text
                key={t.height}
                x={t.x}
                y={chartGeom.H_WWI - 5}
                textAnchor="middle"
                fontSize="10"
                fill="var(--text-muted)"
                className="font-num"
              >
                #{t.label}
              </text>
            ))}

            {chartGeom.tipInRange && (
              <circle
                cx={chartGeom.tipX}
                cy={chartGeom.tipWwiY}
                r="4"
                fill={liveWave.colorHex}
                stroke="#fff"
                strokeWidth="1.5"
              />
            )}

            {hoverSnapshot && (
              <g>
                <line
                  x1={hoverSnapshot.x}
                  y1={10}
                  x2={hoverSnapshot.x}
                  y2={chartGeom.H_WWI - 20}
                  stroke="var(--text-primary)"
                  strokeOpacity="0.45"
                  strokeDasharray="2 2"
                />
                <circle
                  cx={hoverSnapshot.x}
                  cy={hoverSnapshot.yWwi}
                  r="4"
                  fill="#fff"
                  stroke={hoverSnapshot.colorHex}
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* 3 & 4. Collapsible Theory, Simulator & 5-Cycle Backtest Drawer */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <button
          type="button"
          onClick={() => setShowTheoryDrawer((v) => !v)}
          aria-expanded={showTheoryDrawer}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
        >
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <BookOpen className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              週期推演器、歷代 5 輪對照與狼波白箱原理
            </h3>
            <span className="cws-section-underline" aria-hidden="true" />
            <p className="text-xs mt-0.5 font-num" style={{ color: 'var(--text-muted)' }}>
              白箱公式 s = (h + 78,750) mod 210,000 · 點擊展開區塊高度推演器、5 輪歷史驗證表與三大公理
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold cws-elevated"
            style={{ color: 'var(--text-secondary)' }}
          >
            {showTheoryDrawer ? (
              <>
                收合原理與推演 <ChevronUp className="w-4 h-4" />
              </>
            ) : (
              <>
                展開原理與推演 <ChevronDown className="w-4 h-4" />
              </>
            )}
          </span>
        </button>

        {showTheoryDrawer && (
          <div className="space-y-4 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            {/* 3. Interactive Block Height & Future Cycle Simulator */}
            <div className="cws-card rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    週期座標與未來時間推演器（Block Height / Date Simulator）
                  </h4>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    拖曳區塊滑桿、輸入目標區塊高度或挑選未來日期，即可反查任一時點的 WWI 位置與戰術定位。
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {SIMULATOR_PRESETS.map((p) => {
                    const isSelected = simHeightOverride === p.height;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSimHeightOverride(p.height)}
                        className="px-2.5 py-1 rounded-lg font-semibold cws-elevated hover:opacity-85"
                        style={
                          isSelected
                            ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
                <div className="lg:col-span-2 space-y-3">
                  <input
                    type="range"
                    min="105000"
                    max="1260000"
                    step="250"
                    value={Math.max(105000, Math.min(1260000, simHeight))}
                    onChange={(e) => setSimHeightOverride(Number(e.target.value))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                        模擬區塊高度 (Block Height)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="2000000"
                        step="1"
                        value={simInputText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setSimInputText(raw);
                          if (raw.trim() === '') return;
                          const n = Number(raw);
                          if (Number.isFinite(n) && n >= 0) {
                            setSimHeightOverride(Math.min(2000000, Math.floor(n)));
                          }
                        }}
                        onBlur={() => setSimInputText(String(simHeight))}
                        className="w-full rounded-xl px-3 py-2 font-num font-bold cws-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                        <Calendar className="w-3 h-3" /> 對應曆法日期（近 4,320 塊均速 {trailingMinPerBlock} 分鐘/塊）
                      </label>
                      <input
                        type="date"
                        min="2011-01-01"
                        max="2032-12-31"
                        value={simDateValue}
                        onChange={(e) => {
                          const ts = Date.parse(`${e.target.value}T00:00:00Z`);
                          if (Number.isFinite(ts)) {
                            setSimHeightOverride(timestampMsToHeight(ts, liveAnchor));
                          }
                        }}
                        className="w-full rounded-xl px-3 py-2 font-num font-bold cws-input"
                      />
                    </div>
                  </div>
                </div>

                <div className="cws-elevated rounded-xl p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>推演 WWI 讀數</span>
                    <span className="font-num text-xl font-bold" style={{ color: simWave.colorHex }}>
                      {simWave.wwi.toFixed(4)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-num">
                    <span style={{ color: 'var(--text-muted)' }}>所屬輪次與階段</span>
                    <span className="font-semibold" style={{ color: simWave.colorHex }}>
                      第 {simWave.cycleNumber} 輪 · {simWave.phase === 'bull' ? '牛市段 (3/4)' : '熊市段 (1/4)'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-num">
                    <span style={{ color: 'var(--text-muted)' }}>距下個拐點</span>
                    <span>
                      +{simWave.blocksToNextMilestone.toLocaleString('en-US')} 塊 ({simWave.estNextMilestoneDate})
                    </span>
                  </div>
                  <div className="pt-1.5 border-t text-[11px] font-semibold" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    定位：{simWave.zone.actionBadge}
                  </div>
                </div>
              </div>
            </div>

            {/* 4. 5-Cycle Backtest Table & Methodology */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <div className="xl:col-span-2 cws-card rounded-2xl p-4 space-y-3">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  歷代 5 輪週期理論錨點 vs 實盤轉折驗證對照表
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                        <th className="py-2.5 px-3 font-semibold">週期</th>
                        <th className="py-2.5 px-3 font-semibold">減半區塊 / 日期</th>
                        <th className="py-2.5 px-3 font-semibold">理論牛頂 (WWI 1.0)</th>
                        <th className="py-2.5 px-3 font-semibold">實盤頂點</th>
                        <th className="py-2.5 px-3 font-semibold">理論熊底 (WWI 0.0)</th>
                        <th className="py-2.5 px-3 font-semibold">實盤底部 &amp; 誤差</th>
                      </tr>
                    </thead>
                    <tbody>
                      {WOLFY_HISTORICAL_CYCLES.map((row) => {
                        const isCurrent = row.cycle === liveWave.cycleNumber;
                        return (
                          <tr
                            key={row.cycle}
                            className="cws-table-row border-b last:border-b-0"
                            style={isCurrent ? { borderColor: 'var(--border-subtle)', backgroundColor: 'var(--accent-soft)' } : { borderColor: 'var(--border-subtle)' }}
                          >
                            <td className="py-2.5 px-3 font-bold whitespace-nowrap">
                              {row.name}
                              {isCurrent && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}>
                                  當前
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-num whitespace-nowrap">
                              #{row.halvingHeight.toLocaleString('en-US')}
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.halvingDate}</div>
                            </td>
                            <td className="py-2.5 px-2 font-num whitespace-nowrap font-semibold" style={{ color: 'var(--negative)' }}>
                              #{row.peakHeight.toLocaleString('en-US')}
                              <div className="text-[11px] opacity-85">{row.theoreticalPeakDate}</div>
                            </td>
                            <td className="py-2.5 px-2 font-num whitespace-nowrap">
                              {row.actualPeakPrice}
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.actualPeakDate}</div>
                            </td>
                            <td className="py-2.5 px-2 font-num whitespace-nowrap font-semibold" style={{ color: 'var(--info)' }}>
                              #{row.bottomEndHeight.toLocaleString('en-US')}
                              <div className="text-[11px] opacity-85">{row.theoreticalBottomDate}</div>
                            </td>
                            <td className="py-2.5 pl-2">
                              <span className="font-num font-semibold">{row.actualBottomPrice}</span>
                              <span className="ml-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                ({row.actualBottomDate})
                              </span>
                              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{row.accuracyNote}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* White-box Axioms & Exact Formula */}
              <div className="cws-card rounded-2xl p-4 space-y-3">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <BookOpen className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  狼波三大公理與白箱數學公式
                </h4>
                <div className="space-y-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <div className="cws-elevated rounded-xl p-2.5">
                    <strong style={{ color: 'var(--text-primary)' }}>1. 週期錨定減半：</strong>
                    每 <code className="font-num">210,000</code> 個區塊（約 4 年）發生一次產量減半，即為一輪完整週期。
                  </div>
                  <div className="cws-elevated rounded-xl p-2.5">
                    <strong style={{ color: 'var(--text-primary)' }}>2. 牛三熊一時間結構：</strong>
                    每輪週期固定由 <code className="font-num">157,500</code> 個牛市塊（3/4）與 <code className="font-num">52,500</code> 個熊市塊（1/4）組成。
                  </div>
                  <div className="cws-elevated rounded-xl p-2.5">
                    <strong style={{ color: 'var(--text-primary)' }}>3. 減半居牛市正中：</strong>
                    每輪減半前後各 <code className="font-num">78,750</code> 個區塊為牛市，減半當下恆為 <code className="font-num">WWI = 0.5000</code>。
                  </div>
                  <div className="cws-panel rounded-xl p-3 font-num text-[11px] space-y-1">
                    <div className="font-bold" style={{ color: 'var(--accent)' }}>計算公式（僅輸入區塊高度 h）：</div>
                    <div>s = (h + 78,750) mod 210,000</div>
                    <div>• 若 s &lt; 157,500（牛市段）：WWI = s / 157,500</div>
                    <div>• 若 s ≥ 157,500（熊市段）：WWI = 1 - (s - 157,500) / 52,500</div>
                  </div>
                  <div className="text-[11px] pt-1" style={{ color: 'var(--text-muted)' }}>
                    注意：WWI 完全不使用價格、交易量與情緒參數，屬週期座標定位儀；實盤請搭配「總覽 × 掛單」深水防線與「技術結構 × 即時總經」交叉確認。
                    致敬原作者 {WOLFY_LINKS.author} ·{' '}
                    <a href={WOLFY_LINKS.github} target="_blank" rel="noreferrer" className="underline">
                      GitHub 開源專案
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
