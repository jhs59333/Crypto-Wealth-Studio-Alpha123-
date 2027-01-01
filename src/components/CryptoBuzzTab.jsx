import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Hash,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  analyzeBuzzDiscussion,
  BUZZ_CACHE_TTL_MS,
  BUZZ_NARRATIVES,
  computeFiveYearTrackSignals,
  rankCryptoBuzz,
  readCryptoBuzzCache,
  writeCryptoBuzzCache,
} from '../utils/cryptoBuzzEngine';
import FiveYearTrackSection from './FiveYearTrackSection';
import WhaleFlowSection from './WhaleFlowSection';
import { buildWhaleFlowSummary } from '../utils/whaleFlowEngine';
import {
  TRACK_TOKENS_API_URL,
  TRACK_TOKENS_COOLDOWN_MS,
  TRACK_TOKENS_SNAPSHOT_URL,
  attachTrackRotationDiff,
  mergeTrackTokensPayloads,
  readTrackTokensCache,
  writeTrackTokensCache,
} from '../utils/trackTokensEngine';
import { FORCE_REALTIME_SYNC_EVENT, isPageVisible } from '../utils/realtimeBus';
import { SegmentedTabs } from './ui/Primitives';

const BUZZ_VIEW_TABS = [
  { id: 'all', label: '全部總覽' },
  { id: 'outlook5y', label: '5年爆發推演' },
  { id: 'whales', label: '巨鯨流向' },
  { id: 'narratives', label: '熱門賽道' },
  { id: 'discussions', label: '百萬社群熱議' },
  { id: 'trending', label: '全球熱搜幣' },
];

const SOURCE_FILTER_OPTIONS = [
  { id: 'all', label: '全部來源' },
  { id: 'community', label: '百萬社群 & CT' },
  { id: 'zh_media', label: '繁中快訊' },
  { id: 'global_media', label: '國際熱點' },
];

const SENTIMENT_BADGE = {
  熱議偏多: 'cws-badge-pos',
  警覺偏空: 'cws-badge-neg',
  觀點交鋒: 'cws-badge-info',
};

const EMPTY_BASELINE = rankCryptoBuzz({ discussions: [], cgTrendingCoins: [], cgCategories: [] });

function isFiniteNum(val) {
  if (val === null || val === undefined) return false;
  if (typeof val === 'string' && val.trim() === '') return false;
  return Number.isFinite(Number(val));
}

function fmtPct(val) {
  if (!isFiniteNum(val)) return '—';
  const n = Number(val);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function fmtCoinUsd(val) {
  if (!isFiniteNum(val)) return '';
  const n = Number(val);
  if (n <= 0) return '';
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(6)}`;
}

function isSafeHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

const KEYWORD_FILTER_SYNONYMS = {
  'strategy(mstr)': ['strategy', 'microstrategy', 'strc', 'mstr'],
  '現貨etf': ['現貨etf', 'etf', 'ibit', 'fbtc'],
  '穩定幣': ['穩定幣', 'stablecoin', 'usdt', 'usdc', 'usde', 'pyusd', 'rlusd'],
  '永續合約': ['永續合約', '永續', 'perp', 'perpetual', 'hyperliquid'],
  '空投': ['空投', 'airdrop'],
};

export default function CryptoBuzzTab({ initialViewMode = 'all' }) {
  const [data, setData] = useState(() => readCryptoBuzzCache());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isCachedFallback, setIsCachedFallback] = useState(false);
  const [trackTokensData, setTrackTokensData] = useState(() => readTrackTokensCache());
  const [trackTokensLoading, setTrackTokensLoading] = useState(false);
  const [trackTokensCooldownSec, setTrackTokensCooldownSec] = useState(0);
  const [trackTokensStatusMsg, setTrackTokensStatusMsg] = useState('');
  const trackTokensStatusTimerRef = useRef(null);
  const trackTokensCooldownTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const trackTokensInflightRef = useRef(false);
  const trackTokensAbortRef = useRef(null);

  const [viewMode, setViewMode] = useState(initialViewMode || 'all');

  useEffect(() => {
    if (initialViewMode && BUZZ_VIEW_TABS.some((t) => t.id === initialViewMode)) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);
  const [narrativeSort, setNarrativeSort] = useState('buzz'); // 'buzz' | 'change'
  const [selectedNarrativeId, setSelectedNarrativeId] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [keywordFilter, setKeywordFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCardIds, setExpandedCardIds] = useState({});

  const toggleExpandCard = useCallback((id) => {
    setExpandedCardIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const dataRef = useRef(data);
  dataRef.current = data;
  const inflightRef = useRef(0);
  const discussionsRef = useRef(null);
  const scrollTimerRef = useRef(null);

  const fetchBuzz = useCallback(async (force = false) => {
    const cached = readCryptoBuzzCache();
    const nowMs = Date.now();
    if (!force && cached?.updatedAtMs && nowMs - cached.updatedAtMs < BUZZ_CACHE_TTL_MS) {
      setData(cached);
      setIsCachedFallback(false);
      return;
    }

    const reqId = ++inflightRef.current;
    setLoading(true);
    setErrorMsg('');

    try {
      const endpoint = force ? '/api/crypto-buzz?force=1' : '/api/crypto-buzz';
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (reqId !== inflightRef.current) return;

      if (json && json.ok && Array.isArray(json.hotNarratives) && json.hotNarratives.length > 0) {
        setData(json);
        setIsCachedFallback(false);
        writeCryptoBuzzCache(json);
      } else if (json && Array.isArray(json.hotNarratives) && json.hotNarratives.length > 0 && !dataRef.current && !cached) {
        setData(json);
        setIsCachedFallback(true);
      } else {
        throw new Error(json?.error || '無法取得即時熱點資料');
      }
    } catch (err) {
      if (reqId !== inflightRef.current) return;
      const fallback = dataRef.current || cached;
      if (fallback) {
        setData(fallback);
        setIsCachedFallback(true);
        if (force) {
          setErrorMsg(`即時同步失敗（${err?.message || '網路異常'}），暫維持快取數據`);
        }
      } else {
        setErrorMsg(err?.message || '網路請求失敗，暫以離線基準賽道架構顯示');
      }
    } finally {
      if (reqId === inflightRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const showTrackTokensStatus = useCallback((msg, ms = 4500) => {
    if (!mountedRef.current) return;
    if (trackTokensStatusTimerRef.current) {
      clearTimeout(trackTokensStatusTimerRef.current);
    }
    setTrackTokensStatusMsg(msg);
    trackTokensStatusTimerRef.current = setTimeout(() => {
      trackTokensStatusTimerRef.current = null;
      if (mountedRef.current) setTrackTokensStatusMsg('');
    }, ms);
  }, []);

  const startTrackTokensCooldown = useCallback(() => {
    if (!mountedRef.current) return;
    const endMs = Date.now() + TRACK_TOKENS_COOLDOWN_MS;
    if (trackTokensCooldownTimerRef.current) {
      clearInterval(trackTokensCooldownTimerRef.current);
    }
    setTrackTokensCooldownSec(Math.ceil(TRACK_TOKENS_COOLDOWN_MS / 1000));
    trackTokensCooldownTimerRef.current = setInterval(() => {
      const rem = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
      if (mountedRef.current) setTrackTokensCooldownSec(rem);
      if (rem <= 0) {
        clearInterval(trackTokensCooldownTimerRef.current);
        trackTokensCooldownTimerRef.current = null;
      }
    }, 1000);
  }, []);

  const loadWeeklyTrackTokensSnapshot = useCallback(async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 9000) : null;
    try {
      const res = await fetch(TRACK_TOKENS_SNAPSHOT_URL, {
        cache: 'no-cache',
        signal: controller?.signal,
      });
      if (!res.ok) return;
      const snap = await res.json();
      if (!mountedRef.current) return;
      if (!snap || typeof snap !== 'object' || !snap.tracks) return;
      setTrackTokensData((prev) => {
        const merged = mergeTrackTokensPayloads(snap, prev);
        if (merged && merged !== prev) {
          const withDiff =
            merged.trackInsights && Object.keys(merged.trackInsights).length > 0 && !prev?.tracks
              ? merged
              : attachTrackRotationDiff(merged, prev);
          writeTrackTokensCache(withDiff);
          return withDiff;
        }
        return merged;
      });
    } catch {
      // Static snapshot optional; static fallback pool still protects rendering
    } finally {
      if (timer) clearTimeout(timer);
    }
  }, []);

  const handleRefreshTrackTokens = useCallback(async () => {
    if (trackTokensInflightRef.current || trackTokensLoading || trackTokensCooldownSec > 0) return;
    trackTokensInflightRef.current = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    trackTokensAbortRef.current = controller;
    const timer = controller ? setTimeout(() => controller.abort(), 9000) : null;
    setTrackTokensLoading(true);
    try {
      const res = await fetch(`${TRACK_TOKENS_API_URL}?force=1`, {
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!mountedRef.current) return;
      if (json && json.tracks && typeof json.tracks === 'object') {
        if (json.isFallback) {
          showTrackTokensStatus('即時資料源暫時異常，保留既有最新名單或以靜態備援顯示。');
        } else {
          setTrackTokensData((prev) => {
            const merged = mergeTrackTokensPayloads(json, prev);
            if (merged && merged !== prev) {
              const withDiff = attachTrackRotationDiff(merged, prev);
              writeTrackTokensCache(withDiff);
              return withDiff;
            }
            return merged;
          });
          showTrackTokensStatus(`已更新推薦幣種（${json.updatedAtLabel || '剛剛'} · ${json.source || '動態規則'}）。`);
        }
        startTrackTokensCooldown();
      } else {
        throw new Error(json?.error || '資料格式異常');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err?.name === 'AbortError' ? '請求逾時' : err?.message || '網路異常';
      showTrackTokensStatus(`更新推薦幣種失敗（${msg}），已保留既有資料。`);
    } finally {
      if (timer) clearTimeout(timer);
      if (trackTokensAbortRef.current === controller) {
        trackTokensAbortRef.current = null;
      }
      trackTokensInflightRef.current = false;
      if (mountedRef.current) {
        setTrackTokensLoading(false);
      }
    }
  }, [trackTokensLoading, trackTokensCooldownSec, showTrackTokensStatus, startTrackTokensCooldown]);

  useEffect(() => {
    mountedRef.current = true;
    fetchBuzz(false);
    loadWeeklyTrackTokensSnapshot();
    const intervalId = setInterval(() => {
      if (isPageVisible()) {
        fetchBuzz(false);
      }
    }, BUZZ_CACHE_TTL_MS);

    const onVisibility = () => {
      if (isPageVisible()) {
        fetchBuzz(false);
      }
    };
    const onForceSync = () => fetchBuzz(true);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
    }
    return () => {
      mountedRef.current = false;
      trackTokensAbortRef.current?.abort?.();
      clearInterval(intervalId);
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      if (trackTokensStatusTimerRef.current) {
        clearTimeout(trackTokensStatusTimerRef.current);
      }
      if (trackTokensCooldownTimerRef.current) {
        clearInterval(trackTokensCooldownTimerRef.current);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener(FORCE_REALTIME_SYNC_EVENT, onForceSync);
      }
    };
  }, [fetchBuzz, loadWeeklyTrackTokensSnapshot]);

  const activePayload = data || EMPTY_BASELINE;
  const narrativeMetaById = useMemo(
    () => Object.fromEntries(BUZZ_NARRATIVES.map((n) => [n.id, n])),
    []
  );

  const sortedNarratives = useMemo(() => {
    const list = Array.isArray(activePayload.hotNarratives) ? [...activePayload.hotNarratives] : [];
    if (narrativeSort === 'change') {
      return list.sort((a, b) => (b.change24hPct ?? -999) - (a.change24hPct ?? -999));
    }
    return list.sort((a, b) => b.buzzScore - a.buzzScore);
  }, [activePayload.hotNarratives, narrativeSort]);

  const top3Narratives = useMemo(
    () => (Array.isArray(activePayload.hotNarratives) ? activePayload.hotNarratives.slice(0, 3) : []),
    [activePayload.hotNarratives]
  );

  const fiveYearTracks = useMemo(() => {
    if (Array.isArray(activePayload.fiveYearTracks) && activePayload.fiveYearTracks.length > 0) {
      return activePayload.fiveYearTracks;
    }
    return computeFiveYearTrackSignals({
      hotNarratives: activePayload.hotNarratives,
      discussions: activePayload.discussions,
    });
  }, [activePayload.fiveYearTracks, activePayload.hotNarratives, activePayload.discussions]);

  const whaleFlow = useMemo(() => {
    const wf = data?.whaleFlow;
    if (wf && Array.isArray(wf.events) && wf.stats) {
      return wf;
    }
    return buildWhaleFlowSummary({
      discussions: data?.discussions || [],
      stablecoins: null,
      nowMs: data?.updatedAtMs || Date.now(),
    });
  }, [data]);

  const filteredDiscussions = useMemo(() => {
    const list = Array.isArray(activePayload.discussions) ? activePayload.discussions : [];
    const q = searchQuery.trim().toLowerCase();
    const kw = keywordFilter.replace(/^\$/, '').trim().toLowerCase();
    const kwTerms = kw ? KEYWORD_FILTER_SYNONYMS[kw] || [kw] : [];

    return list.filter((item) => {
      if (selectedNarrativeId !== 'all' && !(item.narrativeIds || []).includes(selectedNarrativeId)) {
        return false;
      }
      if (sourceFilter !== 'all' && item.sourceType !== sourceFilter) {
        return false;
      }
      if (kwTerms.length > 0) {
        const hay = `${item.title || ''} ${item.originalTitle || ''} ${item.excerpt || ''} ${item.analysis?.summary || ''} ${(item.tickers || []).join(' ')}`.toLowerCase();
        if (!kwTerms.some((term) => hay.includes(term))) return false;
      }
      if (q) {
        const hay = `${item.title || ''} ${item.originalTitle || ''} ${item.excerpt || ''} ${item.analysis?.summary || ''} ${item.source || ''} ${item.author || ''} ${(item.tickers || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activePayload.discussions, selectedNarrativeId, sourceFilter, keywordFilter, searchQuery]);

  const hasActiveFilters = Boolean(
    selectedNarrativeId !== 'all' || sourceFilter !== 'all' || keywordFilter || searchQuery.trim()
  );

  const resetAllFilters = useCallback(() => {
    setSelectedNarrativeId('all');
    setSourceFilter('all');
    setKeywordFilter('');
    setSearchQuery('');
  }, []);

  const scrollToDiscussions = () => {
    if (typeof window === 'undefined') return;
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      discussionsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleToggleNarrative = (id) => {
    setSelectedNarrativeId((prev) => {
      const next = prev === id ? 'all' : id;
      if (next !== 'all') {
        if (viewMode === 'narratives' || viewMode === 'trending' || viewMode === 'outlook5y') {
          setViewMode('all');
        }
        scrollToDiscussions();
      }
      return next;
    });
  };

  const handleToggleKeyword = (kw) => {
    setKeywordFilter((prev) => {
      const next = prev === kw ? '' : kw;
      if (next) {
        if (viewMode === 'narratives' || viewMode === 'trending') {
          setViewMode('all');
        }
        scrollToDiscussions();
      }
      return next;
    });
  };

  const handleClickBreakoutCategory = (cat) => {
    if (cat?.matchedNarrativeId) {
      setSelectedNarrativeId(cat.matchedNarrativeId);
      setSearchQuery('');
    } else if (cat?.name) {
      setSearchQuery(cat.name);
      setSelectedNarrativeId('all');
    }
    if (viewMode === 'narratives' || viewMode === 'trending') {
      setViewMode('all');
    }
    scrollToDiscussions();
  };

  return (
    <div className="space-y-5">
      {/* Header Bento */}
      <section className="cws-bento p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Flame className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                B圈熱點 × 熱門賽道雷達
              </h2>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                  isCachedFallback ? 'cws-badge-warn' : 'cws-badge-pos'
                }`}
              >
                {isCachedFallback
                  ? `快取數據${activePayload.updatedAt ? ` (${activePayload.updatedAt})` : ''}`
                  : activePayload.updatedAt
                  ? `即時同步 ${activePayload.updatedAt}`
                  : '待抓取即時源'}
              </span>
            </div>
            <span className="cws-section-underline" aria-hidden="true" />
            <p className="text-xs pt-0.5" style={{ color: 'var(--text-muted)' }}>
              直連 Telegram 百萬級幣圈／CT 同步頻道（WatcherGuru 642K、吳說 201K、Unfolded 115K、方程式新聞 73.5K、律動、Lookonchain、Ai姨）、PTT 數位貨幣板、V2EX 幣圈與 CoinGecko 全球熱搜（X 付費牆與 Reddit 403 透過 Telegram CT 頻道即時橋接；純市場觀察，不改動 6 幣零槓桿倉位）。
            </p>
          </div>

          <button
            type="button"
            onClick={() => fetchBuzz(true)}
            disabled={loading}
            className="cws-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? '掃描中...' : '立即刷新'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs
            items={BUZZ_VIEW_TABS}
            value={viewMode}
            onChange={setViewMode}
            ariaLabel="B圈熱點切換"
          />

          {Array.isArray(activePayload.sources) && activePayload.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>活躍來源：</span>
              {activePayload.sources.slice(0, 6).map((src) => (
                <span
                  key={src}
                  className="px-2 py-0.5 rounded-full font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  {src}
                </span>
              ))}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl px-3.5 py-2 text-xs cws-badge-warn">
            {errorMsg}
          </div>
        )}

        {(selectedNarrativeId !== 'all' || keywordFilter || searchQuery.trim()) && (
          <div className="flex flex-wrap items-center gap-2 text-xs pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <span style={{ color: 'var(--text-muted)' }}>已套用篩選（{filteredDiscussions.length} 則討論）：</span>
            {selectedNarrativeId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedNarrativeId('all')}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold cws-badge-info"
              >
                <span>{narrativeMetaById[selectedNarrativeId]?.name || selectedNarrativeId}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {keywordFilter && (
              <button
                type="button"
                onClick={() => setKeywordFilter('')}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold cws-badge-pos"
              >
                <span>{keywordFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold cws-badge-neutral"
              >
                <span>搜尋：{searchQuery.trim()}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={resetAllFilters}
              className="ml-auto text-[11px] font-semibold hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              重置篩選
            </button>
          </div>
        )}
      </section>

      {/* Zone 1: Top 3 Hot Narratives Hero Strip */}
      {(viewMode === 'all' || viewMode === 'narratives') && top3Narratives.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {top3Narratives.map((nar, idx) => {
            const active = selectedNarrativeId === nar.id;
            const hasPortfolio = Array.isArray(nar.linkedPortfolio) && nar.linkedPortfolio.length > 0;
            const chg = nar.change24hPct;
            return (
              <button
                key={nar.id}
                type="button"
                onClick={() => handleToggleNarrative(nar.id)}
                className="cws-bento p-5 text-left flex flex-col justify-between gap-3 transition hover:opacity-95"
                style={
                  active
                    ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' }
                    : undefined
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="font-num text-[11px] font-bold px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        TOP #{idx + 1}
                      </span>
                      {hasPortfolio && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full cws-badge-info">
                          持倉相關 {nar.linkedPortfolio.join('/')}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-bold truncate">{nar.name}</h3>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-num text-lg font-bold" style={{ color: 'var(--accent)' }}>
                      {nar.buzzScore}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      熱度 / 100
                    </div>
                  </div>
                </div>

                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, nar.buzzScore)}%`, backgroundColor: 'var(--accent)' }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className="font-num font-semibold"
                    style={{
                      color: !isFiniteNum(chg)
                        ? 'var(--text-muted)'
                        : Number(chg) >= 0
                        ? 'var(--positive)'
                        : 'var(--negative)',
                    }}
                  >
                    24h {fmtPct(chg)}
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    討論 {nar.mentionsCount} 則 · {nar.topTokens.slice(0, 3).join(' / ')}
                  </span>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* 2027-2031 5-Year Structural Breakout Tracks Thesis */}
      {(viewMode === 'all' || viewMode === 'outlook5y') && (
        <FiveYearTrackSection
          tracks={fiveYearTracks}
          selectedNarrativeId={selectedNarrativeId}
          onSelectNarrative={handleToggleNarrative}
          defaultExpanded={viewMode === 'outlook5y'}
          trackTokensData={trackTokensData}
          trackTokensLoading={trackTokensLoading}
          trackTokensCooldownSec={trackTokensCooldownSec}
          trackTokensStatusMsg={trackTokensStatusMsg}
          onRefreshTrackTokens={handleRefreshTrackTokens}
        />
      )}

      {/* Whale & On-Chain Flow Radar (compact strip in 'all', full section in 'whales') */}
      {viewMode === 'all' && (
        <section className="cws-bento px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-bold shrink-0" style={{ color: 'var(--accent)' }}>
              <Activity className="w-4 h-4" />
              巨鯨與鏈上流向：
            </span>
            <span className="px-2 py-0.5 rounded-full font-semibold cws-badge-neutral">
              {whaleFlow.stats.netBiasLabel}
            </span>
            <span className="font-num" style={{ color: 'var(--text-secondary)' }}>
              轉入所 <strong style={{ color: 'var(--negative)' }}>{whaleFlow.stats.inflowCount}</strong>
              {' · '}
              提幣出所 <strong style={{ color: 'var(--positive)' }}>{whaleFlow.stats.outflowCount}</strong>
              {' · '}
              鑄造 <strong style={{ color: 'var(--accent)' }}>{whaleFlow.stats.mintCount}</strong>
              {whaleFlow.stats.core6Count > 0 ? ` · 6 幣相關 ${whaleFlow.stats.core6Count} 筆` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewMode('whales')}
            className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
            style={{ color: 'var(--accent)' }}
          >
            <span>展開巨鯨雷達</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {viewMode === 'whales' && (
        <WhaleFlowSection
          whaleFlow={whaleFlow}
          loading={loading}
          onRefresh={() => fetchBuzz(true)}
        />
      )}

      {/* Breakout Sub-Sectors Strip (CoinGecko Trending Categories) */}
      {(viewMode === 'all' || viewMode === 'narratives') &&
        Array.isArray(activePayload.breakoutCategories) &&
        activePayload.breakoutCategories.length > 0 && (
          <section className="cws-bento px-5 py-3.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold shrink-0" style={{ color: 'var(--accent)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              今日飆升細分賽道：
            </span>
            {activePayload.breakoutCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleClickBreakoutCategory(cat)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium border transition hover:opacity-90"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                title="點擊檢視相關討論"
              >
                <span>{cat.name}</span>
                {isFiniteNum(cat.change24hPct) && (
                  <span
                    className="font-num font-bold"
                    style={{ color: Number(cat.change24hPct) >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {fmtPct(cat.change24hPct)}
                  </span>
                )}
              </button>
            ))}
          </section>
        )}

      {/* Zone 2: Popular Narratives Leaderboard + Hot Keywords */}
      {(viewMode === 'all' || viewMode === 'narratives') && (
        <section className="cws-bento p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-sm sm:text-base font-bold">
                  10 大熱門賽道排行榜（Popular Narratives）
                </h3>
              </div>
              <span className="cws-section-underline" aria-hidden="true" />
            </div>
            <div className="cws-segment-bar text-xs">
              <button
                type="button"
                data-active={narrativeSort === 'buzz'}
                onClick={() => setNarrativeSort('buzz')}
                className="cws-segment-btn"
              >
                依綜合熱度
              </button>
              <button
                type="button"
                data-active={narrativeSort === 'change'}
                onClick={() => setNarrativeSort('change')}
                className="cws-segment-btn"
              >
                依 24h 漲幅
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedNarratives.map((nar, idx) => {
              const active = selectedNarrativeId === nar.id;
              const hasPortfolio = Array.isArray(nar.linkedPortfolio) && nar.linkedPortfolio.length > 0;
              const sentCls = SENTIMENT_BADGE[nar.sentiment] || SENTIMENT_BADGE['觀點交鋒'];
              return (
                <button
                  key={nar.id}
                  type="button"
                  onClick={() => handleToggleNarrative(nar.id)}
                  className="cws-card rounded-2xl p-3.5 text-left flex flex-col gap-2.5 transition"
                  style={
                    active
                      ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-6 rounded-lg font-num text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-bold text-sm truncate">{nar.name}</span>
                      {hasPortfolio && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md font-semibold cws-badge-info shrink-0">
                          {nar.linkedPortfolio.join('/')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-num">
                      <span
                        className="font-bold"
                        style={{
                          color: !isFiniteNum(nar.change24hPct)
                            ? 'var(--text-muted)'
                            : Number(nar.change24hPct) >= 0
                            ? 'var(--positive)'
                            : 'var(--negative)',
                        }}
                      >
                        {fmtPct(nar.change24hPct)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)' }}>
                        {nar.buzzScore} 分
                      </span>
                    </div>
                  </div>

                  <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                    {nar.description}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1">
                      {nar.topTokens.map((tk) => (
                        <span
                          key={tk}
                          className="font-num px-1.5 py-0.5 rounded font-semibold"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                        >
                          ${tk}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-full font-semibold ${sentCls}`}>
                        {nar.sentiment}
                      </span>
                      <span className="font-num" style={{ color: 'var(--text-muted)' }}>
                        討論 {nar.mentionsCount}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {Array.isArray(activePayload.hotKeywords) && activePayload.hotKeywords.length > 0 && (
            <div className="pt-2 border-t flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Hash className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                今日高頻熱詞：
              </span>
              {activePayload.hotKeywords.map((item) => {
                const isSelected = keywordFilter === item.keyword;
                return (
                  <button
                    key={item.keyword}
                    type="button"
                    onClick={() => handleToggleKeyword(item.keyword)}
                    className="font-num px-2.5 py-1 rounded-full text-[11px] font-semibold border transition"
                    style={
                      isSelected
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'var(--accent)' }
                        : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                    }
                  >
                    {item.keyword}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Zone 3: Global Trending Coins (Read-Only Market Observation) */}
      {(viewMode === 'all' || viewMode === 'trending') && (
        <section className="cws-bento p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-sm sm:text-base font-bold">全球熱搜人氣幣（CoinGecko Trending Top 10）</h3>
              </div>
              <span className="cws-section-underline" aria-hidden="true" />
            </div>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full cws-badge-neutral">
              純熱搜觀察・不影響 6 幣實盤
            </span>
          </div>

          {Array.isArray(activePayload.trendingCoins) && activePayload.trendingCoins.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {activePayload.trendingCoins.map((coin, idx) => {
                const narName = narrativeMetaById[coin.narrativeIds?.[0]]?.shortName || '熱門新幣';
                const priceLabel = fmtCoinUsd(coin.priceUsd);
                return (
                  <div key={coin.id} className="cws-card rounded-2xl p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-num text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                        #{idx + 1}
                      </span>
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded-md font-medium truncate"
                        style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                      >
                        {narName}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="font-num font-bold text-sm truncate">{coin.symbol}</span>
                        {priceLabel && (
                          <span className="font-num text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                            {priceLabel}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {coin.name}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1 pt-1 border-t font-num" style={{ borderColor: 'var(--border-subtle)' }}>
                      <span
                        className="font-bold"
                        style={{
                          color: !isFiniteNum(coin.change24h)
                            ? 'var(--text-muted)'
                            : Number(coin.change24h) >= 0
                            ? 'var(--positive)'
                            : 'var(--negative)',
                        }}
                      >
                        {fmtPct(coin.change24h)}
                      </span>
                      {coin.marketCapRank && (
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          MCap #{coin.marketCapRank}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cws-card rounded-2xl p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              CoinGecko 熱搜榜暫未回傳（可能遭限流或離線），上方 10 大賽道與下方社群／媒體討論仍正常即時匯整。點擊右上「立即刷新」可重試。
            </div>
          )}
        </section>
      )}

      {/* Zone 4: Community & Media Discussions Feed */}
      {(viewMode === 'all' || viewMode === 'discussions') && (
        <section ref={discussionsRef} className="cws-bento p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-sm sm:text-base font-bold">
                大家正在聊什麼（{filteredDiscussions.length} 則熱議）
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="cws-segment-bar text-xs">
                {SOURCE_FILTER_OPTIONS.map((opt) => {
                  const communityCount =
                    opt.id === 'community'
                      ? (activePayload.discussions || []).filter((d) => d.sourceType === 'community').length
                      : 0;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-active={sourceFilter === opt.id}
                      onClick={() => setSourceFilter(opt.id)}
                      className="cws-segment-btn"
                    >
                      {opt.id === 'community' && communityCount > 0 ? `${opt.label} (${communityCount})` : opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜尋幣種或話題..."
                  aria-label="搜尋幣種或話題"
                  className="cws-input rounded-xl pl-8 pr-7 py-1.5 text-xs w-44 sm:w-52"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="清除搜尋"
                    className="absolute right-2 top-1/2 -translate-y-1/2 opacity-70 hover:opacity-100"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {(selectedNarrativeId !== 'all' || keywordFilter) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>目前篩選：</span>
              {selectedNarrativeId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedNarrativeId('all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold cws-badge-info"
                >
                  <span>賽道：{narrativeMetaById[selectedNarrativeId]?.name || selectedNarrativeId}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {keywordFilter && (
                <button
                  type="button"
                  onClick={() => setKeywordFilter('')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold cws-badge-pos"
                >
                  <span>關鍵字：{keywordFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {filteredDiscussions.length === 0 ? (
            <div className="cws-card rounded-2xl p-6 text-center space-y-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <p>目前篩選條件下尚無討論項目；可點選重置篩選或點擊「立即刷新」抓取最新B圈熱點。</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  重置篩選
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filteredDiscussions.map((item) => {
                const sentCls = SENTIMENT_BADGE[item.sentiment] || SENTIMENT_BADGE['觀點交鋒'];
                const primaryNar = narrativeMetaById[item.narrativeIds?.[0]]?.shortName || '綜合熱議';
                const analysis = item.analysis || analyzeBuzzDiscussion(item);
                const isExpanded = Boolean(expandedCardIds[item.id]);
                const cleanExcerpt = String(item.excerpt || '').trim();
                const canExpandExcerpt = Boolean(
                  analysis.hasFullExcerpt &&
                    cleanExcerpt &&
                    cleanExcerpt !== String(item.title || '').trim() &&
                    cleanExcerpt.length > (analysis.summary || '').length + 15
                );
                const safeUrl = isSafeHttpUrl(item.url) ? item.url : '';
                return (
                  <div key={item.id} className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="px-2 py-0.5 rounded-md font-semibold"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                        >
                          {item.source}
                          {item.reachLabel ? ` · ${item.reachLabel}` : ''}
                        </span>
                        {item.author && (
                          <span
                            className="px-2 py-0.5 rounded-md font-mono"
                            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                          >
                            @{item.author}
                          </span>
                        )}
                        <span
                          className="px-2 py-0.5 rounded-md font-semibold"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          {primaryNar}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full font-semibold ${sentCls}`}>
                          {item.sentiment}
                        </span>
                      </div>
                      <span className="font-num" style={{ color: 'var(--text-muted)' }}>
                        {item.publishedAt}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold leading-snug hover:underline inline-flex items-start gap-1"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span>{item.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                        </a>
                      ) : (
                        <div className="text-sm font-semibold leading-snug">{item.title}</div>
                      )}
                      {item.originalTitle && item.originalTitle !== item.title && (
                        <div className="text-[11px] line-clamp-1" style={{ color: 'var(--text-muted)' }}>
                          {item.originalTitle}
                        </div>
                      )}
                    </div>

                    <div
                      className="rounded-xl p-2.5 space-y-2 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold" style={{ color: 'var(--accent)' }}>
                            重點分析
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded font-semibold"
                            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
                          >
                            {analysis.eventLabel}
                          </span>
                          {analysis.linkedPortfolio?.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded font-semibold cws-badge-pos">
                              關聯底倉：{analysis.linkedPortfolio.join(' / ')}
                            </span>
                          )}
                        </div>
                        {canExpandExcerpt && (
                          <button
                            type="button"
                            onClick={() => toggleExpandCard(item.id)}
                            className="font-semibold hover:underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            {isExpanded ? '收合原文摘要' : '展開完整摘要'}
                          </button>
                        )}
                      </div>

                      <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {isExpanded ? item.excerpt : analysis.summary}
                      </p>

                      {!isExpanded && analysis.keyPoints?.length > 0 && (
                        <ul className="space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {analysis.keyPoints.map((kp, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <span style={{ color: 'var(--accent)' }}>•</span>
                              <span>{kp}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {analysis.metrics?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {analysis.metrics.map((m, idx) => (
                            <span
                              key={`${m}-${idx}`}
                              className="font-num px-1.5 py-0.5 rounded text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}

                      {analysis.topReplies?.length > 0 && (
                        <div
                          className="rounded-lg p-2 space-y-1 text-[11px]"
                          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
                        >
                          <div className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                            鄉民熱評
                          </div>
                          {analysis.topReplies.map((rep, idx) => (
                            <div key={idx} className="leading-snug">
                              └ {rep}
                            </div>
                          ))}
                        </div>
                      )}

                      <div
                        className="pt-1.5 text-[11px] leading-snug"
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          盤面脈絡：
                        </span>
                        {analysis.impactNote}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {(item.tickers || []).map((tk) => (
                          <span
                            key={tk}
                            className="font-num px-1.5 py-0.5 rounded font-semibold"
                            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                          >
                            ${tk}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-3 font-num" style={{ color: 'var(--text-muted)' }}>
                        {item.viewsBadge && (
                          <span className="inline-flex items-center gap-1">
                            {item.viewsBadge} 瀏覽
                          </span>
                        )}
                        {item.pushBadge ? (
                          <span
                            className={`inline-flex items-center gap-1 font-semibold px-1.5 py-0.5 rounded ${
                              item.pushBadge === '爆'
                                ? 'cws-badge-pos'
                                : /^X/i.test(item.pushBadge)
                                ? 'cws-badge-neg'
                                : ''
                            }`}
                          >
                            推 {item.pushBadge}
                          </span>
                        ) : (
                          item.upvotes > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <ThumbsUp className="w-3 h-3" /> {item.upvotes}
                            </span>
                          )
                        )}
                        {item.comments > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="w-3 h-3" /> {item.comments}
                          </span>
                        )}
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 font-sans font-semibold hover:underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            原文 <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
