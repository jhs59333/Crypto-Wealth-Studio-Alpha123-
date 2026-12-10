import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Flame,
  Globe,
  Layers,
  LineChart,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  analyzeCoinStructure,
  calcBullMarketSupportBand,
  mapWeeklyBmsbToCandles,
} from '../utils/taMetrics';
import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from '../utils/portfolioStore';
import { CLOUD_APPLIED_EVENT } from '../utils/gistSync';
import {
  COINS_CONFIG,
  ETF_AND_ONCHAIN,
  ETF_DAILY_FLOW_TABLE,
  MACRO_ANCHORS,
} from '../data/marketSnapshot';
import EtfFlowChart from './EtfFlowChart';

const KLINES_CACHE_KEY = 'cws_v17_klines_cache_v2';
const KLINES_TTL_MS = 5 * 60 * 1000;
const DERIV_ALL_CACHE_KEY = 'cws_v17_derivatives_all_cache';
const DERIV_ALL_AT_KEY = 'cws_v17_derivatives_all_at';
const DERIV_TTL_MS = 5 * 60 * 1000;
const MACRO_CACHE_TIME_KEY = 'cws_v17_macro_live_at';
const MACRO_CACHE_DATA_KEY = 'cws_v17_macro_live_cache';
const MACRO_TTL_MS = 60 * 60 * 1000;

const FNG_ZH_MAP = {
  'Extreme Fear': '極度恐慌',
  Fear: '恐慌',
  Neutral: '中性',
  Greed: '貪婪',
  'Extreme Greed': '極度貪婪',
};

const COIN_MAP = Object.fromEntries(COINS_CONFIG.map((c) => [c.symbol, c]));

function getFearGreedTone(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return { color: 'var(--warning)', label: '極度恐慌' };
  if (n <= 24) return { color: 'var(--negative)', label: '極度恐慌' };
  if (n <= 44) return { color: 'var(--warning)', label: '恐慌' };
  if (n <= 55) return { color: 'var(--info)', label: '中性' };
  if (n <= 74) return { color: 'var(--positive)', label: '貪婪' };
  return { color: 'var(--positive)', label: '極度貪婪' };
}

function FearGreedSparkline({ history }) {
  if (!Array.isArray(history)) return null;
  const clean = history.filter((pt) => pt && Number.isFinite(Number(pt.value)));
  if (clean.length < 2) return null;
  const w = 220;
  const h = 36;
  const coords = clean.map((pt, idx) => ({
    ...pt,
    x: 4 + (idx / (clean.length - 1)) * (w - 8),
    y: h - 4 - (Math.max(0, Math.min(100, Number(pt.value))) / 100) * (h - 8),
  }));
  const pathD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const vals = clean.map((x) => Number(x.value));
  return (
    <div className="pt-1 space-y-0.5">
      <div className="flex justify-between font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span>30D 區間：{Math.min(...vals)}～{Math.max(...vals)}</span>
        <span>{clean[0].date} → {clean[clean.length - 1].date}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-8 overflow-visible">
        <path
          d={pathD}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function normalizeCandleList(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.candles) ? raw.candles : [];
  return list.filter(
    (c) =>
      c &&
      Number.isFinite(Number(c.ts)) &&
      Number.isFinite(Number(c.open)) &&
      Number(c.open) > 0 &&
      Number.isFinite(Number(c.high)) &&
      Number(c.high) > 0 &&
      Number.isFinite(Number(c.low)) &&
      Number(c.low) > 0 &&
      Number.isFinite(Number(c.close)) &&
      Number(c.close) > 0
  );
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

function formatFlowM(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '待公布';
  const n = Number(val);
  if (n === 0) return '$0.0M';
  const sign = n > 0 ? '+' : '-';
  return `${sign}$${Math.abs(n).toFixed(1)}M`;
}

function flowColor(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'var(--text-muted)';
  const n = Number(val);
  if (n > 0) return 'var(--positive)';
  if (n < 0) return 'var(--negative)';
  return 'var(--text-secondary)';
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
  privacyMode = false,
  onJumpToOverview,
}) {
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [selectedSymbol, setSelectedSymbol] = useState('BTC');
  const [bar, setBar] = useState('1D');
  const [chartMode, setChartMode] = useState('candles'); // 'candles' | 'line'
  const [showBmsb, setShowBmsb] = useState(true);
  const [includeFarLines, setIncludeFarLines] = useState(false);

  const [klinesByBar, setKlinesByBar] = useState({ '1D': null, '4H': null, '1W': null });
  const [klinesLoading, setKlinesLoading] = useState(false);
  const [klinesErrorByBar, setKlinesErrorByBar] = useState({ '1D': '', '4H': '', '1W': '' });

  const [derivatives, setDerivatives] = useState(null);
  const [derivMeta, setDerivMeta] = useState({ status: 'idle', timeLabel: '', sources: [] });

  const [liveMacro, setLiveMacro] = useState(null);
  const [macroSyncMeta, setMacroSyncMeta] = useState({ status: 'fallback', timeLabel: '' });
  const [etfTab, setEtfTab] = useState('btc'); // 'btc' | 'eth'
  const [showEtfTable, setShowEtfTable] = useState(true);

  // Hover & support copy state
  const [hoverIdx, setHoverIdx] = useState(null);
  const [copiedSupportId, setCopiedSupportId] = useState('');

  const pricesRef = useRef(prices);
  pricesRef.current = prices;
  const klinesByBarRef = useRef(klinesByBar);
  klinesByBarRef.current = klinesByBar;
  const klinesInflightRef = useRef(0);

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

  const fetchKlines = useCallback(async (targetBar, force = false) => {
    if (!force) {
      const cached = readKlinesCacheEntry(targetBar);
      if (cached) {
        setKlinesErrorByBar((prev) => ({ ...prev, [targetBar]: '' }));
        setKlinesByBar((prev) => ({ ...prev, [targetBar]: cached }));
        return cached;
      }
    }

    klinesInflightRef.current += 1;
    setKlinesLoading(true);
    setKlinesErrorByBar((prev) => ({ ...prev, [targetBar]: '' }));
    try {
      let rawCoins = null;
      let fetchedAt = new Date().toISOString();
      const limit = targetBar === '1D' ? 180 : targetBar === '1W' ? 80 : 90;

      try {
        const url = `/api/klines-live?bar=${encodeURIComponent(targetBar)}&limit=${limit}${force ? '&force=1' : ''}`;
        const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          const btcCandles = normalizeCandleList(json?.coins?.BTC?.candles);
          if (json && json.ok !== false && btcCandles.length >= 5) {
            rawCoins = json.coins;
            fetchedAt = json.fetchedAt || fetchedAt;
          }
        }
      } catch {
        // fallback directly to public exchange REST endpoints (e.g., local Vite dev)
      }

      if (!rawCoins) {
        const okxBar = targetBar === '4H' ? '4H' : targetBar === '1W' ? '1Wutc' : '1D';
        const binInterval = targetBar === '4H' ? '4h' : targetBar === '1W' ? '1w' : '1d';
        const directCoins = {};
        await Promise.all(
          COINS_CONFIG.map(async (c) => {
            try {
              const okxRes = await fetch(
                `https://www.okx.com/api/v5/market/candles?instId=${c.symbol}-USDT&bar=${okxBar}&limit=${limit}`,
                { signal: AbortSignal.timeout(5000) }
              );
              if (okxRes.ok) {
                const oj = await okxRes.json();
                if (oj?.code === '0' && Array.isArray(oj.data) && oj.data.length > 0) {
                  const candles = oj.data
                    .map((r) => ({
                      ts: Number(r[0]),
                      open: Number(r[1]),
                      high: Number(r[2]),
                      low: Number(r[3]),
                      close: Number(r[4]),
                      volume: Number(r[5]) || 0,
                    }))
                    .filter((x) => Number.isFinite(x.ts) && x.open > 0 && x.high > 0 && x.low > 0 && x.close > 0)
                    .sort((a, b) => a.ts - b.ts);
                  if (candles.length > 0) {
                    directCoins[c.symbol] = { symbol: c.symbol, provider: 'OKX Direct', candles };
                    return;
                  }
                }
              }
            } catch {
              // fallback to Binance
            }
            try {
              const binRes = await fetch(
                `https://api.binance.com/api/v3/klines?symbol=${c.symbol}USDT&interval=${binInterval}&limit=${limit}`,
                { signal: AbortSignal.timeout(5000) }
              );
              if (binRes.ok) {
                const rows = await binRes.json();
                if (Array.isArray(rows) && rows.length > 0) {
                  const candles = rows
                    .map((r) => ({
                      ts: Number(r[0]),
                      open: Number(r[1]),
                      high: Number(r[2]),
                      low: Number(r[3]),
                      close: Number(r[4]),
                      volume: Number(r[5]) || 0,
                    }))
                    .filter((x) => Number.isFinite(x.ts) && x.open > 0 && x.high > 0 && x.low > 0 && x.close > 0)
                    .sort((a, b) => a.ts - b.ts);
                  if (candles.length > 0) {
                    directCoins[c.symbol] = { symbol: c.symbol, provider: 'Binance Direct', candles };
                  }
                }
              }
            } catch {
              // ignore coin failure
            }
          })
        );
        if (normalizeCandleList(directCoins.BTC?.candles).length >= 5) {
          rawCoins = directCoins;
        }
      }

      if (!rawCoins) {
        throw new Error('暫無法取得完整即時 K 線資料');
      }

      const mergedCoins = {};
      for (const c of COINS_CONFIG) {
        const item = rawCoins?.[c.symbol];
        const candles = normalizeCandleList(item?.candles);
        mergedCoins[c.symbol] = {
          symbol: c.symbol,
          provider: item?.provider || 'OKX/Binance',
          candles,
        };
      }

      const entry = {
        fetchedAtMs: Date.now(),
        fetchedAt,
        coins: mergedCoins,
      };
      writeKlinesCacheEntry(targetBar, entry);
      setKlinesByBar((prev) => ({ ...prev, [targetBar]: entry }));
      return entry;
    } catch {
      setKlinesErrorByBar((prev) => ({
        ...prev,
        [targetBar]: '暫無即時 K 線數據（請確認網路連線或稍後重試）',
      }));
      return null;
    } finally {
      klinesInflightRef.current = Math.max(0, klinesInflightRef.current - 1);
      if (klinesInflightRef.current === 0) {
        setKlinesLoading(false);
      }
    }
  }, []);

  const fetchLiveMacro = useCallback(async (force = false) => {
    const nowMs = Date.now();
    const cachedAtRaw = Number(localStorage.getItem(MACRO_CACHE_TIME_KEY) || '0');
    const cachedRaw = localStorage.getItem(MACRO_CACHE_DATA_KEY);
    if (!force && cachedAtRaw > 0 && nowMs - cachedAtRaw < MACRO_TTL_MS && cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && (parsed.fearGreed || parsed.stablecoins || parsed.anchors || parsed.etfFlows)) {
          setLiveMacro(parsed);
          setMacroSyncMeta({ status: 'cached-hourly', timeLabel: fmtTimeClock(cachedAtRaw) });
          return;
        }
      } catch {
        // ignore parse failure
      }
    }

    setMacroSyncMeta((prev) => ({ ...prev, status: 'loading' }));
    let payload = null;

    try {
      const endpoint = force ? '/api/macro-live?force=1' : '/api/macro-live';
      const res = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(6500) });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (json?.fearGreed || json?.stablecoins || json?.anchors || json?.etfFlows) {
          payload = json;
        }
      }
    } catch {
      // fallback directly in browser when running local Vite dev
    }

    if (!payload) {
      try {
        const [fngRes, llamaRes] = await Promise.allSettled([
          fetch('https://api.alternative.me/fng/?limit=30', { signal: AbortSignal.timeout(5500) }),
          fetch('https://stablecoins.llama.fi/stablecoins?includePrices=false', { signal: AbortSignal.timeout(5500) }),
        ]);

        let fearGreed = null;
        if (fngRes.status === 'fulfilled' && fngRes.value.ok) {
          try {
            const fj = await fngRes.value.json();
            const rows = Array.isArray(fj?.data) ? fj.data : [];
            if (rows.length > 0) {
              const val = Number(rows[0].value);
              const prev = rows[1] ? Number(rows[1].value) : null;
              const cls = String(rows[0].value_classification || '');
              const history30 = rows
                .slice(0, 30)
                .reverse()
                .map((r) => ({
                  date: r?.timestamp ? new Date(Number(r.timestamp) * 1000).toISOString().slice(5, 10) : '',
                  value: Number(r?.value),
                  classification: String(r?.value_classification || ''),
                }))
                .filter((x) => Number.isFinite(x.value));
              fearGreed = {
                value: Number.isFinite(val) ? val : null,
                prevValue: Number.isFinite(prev) ? prev : null,
                delta: Number.isFinite(val) && Number.isFinite(prev) ? val - prev : null,
                classification: cls,
                zhLabel: FNG_ZH_MAP[cls] || cls,
                history30,
              };
            }
          } catch {
            // ignore non-JSON alternative.me response
          }
        }

        let stablecoins = null;
        if (llamaRes.status === 'fulfilled' && llamaRes.value.ok) {
          try {
            const lj = await llamaRes.value.json();
            const assets = Array.isArray(lj?.peggedAssets) ? lj.peggedAssets : [];
            const usdt = assets.find((a) => a.symbol === 'USDT');
            const usdc = assets.find((a) => a.symbol === 'USDC');
            if (usdt?.circulating?.peggedUSD) {
              const usdtB = Number(usdt.circulating.peggedUSD) / 1e9;
              const prevW = Number(usdt.circulatingPrevWeek?.peggedUSD || 0) / 1e9;
              const prevM = Number(usdt.circulatingPrevMonth?.peggedUSD || 0) / 1e9;
              const d7 = prevW > 0 ? usdtB - prevW : null;
              const d30 = prevM > 0 ? usdtB - prevM : null;
              const parts = [
                d7 !== null ? `7D ${d7 >= 0 ? '+' : ''}${d7.toFixed(2)}B` : '',
                d30 !== null ? `30D ${d30 >= 0 ? '+' : ''}${d30.toFixed(2)}B` : '',
              ].filter(Boolean);
              stablecoins = {
                usdtB,
                usdcB: usdc?.circulating?.peggedUSD ? Number(usdc.circulating.peggedUSD) / 1e9 : null,
                usdtFormatted: `$${usdtB.toFixed(2)}B${parts.length > 0 ? ` (${parts.join(' / ')})` : ''}`,
              };
            }
          } catch {
            // ignore non-JSON DefiLlama response
          }
        }

        if (fearGreed || stablecoins) {
          payload = { fetchedAt: new Date(nowMs).toISOString(), fearGreed, stablecoins, anchors: null };
        }
      } catch {
        // ignore fallback errors
      }
    }

    if (payload && (payload.fearGreed || payload.stablecoins || payload.anchors || payload.etfFlows)) {
      setLiveMacro(payload);
      localStorage.setItem(MACRO_CACHE_TIME_KEY, String(nowMs));
      localStorage.setItem(MACRO_CACHE_DATA_KEY, JSON.stringify(payload));
      setMacroSyncMeta({ status: 'live-synced', timeLabel: fmtTimeClock(nowMs) });
    } else {
      setLiveMacro((prev) => prev || null);
      setMacroSyncMeta((prev) =>
        prev?.status === 'live-synced' || prev?.status === 'cached-hourly'
          ? prev
          : { status: 'fallback', timeLabel: '' }
      );
    }
  }, []);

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
      let json = null;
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
        // fallback directly to public OKX derivatives endpoints (e.g., local Vite dev)
      }

      if (!json) {
        const coins = {};
        const classifyFr = (frPct) => {
          if (!Number.isFinite(frPct)) return { level: 'unknown', label: '數據不足', tone: 'muted' };
          if (frPct >= 0.03) return { level: 'overheated', label: '過熱防插針', tone: 'negative' };
          if (frPct < 0) return { level: 'squeeze', label: '空頭擁擠・接針高勝率', tone: 'positive' };
          return { level: 'neutral', label: '中性槓桿', tone: 'info' };
        };
        await Promise.all(
          COINS_CONFIG.map(async (c) => {
            const instId = `${c.symbol}-USDT-SWAP`;
            try {
              const [frRes, oiRes] = await Promise.allSettled([
                fetch(`https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`, { signal: AbortSignal.timeout(4500) }),
                fetch(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`, { signal: AbortSignal.timeout(4500) }),
              ]);
              let fundingRatePct = null;
              let openInterestUsd = null;
              if (frRes.status === 'fulfilled' && frRes.value.ok) {
                const fj = await frRes.value.json();
                const r = Number(fj?.data?.[0]?.fundingRate);
                if (Number.isFinite(r)) fundingRatePct = r * 100;
              }
              if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
                const oj = await oiRes.value.json();
                const oi = Number(oj?.data?.[0]?.oiUsd);
                if (Number.isFinite(oi) && oi > 0) openInterestUsd = oi;
              }
              if (fundingRatePct !== null || openInterestUsd !== null) {
                coins[c.symbol] = {
                  symbol: c.symbol,
                  provider: 'OKX Public Direct',
                  fundingRatePct,
                  annualizedPct: fundingRatePct !== null ? fundingRatePct * 3 * 365 : null,
                  openInterestUsd,
                  longShortRatio: null,
                  risk: classifyFr(fundingRatePct),
                };
              }
            } catch {
              // ignore coin failure
            }
          })
        );
        if (Object.keys(coins).length > 0) {
          json = {
            ok: true,
            scope: 'all',
            fetchedAt: new Date().toISOString(),
            sources: ['OKX Public Direct'],
            coins,
          };
        }
      }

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

  // Load klines for active bar + 1D matrix + 1W Bull Market Support Band
  useEffect(() => {
    fetchKlines(bar, false);
    if (bar !== '1D' && !klinesByBarRef.current['1D']) {
      fetchKlines('1D', false);
    }
    if (bar !== '1W' && !klinesByBarRef.current['1W']) {
      fetchKlines('1W', false);
    }
  }, [bar, fetchKlines]);

  // Load live macro & 6-coin derivatives on mount and refresh periodically
  useEffect(() => {
    fetchLiveMacro(false);
    fetchDerivativesAll(false);
    const timer = setInterval(() => {
      fetchLiveMacro(false);
      fetchDerivativesAll(false);
    }, DERIV_TTL_MS);
    return () => clearInterval(timer);
  }, [fetchLiveMacro, fetchDerivativesAll]);

  // Reset hover index when symbol or timeframe changes
  useEffect(() => {
    setHoverIdx(null);
  }, [selectedSymbol, bar]);

  const activeDataset = klinesByBar[bar];
  const dailyDataset = klinesByBar['1D'];
  const weeklyDataset = klinesByBar['1W'];

  const activeCandles = useMemo(() => {
    const raw = activeDataset?.coins?.[selectedSymbol]?.candles;
    return normalizeCandleList(raw);
  }, [activeDataset, selectedSymbol]);

  const weeklyCandles = useMemo(() => {
    const raw = weeklyDataset?.coins?.[selectedSymbol]?.candles;
    return normalizeCandleList(raw);
  }, [weeklyDataset, selectedSymbol]);

  const selectedLivePrice = useMemo(() => {
    const p = Number(prices?.[selectedSymbol]?.price);
    if (Number.isFinite(p) && p > 0) return p;
    const lastClose = activeCandles[activeCandles.length - 1]?.close;
    return Number.isFinite(Number(lastClose)) && Number(lastClose) > 0
      ? Number(lastClose)
      : COIN_MAP[selectedSymbol]?.fallbackPrice || 0;
  }, [prices, selectedSymbol, activeCandles]);

  const selectedStructure = useMemo(
    () => analyzeCoinStructure(activeCandles, selectedLivePrice),
    [activeCandles, selectedLivePrice]
  );

  // Weekly Bull Market Support Band (20W SMA + 21W EMA)
  const bmsbData = useMemo(
    () => calcBullMarketSupportBand(weeklyCandles, selectedLivePrice),
    [weeklyCandles, selectedLivePrice]
  );
  const alignedBmsb = useMemo(
    () => mapWeeklyBmsbToCandles(activeCandles, bmsbData.points, bar),
    [activeCandles, bmsbData.points, bar]
  );

  // Tactical horizontal overlay lines for selected coin
  const tacticalLines = useMemo(() => {
    const lines = [];
    if (!privacyMode) {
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
  }, [portfolio, selectedSymbol, privacyMode]);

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
      if (showBmsb) {
        const b = alignedBmsb[i];
        if (b && Number.isFinite(b.sma20W)) {
          cMin = Math.min(cMin, b.sma20W);
          cMax = Math.max(cMax, b.sma20W);
        }
        if (b && Number.isFinite(b.ema21W)) {
          cMin = Math.min(cMin, b.ema21W);
          cMax = Math.max(cMax, b.ema21W);
        }
      }
    }

    if (!Number.isFinite(cMin) || !Number.isFinite(cMax)) {
      return { W, H, PAD, plotW, plotH, minP: 0, maxP: 1, visibleLines: [], outOfRangeLines: [] };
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

    const rawVisible = tacticalLines
      .filter((l) => l.price >= minP && l.price <= maxP)
      .sort((a, b) => yForPrice(a.price) - yForPrice(b.price));

    // Prevent vertical & candle-zone label overlap by assigning clean staggered pill coordinates
    const placedLeftY = [];
    const placedMidY = [];
    const visibleLines = rawVisible.map((line) => {
      const lineY = yForPrice(line.price);
      const tryPlace = (arr, candY) => arr.every((py) => Math.abs(py - candY) >= 16);
      let labelX = PAD.left + 8;
      let labelY = lineY >= PAD.top + 18 ? lineY - 12 : lineY + 4;
      if (tryPlace(placedLeftY, labelY)) {
        placedLeftY.push(labelY);
      } else if (tryPlace(placedMidY, labelY)) {
        labelX = PAD.left + 178;
        placedMidY.push(labelY);
      } else {
        labelY = Math.min(PAD.top + plotH - 16, Math.max(PAD.top + 2, (placedLeftY[placedLeftY.length - 1] ?? labelY) + 17));
        placedLeftY.push(labelY);
      }
      return { ...line, lineY, labelX, labelY };
    });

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
    const lastIdx = activeCandles.length - 1;
    if (xTickIndices.length > 0 && xTickIndices[xTickIndices.length - 1] !== lastIdx) {
      const prevIdx = xTickIndices[xTickIndices.length - 1];
      if (xForIdx(lastIdx) - xForIdx(prevIdx) < 90) {
        xTickIndices[xTickIndices.length - 1] = lastIdx;
      } else {
        xTickIndices.push(lastIdx);
      }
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

    const buildRibbonPaths = (bmsbList) => {
      const ribbons = [];
      let run = [];
      const flush = () => {
        if (run.length >= 2) {
          const upper = run
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.ySma}`)
            .join(' ');
          const lower = [...run]
            .reverse()
            .map((pt) => `L ${pt.x} ${pt.yEma}`)
            .join(' ');
          ribbons.push(`${upper} ${lower} Z`);
        }
        run = [];
      };
      for (let i = 0; i < bmsbList.length; i += 1) {
        const b = bmsbList[i];
        if (b && Number.isFinite(b.sma20W) && Number.isFinite(b.ema21W)) {
          run.push({
            x: xForIdx(i).toFixed(1),
            ySma: yForPrice(b.sma20W).toFixed(1),
            yEma: yForPrice(b.ema21W).toFixed(1),
          });
        } else {
          flush();
        }
      }
      flush();
      return ribbons;
    };

    const closeVals = activeCandles.map((c) => Number(c.close));
    const closePath = buildPath(closeVals);
    const firstValidX = xForIdx(0);
    const lastValidX = xForIdx(activeCandles.length - 1);
    const areaPath = closePath
      ? `${closePath} L ${lastValidX.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} L ${firstValidX.toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`
      : '';

    const bmsbSmaVals = alignedBmsb.map((b) => b?.sma20W ?? null);
    const bmsbEmaVals = alignedBmsb.map((b) => b?.ema21W ?? null);
    const bmsbSmaPath = buildPath(bmsbSmaVals);
    const bmsbEmaPath = buildPath(bmsbEmaVals);
    const bmsbRibbonPaths = buildRibbonPaths(alignedBmsb);

    // Right-axis colored pills for latest 20W SMA (red) and 21W EMA (green)
    let bmsbLatestPills = null;
    if (showBmsb && Number.isFinite(bmsbData.latestSma20W) && Number.isFinite(bmsbData.latestEma21W)) {
      let ySma = yForPrice(bmsbData.latestSma20W);
      let yEma = yForPrice(bmsbData.latestEma21W);
      const minPillY = PAD.top + 8;
      const maxPillY = PAD.top + plotH - 8;
      ySma = Math.max(minPillY, Math.min(maxPillY, ySma));
      yEma = Math.max(minPillY, Math.min(maxPillY, yEma));
      if (Math.abs(ySma - yEma) < 14) {
        if (ySma <= yEma) {
          ySma = Math.max(minPillY, ySma - 7);
          yEma = Math.min(maxPillY, ySma + 14);
        } else {
          yEma = Math.max(minPillY, yEma - 7);
          ySma = Math.min(maxPillY, yEma + 14);
        }
      }
      bmsbLatestPills = {
        sma: { price: bmsbData.latestSma20W, y: ySma },
        ema: { price: bmsbData.latestEma21W, y: yEma },
      };
    }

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
      bmsbSmaPath,
      bmsbEmaPath,
      bmsbRibbonPaths,
      bmsbLatestPills,
      candleWidth: Math.max(2.2, Math.min(9, (plotW / Math.max(1, activeCandles.length)) * 0.66)),
    };
  }, [activeCandles, alignedBmsb, bmsbData.latestSma20W, bmsbData.latestEma21W, showBmsb, tacticalLines, includeFarLines]);

  const activeHoverCandle =
    hoverIdx !== null && activeCandles[hoverIdx]
      ? {
          idx: hoverIdx,
          candle: activeCandles[hoverIdx],
          sma20W: alignedBmsb[hoverIdx]?.sma20W ?? null,
          ema21W: alignedBmsb[hoverIdx]?.ema21W ?? null,
        }
      : activeCandles.length > 0
      ? {
          idx: activeCandles.length - 1,
          candle: activeCandles[activeCandles.length - 1],
          sma20W: alignedBmsb[activeCandles.length - 1]?.sma20W ?? bmsbData.latestSma20W ?? null,
          ema21W: alignedBmsb[activeCandles.length - 1]?.ema21W ?? bmsbData.latestEma21W ?? null,
        }
      : null;

  const selectedAvgPrice = Number(portfolio?.positions?.[selectedSymbol]?.avgPrice || 0);
  const hoverDistFromAvgPct =
    !privacyMode && activeHoverCandle && selectedAvgPrice > 0
      ? ((activeHoverCandle.candle.close - selectedAvgPrice) / selectedAvgPrice) * 100
      : null;

  // Section 2 handlers: copy support price
  const handleSelectCoin = (sym) => {
    setSelectedSymbol(sym);
  };

  const handleCopySupport = (sup) => {
    const decimals = COIN_MAP[selectedSymbol]?.decimals ?? 2;
    const rounded = Number(sup.price).toFixed(selectedSymbol === 'BTC' ? 0 : decimals);
    navigator.clipboard?.writeText(rounded)?.catch(() => {});
    setCopiedSupportId(`${selectedSymbol}-${sup.id || sup.label}`);
    setTimeout(() => setCopiedSupportId(''), 1800);
  };

  // Section 3: 6-Coin Matrix (always computed from 1D daily structure when available)
  const matrixRows = useMemo(() => {
    const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
    const filledMap = portfolio?.realFilledOrderIds || {};

    return COINS_CONFIG.map((cfg) => {
      const sym = cfg.symbol;
      const liveP = Number(prices?.[sym]?.price) > 0 ? Number(prices[sym].price) : cfg.fallbackPrice;
      const change24h = Number.isFinite(Number(prices?.[sym]?.change24h))
        ? Number(prices[sym].change24h)
        : cfg.fallbackChange24h;
      const candles = normalizeCandleList(dailyDataset?.coins?.[sym]?.candles);
      const struct = analyzeCoinStructure(candles, liveP);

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

  const selectedMatrixRow = useMemo(
    () => matrixRows.find((r) => r.cfg.symbol === selectedSymbol) || null,
    [matrixRows, selectedSymbol]
  );

  // Macro Pulse merged values
  const fearGreedValue = liveMacro?.fearGreed?.value ?? ETF_AND_ONCHAIN.fearGreedIndex;
  const fngTone = getFearGreedTone(fearGreedValue);
  const fearGreedText = liveMacro?.fearGreed
    ? `${liveMacro.fearGreed.zhLabel} (${liveMacro.fearGreed.classification}${
        Number.isFinite(liveMacro.fearGreed.delta)
          ? `，較昨日 ${liveMacro.fearGreed.delta >= 0 ? '+' : ''}${liveMacro.fearGreed.delta}`
          : ''
      })`
    : ETF_AND_ONCHAIN.fearGreedLabel;
  const usdtSupplyText = liveMacro?.stablecoins?.usdtFormatted ?? ETF_AND_ONCHAIN.usdtSupply;
  const mergedAnchors = useMemo(() => {
    const liveMap = liveMacro?.anchors || {};
    return MACRO_ANCHORS.map((a) => {
      const live = liveMap[a.id];
      if (!live) return { ...a, isLive: false };
      return {
        ...a,
        value: live.value || a.value,
        change: live.change || a.change,
        positive: typeof live.positive === 'boolean' ? live.positive : a.positive,
        isLive: true,
      };
    });
  }, [liveMacro]);

  const liveEtfList = liveMacro?.etfFlows?.[etfTab];
  const isLiveEtf = Array.isArray(liveEtfList) && liveEtfList.length > 0;
  const etfRows = useMemo(
    () => (isLiveEtf ? liveEtfList : ETF_DAILY_FLOW_TABLE?.[etfTab] || []),
    [isLiveEtf, liveEtfList, etfTab]
  );
  const etfSourceLabel = isLiveEtf
    ? liveMacro?.etfFlows?.source || 'Farside Investors (Live)'
    : ETF_DAILY_FLOW_TABLE?.source || 'Farside Investors / SoSoValue';
  const etfUpdatedAt = isLiveEtf
    ? liveMacro?.etfFlows?.updatedAt || macroSyncMeta.timeLabel || 'LIVE'
    : ETF_DAILY_FLOW_TABLE?.updatedAt || '';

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
                技術結構 × 即時總經 × 永續風控雷達
              </h2>
              {klinesErrorByBar[bar] ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold cws-badge-warn">
                  <AlertTriangle className="w-3 h-3" /> K 線暫無連線 ({bar})
                </span>
              ) : activeCandles.length > 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold cws-badge-pos">
                  <Activity className="w-3 h-3" /> K線即時同步 ({bar} · {fmtTimeClock(activeDataset?.fetchedAtMs) || 'LIVE'})
                </span>
              ) : null}
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              整合 6 幣 K 線均線與掛單疊圖、支撐價一鍵複製、零人工維護即時美股／F&G／穩定幣／現貨 ETF 流向脈動與 6 幣合約費率雷達。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                fetchKlines(bar, true);
                if (bar !== '1W') fetchKlines('1W', true);
                if (bar !== '1D') fetchKlines('1D', true);
              }}
              disabled={klinesLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${klinesLoading ? 'animate-spin' : ''}`} />
              刷新 K 線
            </button>
            <button
              type="button"
              onClick={() => fetchLiveMacro(true)}
              disabled={macroSyncMeta.status === 'loading'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${macroSyncMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              刷新總經
            </button>
            <button
              type="button"
              onClick={() => fetchDerivativesAll(true)}
              disabled={derivMeta.status === 'loading'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${derivMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              刷新合約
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
              區間：{fmtPrice(selectedStructure?.periodLow, coinDecimals)} ~ {fmtPrice(selectedStructure?.periodHigh, coinDecimals)}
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
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Bull Market Support Band · W</div>
            <div
              className="font-num text-sm sm:text-base font-bold"
              style={{
                color:
                  bmsbData.position === 'above'
                    ? 'var(--positive)'
                    : bmsbData.position === 'below'
                    ? 'var(--negative)'
                    : bmsbData.position === 'inside'
                    ? 'var(--warning)'
                    : 'var(--text-muted)',
              }}
            >
              {bmsbData.position === 'above'
                ? '站上牛熊支撐帶'
                : bmsbData.position === 'below'
                ? '位於支撐帶下方'
                : bmsbData.position === 'inside'
                ? '測試支撐帶區間'
                : '載入週線中...'}
            </div>
            <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
              20W SMA{' '}
              <span style={{ color: '#ef4444' }}>{fmtPrice(bmsbData.latestSma20W, coinDecimals)}</span>
              {' · '}21W EMA{' '}
              <span style={{ color: '#22c55e' }}>{fmtPrice(bmsbData.latestEma21W, coinDecimals)}</span>
            </div>
          </div>

          <div className="cws-card rounded-xl p-3 space-y-1">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>最近未成交深水單距離</div>
            <div
              className="font-num text-lg font-bold"
              style={{
                color: privacyMode
                  ? 'var(--text-muted)'
                  : selectedMatrixRow?.nearestOrder
                  ? selectedMatrixRow.nearestDistPct <= 0
                    ? 'var(--positive)'
                    : 'var(--warning)'
                  : 'var(--text-muted)',
              }}
            >
              {privacyMode
                ? '•••••'
                : selectedMatrixRow?.nearestOrder
                ? `${selectedMatrixRow.nearestDistPct >= 0 ? '+' : ''}${selectedMatrixRow.nearestDistPct.toFixed(1)}%`
                : '無掛單'}
            </div>
            <div className="text-[11px] font-num truncate" style={{ color: 'var(--text-secondary)' }}>
              {privacyMode
                ? '隱私遮罩中'
                : selectedMatrixRow?.nearestOrder
                ? `${selectedMatrixRow.nearestOrder.label} (${fmtPrice(selectedMatrixRow.nearestOrder.limitPrice, coinDecimals)})`
                : '可於總覽建立限價接針單'}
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
                { id: '1D', label: '180D 日線' },
                { id: '1W', label: '80W 週線' },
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

            <button
              type="button"
              onClick={() => setShowBmsb((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-num text-[11px] font-semibold border transition"
              style={{
                backgroundColor: showBmsb ? 'rgba(245, 158, 11, 0.14)' : 'transparent',
                borderColor: showBmsb ? 'rgba(245, 158, 11, 0.55)' : 'var(--border-subtle)',
                color: showBmsb ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
              title="切換顯示 TradingView Bull Market Support Band (20W SMA / 21W EMA)"
            >
              <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#ef4444' }} />
              <span className="w-2 h-2 rounded-full inline-block -ml-1" style={{ backgroundColor: '#22c55e' }} />
              <span>Bull Market Support Band · W</span>
            </button>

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
                {showBmsb && (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>Bull Market Support Band · W</span>
                    {Number.isFinite(activeHoverCandle.sma20W) && (
                      <span style={{ color: '#ef4444' }}>
                        20W SMA {fmtPrice(activeHoverCandle.sma20W, coinDecimals)}
                      </span>
                    )}
                    {Number.isFinite(activeHoverCandle.ema21W) && (
                      <span style={{ color: '#22c55e' }}>
                        21W EMA {fmtPrice(activeHoverCandle.ema21W, coinDecimals)}
                      </span>
                    )}
                  </>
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

        {/* Pure SVG Tactical Chart or Honest Empty State */}
        <div className="cws-card rounded-xl p-2 sm:p-3 overflow-hidden">
          {activeCandles.length === 0 ? (
            <div className="py-14 text-center space-y-2.5 text-xs">
              <div style={{ color: 'var(--text-muted)' }}>
                {klinesLoading ? '正在載入即時 K 線數據...' : klinesErrorByBar[bar] || '暫無即時 K 線數據，請稍後重試'}
              </div>
              {!klinesLoading && (
                <button
                  type="button"
                  onClick={() => fetchKlines(bar, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated hover:opacity-85"
                  style={{ color: 'var(--accent)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 重新連線取得 K 線
                </button>
              )}
            </div>
          ) : (
            <>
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
            {chartGeom.visibleLines.map((line) => {
              return (
                <g key={line.id}>
                  <line
                    x1={chartGeom.PAD.left}
                    x2={chartGeom.PAD.left + chartGeom.plotW}
                    y1={line.lineY}
                    y2={line.lineY}
                    stroke={line.color}
                    strokeWidth="1.25"
                    strokeDasharray={line.dash}
                    opacity="0.88"
                  />
                  <rect
                    x={line.labelX}
                    y={line.labelY}
                    width={Math.min(240, line.label.length * 7.4 + 12)}
                    height="15"
                    rx="3"
                    fill="var(--bg-panel)"
                    stroke={line.color}
                    strokeOpacity="0.35"
                    strokeWidth="0.6"
                    opacity="0.94"
                  />
                  <text
                    x={line.labelX + 6}
                    y={line.labelY + 11}
                    fontSize="10.5"
                    fontWeight="600"
                    fill={line.color}
                    className="font-num"
                  >
                    {line.label}
                  </text>
                </g>
              );
            })}

            {/* Bull Market Support Band · W (Translucent orange ribbon + 20W SMA red + 21W EMA green) */}
            {showBmsb &&
              chartGeom.bmsbRibbonPaths?.map((rp, rIdx) => (
                <path key={`bmsb-ribbon-${rIdx}`} d={rp} fill="rgba(245, 158, 11, 0.22)" stroke="none" />
              ))}
            {showBmsb && chartGeom.bmsbSmaPath && (
              <path d={chartGeom.bmsbSmaPath} fill="none" stroke="#ef4444" strokeWidth="1.6" opacity="0.95" />
            )}
            {showBmsb && chartGeom.bmsbEmaPath && (
              <path d={chartGeom.bmsbEmaPath} fill="none" stroke="#22c55e" strokeWidth="1.6" opacity="0.95" />
            )}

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

            {/* Right-axis colored pills for latest 20W SMA (red) & 21W EMA (green) */}
            {showBmsb && chartGeom.bmsbLatestPills && (
              <g>
                <rect
                  x={chartGeom.PAD.left + chartGeom.plotW + 2}
                  y={chartGeom.bmsbLatestPills.sma.y - 7}
                  width="76"
                  height="14"
                  rx="3"
                  fill="#ef4444"
                />
                <text
                  x={chartGeom.PAD.left + chartGeom.plotW + 6}
                  y={chartGeom.bmsbLatestPills.sma.y + 3.5}
                  fontSize="9.5"
                  fontWeight="bold"
                  fill="#ffffff"
                  className="font-num"
                >
                  {fmtPrice(chartGeom.bmsbLatestPills.sma.price, coinDecimals)}
                </text>

                <rect
                  x={chartGeom.PAD.left + chartGeom.plotW + 2}
                  y={chartGeom.bmsbLatestPills.ema.y - 7}
                  width="76"
                  height="14"
                  rx="3"
                  fill="#22c55e"
                />
                <text
                  x={chartGeom.PAD.left + chartGeom.plotW + 6}
                  y={chartGeom.bmsbLatestPills.ema.y + 3.5}
                  fontSize="9.5"
                  fontWeight="bold"
                  fill="#ffffff"
                  className="font-num"
                >
                  {fmtPrice(chartGeom.bmsbLatestPills.ema.price, coinDecimals)}
                </text>
              </g>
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
                <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: '#ef4444' }} /> 20W SMA (紅)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: '#22c55e' }} /> 21W EMA (綠)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-2 inline-block rounded-sm" style={{ backgroundColor: 'rgba(245, 158, 11, 0.35)' }} /> 牛熊支撐帶
              </span>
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
          </>
          )}
        </div>
      </div>

      {/* Section 2: 支撐價參考一鍵複製 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              支撐位一鍵複製（{selectedSymbol}）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              點擊下方技術支撐膠囊直接複製價位，快速前往總覽分頁或交易所調整深水限價單。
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

        <div className="flex flex-wrap items-center gap-2">
          {selectedStructure?.suggestedSupports?.length > 0 ? (
            selectedStructure.suggestedSupports.map((sup) => {
              const discPct =
                selectedLivePrice > 0 ? ((sup.price - selectedLivePrice) / selectedLivePrice) * 100 : 0;
              const pillKey = `${selectedSymbol}-${sup.id || sup.label}`;
              const isCopied = copiedSupportId === pillKey;
              return (
                <button
                  key={sup.id || sup.label}
                  type="button"
                  onClick={() => handleCopySupport(sup)}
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
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: isCopied ? 'var(--positive)' : 'var(--accent)' }}>
                    {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {isCopied ? '已複製' : '複製'}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {activeCandles.length === 0 ? 'K 線載入後顯示技術支撐價位。' : '目前尚無有效技術支撐建議。'}
            </div>
          )}
        </div>
      </div>

      {/* Section 3: 6 幣技術面矩陣 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              6 幣技術面矩陣（180D 日線）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              點擊任一幣種即可切換上方技術結構圖表與支撐複製列，檢視與最近深水掛單的折扣距離。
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
                      {privacyMode ? (
                        <span style={{ color: 'var(--text-muted)' }}>•••••</span>
                      ) : nearestOrder ? (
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
                  <div>
                    MA200：
                    {Number.isFinite(struct?.ma200DevPct)
                      ? `${struct.ma200DevPct >= 0 ? '+' : ''}${struct.ma200DevPct.toFixed(1)}%`
                      : '—'}
                  </div>
                  <div className="col-span-2">
                    最近深水單：{privacyMode ? '•••••' : nearestOrder ? `${nearestDistPct >= 0 ? '+' : ''}${nearestDistPct.toFixed(1)}% (${fmtPrice(nearestOrder.limitPrice, cfg.decimals)})` : '無掛單'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 4A: 零人工維護 · 即時總經與市場情緒脈動 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              即時總經定價錨 × 恐慌貪婪 × 穩定幣供給（免維護自動同步）
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              全自動對接 Yahoo Finance 美股債匯、Alternative.me 恐慌貪婪指數與 DefiLlama 穩定幣市值，無須手動更新表格。
            </p>
          </div>
          <span
            className="text-[11px] px-2.5 py-1 rounded-full cws-elevated font-num"
            style={{
              color:
                macroSyncMeta.status === 'live-synced' || macroSyncMeta.status === 'cached-hourly'
                  ? 'var(--positive)'
                  : 'var(--text-muted)',
            }}
          >
            {macroSyncMeta.status === 'live-synced' || macroSyncMeta.status === 'cached-hourly'
              ? `即時同步 ${macroSyncMeta.timeLabel} UTC+8`
              : '快照備援'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Left 7 cols: 6 Macro Anchors */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {mergedAnchors.map((a) => (
              <div key={a.id} className="cws-card rounded-xl p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold truncate">{a.name}</span>
                  <span
                    className="font-num text-[10px] px-1.5 py-0.2 rounded"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: a.isLive ? 'var(--positive)' : 'var(--text-muted)' }}
                  >
                    {a.isLive ? 'LIVE' : a.symbol}
                  </span>
                </div>
                <div className="font-num text-base font-bold">{a.value}</div>
                <div
                  className="font-num text-[11px]"
                  style={{ color: a.positive ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {a.change}
                </div>
              </div>
            ))}
          </div>

          {/* Right 5 cols: Fear & Greed + Stablecoin Supply */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
            <div className="cws-card rounded-xl p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>恐懼與貪婪指數 (30D)</span>
                <Flame className="w-4 h-4" style={{ color: fngTone.color }} />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-num text-2xl font-bold" style={{ color: fngTone.color }}>
                  {fearGreedValue}
                </span>
                <span className="text-xs font-semibold" style={{ color: fngTone.color }}>
                  {fearGreedText}
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.max(0, Math.min(100, Number(fearGreedValue) || 0))}%`, backgroundColor: fngTone.color }}
                />
              </div>
              <FearGreedSparkline history={liveMacro?.fearGreed?.history30} />
            </div>

            <div className="cws-card rounded-xl p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>穩定幣流通市值</span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  熊市第 {ETF_AND_ONCHAIN.bearMarketDay} 天
                </span>
              </div>
              <div className="flex justify-between gap-2 pt-0.5">
                <span style={{ color: 'var(--text-muted)' }}>USDT 總供給</span>
                <span className="font-num font-bold text-right" style={{ color: 'var(--positive)' }}>
                  {usdtSupplyText}
                </span>
              </div>
              {liveMacro?.stablecoins?.usdcB !== null && liveMacro?.stablecoins?.usdcB !== undefined && (
                <div className="flex justify-between gap-2">
                  <span style={{ color: 'var(--text-muted)' }}>USDC 流通市值</span>
                  <span className="font-num font-bold" style={{ color: 'var(--info)' }}>
                    ${liveMacro.stablecoins.usdcB.toFixed(2)}B
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Section 4A-ETF: 美國現貨 BTC / ETH ETF 淨流向圖表與明細 */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
                <BarChart3 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                美國現貨 BTC / ETH ETF 淨流向圖表與明細
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  isLiveEtf ? 'cws-badge-pos' : 'cws-badge-neutral'
                }`}
              >
                {isLiveEtf ? 'LIVE (Farside)' : '快照基準'}
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              資料來源：{etfSourceLabel}
              {etfUpdatedAt ? ` ｜ 更新：${etfUpdatedAt}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="cws-elevated rounded-xl p-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEtfTab('btc')}
                className="px-3 py-1 rounded-lg font-semibold transition"
                style={
                  etfTab === 'btc'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                ₿ BTC ETF
              </button>
              <button
                type="button"
                onClick={() => setEtfTab('eth')}
                className="px-3 py-1 rounded-lg font-semibold transition"
                style={
                  etfTab === 'eth'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                Ξ ETH ETF
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowEtfTable((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated font-semibold hover:opacity-85"
              style={{ color: 'var(--text-secondary)' }}
            >
              {showEtfTable ? (
                <>
                  收合明細表 <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  展開明細表 <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>

            <a
              href={etfTab === 'btc' ? 'https://farside.co.uk/btc/' : 'https://farside.co.uk/eth/'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated font-semibold hover:opacity-85"
              style={{ color: 'var(--accent)' }}
            >
              Farside 原表 <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <EtfFlowChart
          key={etfTab}
          rows={etfRows}
          etfTab={etfTab}
          formatFlowM={formatFlowM}
          flowColor={flowColor}
        />

        {showEtfTable && (
          <div className="overflow-x-auto cws-card rounded-xl p-2 sm:p-3">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-2">日期</th>
                  <th className="py-2 px-2 text-right">當日總淨流</th>
                  <th className="py-2 px-2 text-right">{etfTab === 'btc' ? 'IBIT (貝萊德)' : 'ETHA (貝萊德)'}</th>
                  <th className="py-2 px-2 text-right">{etfTab === 'btc' ? 'FBTC (富達)' : 'FETH (富達)'}</th>
                  <th className="py-2 px-2 text-right">{etfTab === 'btc' ? 'Grayscale (BTC/GBTC)' : 'ETHE (灰度)'}</th>
                  <th className="py-2 px-2">備註 / 其他發行商</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {etfRows.map((row) => {
                  const isHoliday = row.status === '休市';
                  const isPending = !isHoliday && typeof row.totalM !== 'number';
                  const col1 = etfTab === 'btc' ? row.ibitM : row.ethaM;
                  const col2 = etfTab === 'btc' ? row.fbtcM : row.fethM;
                  const col3 = etfTab === 'btc' ? row.grayscaleM : row.etheM;
                  return (
                    <tr key={row.date} className={isHoliday ? 'opacity-65' : 'transition hover:opacity-95'}>
                      <td className="py-2 px-2 font-num font-semibold whitespace-nowrap">{row.date}</td>
                      <td
                        className="py-2 px-2 text-right font-num font-bold whitespace-nowrap"
                        style={{
                          color: isHoliday
                            ? 'var(--text-muted)'
                            : isPending
                            ? 'var(--warning)'
                            : flowColor(row.totalM),
                        }}
                      >
                        {isHoliday
                          ? '休市 (無交易)'
                          : isPending
                          ? row.status === '待確認'
                            ? '待確認'
                            : '待結算'
                          : formatFlowM(row.totalM)}
                      </td>
                      <td className="py-2 px-2 text-right font-num whitespace-nowrap" style={{ color: flowColor(col1) }}>
                        {isHoliday ? '—' : formatFlowM(col1)}
                      </td>
                      <td className="py-2 px-2 text-right font-num whitespace-nowrap" style={{ color: flowColor(col2) }}>
                        {isHoliday ? '—' : formatFlowM(col2)}
                      </td>
                      <td className="py-2 px-2 text-right font-num whitespace-nowrap" style={{ color: flowColor(col3) }}>
                        {isHoliday ? '—' : formatFlowM(col3)}
                      </td>
                      <td className="py-2 px-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {row.note}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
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
