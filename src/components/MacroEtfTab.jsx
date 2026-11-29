import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  CalendarClock,
  ExternalLink,
  Flame,
  Gauge,
  Globe,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  ETF_AND_ONCHAIN,
  ETF_DAILY_FLOW_TABLE,
  MACRO_ANCHORS,
  SNAPSHOT_META,
  TIMELINE_CATALYSTS,
  US_STOCK_HEADLINES,
} from '../data/marketSnapshot';
import EtfFlowChart from './EtfFlowChart';

function formatFlowM(val) {
  if (val === null || val === undefined) return 'Insufficient Data';
  if (val === 0) return '$0.0M';
  const sign = val > 0 ? '+' : '-';
  return `${sign}$${Math.abs(val).toFixed(1)}M`;
}

function flowColor(val) {
  if (val === null || val === undefined) return 'var(--text-muted)';
  if (val > 0) return 'var(--positive)';
  if (val < 0) return 'var(--negative)';
  return 'var(--text-secondary)';
}

function textFlowColor(str) {
  const s = String(str || '').trim();
  if (s.startsWith('+')) return 'var(--positive)';
  if (s.startsWith('-')) return 'var(--negative)';
  return 'var(--text-primary)';
}

const MACRO_CACHE_TIME_KEY = 'cws_v17_macro_live_at';
const MACRO_CACHE_DATA_KEY = 'cws_v17_macro_live_cache';
const MACRO_TTL_MS = 60 * 60 * 1000;

const DERIV_CACHE_TIME_KEY = 'cws_v17_derivatives_at';
const DERIV_CACHE_DATA_KEY = 'cws_v17_derivatives_cache';
const DERIV_TTL_MS = 15 * 60 * 1000;

const FNG_ZH_MAP = {
  'Extreme Fear': '極度恐慌',
  Fear: '恐慌',
  Neutral: '中性',
  Greed: '貪婪',
  'Extreme Greed': '極度貪婪',
};

function getBaselineMonthLabel() {
  const m = String(SNAPSHOT_META?.baselineDate || '').match(/^\d{4}\/(\d{1,2})\/\d{1,2}$/);
  return m ? `${Number(m[1])} 月累計` : '當月累計';
}

function getFearGreedTone(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return { color: 'var(--warning)', label: '極度恐慌' };
  if (n <= 24) return { color: 'var(--negative)', label: '極度恐慌' };
  if (n <= 44) return { color: 'var(--warning)', label: '恐慌' };
  if (n <= 55) return { color: 'var(--info)', label: '中性' };
  if (n <= 74) return { color: 'var(--positive)', label: '貪婪' };
  return { color: 'var(--positive)', label: '極度貪婪' };
}

function classifyFundingLocal(frPct) {
  if (!Number.isFinite(frPct)) return { label: '數據不足', tone: 'muted' };
  if (frPct >= 0.03) return { label: '過熱防插針', tone: 'negative' };
  if (frPct < 0) return { label: '空頭擁擠・接針高勝率', tone: 'positive' };
  return { label: '中性槓桿', tone: 'info' };
}

function FearGreedSparkline({ history }) {
  if (!Array.isArray(history) || history.length < 2) return null;
  const w = 220;
  const h = 36;
  const coords = history.map((pt, idx) => ({
    ...pt,
    x: 4 + (idx / (history.length - 1)) * (w - 8),
    y: h - 4 - (Math.max(0, Math.min(100, Number(pt.value))) / 100) * (h - 8),
  }));
  const pathD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const vals = history.map((x) => Number(x.value));
  return (
    <div className="pt-1 space-y-0.5">
      <div className="flex justify-between font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
        <span>30D 區間：{Math.min(...vals)}～{Math.max(...vals)}</span>
        <span>{history[0].date} → {history[history.length - 1].date}</span>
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

export default function MacroEtfTab({ prices }) {
  const [etfTab, setEtfTab] = useState('btc');
  const [liveMacro, setLiveMacro] = useState(null);
  const [macroSyncMeta, setMacroSyncMeta] = useState({ status: 'fallback', timeLabel: '' });
  const [derivatives, setDerivatives] = useState(null);
  const [derivSyncMeta, setDerivSyncMeta] = useState({ status: 'idle', timeLabel: '', source: '' });

  const fetchLiveMacro = useCallback(async (force = false) => {
    const nowMs = Date.now();
    const fmtUtc8 = (ms) =>
      new Date(ms).toLocaleTimeString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

    const cachedAtRaw = Number(localStorage.getItem(MACRO_CACHE_TIME_KEY) || '0');
    const cachedRaw = localStorage.getItem(MACRO_CACHE_DATA_KEY);
    if (!force && cachedAtRaw > 0 && nowMs - cachedAtRaw < MACRO_TTL_MS && cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && (parsed.fearGreed || parsed.stablecoins || parsed.anchors)) {
          setLiveMacro(parsed);
          setMacroSyncMeta({ status: 'cached-hourly', timeLabel: fmtUtc8(cachedAtRaw) });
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
        if (json?.fearGreed || json?.stablecoins || json?.anchors) {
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
        }

        let stablecoins = null;
        if (llamaRes.status === 'fulfilled' && llamaRes.value.ok) {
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
        }

        if (fearGreed || stablecoins) {
          payload = { fetchedAt: new Date(nowMs).toISOString(), fearGreed, stablecoins, anchors: null };
        }
      } catch {
        // ignore fallback errors
      }
    }

    if (payload && (payload.fearGreed || payload.stablecoins || payload.anchors)) {
      setLiveMacro(payload);
      localStorage.setItem(MACRO_CACHE_TIME_KEY, String(nowMs));
      localStorage.setItem(MACRO_CACHE_DATA_KEY, JSON.stringify(payload));
      setMacroSyncMeta({ status: 'live-synced', timeLabel: fmtUtc8(nowMs) });
    } else {
      let restored = null;
      if (cachedRaw && cachedAtRaw > 0) {
        try {
          const parsed = JSON.parse(cachedRaw);
          if (parsed && (parsed.fearGreed || parsed.stablecoins || parsed.anchors)) {
            restored = parsed;
          }
        } catch {
          // ignore
        }
      }
      if (restored) {
        setLiveMacro(restored);
        setMacroSyncMeta({ status: 'cached-hourly', timeLabel: fmtUtc8(cachedAtRaw) });
      } else {
        setLiveMacro(null);
        setMacroSyncMeta({ status: 'fallback', timeLabel: '' });
      }
    }
  }, []);

  const fetchLiveDerivatives = useCallback(async (force = false) => {
    const nowMs = Date.now();
    const fmtUtc8 = (ms) =>
      new Date(ms).toLocaleTimeString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

    const cachedAt = Number(localStorage.getItem(DERIV_CACHE_TIME_KEY) || '0');
    const cachedRaw = localStorage.getItem(DERIV_CACHE_DATA_KEY);
    if (!force && cachedAt > 0 && nowMs - cachedAt < DERIV_TTL_MS && cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw);
        if (parsed?.coins && Object.keys(parsed.coins).length > 0) {
          setDerivatives(parsed);
          setDerivSyncMeta({
            status: 'cached',
            timeLabel: fmtUtc8(cachedAt),
            source: (parsed.sources || []).join(' / ') || 'OKX',
          });
          return;
        }
      } catch {
        // ignore
      }
    }

    setDerivSyncMeta((prev) => ({ ...prev, status: 'loading' }));
    let payload = null;
    try {
      const res = await fetch(force ? '/api/derivatives-live?force=1' : '/api/derivatives-live', {
        cache: 'no-store',
        signal: AbortSignal.timeout(6500),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (json?.coins && Object.keys(json.coins).length > 0) {
          payload = json;
        }
      }
    } catch {
      // browser fallback to OKX Public API directly
    }

    if (!payload) {
      try {
        const coins = {};
        for (const sym of ['BTC', 'ETH']) {
          const instId = `${sym}-USDT-SWAP`;
          const [frRes, oiRes, lsRes] = await Promise.allSettled([
            fetch(`https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`, {
              signal: AbortSignal.timeout(5000),
            }),
            fetch(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`, {
              signal: AbortSignal.timeout(5000),
            }),
            fetch(
              `https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${sym}&period=5m`,
              { signal: AbortSignal.timeout(5000) }
            ),
          ]);
          let fundingRatePct = null;
          if (frRes.status === 'fulfilled' && frRes.value.ok) {
            const fj = await frRes.value.json();
            const r = Number(fj?.data?.[0]?.fundingRate);
            if (Number.isFinite(r)) fundingRatePct = r * 100;
          }
          let openInterestUsd = null;
          if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
            const oj = await oiRes.value.json();
            const oi = Number(oj?.data?.[0]?.oiUsd);
            if (Number.isFinite(oi) && oi > 0) openInterestUsd = oi;
          }
          let longShortRatio = null;
          if (lsRes.status === 'fulfilled' && lsRes.value.ok) {
            const lj = await lsRes.value.json();
            const first = lj?.data?.[0];
            const ratio = Array.isArray(first) ? Number(first[1]) : Number(first?.longShortRatio);
            if (Number.isFinite(ratio) && ratio > 0) longShortRatio = ratio;
          }
          if (fundingRatePct !== null || openInterestUsd !== null || longShortRatio !== null) {
            coins[sym] = {
              symbol: sym,
              provider: 'OKX Public Futures',
              fundingRatePct,
              annualizedPct: fundingRatePct !== null ? fundingRatePct * 3 * 365 : null,
              openInterestUsd,
              longShortRatio,
              risk: classifyFundingLocal(fundingRatePct),
            };
          }
        }
        if (Object.keys(coins).length > 0) {
          payload = { fetchedAt: new Date(nowMs).toISOString(), sources: ['OKX Public Futures'], coins };
        }
      } catch {
        // keep error/empty
      }
    }

    if (payload && Object.keys(payload.coins || {}).length > 0) {
      setDerivatives(payload);
      localStorage.setItem(DERIV_CACHE_TIME_KEY, String(nowMs));
      localStorage.setItem(DERIV_CACHE_DATA_KEY, JSON.stringify(payload));
      setDerivSyncMeta({
        status: 'live',
        timeLabel: fmtUtc8(nowMs),
        source: (payload.sources || []).join(' / ') || 'OKX',
      });
    } else {
      setDerivSyncMeta({ status: 'error', timeLabel: '', source: '' });
    }
  }, []);

  useEffect(() => {
    fetchLiveMacro(false);
    fetchLiveDerivatives(false);
    const timer = setInterval(() => {
      fetchLiveMacro(false);
      fetchLiveDerivatives(false);
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [fetchLiveMacro, fetchLiveDerivatives]);

  const monthLabel = getBaselineMonthLabel();
  const btcMonthlyFlow = ETF_AND_ONCHAIN.btcEtfMonthlyFlow ?? ETF_AND_ONCHAIN.btcEtfNovFlow;
  const ethMonthlyFlow = ETF_AND_ONCHAIN.ethEtfMonthlyFlow ?? ETF_AND_ONCHAIN.ethEtfNovFlow;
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
  const bearProgressPct = Math.min(
    100,
    Math.round((ETF_AND_ONCHAIN.bearMarketDay / ETF_AND_ONCHAIN.bearCycleTotalAvgDays) * 100)
  );
  const rows = etfTab === 'btc' ? ETF_DAILY_FLOW_TABLE.btc : ETF_DAILY_FLOW_TABLE.eth;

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

  const btcAthUsd = Number(ETF_AND_ONCHAIN.btcAthUsd || 126000);
  const ethAthUsd = Number(ETF_AND_ONCHAIN.ethAthUsd || 4950);
  const liveBtcPrice = prices?.BTC?.price;
  const liveEthPrice = prices?.ETH?.price;
  const btcDrawdownText =
    Number.isFinite(liveBtcPrice) && liveBtcPrice > 0
      ? `${(((liveBtcPrice - btcAthUsd) / btcAthUsd) * 100).toFixed(1)}% (即時 $${Math.round(liveBtcPrice).toLocaleString('en-US')} / $${(btcAthUsd / 1000).toFixed(0)}k)`
      : ETF_AND_ONCHAIN.btcDrawdownFromAth;
  const ethDrawdownText =
    Number.isFinite(liveEthPrice) && liveEthPrice > 0
      ? `${(((liveEthPrice - ethAthUsd) / ethAthUsd) * 100).toFixed(1)}% (即時 $${Math.round(liveEthPrice).toLocaleString('en-US')} / $${ethAthUsd.toLocaleString('en-US')})`
      : ETF_AND_ONCHAIN.ethDrawdownFromAth;

  return (
    <div className="space-y-5">
      {/* Section 1: 6 Major US Stock x Macro Pricing Anchors (with Yahoo Finance Live Intraday Overlay) */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            美股 × 總經 6 大定價錨（Cross-Asset Pricing Anchors）
          </h2>
          <span className="text-xs px-2.5 py-1 rounded-full cws-elevated" style={{ color: 'var(--text-secondary)' }}>
            {liveMacro?.anchors ? '含盤中即時行情 · ' : '公開市場基準 · '}
            {SNAPSHOT_META?.updatedAt || '每日 09:00 同步'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {mergedAnchors.map((anchor) => (
            <div key={anchor.id} className="cws-card rounded-xl p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {anchor.name}
                </span>
                <div className="flex items-center gap-1">
                  {anchor.isLive && (
                    <span className="text-[9px] px-1 py-0.2 rounded font-bold bg-emerald-500/15 text-emerald-400">
                      即時
                    </span>
                  )}
                  <span className="font-num text-[11px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                    {anchor.symbol}
                  </span>
                </div>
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

      {/* Section 1.5: OKX Primary Derivatives Risk Radar */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Gauge className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            合約風控雷達（永續資金費率 · 未平倉量 OI · 多空比）
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-[11px] px-2.5 py-1 rounded-full cws-elevated font-num" style={{ color: 'var(--text-secondary)' }}>
              {derivatives
                ? `${derivSyncMeta.source || 'OKX Public'} · ${derivSyncMeta.timeLabel || '--:--'} UTC+8`
                : derivSyncMeta.status === 'loading'
                ? '讀取中...'
                : '尚無連線數據'}
            </span>
            <button
              type="button"
              onClick={() => fetchLiveDerivatives(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs cws-elevated hover:opacity-80"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${derivSyncMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              <span>刷新費率</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {['BTC', 'ETH'].map((sym) => {
            const d = derivatives?.coins?.[sym];
            const toneColor =
              d?.risk?.tone === 'negative'
                ? 'var(--negative)'
                : d?.risk?.tone === 'positive'
                ? 'var(--positive)'
                : d?.risk?.tone === 'info'
                ? 'var(--info)'
                : 'var(--text-muted)';
            return (
              <div key={sym} className="cws-card rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm flex items-center gap-2">
                    <span>{sym}-USDT 永續合約</span>
                    {d?.provider && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded cws-elevated font-normal" style={{ color: 'var(--text-muted)' }}>
                        {d.provider}
                      </span>
                    )}
                  </div>
                  <span
                    className="text-xs font-bold px-2.5 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: toneColor }}
                  >
                    {d?.risk?.label || '載入中'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="cws-elevated rounded-lg p-2.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>8H 資金費率 / 年化</div>
                    <div className="font-num font-bold mt-0.5" style={{ color: toneColor }}>
                      {d && d.fundingRatePct !== null
                        ? `${d.fundingRatePct >= 0 ? '+' : ''}${d.fundingRatePct.toFixed(4)}%`
                        : '-'}
                    </div>
                    <div className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      年化 {d && d.annualizedPct !== null ? `${d.annualizedPct >= 0 ? '+' : ''}${d.annualizedPct.toFixed(1)}%` : '-'}
                    </div>
                  </div>
                  <div className="cws-elevated rounded-lg p-2.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>全市場 OI (USD)</div>
                    <div className="font-num font-bold mt-0.5">
                      {d && d.openInterestUsd !== null
                        ? `$${(d.openInterestUsd / 1e9).toFixed(2)}B`
                        : d && d.openInterestCoin !== null
                        ? `${Math.round(d.openInterestCoin).toLocaleString('en-US')} ${sym}`
                        : '-'}
                    </div>
                  </div>
                  <div className="cws-elevated rounded-lg p-2.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>多空人數比</div>
                    <div className="font-num font-bold mt-0.5" style={{ color: 'var(--accent)' }}>
                      {d && d.longShortRatio !== null ? `${d.longShortRatio.toFixed(2)}` : '-'}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: US Equity Headlines + 72H / Weekly Catalyst Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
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
          <div className="flex flex-wrap items-center gap-2">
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
            <button
              type="button"
              onClick={() => fetchLiveMacro(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs cws-elevated hover:opacity-80"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${macroSyncMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              <span>刷新即時指標</span>
            </button>
            <span className="text-xs font-num" style={{ color: 'var(--text-muted)' }}>
              本輪熊市第 {ETF_AND_ONCHAIN.bearMarketDay} 天
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* BTC ETF */}
          <div className="cws-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              美國現貨 BTC ETF（{monthLabel}）
            </div>
            <div className="font-num text-2xl font-bold" style={{ color: textFlowColor(btcMonthlyFlow) }}>
              {btcMonthlyFlow}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              最近單日淨流向：<span className="font-num font-semibold">{ETF_AND_ONCHAIN.btcEtfLatestDay}</span>
            </div>
          </div>

          {/* ETH ETF */}
          <div className="cws-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              美國現貨 ETH ETF（{monthLabel}）
            </div>
            <div className="font-num text-2xl font-bold" style={{ color: textFlowColor(ethMonthlyFlow) }}>
              {ethMonthlyFlow}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              最近單日淨流向：<span className="font-num font-semibold">{ETF_AND_ONCHAIN.ethEtfLatestDay}</span>
            </div>
          </div>

          {/* Fear & Greed (with 30D Sparkline) */}
          <div className="cws-card rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                恐懼與貪婪指數
              </span>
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

          {/* USDT & CEX Net Flow */}
          <div className="cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              穩定幣供給 & CEX 7 日淨流向
            </div>
            <div className="text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>USDT 總發行量</span>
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
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>CEX 7D BTC 淨流</span>
                <span className="font-num font-bold text-right" style={{ color: 'var(--warning)' }}>
                  {ETF_AND_ONCHAIN.cexNetFlow7d}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bear Cycle Progress Bar (with live ATH drawdown) */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-sm">
              本輪熊市回撤進度：第 {ETF_AND_ONCHAIN.bearMarketDay} 天 / 歷史均值 ~{ETF_AND_ONCHAIN.bearCycleTotalAvgDays} 天 ({bearProgressPct}%)
            </span>
            <div className="flex flex-wrap items-center gap-4 font-num">
              <span>
                BTC 距 ATH 回撤：<strong style={{ color: 'var(--negative)' }}>{btcDrawdownText}</strong>
              </span>
              <span>
                ETH 距 ATH 回撤：<strong style={{ color: 'var(--negative)' }}>{ethDrawdownText}</strong>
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
            熊市進入後段（第 400+ 天）且目前市場情緒處於「{fngTone.label}（{fearGreedValue}）」時，極端恐慌區在歷史上常為分批吸籌高勝率區，但仍須防範 ETF 贖回潮引發的最後一跌。
          </p>
        </div>

        {/* Daily Spot ETF Net Flow Breakdown Table */}
        <div className="cws-card rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                美國現貨 {etfTab === 'btc' ? 'BTC' : 'ETH'} ETF 每日淨流向明細表（單位：百萬美元 $M）
              </h3>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                來源：{ETF_DAILY_FLOW_TABLE.source} ｜ 更新：{ETF_DAILY_FLOW_TABLE.updatedAt}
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
                  ₿ BTC ETF 明細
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
                  Ξ ETH ETF 明細
                </button>
              </div>
              <a
                href={etfTab === 'btc' ? 'https://farside.co.uk/btc/' : 'https://farside.co.uk/eth/'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
              >
                Farside 原表 <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <EtfFlowChart
            key={etfTab}
            rows={rows}
            etfTab={etfTab}
            formatFlowM={formatFlowM}
            flowColor={flowColor}
          />

          <div className="overflow-x-auto">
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
                {rows.map((row) => {
                  const isHoliday = row.status === '休市';
                  const col1 = etfTab === 'btc' ? row.ibitM : row.ethaM;
                  const col2 = etfTab === 'btc' ? row.fbtcM : row.fethM;
                  const col3 = etfTab === 'btc' ? row.grayscaleM : row.etheM;
                  return (
                    <tr key={row.date} className={isHoliday ? 'opacity-65' : 'hover:bg-white/[0.02]'}>
                      <td className="py-2 px-2 font-num font-semibold whitespace-nowrap">{row.date}</td>
                      <td className="py-2 px-2 text-right font-num font-bold whitespace-nowrap" style={{ color: flowColor(row.totalM) }}>
                        {isHoliday ? '休市 (無交易)' : formatFlowM(row.totalM)}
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
        </div>
      </div>
    </div>
  );
}
