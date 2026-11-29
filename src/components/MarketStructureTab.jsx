import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Flame,
  Layers,
  LineChart,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  analyzeCoinStructure,
  buildOfflinePreviewCandles,
  calcNormalizedRatioSeries,
  calcSMA,
} from '../utils/taMetrics';
import {
  PORTFOLIO_UPDATED_EVENT,
  getDefaultExchangeForSymbol,
  readPortfolioState,
  savePortfolioState,
} from '../utils/portfolioStore';
import { formatMoney } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT, notifyLocalDataChanged } from '../utils/gistSync';
import { COINS_CONFIG } from '../data/marketSnapshot';

const KLINES_CACHE_KEY = 'cws_v17_klines_cache';
const KLINES_TTL_MS = 5 * 60 * 1000;
const DERIV_ALL_CACHE_KEY = 'cws_v17_derivatives_all_cache';
const DERIV_ALL_AT_KEY = 'cws_v17_derivatives_all_at';
const DERIV_TTL_MS = 5 * 60 * 1000;
const MEASURED_BETAS_KEY = 'cws_v17_measured_betas';

const ALT_COINS = ['ETH', 'ONDO', 'HBAR', 'LINK', 'ADA'];
const ALT_LINE_COLORS = {
  ETH: '#38bdf8',
  ONDO: '#a855f7',
  HBAR: '#34d399',
  LINK: '#f59e0b',
  ADA: '#fb7185',
};

const COIN_MAP = Object.fromEntries(COINS_CONFIG.map((c) => [c.symbol, c]));

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function normalizeCandleList(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.candles)) return raw.candles;
  return [];
}

function fmtPrice(val, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const d = n >= 1000 ? Math.min(decimals, 0) : decimals;
  return `$${n.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

function fmtCompactUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function fmtCandleTime(ts, bar) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const d = new Date(n);
  if (bar === '4H') {
    return d.toLocaleString('zh-TW', {
      timeZone: 'Asia/Taipei',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
}

function fmtTimeClock(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('zh-TW', {
    timeZone: 'Asia/Taipei',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getRsiBadge(rsi) {
  if (!Number.isFinite(rsi)) {
    return { label: '—', color: 'var(--text-muted)', bg: 'var(--bg-elevated)', border: 'var(--border-subtle)' };
  }
  if (rsi < 30) {
    return {
      label: `超賣 ${rsi.toFixed(1)}`,
      color: 'var(--positive)',
      bg: 'rgba(16, 185, 129, 0.14)',
      border: 'rgba(16, 185, 129, 0.35)',
    };
  }
  if (rsi > 70) {
    return {
      label: `過熱 ${rsi.toFixed(1)}`,
      color: 'var(--negative)',
      bg: 'rgba(244, 63, 94, 0.14)',
      border: 'rgba(244, 63, 94, 0.35)',
    };
  }
  return {
    label: `中性 ${rsi.toFixed(1)}`,
    color: 'var(--info)',
    bg: 'var(--accent-soft)',
    border: 'var(--border-subtle)',
  };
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

function readKlinesCacheEntry(bar) {
  try {
    const raw = localStorage.getItem(KLINES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const entry = parsed?.[bar];
    if (
      entry &&
      Number(entry.fetchedAtMs) > 0 &&
      Date.now() - Number(entry.fetchedAtMs) < KLINES_TTL_MS &&
      entry.coins &&
      Array.isArray(entry.coins?.BTC?.candles) &&
      entry.coins.BTC.candles.length > 0
    ) {
      return entry;
    }
  } catch {
    // ignore malformed cache
  }
  return null;
}

function writeKlinesCacheEntry(bar, entry) {
  try {
    const raw = localStorage.getItem(KLINES_CACHE_KEY);
    const prev = raw ? JSON.parse(raw) : {};
    const next = { ...(prev && typeof prev === 'object' ? prev : {}), [bar]: entry };
    localStorage.setItem(KLINES_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export default function MarketStructureTab({
  prices,
  privacyMode,
  currencyPrefs,
  onJumpToOverview,
}) {
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [selectedSymbol, setSelectedSymbol] = useState('BTC');
  const [bar, setBar] = useState('1D');
  const [chartMode, setChartMode] = useState('candles'); // 'candles' | 'line'
  const [showMA, setShowMA] = useState({ ma20: true, ma50: true, ma200: true });
  const [includeFarLines, setIncludeFarLines] = useState(false);

  const [klinesByBar, setKlinesByBar] = useState({ '1D': null, '4H': null });
  const [klinesLoading, setKlinesLoading] = useState(false);

  const [derivatives, setDerivatives] = useState(null);
  const [derivMeta, setDerivMeta] = useState({ status: 'idle', timeLabel: '', sources: [] });

  const [betasMeta, setBetasMeta] = useState(() => {
    try {
      const raw = localStorage.getItem(MEASURED_BETAS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Hover states for Section 1 and Section 4A SVGs
  const [hoverIdx, setHoverIdx] = useState(null);
  const [ratioHoverIdx, setRatioHoverIdx] = useState(null);
  const [enabledAlts, setEnabledAlts] = useState({
    ETH: true,
    ONDO: true,
    HBAR: true,
    LINK: true,
    ADA: true,
  });

  // Section 2 inline order form state
  const [orderDraft, setOrderDraft] = useState({
    symbol: 'BTC',
    exchange: getDefaultExchangeForSymbol('BTC'),
    limitPrice: '',
    inputMode: 'usd', // 'usd' | 'qty'
    amountValue: '250',
    label: '',
    note: '',
  });
  const [orderToast, setOrderToast] = useState('');

  const pricesRef = useRef(prices);
  pricesRef.current = prices;
  const klinesByBarRef = useRef(klinesByBar);
  klinesByBarRef.current = klinesByBar;

  const getLivePrice = useCallback((sym) => {
    const p = Number(pricesRef.current?.[sym]?.price);
    if (Number.isFinite(p) && p > 0) return p;
    return COIN_MAP[sym]?.fallbackPrice || 0;
  }, []);

  // Sync portfolio & cloud events
  useEffect(() => {
    const syncPortfolio = () => setPortfolio(readPortfolioState());
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncPortfolio);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncPortfolio);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncPortfolio);
    };
  }, []);

  const buildFallbackCoinsMap = useCallback(
    (count = 90) => {
      const coins = {};
      for (const c of COINS_CONFIG) {
        const refPrice = getLivePrice(c.symbol);
        const generated = normalizeCandleList(buildOfflinePreviewCandles(c.symbol, refPrice, count));
        coins[c.symbol] = {
          symbol: c.symbol,
          provider: 'Offline Preview',
          isFallback: true,
          candles: generated,
        };
      }
      return coins;
    },
    [getLivePrice]
  );

  const persistMeasuredBetas = useCallback(
    (dailyCoins) => {
      const btcCandles = normalizeCandleList(dailyCoins?.BTC?.candles);
      if (btcCandles.length < 10) return;
      const betas = { BTC: 1.0 };
      for (const c of COINS_CONFIG) {
        if (c.symbol === 'BTC') continue;
        const candles = normalizeCandleList(dailyCoins?.[c.symbol]?.candles);
        const curP = getLivePrice(c.symbol);
        const struct = analyzeCoinStructure(candles, btcCandles, curP);
        if (Number.isFinite(struct?.beta30d)) {
          betas[c.symbol] = Number(struct.beta30d.toFixed(3));
        }
      }
      const payload = { updatedAt: new Date().toISOString(), betas };
      try {
        localStorage.setItem(MEASURED_BETAS_KEY, JSON.stringify(payload));
        window.dispatchEvent(new CustomEvent('cws-betas-updated', { detail: payload }));
      } catch {
        // ignore storage quota errors
      }
      setBetasMeta(payload);
    },
    [getLivePrice]
  );

  const fetchKlines = useCallback(
    async (targetBar, force = false) => {
      if (!force) {
        const cached = readKlinesCacheEntry(targetBar);
        if (cached) {
          setKlinesByBar((prev) => ({ ...prev, [targetBar]: cached }));
          if (targetBar === '1D' && !cached.isFallback) {
            persistMeasuredBetas(cached.coins);
          }
          return cached;
        }
      }

      setKlinesLoading(true);
      try {
        const url = `/api/klines-live?bar=${encodeURIComponent(targetBar)}&limit=90${force ? '&force=1' : ''}`;
        const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json();
        const btcCandles = normalizeCandleList(json?.coins?.BTC?.candles);
        if (!json || json.ok === false || btcCandles.length < 5) {
          throw new Error('Incomplete klines payload');
        }

        const mergedCoins = {};
        for (const c of COINS_CONFIG) {
          const item = json.coins?.[c.symbol];
          const candles = normalizeCandleList(item?.candles);
          if (candles.length >= 5) {
            mergedCoins[c.symbol] = {
              symbol: c.symbol,
              provider: item.provider || 'OKX/Binance',
              isFallback: false,
              candles,
            };
          } else {
            mergedCoins[c.symbol] = {
              symbol: c.symbol,
              provider: 'Offline Preview',
              isFallback: true,
              candles: normalizeCandleList(buildOfflinePreviewCandles(c.symbol, getLivePrice(c.symbol), 90)),
            };
          }
        }

        const entry = {
          fetchedAtMs: Date.now(),
          fetchedAt: json.fetchedAt || new Date().toISOString(),
          isFallback: false,
          coins: mergedCoins,
        };
        writeKlinesCacheEntry(targetBar, entry);
        setKlinesByBar((prev) => ({ ...prev, [targetBar]: entry }));
        if (targetBar === '1D') {
          persistMeasuredBetas(mergedCoins);
        }
        return entry;
      } catch {
        const fallbackEntry = {
          fetchedAtMs: Date.now(),
          fetchedAt: new Date().toISOString(),
          isFallback: true,
          coins: buildFallbackCoinsMap(90),
        };
        setKlinesByBar((prev) => ({ ...prev, [targetBar]: fallbackEntry }));
        return fallbackEntry;
      } finally {
        setKlinesLoading(false);
      }
    },
    [buildFallbackCoinsMap, getLivePrice, persistMeasuredBetas]
  );

  const fetchDerivativesAll = useCallback(async (force = false) => {
    const nowMs = Date.now();
    if (!force) {
      const cachedAt = Number(localStorage.getItem(DERIV_ALL_AT_KEY) || '0');
      const cachedRaw = localStorage.getItem(DERIV_ALL_CACHE_KEY);
      if (cachedAt > 0 && nowMs - cachedAt < DERIV_TTL_MS && cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw);
          if (parsed?.coins && Object.keys(parsed.coins).length > 0) {
            setDerivatives(parsed);
            setDerivMeta({
              status: 'cached',
              timeLabel: fmtTimeClock(cachedAt),
              sources: Array.isArray(parsed.sources) ? parsed.sources : [],
            });
            return;
          }
        } catch {
          // ignore malformed cache
        }
      }
    }

    setDerivMeta((prev) => ({ ...prev, status: 'loading' }));
    try {
      const url = `/api/derivatives-live?scope=all${force ? '&force=1' : ''}`;
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      if (!json?.coins || Object.keys(json.coins).length === 0) {
        throw new Error('Empty derivatives payload');
      }
      localStorage.setItem(DERIV_ALL_CACHE_KEY, JSON.stringify(json));
      localStorage.setItem(DERIV_ALL_AT_KEY, String(nowMs));
      setDerivatives(json);
      setDerivMeta({
        status: 'live',
        timeLabel: fmtTimeClock(nowMs),
        sources: Array.isArray(json.sources) ? json.sources : [],
      });
    } catch {
      setDerivMeta((prev) => ({ ...prev, status: 'error' }));
    }
  }, []);

  // Load klines for active bar (and always ensure 1D is loaded for 30D Betas & matrix)
  useEffect(() => {
    fetchKlines(bar, false);
    if (bar !== '1D' && !klinesByBarRef.current['1D']) {
      fetchKlines('1D', false);
    }
  }, [bar, fetchKlines]);

  // Load 6-coin derivatives on mount and refresh every 5 min
  useEffect(() => {
    fetchDerivativesAll(false);
    const timer = setInterval(() => {
      fetchDerivativesAll(false);
    }, DERIV_TTL_MS);
    return () => clearInterval(timer);
  }, [fetchDerivativesAll]);

  // Reset hover index when symbol or timeframe changes
  useEffect(() => {
    setHoverIdx(null);
    setRatioHoverIdx(null);
  }, [selectedSymbol, bar]);

  const activeDataset = klinesByBar[bar];
  const dailyDataset = klinesByBar['1D'] || activeDataset;
  const isOfflinePreview = Boolean(activeDataset?.isFallback);

  const activeCandles = useMemo(() => {
    const raw = activeDataset?.coins?.[selectedSymbol]?.candles;
    const list = normalizeCandleList(raw);
    if (list.length > 0) return list;
    return normalizeCandleList(buildOfflinePreviewCandles(selectedSymbol, getLivePrice(selectedSymbol), 90));
  }, [activeDataset, selectedSymbol, getLivePrice]);

  const activeBtcCandles = useMemo(() => {
    const raw = activeDataset?.coins?.BTC?.candles;
    const list = normalizeCandleList(raw);
    if (list.length > 0) return list;
    return normalizeCandleList(buildOfflinePreviewCandles('BTC', getLivePrice('BTC'), 90));
  }, [activeDataset, getLivePrice]);

  const selectedLivePrice = useMemo(() => {
    const p = Number(prices?.[selectedSymbol]?.price);
    if (Number.isFinite(p) && p > 0) return p;
    const lastClose = activeCandles[activeCandles.length - 1]?.close;
    return Number.isFinite(Number(lastClose)) && Number(lastClose) > 0
      ? Number(lastClose)
      : COIN_MAP[selectedSymbol]?.fallbackPrice || 0;
  }, [prices, selectedSymbol, activeCandles]);

  const selectedStructure = useMemo(
    () => analyzeCoinStructure(activeCandles, activeBtcCandles, selectedLivePrice),
    [activeCandles, activeBtcCandles, selectedLivePrice]
  );

  // MA series for chart
  const maSeries = useMemo(() => {
    const closes = activeCandles.map((c) => Number(c.close));
    return {
      ma20: calcSMA(closes, 20),
      ma50: calcSMA(closes, 50),
      ma200: calcSMA(closes, 200),
    };
  }, [activeCandles]);

  // Tactical horizontal overlay lines for selected coin
  const tacticalLines = useMemo(() => {
    const lines = [];
    const avgPrice = Number(portfolio?.positions?.[selectedSymbol]?.avgPrice || 0);
    if (avgPrice > 0) {
      lines.push({
        id: 'avg-price',
        kind: 'avg',
        price: avgPrice,
        label: `持有均價 ${fmtPrice(avgPrice, COIN_MAP[selectedSymbol]?.decimals || 2)}`,
        color: 'var(--info)',
        dash: '6 3',
      });
    }

    const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
    const filledMap = portfolio?.realFilledOrderIds || {};
    for (const o of orders) {
      if (o.symbol === selectedSymbol && !filledMap[o.id] && Number(o.limitPrice) > 0) {
        lines.push({
          id: `order-${o.id}`,
          kind: 'order',
          price: Number(o.limitPrice),
          label: `${o.label} ${fmtPrice(o.limitPrice, COIN_MAP[selectedSymbol]?.decimals || 2)}`,
          color: 'var(--positive)',
          dash: '4 3',
        });
      }
    }

    const corridor = portfolio?.corridorThresholds?.[selectedSymbol];
    if (corridor && (selectedSymbol === 'BTC' || selectedSymbol === 'ETH')) {
      if (Number(corridor.high) > 0) {
        lines.push({
          id: 'corridor-high',
          kind: 'corridor-high',
          price: Number(corridor.high),
          label: `走廊上緣 ${fmtPrice(corridor.high, selectedSymbol === 'BTC' ? 0 : 2)}`,
          color: 'var(--warning)',
          dash: '2 3',
        });
      }
      if (Number(corridor.low) > 0) {
        lines.push({
          id: 'corridor-low',
          kind: 'corridor-low',
          price: Number(corridor.low),
          label: `走廊下緣 ${fmtPrice(corridor.low, selectedSymbol === 'BTC' ? 0 : 2)}`,
          color: 'var(--accent)',
          dash: '2 3',
        });
      }
    }
    return lines;
  }, [portfolio, selectedSymbol]);

  // SVG Chart geometry for Section 1
  const chartGeom = useMemo(() => {
    const W = 920;
    const H = 340;
    const PAD = { top: 20, right: 92, bottom: 32, left: 16 };
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;

    if (!activeCandles.length) {
      return { W, H, PAD, plotW, plotH, minP: 0, maxP: 1, visibleLines: [], outOfRangeLines: [] };
    }

    let cMin = Infinity;
    let cMax = -Infinity;
    for (let i = 0; i < activeCandles.length; i += 1) {
      const c = activeCandles[i];
      if (Number.isFinite(c.low) && c.low < cMin) cMin = c.low;
      if (Number.isFinite(c.high) && c.high > cMax) cMax = c.high;
      if (showMA.ma20 && Number.isFinite(maSeries.ma20[i])) {
        cMin = Math.min(cMin, maSeries.ma20[i]);
        cMax = Math.max(cMax, maSeries.ma20[i]);
      }
      if (showMA.ma50 && Number.isFinite(maSeries.ma50[i])) {
        cMin = Math.min(cMin, maSeries.ma50[i]);
        cMax = Math.max(cMax, maSeries.ma50[i]);
      }
      if (showMA.ma200 && Number.isFinite(maSeries.ma200[i])) {
        cMin = Math.min(cMin, maSeries.ma200[i]);
        cMax = Math.max(cMax, maSeries.ma200[i]);
      }
    }

    let minP = cMin;
    let maxP = cMax;
    for (const line of tacticalLines) {
      const withinReason = includeFarLines || (line.price >= cMin * 0.55 && line.price <= cMax * 1.55);
      if (withinReason) {
        minP = Math.min(minP, line.price);
        maxP = Math.max(maxP, line.price);
      }
    }

    const rawSpan = Math.max(maxP - minP, maxP * 0.01 || 1);
    minP = Math.max(0, minP - rawSpan * 0.07);
    maxP = maxP + rawSpan * 0.07;
    const span = Math.max(maxP - minP, 1e-8);

    const xForIdx = (idx) => {
      if (activeCandles.length <= 1) return PAD.left + plotW / 2;
      return PAD.left + ((idx + 0.5) / activeCandles.length) * plotW;
    };
    const yForPrice = (price) => PAD.top + ((maxP - price) / span) * plotH;

    const visibleLines = tacticalLines.filter((l) => l.price >= minP && l.price <= maxP);
    const outOfRangeLines = tacticalLines.filter((l) => l.price < minP || l.price > maxP);

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const ratio = i / 4;
      const price = maxP - ratio * span;
      return { price, y: PAD.top + ratio * plotH };
    });

    const xTickIndices = [];
    const step = Math.max(1, Math.floor((activeCandles.length - 1) / 5));
    for (let i = 0; i < activeCandles.length; i += step) {
      xTickIndices.push(i);
    }
    if (xTickIndices[xTickIndices.length - 1] !== activeCandles.length - 1) {
      xTickIndices.push(activeCandles.length - 1);
    }

    const buildPath = (arr) => {
      let d = '';
      for (let i = 0; i < arr.length; i += 1) {
        const v = arr[i];
        if (!Number.isFinite(v)) continue;
        d += `${d ? ' L ' : 'M '}${xForIdx(i).toFixed(1)} ${yForPrice(v).toFixed(1)}`;
      }
      return d;
    };

    const closeVals = activeCandles.map((c) => Number(c.close));
    const closePath = buildPath(closeVals);
    const firstValidX = xForIdx(0);
    const lastValidX = xForIdx(activeCandles.length - 1);
    const areaPath = closePath
      ? `${closePath} L ${lastValidX.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} L ${firstValidX.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`
      : '';

    return {
      W,
      H,
      PAD,
      plotW,
      plotH,
      minP,
      maxP,
      xForIdx,
      yForPrice,
      yTicks,
      xTickIndices,
      visibleLines,
      outOfRangeLines,
      closePath,
      areaPath,
      ma20Path: buildPath(maSeries.ma20),
      ma50Path: buildPath(maSeries.ma50),
      ma200Path: buildPath(maSeries.ma200),
      candleWidth: Math.max(2.2, Math.min(9, (plotW / Math.max(1, activeCandles.length)) * 0.66)),
    };
  }, [activeCandles, maSeries, showMA, tacticalLines, includeFarLines]);

  const activeHoverCandle =
    hoverIdx !== null && activeCandles[hoverIdx]
      ? {
          idx: hoverIdx,
          candle: activeCandles[hoverIdx],
          ma20: maSeries.ma20[hoverIdx],
          ma50: maSeries.ma50[hoverIdx],
          ma200: maSeries.ma200[hoverIdx],
        }
      : activeCandles.length > 0
      ? {
          idx: activeCandles.length - 1,
          candle: activeCandles[activeCandles.length - 1],
          ma20: maSeries.ma20[activeCandles.length - 1],
          ma50: maSeries.ma50[activeCandles.length - 1],
          ma200: maSeries.ma200[activeCandles.length - 1],
        }
      : null;

  const selectedAvgPrice = Number(portfolio?.positions?.[selectedSymbol]?.avgPrice || 0);
  const hoverDistFromAvgPct =
    activeHoverCandle && selectedAvgPrice > 0
      ? ((activeHoverCandle.candle.close - selectedAvgPrice) / selectedAvgPrice) * 100
      : null;

  // Section 2 handlers: prefill & submit order
  const handleSelectCoin = (sym) => {
    setSelectedSymbol(sym);
    setOrderDraft((prev) => ({
      ...prev,
      symbol: sym,
      exchange: getDefaultExchangeForSymbol(sym),
      limitPrice: '',
      label: '',
    }));
  };

  const handleApplySupportPill = (sup) => {
    const decimals = COIN_MAP[selectedSymbol]?.decimals ?? 2;
    const rounded = Number(sup.price).toFixed(selectedSymbol === 'BTC' ? 0 : decimals);
    setOrderDraft((prev) => ({
      ...prev,
      symbol: selectedSymbol,
      exchange: getDefaultExchangeForSymbol(selectedSymbol),
      limitPrice: rounded,
      label: `${selectedSymbol} ${sup.label}接針`,
      note: `技術結構自動帶入 (${sup.label})`,
    }));
  };

  const orderPreview = useMemo(() => {
    const price = Number(orderDraft.limitPrice);
    const amt = Number(orderDraft.amountValue);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amt) || amt <= 0) {
      return { valid: false, qty: 0, usdCost: 0 };
    }
    if (orderDraft.inputMode === 'usd') {
      const qty = Number((amt / price).toFixed(6));
      return { valid: qty > 0, qty, usdCost: amt };
    }
    const usdCost = amt * price;
    return { valid: usdCost > 0, qty: amt, usdCost };
  }, [orderDraft]);

  const handleCreateDeepOrder = (e) => {
    e.preventDefault();
    const limitPrice = Number(orderDraft.limitPrice);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !orderPreview.valid) return;
    const sym = orderDraft.symbol;
    const latest = readPortfolioState();
    const newOrder = {
      id: `custom-${sym.toLowerCase()}-${Date.now()}`,
      symbol: sym,
      exchange: orderDraft.exchange === 'okx' ? 'okx' : 'binance',
      label: orderDraft.label.trim() || `${sym} 支撐位限價單`,
      limitPrice,
      qty: orderPreview.qty,
      note: orderDraft.note.trim() || '技術圖譜快速下單',
    };
    const next = savePortfolioState({
      ...latest,
      deepWaterOrders: [...(Array.isArray(latest.deepWaterOrders) ? latest.deepWaterOrders : []), newOrder],
    });
    setPortfolio(next);
    notifyLocalDataChanged();
    setOrderToast(`已新增「${newOrder.label}」至深水限價單（${sym} @ ${fmtPrice(limitPrice, COIN_MAP[sym]?.decimals || 2)}）`);
    setOrderDraft((prev) => ({ ...prev, label: '', note: '' }));
  };

  // Section 3: 6-Coin Matrix (always computed from 1D daily structure when available)
  const matrixRows = useMemo(() => {
    const btcDaily = normalizeCandleList(dailyDataset?.coins?.BTC?.candles);
    const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
    const filledMap = portfolio?.realFilledOrderIds || {};

    return COINS_CONFIG.map((cfg) => {
      const sym = cfg.symbol;
      const liveP = Number(prices?.[sym]?.price) > 0 ? Number(prices[sym].price) : cfg.fallbackPrice;
      const change24h = Number.isFinite(Number(prices?.[sym]?.change24h))
        ? Number(prices[sym].change24h)
        : cfg.fallbackChange24h;
      const rawCandles = normalizeCandleList(dailyDataset?.coins?.[sym]?.candles);
      const candles =
        rawCandles.length > 0
          ? rawCandles
          : normalizeCandleList(buildOfflinePreviewCandles(sym, liveP, 90));
      const struct = analyzeCoinStructure(candles, btcDaily.length ? btcDaily : candles, liveP);

      const unfilled = orders
        .filter((o) => o.symbol === sym && !filledMap[o.id] && Number(o.limitPrice) > 0)
        .sort((a, b) => Math.abs(liveP - a.limitPrice) - Math.abs(liveP - b.limitPrice));
      const nearestOrder = unfilled[0] || null;
      const nearestDistPct =
        nearestOrder && liveP > 0 ? ((nearestOrder.limitPrice - liveP) / liveP) * 100 : null;

      return {
        cfg,
        liveP,
        change24h,
        struct,
        nearestOrder,
        nearestDistPct,
      };
    });
  }, [dailyDataset, prices, portfolio]);

  // Section 4A: Alt/BTC Normalized Ratio Series
  const ratioChartData = useMemo(() => {
    const seriesByAlt = {};
    let minPct = 0;
    let maxPct = 0;
    let maxLen = 0;

    for (const sym of ALT_COINS) {
      if (!enabledAlts[sym]) continue;
      const altCandles = normalizeCandleList(activeDataset?.coins?.[sym]?.candles);
      const safeAlt =
        altCandles.length > 0
          ? altCandles
          : normalizeCandleList(buildOfflinePreviewCandles(sym, getLivePrice(sym), 90));
      const pts = calcNormalizedRatioSeries(safeAlt, activeBtcCandles);
      if (pts.length > 0) {
        seriesByAlt[sym] = pts;
        maxLen = Math.max(maxLen, pts.length);
        for (const p of pts) {
          if (Number.isFinite(p.changePct)) {
            minPct = Math.min(minPct, p.changePct);
            maxPct = Math.max(maxPct, p.changePct);
          }
        }
      }
    }

    const span = Math.max(maxPct - minPct, 2);
    const padMin = minPct - span * 0.1;
    const padMax = maxPct + span * 0.1;
    const W = 920;
    const H = 250;
    const PAD = { top: 18, right: 64, bottom: 28, left: 16 };
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;

    const xForIdx = (idx, len) => {
      if (len <= 1) return PAD.left + plotW / 2;
      return PAD.left + (idx / (len - 1)) * plotW;
    };
    const yForPct = (pct) => PAD.top + ((padMax - pct) / Math.max(1e-6, padMax - padMin)) * plotH;

    const paths = {};
    for (const sym of Object.keys(seriesByAlt)) {
      const pts = seriesByAlt[sym];
      paths[sym] = pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xForIdx(i, pts.length).toFixed(1)} ${yForPct(p.changePct).toFixed(1)}`)
        .join(' ');
    }

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const pct = padMax - (i / 4) * (padMax - padMin);
      return { pct, y: yForPct(pct) };
    });

    const refPts = Object.values(seriesByAlt)[0] || [];
    const xTickIndices = [];
    if (refPts.length > 0) {
      const step = Math.max(1, Math.floor((refPts.length - 1) / 5));
      for (let i = 0; i < refPts.length; i += step) xTickIndices.push(i);
      if (xTickIndices[xTickIndices.length - 1] !== refPts.length - 1) {
        xTickIndices.push(refPts.length - 1);
      }
    }

    return {
      W,
      H,
      PAD,
      plotW,
      plotH,
      seriesByAlt,
      paths,
      yTicks,
      xTickIndices,
      refPts,
      maxLen,
      zeroY: yForPct(0),
      xForIdx,
      yForPct,
    };
  }, [activeDataset, activeBtcCandles, enabledAlts, getLivePrice]);

  const activeHoverRatioIdx =
    ratioHoverIdx !== null && ratioHoverIdx < ratioChartData.maxLen
      ? ratioHoverIdx
      : ratioChartData.maxLen > 0
      ? ratioChartData.maxLen - 1
      : null;

  const coinDecimals = COIN_MAP[selectedSymbol]?.decimals ?? 2;
  const rsiBadge = getRsiBadge(selectedStructure?.rsi14);

  return (
    <div className="space-y-5">
      {/* Top Status & KPI Header */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                <LineChart className="w-5 h-5" style={{ color: 'var(--accent)' }} />
                技術結構 × 支撐伏擊 × 永續合約風控雷達
              </h2>
              {isOfflinePreview ? (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: 'var(--warning)',
                    backgroundColor: 'rgba(245, 158, 11, 0.14)',
                    borderColor: 'rgba(245, 158, 11, 0.35)',
                  }}
                >
                  <AlertTriangle className="w-3 h-3" /> 離線預覽模式
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
                  style={{
                    color: 'var(--positive)',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    borderColor: 'rgba(16, 185, 129, 0.3)',
                  }}
                >
                  <Activity className="w-3 h-3" /> K線即時同步 ({bar} · {fmtTimeClock(activeDataset?.fetchedAtMs) || 'LIVE'})
                </span>
              )}
              {betasMeta?.updatedAt && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border"
                  style={{
                    color: 'var(--info)',
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Zap className="w-3 h-3" /> 30D Beta 已同步至 4-Agent
                </span>
              )}
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              整合 6 幣 K 線均線、持有均價與深水掛單戰術疊圖、支撐位一鍵掛單、30D 實測 Beta 矩陣與永續資金費率雷達。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fetchKlines(bar, true)}
              disabled={klinesLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${klinesLoading ? 'animate-spin' : ''}`} />
              {isOfflinePreview ? '重試 K 線連線' : '刷新 K 線'}
            </button>
            <button
              type="button"
              onClick={() => fetchDerivativesAll(true)}
              disabled={derivMeta.status === 'loading'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${derivMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              刷新永續數據
            </button>
          </div>
        </div>

        {/* Selected Coin Quick Telemetry Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="cws-card rounded-xl p-3 space-y-1">
            <div className="text-[11px] flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>{selectedSymbol} 現價 ({COIN_MAP[selectedSymbol]?.exchange})</span>
              <span className="font-num">{bar}</span>
            </div>
            <div className="font-num text-lg font-bold" style={{ color: 'var(--accent)' }}>
              {fmtPrice(selectedLivePrice, coinDecimals)}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              90 區間：{fmtPrice(selectedStructure?.periodLow, coinDecimals)} ~ {fmtPrice(selectedStructure?.periodHigh, coinDecimals)}
            </div>
          </div>

          <div className="cws-card rounded-xl p-3 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>RSI(14) 動能狀態</div>
            <div className="flex items-center gap-2">
              <span
                className="font-num text-xs font-bold px-2.5 py-0.5 rounded-full border"
                style={{ color: rsiBadge.color, backgroundColor: rsiBadge.bg, borderColor: rsiBadge.border }}
              >
                {rsiBadge.label}
              </span>
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              MA20 {fmtPrice(selectedStructure?.ma20, coinDecimals)} · MA50 {fmtPrice(selectedStructure?.ma50, coinDecimals)}
            </div>
          </div>

          <div className="cws-card rounded-xl p-3 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>ATR(14) 波動率 & MA200</div>
            <div className="font-num text-lg font-bold">
              {Number.isFinite(selectedStructure?.atrPct) ? `${selectedStructure.atrPct.toFixed(2)}%` : '—'}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              MA200 偏離：
              {Number.isFinite(selectedStructure?.ma200DevPct)
                ? `${selectedStructure.ma200DevPct >= 0 ? '+' : ''}${selectedStructure.ma200DevPct.toFixed(1)}%`
                : '— (需200根)'}
            </div>
          </div>

          <div className="cws-card rounded-xl p-3 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>對 BTC 30 柱相關 / Beta</div>
            <div className="font-num text-lg font-bold">
              {selectedSymbol === 'BTC'
                ? '1.00x'
                : Number.isFinite(selectedStructure?.beta30d)
                ? `${selectedStructure.beta30d.toFixed(2)}x`
                : '—'}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              相關係數 r ={' '}
              {selectedSymbol === 'BTC'
                ? '1.00'
                : Number.isFinite(selectedStructure?.corr30d)
                ? selectedStructure.corr30d.toFixed(2)
                : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: 6 幣互動式戰術疊圖（純手寫 SVG） */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Coin selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {COINS_CONFIG.map((c) => {
              const active = c.symbol === selectedSymbol;
              return (
                <button
                  key={c.symbol}
                  type="button"
                  onClick={() => handleSelectCoin(c.symbol)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold transition border"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-contrast)',
                          borderColor: 'var(--accent)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-secondary)',
                          borderColor: 'var(--border-subtle)',
                        }
                  }
                >
                  {c.symbol}
                </button>
              );
            })}
          </div>

          {/* Timeframe / Mode / MA toggles */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-xl p-0.5 cws-elevated">
              {[
                { id: '1D', label: '90D 日線' },
                { id: '4H', label: '4H 波段' },
              ].map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setBar(tf.id)}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    bar === tf.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {tf.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-xl p-0.5 cws-elevated">
              {[
                { id: 'candles', label: 'K 線' },
                { id: 'line', label: '收盤曲線' },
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

            <div className="flex items-center gap-1">
              {[
                { key: 'ma20', label: 'MA20', color: 'var(--accent)' },
                { key: 'ma50', label: 'MA50', color: 'var(--warning)' },
                { key: 'ma200', label: 'MA200', color: '#a855f7' },
              ].map((ma) => (
                <button
                  key={ma.key}
                  type="button"
                  onClick={() => setShowMA((prev) => ({ ...prev, [ma.key]: !prev[ma.key] }))}
                  className="px-2 py-1 rounded-lg font-num text-[11px] font-semibold border transition"
                  style={{
                    backgroundColor: showMA[ma.key] ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: showMA[ma.key] ? ma.color : 'var(--border-subtle)',
                    color: showMA[ma.key] ? ma.color : 'var(--text-muted)',
                  }}
                >
                  {ma.label}
                </button>
              ))}
            </div>

            {tacticalLines.length > 0 && (
              <button
                type="button"
                onClick={() => setIncludeFarLines((v) => !v)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold cws-elevated"
                style={{ color: includeFarLines ? 'var(--accent)' : 'var(--text-muted)' }}
                title="展開 Y 軸以涵蓋所有遠距掛單與均價線"
              >
                {includeFarLines ? '全軸展開中' : '自動聚焦K線'}
              </button>
            )}
          </div>
        </div>

        {/* Crosshair HUD readout bar */}
        <div className="cws-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num">
          {activeHoverCandle ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-bold" style={{ color: 'var(--accent)' }}>
                  {fmtCandleTime(activeHoverCandle.candle.ts, bar)}
                </span>
                <span>O {fmtPrice(activeHoverCandle.candle.open, coinDecimals)}</span>
                <span style={{ color: 'var(--positive)' }}>H {fmtPrice(activeHoverCandle.candle.high, coinDecimals)}</span>
                <span style={{ color: 'var(--negative)' }}>L {fmtPrice(activeHoverCandle.candle.low, coinDecimals)}</span>
                <span className="font-bold">C {fmtPrice(activeHoverCandle.candle.close, coinDecimals)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {showMA.ma20 && Number.isFinite(activeHoverCandle.ma20) && (
                  <span style={{ color: 'var(--accent)' }}>MA20 {fmtPrice(activeHoverCandle.ma20, coinDecimals)}</span>
                )}
                {showMA.ma50 && Number.isFinite(activeHoverCandle.ma50) && (
                  <span style={{ color: 'var(--warning)' }}>MA50 {fmtPrice(activeHoverCandle.ma50, coinDecimals)}</span>
                )}
                {showMA.ma200 && Number.isFinite(activeHoverCandle.ma200) && (
                  <span style={{ color: '#a855f7' }}>MA200 {fmtPrice(activeHoverCandle.ma200, coinDecimals)}</span>
                )}
                {hoverDistFromAvgPct !== null && (
                  <span style={{ color: hoverDistFromAvgPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                    距均價 {hoverDistFromAvgPct >= 0 ? '+' : ''}{hoverDistFromAvgPct.toFixed(1)}%
                  </span>
                )}
              </div>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>滑鼠移入圖表檢視 K 線與戰術線數值</span>
          )}
        </div>

        {/* Pure SVG Tactical Chart */}
        <div className="cws-card rounded-xl p-2 sm:p-3 overflow-hidden">
          <svg
            viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
            className="w-full h-auto select-none touch-none"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              if (!activeCandles.length) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * chartGeom.W;
              const clamped = Math.max(
                chartGeom.PAD.left,
                Math.min(chartGeom.PAD.left + chartGeom.plotW, relX)
              );
              const idx = Math.min(
                activeCandles.length - 1,
                Math.max(0, Math.floor(((clamped - chartGeom.PAD.left) / chartGeom.plotW) * activeCandles.length))
              );
              setHoverIdx(idx);
            }}
            onTouchMove={(e) => {
              const touch = e.touches?.[0];
              if (!touch || !activeCandles.length) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((touch.clientX - rect.left) / Math.max(1, rect.width)) * chartGeom.W;
              const clamped = Math.max(
                chartGeom.PAD.left,
                Math.min(chartGeom.PAD.left + chartGeom.plotW, relX)
              );
              const idx = Math.min(
                activeCandles.length - 1,
                Math.max(0, Math.floor(((clamped - chartGeom.PAD.left) / chartGeom.plotW) * activeCandles.length))
              );
              setHoverIdx(idx);
            }}
          >
            <defs>
              <linearGradient id="cwsCloseAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal price grid */}
            {chartGeom.yTicks.map((t, i) => (
              <g key={i}>
                <line
                  x1={chartGeom.PAD.left}
                  x2={chartGeom.PAD.left + chartGeom.plotW}
                  y1={t.y}
                  y2={t.y}
                  stroke="var(--border-subtle)"
                  strokeWidth="0.7"
                  strokeDasharray="2 4"
                />
                <text
                  x={chartGeom.PAD.left + chartGeom.plotW + 6}
                  y={t.y + 3.5}
                  fontSize="10"
                  fill="var(--text-muted)"
                  className="font-num"
                >
                  {fmtPrice(t.price, coinDecimals)}
                </text>
              </g>
            ))}

            {/* X-axis date ticks */}
            {chartGeom.xTickIndices.map((idx) => {
              const x = chartGeom.xForIdx(idx);
              return (
                <text
                  key={idx}
                  x={x}
                  y={chartGeom.H - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--text-muted)"
                  className="font-num"
                >
                  {fmtCandleTime(activeCandles[idx]?.ts, bar)}
                </text>
              );
            })}

            {/* Tactical horizontal lines (Avg Price, Deep-Water Orders, Corridor) */}
            {chartGeom.visibleLines.map((line, i) => {
              const y = chartGeom.yForPrice(line.price);
              const labelOffset = i % 2 === 0 ? -4 : 11;
              return (
                <g key={line.id}>
                  <line
                    x1={chartGeom.PAD.left}
                    x2={chartGeom.PAD.left + chartGeom.plotW}
                    y1={y}
                    y2={y}
                    stroke={line.color}
                    strokeWidth="1.25"
                    strokeDasharray={line.dash}
                    opacity="0.9"
                  />
                  <rect
                    x={chartGeom.PAD.left + 4}
                    y={y + labelOffset - 10}
                    width={Math.min(230, line.label.length * 7.2 + 12)}
                    height="14"
                    rx="3"
                    fill="var(--bg-panel)"
                    opacity="0.88"
                  />
                  <text
                    x={chartGeom.PAD.left + 9}
                    y={y + labelOffset}
                    fontSize="10"
                    fontWeight="600"
                    fill={line.color}
                    className="font-num"
                  >
                    {line.label}
                  </text>
                </g>
              );
            })}

            {/* Price series: Candlesticks or Close Line */}
            {chartMode === 'candles' ? (
              activeCandles.map((c, idx) => {
                const x = chartGeom.xForIdx(idx);
                const isUp = c.close >= c.open;
                const color = isUp ? 'var(--positive)' : 'var(--negative)';
                const yHigh = chartGeom.yForPrice(c.high);
                const yLow = chartGeom.yForPrice(c.low);
                const yOpen = chartGeom.yForPrice(c.open);
                const yClose = chartGeom.yForPrice(c.close);
                const bodyTop = Math.min(yOpen, yClose);
                const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                return (
                  <g key={c.ts || idx}>
                    <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.1" />
                    <rect
                      x={x - chartGeom.candleWidth / 2}
                      y={bodyTop}
                      width={chartGeom.candleWidth}
                      height={bodyH}
                      rx="0.8"
                      fill={color}
                      opacity={hoverIdx === idx ? 1 : 0.88}
                    />
                  </g>
                );
              })
            ) : (
              <>
                {chartGeom.areaPath && <path d={chartGeom.areaPath} fill="url(#cwsCloseAreaGrad)" />}
                {chartGeom.closePath && (
                  <path
                    d={chartGeom.closePath}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
              </>
            )}

            {/* MA Overlays */}
            {showMA.ma20 && chartGeom.ma20Path && (
              <path d={chartGeom.ma20Path} fill="none" stroke="var(--accent)" strokeWidth="1.4" opacity="0.9" />
            )}
            {showMA.ma50 && chartGeom.ma50Path && (
              <path d={chartGeom.ma50Path} fill="none" stroke="var(--warning)" strokeWidth="1.4" opacity="0.9" />
            )}
            {showMA.ma200 && chartGeom.ma200Path && (
              <path d={chartGeom.ma200Path} fill="none" stroke="#a855f7" strokeWidth="1.5" opacity="0.9" />
            )}

            {/* Interactive Crosshair */}
            {hoverIdx !== null && activeCandles[hoverIdx] && (
              <g>
                <line
                  x1={chartGeom.xForIdx(hoverIdx)}
                  x2={chartGeom.xForIdx(hoverIdx)}
                  y1={chartGeom.PAD.top}
                  y2={chartGeom.PAD.top + chartGeom.plotH}
                  stroke="var(--text-muted)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <line
                  x1={chartGeom.PAD.left}
                  x2={chartGeom.PAD.left + chartGeom.plotW}
                  y1={chartGeom.yForPrice(activeCandles[hoverIdx].close)}
                  y2={chartGeom.yForPrice(activeCandles[hoverIdx].close)}
                  stroke="var(--text-muted)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={chartGeom.xForIdx(hoverIdx)}
                  cy={chartGeom.yForPrice(activeCandles[hoverIdx].close)}
                  r="4"
                  fill="var(--accent)"
                  stroke="var(--bg-card)"
                  strokeWidth="1.5"
                />
              </g>
            )}
          </svg>

          {/* Legend & Out-of-Range Tactical Lines note */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 px-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: 'var(--info)' }} /> 持有均價線
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: 'var(--positive)' }} /> 未成交深水單
              </span>
              {(selectedSymbol === 'BTC' || selectedSymbol === 'ETH') && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: 'var(--warning)' }} /> 走廊上下緣
                </span>
              )}
            </div>
            {chartGeom.outOfRangeLines.length > 0 && (
              <button
                type="button"
                onClick={() => setIncludeFarLines(true)}
                className="font-num underline"
                style={{ color: 'var(--accent)' }}
              >
                另有 {chartGeom.outOfRangeLines.length} 條遠距戰術線在圖外（點擊展開全軸）
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: 一鍵支撐位掛單面板 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              一鍵支撐位掛單面板（{selectedSymbol}）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              點擊下方演算法支撐位膠囊即可自動帶入限價單表單，寫入後即時同步至總覽深水掛單與戰術圖表。
            </p>
          </div>
          {onJumpToOverview && (
            <button
              type="button"
              onClick={onJumpToOverview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90"
              style={{ color: 'var(--accent)' }}
            >
              前往總覽管理掛單 →
            </button>
          )}
        </div>

        {/* Clickable Support Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {selectedStructure?.suggestedSupports?.length > 0 ? (
            selectedStructure.suggestedSupports.map((sup) => {
              const discPct =
                selectedLivePrice > 0 ? ((sup.price - selectedLivePrice) / selectedLivePrice) * 100 : 0;
              return (
                <button
                  key={sup.id || sup.label}
                  type="button"
                  onClick={() => handleApplySupportPill(sup)}
                  className="cws-card rounded-xl px-3 py-2 text-left transition hover:opacity-90 flex items-center gap-2.5"
                >
                  <div>
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                      {sup.label}
                    </div>
                    <div className="font-num text-xs font-bold" style={{ color: 'var(--positive)' }}>
                      {fmtPrice(sup.price, coinDecimals)}
                    </div>
                  </div>
                  <span
                    className="font-num text-[11px] px-1.5 py-0.5 rounded-md"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    {discPct >= 0 ? '+' : ''}{discPct.toFixed(1)}%
                  </span>
                </button>
              );
            })
          ) : (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              目前尚無低於現價之有效支撐建議，可手動輸入限價單價格。
            </div>
          )}
        </div>

        {orderToast && (
          <div
            className="rounded-xl px-3.5 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border"
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              borderColor: 'rgba(16, 185, 129, 0.35)',
              color: 'var(--positive)',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> {orderToast}
            </span>
            {onJumpToOverview && (
              <button
                type="button"
                onClick={onJumpToOverview}
                className="underline font-bold"
              >
                前往總覽確認 →
              </button>
            )}
          </div>
        )}

        {/* Inline Quick Deep-Water Order Form */}
        <form onSubmit={handleCreateDeepOrder} className="cws-elevated rounded-xl p-3.5 space-y-3">
          <div className="text-xs font-bold flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            快速新增深水限價單
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                幣種
              </label>
              <select
                value={orderDraft.symbol}
                onChange={(e) => {
                  const sym = e.target.value;
                  setOrderDraft((prev) => ({
                    ...prev,
                    symbol: sym,
                    exchange: getDefaultExchangeForSymbol(sym),
                  }));
                }}
                className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold"
              >
                {COINS_CONFIG.map((c) => (
                  <option key={c.symbol} value={c.symbol}>
                    {c.symbol}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                交易所帳戶
              </label>
              <select
                value={orderDraft.exchange}
                onChange={(e) => setOrderDraft((prev) => ({ ...prev, exchange: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full font-semibold"
              >
                <option value="binance">Binance 幣安</option>
                <option value="okx">OKX 帳戶</option>
              </select>
            </div>

            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                限價價格 (USD)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                placeholder="點擊上方支撐自動帶入"
                value={orderDraft.limitPrice}
                onChange={(e) => setOrderDraft((prev) => ({ ...prev, limitPrice: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full font-num"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {orderDraft.inputMode === 'usd' ? '預算金額 (USDT)' : `買入顆數 (${orderDraft.symbol})`}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setOrderDraft((prev) => ({
                      ...prev,
                      inputMode: prev.inputMode === 'usd' ? 'qty' : 'usd',
                    }))
                  }
                  className="text-[10px] underline font-semibold"
                  style={{ color: 'var(--accent)' }}
                >
                  切換{orderDraft.inputMode === 'usd' ? '顆數' : 'USDT'}
                </button>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={orderDraft.amountValue}
                onChange={(e) => setOrderDraft((prev) => ({ ...prev, amountValue: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full font-num"
              />
            </div>

            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                掛單標籤
              </label>
              <input
                type="text"
                placeholder={`${orderDraft.symbol} 深水限價單`}
                value={orderDraft.label}
                onChange={(e) => setOrderDraft((prev) => ({ ...prev, label: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full"
              />
            </div>

            <div>
              <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                戰術備註
              </label>
              <input
                type="text"
                placeholder="例如：ATR 支撐接針"
                value={orderDraft.note}
                onChange={(e) => setOrderDraft((prev) => ({ ...prev, note: e.target.value }))}
                className="cws-input rounded-xl px-3 py-2 w-full"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <div className="font-num" style={{ color: 'var(--text-secondary)' }}>
              {orderPreview.valid ? (
                <span>
                  預估委託：<strong style={{ color: 'var(--accent)' }}>{maskValue(privacyMode, `${orderPreview.qty} ${orderDraft.symbol}`)}</strong>
                  {' · '}成本{' '}
                  <strong style={{ color: 'var(--accent)' }}>
                    {maskValue(privacyMode, formatMoney(orderPreview.usdCost, currencyPrefs))}
                  </strong>
                </span>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>請填入有效限價與金額以計算委託顆數</span>
              )}
            </div>
            <button
              type="submit"
              disabled={!orderPreview.valid}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 寫入深水限價單
            </button>
          </div>
        </form>
      </div>

      {/* Section 3: 6 幣技術面 × 實測 Beta 矩陣 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              6 幣技術面 × 實測 Beta 矩陣
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              基準：90D 日線 (1D)。非離線日線載入時自動計算 30D 對 BTC 實測 Beta 並同步至「4-Agent 總經智庫」壓力測試模擬器。
            </p>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <th className="py-2 text-left">幣種</th>
                <th className="py-2 text-right">即時現價</th>
                <th className="py-2 text-center">RSI(14)</th>
                <th className="py-2 text-right">MA200 偏離率</th>
                <th className="py-2 text-right">ATR(14) 波動</th>
                <th className="py-2 text-right">30D 相關係數</th>
                <th className="py-2 text-right">實測 Beta</th>
                <th className="py-2 text-right">距最近未成交深水單</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {matrixRows.map(({ cfg, liveP, change24h, struct, nearestOrder, nearestDistPct }) => {
                const badge = getRsiBadge(struct?.rsi14);
                const isSelected = cfg.symbol === selectedSymbol;
                return (
                  <tr
                    key={cfg.symbol}
                    onClick={() => handleSelectCoin(cfg.symbol)}
                    className="cursor-pointer transition hover:opacity-90"
                    style={isSelected ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                  >
                    <td className="py-2.5 font-bold">
                      <span>{cfg.symbol}</span>
                      <span className="ml-1.5 text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        {cfg.exchange}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-num">
                      <div className="font-bold">{fmtPrice(liveP, cfg.decimals)}</div>
                      <div
                        className="text-[10px]"
                        style={{ color: change24h >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                      </div>
                    </td>
                    <td className="py-2.5 text-center">
                      <span
                        className="font-num text-[11px] font-bold px-2 py-0.5 rounded-full border"
                        style={{ color: badge.color, backgroundColor: badge.bg, borderColor: badge.border }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td
                      className="py-2.5 text-right font-num"
                      style={{
                        color: Number.isFinite(struct?.ma200DevPct)
                          ? struct.ma200DevPct >= 0
                            ? 'var(--positive)'
                            : 'var(--negative)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {Number.isFinite(struct?.ma200DevPct)
                        ? `${struct.ma200DevPct >= 0 ? '+' : ''}${struct.ma200DevPct.toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 text-right font-num">
                      {Number.isFinite(struct?.atrPct) ? `${struct.atrPct.toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-2.5 text-right font-num">
                      {cfg.symbol === 'BTC'
                        ? '1.00'
                        : Number.isFinite(struct?.corr30d)
                        ? struct.corr30d.toFixed(2)
                        : '—'}
                    </td>
                    <td className="py-2.5 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                      {cfg.symbol === 'BTC'
                        ? '1.00x'
                        : Number.isFinite(struct?.beta30d)
                        ? `${struct.beta30d.toFixed(2)}x`
                        : '—'}
                    </td>
                    <td className="py-2.5 text-right font-num">
                      {nearestOrder ? (
                        <div>
                          <span style={{ color: nearestDistPct <= 0 ? 'var(--positive)' : 'var(--warning)' }}>
                            {nearestDistPct >= 0 ? '+' : ''}{nearestDistPct.toFixed(1)}%
                          </span>
                          <span className="ml-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            ({fmtPrice(nearestOrder.limitPrice, cfg.decimals)})
                          </span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>無掛單</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:hidden">
          {matrixRows.map(({ cfg, liveP, change24h, struct, nearestOrder, nearestDistPct }) => {
            const badge = getRsiBadge(struct?.rsi14);
            return (
              <div
                key={cfg.symbol}
                onClick={() => handleSelectCoin(cfg.symbol)}
                className="cws-card rounded-xl p-3 space-y-2 text-xs cursor-pointer"
                style={cfg.symbol === selectedSymbol ? { borderColor: 'var(--accent)' } : undefined}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">
                    {cfg.symbol} <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>{cfg.exchange}</span>
                  </span>
                  <span
                    className="font-num text-[11px] font-bold px-2 py-0.5 rounded-full border"
                    style={{ color: badge.color, backgroundColor: badge.bg, borderColor: badge.border }}
                  >
                    {badge.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-num">
                  <span className="font-bold text-sm">{fmtPrice(liveP, cfg.decimals)}</span>
                  <span style={{ color: change24h >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                    {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  <div>ATR：{Number.isFinite(struct?.atrPct) ? `${struct.atrPct.toFixed(2)}%` : '—'}</div>
                  <div>Beta：{cfg.symbol === 'BTC' ? '1.00x' : Number.isFinite(struct?.beta30d) ? `${struct.beta30d.toFixed(2)}x` : '—'}</div>
                  <div>相關：{cfg.symbol === 'BTC' ? '1.00' : Number.isFinite(struct?.corr30d) ? struct.corr30d.toFixed(2) : '—'}</div>
                  <div>
                    深水單：{nearestOrder ? `${nearestDistPct >= 0 ? '+' : ''}${nearestDistPct.toFixed(1)}%` : '無'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 4A: Alt / BTC 相對強弱輪動曲線（純 SVG） */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Alt / BTC 相對強弱輪動曲線（{bar === '4H' ? '4H 波段' : '90D 日線'}）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              以區間起點歸零為基準比較山寨相對 BTC 匯率漲跌幅，快速辨識領漲與抗跌板塊。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ALT_COINS.map((sym) => {
              const on = enabledAlts[sym];
              const color = ALT_LINE_COLORS[sym];
              const pts = ratioChartData.seriesByAlt[sym];
              const latestPct = pts?.length ? pts[pts.length - 1].changePct : null;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setEnabledAlts((prev) => ({ ...prev, [sym]: !prev[sym] }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-num font-bold border transition"
                  style={{
                    backgroundColor: on ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: on ? color : 'var(--border-subtle)',
                    color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color, opacity: on ? 1 : 0.35 }} />
                  <span>{sym}/BTC</span>
                  {on && Number.isFinite(latestPct) && (
                    <span style={{ color: latestPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                      {latestPct >= 0 ? '+' : ''}{latestPct.toFixed(1)}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Hover readout */}
        {activeHoverRatioIdx !== null && (
          <div className="cws-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num">
            <span className="font-bold" style={{ color: 'var(--accent)' }}>
              {fmtCandleTime(ratioChartData.refPts[activeHoverRatioIdx]?.ts, bar)}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {ALT_COINS.filter((s) => enabledAlts[s] && ratioChartData.seriesByAlt[s]?.[activeHoverRatioIdx]).map((sym) => {
                const pt = ratioChartData.seriesByAlt[sym][activeHoverRatioIdx];
                return (
                  <span key={sym} style={{ color: ALT_LINE_COLORS[sym] }}>
                    {sym}/BTC {pt.changePct >= 0 ? '+' : ''}{pt.changePct.toFixed(2)}%
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div className="cws-card rounded-xl p-2 sm:p-3 overflow-hidden">
          {ratioChartData.maxLen > 1 ? (
            <svg
              viewBox={`0 0 ${ratioChartData.W} ${ratioChartData.H}`}
              className="w-full h-auto select-none touch-none"
              onMouseLeave={() => setRatioHoverIdx(null)}
              onMouseMove={(e) => {
                if (!ratioChartData.maxLen) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * ratioChartData.W;
                const clamped = Math.max(
                  ratioChartData.PAD.left,
                  Math.min(ratioChartData.PAD.left + ratioChartData.plotW, relX)
                );
                const ratio = (clamped - ratioChartData.PAD.left) / Math.max(1, ratioChartData.plotW);
                const idx = Math.round(ratio * (ratioChartData.maxLen - 1));
                setRatioHoverIdx(Math.min(ratioChartData.maxLen - 1, Math.max(0, idx)));
              }}
            >
              {/* Y Grid */}
              {ratioChartData.yTicks.map((t, i) => (
                <g key={i}>
                  <line
                    x1={ratioChartData.PAD.left}
                    x2={ratioChartData.PAD.left + ratioChartData.plotW}
                    y1={t.y}
                    y2={t.y}
                    stroke="var(--border-subtle)"
                    strokeWidth="0.7"
                    strokeDasharray="2 4"
                  />
                  <text
                    x={ratioChartData.PAD.left + ratioChartData.plotW + 6}
                    y={t.y + 3.5}
                    fontSize="10"
                    fill="var(--text-muted)"
                    className="font-num"
                  >
                    {t.pct >= 0 ? '+' : ''}{t.pct.toFixed(1)}%
                  </text>
                </g>
              ))}

              {/* 0% Baseline */}
              <line
                x1={ratioChartData.PAD.left}
                x2={ratioChartData.PAD.left + ratioChartData.plotW}
                y1={ratioChartData.zeroY}
                y2={ratioChartData.zeroY}
                stroke="var(--text-muted)"
                strokeWidth="1"
                strokeDasharray="4 3"
                opacity="0.75"
              />

              {/* X Ticks */}
              {ratioChartData.xTickIndices.map((idx) => (
                <text
                  key={idx}
                  x={ratioChartData.xForIdx(idx, ratioChartData.refPts.length)}
                  y={ratioChartData.H - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--text-muted)"
                  className="font-num"
                >
                  {fmtCandleTime(ratioChartData.refPts[idx]?.ts, bar)}
                </text>
              ))}

              {/* Alt Ratio Lines */}
              {ALT_COINS.map((sym) => {
                if (!enabledAlts[sym] || !ratioChartData.paths[sym]) return null;
                return (
                  <path
                    key={sym}
                    d={ratioChartData.paths[sym]}
                    fill="none"
                    stroke={ALT_LINE_COLORS[sym]}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

              {/* Hover Vertical Line & Dots */}
              {ratioHoverIdx !== null && ratioChartData.maxLen > 1 && (
                <g>
                  <line
                    x1={ratioChartData.xForIdx(ratioHoverIdx, ratioChartData.maxLen)}
                    x2={ratioChartData.xForIdx(ratioHoverIdx, ratioChartData.maxLen)}
                    y1={ratioChartData.PAD.top}
                    y2={ratioChartData.PAD.top + ratioChartData.plotH}
                    stroke="var(--text-muted)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  {ALT_COINS.map((sym) => {
                    const pts = ratioChartData.seriesByAlt[sym];
                    const pt = pts?.[ratioHoverIdx];
                    if (!enabledAlts[sym] || !pt) return null;
                    return (
                      <circle
                        key={sym}
                        cx={ratioChartData.xForIdx(ratioHoverIdx, pts.length)}
                        cy={ratioChartData.yForPct(pt.changePct)}
                        r="3.5"
                        fill={ALT_LINE_COLORS[sym]}
                        stroke="var(--bg-card)"
                        strokeWidth="1.2"
                      />
                    );
                  })}
                </g>
              )}
            </svg>
          ) : (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              請至少開啟一個山寨幣別以顯示相對強弱曲線。
            </div>
          )}
        </div>
      </div>

      {/* Section 4B: 6 幣永續合約風控雷達 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <Flame className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              6 幣永續合約風控雷達
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              監控 6 幣永續資金費率、年化槓桿成本、未平倉量 (OI) 與多空帳戶比，識別過熱防插針或空頭擠壓窗口。
            </p>
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            {derivMeta.status === 'error'
              ? '永續合約即時端點暫時無回應'
              : derivMeta.timeLabel
              ? `更新時間：${derivMeta.timeLabel}${derivMeta.sources.length ? ` · ${derivMeta.sources.join(' / ')}` : ''}`
              : '載入中...'}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {COINS_CONFIG.map((cfg) => {
            const d = derivatives?.coins?.[cfg.symbol] || null;
            const riskStyle = getRiskStyle(d?.risk);
            const fr = Number.isFinite(Number(d?.fundingRatePct)) ? Number(d.fundingRatePct) : null;
            const ann = Number.isFinite(Number(d?.annualizedPct)) ? Number(d.annualizedPct) : null;
            const oiUsd = Number.isFinite(Number(d?.openInterestUsd)) ? Number(d.openInterestUsd) : null;
            const lsr = Number.isFinite(Number(d?.longShortRatio)) ? Number(d.longShortRatio) : null;

            return (
              <div key={cfg.symbol} className="cws-card rounded-xl p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm">{cfg.symbol}-USDT-SWAP</span>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {d?.provider || cfg.exchange}
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-bold border"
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
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>資金費率 (8H)</div>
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
    </div>
  );
}
