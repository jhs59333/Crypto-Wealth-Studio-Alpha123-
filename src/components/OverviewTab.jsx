import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Layers,
  Newspaper,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  COINS_CONFIG,
  DEFAULT_DISCIPLINE_TASKS,
  FALLBACK_CROSS_MARKET_NEWS,
} from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';
import {
  createDefaultCorridorThresholds,
  createDefaultDcaWeights,
  createDefaultDeepWaterOrders,
  getDefaultExchangeForSymbol,
  normalizePortfolioState,
  readPortfolioState,
  resetPortfolioState,
} from '../utils/portfolioStore';
import { savePortfolioState } from '../utils/portfolioStore';

const NEWS_FILTERS = [
  { id: 'all', label: '全部快訊' },
  { id: 'tech', label: '📈 美股科技' },
  { id: 'macro', label: '🏦 總經央行' },
  { id: 'crypto', label: '🪙 加密 ETF' },
];

const SENTIMENT_STYLE = {
  偏多: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  偏空: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  中性警戒: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
};

const PINNED_NEWS_KEY = 'cws_v17_pinned_news';
const LIVE_PRICE_SOURCES = new Set(['ws', 'rest', 'okx-rest']);

function maskValue(privacyMode, formatted) {
  return privacyMode ? '•••••' : formatted;
}

function parseNewsDate(raw, fallbackMs) {
  const s = String(raw || '').trim();
  if (!s) return fallbackMs;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function isBoilerplateTransmission(text) {
  const s = String(text || '').trim();
  return !s || s.startsWith('每小時自動彙整') || s.startsWith('繁體中文 RSS 每小時');
}

function formatBreakevenPct(held, avgPrice, currentPrice) {
  if (held <= 0 || avgPrice <= 0 || currentPrice <= 0 || currentPrice >= avgPrice) return null;
  const pct = ((avgPrice - currentPrice) / currentPrice) * 100;
  return Number.isFinite(pct) && pct > 0 ? `+${pct.toFixed(1)}%` : null;
}

function NetWorthSparkline({ history, currencyPrefs, privacyMode }) {
  if (!Array.isArray(history) || history.length < 2) {
    return (
      <div className="text-[11px] py-2" style={{ color: 'var(--text-muted)' }}>
        每日自動記錄雙帳戶淨值快照，累計滿 2 天後顯示走勢曲線（目前 {history?.length || 0} 筆）。
      </div>
    );
  }
  const w = 360;
  const h = 58;
  const vals = history.map((pt) => Number(pt.totalUsd));
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1, maxV - minV);
  const coords = history.map((pt, idx) => {
    const x = history.length === 1 ? w / 2 : (idx / (history.length - 1)) * (w - 12) + 6;
    const y = h - 8 - ((Number(pt.totalUsd) - minV) / span) * (h - 16);
    return { x, y, ...pt };
  });
  const pathD = coords
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const first = history[0];
  const last = history[history.length - 1];
  const diffUsd = Number(last.totalUsd) - Number(first.totalUsd);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span style={{ color: 'var(--text-muted)' }}>
          近期淨值軌跡（{first.date.slice(5)} ～ {last.date.slice(5)}，共 {history.length} 日）
        </span>
        <span className="font-num font-semibold" style={{ color: diffUsd >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
          {maskValue(privacyMode, formatMoney(diffUsd, currencyPrefs, { signed: true }))}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14 overflow-visible">
        <path
          d={pathD}
          fill="none"
          stroke={diffUsd >= 0 ? 'var(--positive)' : 'var(--negative)'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((p) => (
          <circle
            key={p.date}
            cx={p.x}
            cy={p.y}
            r="2.4"
            fill={p === coords[coords.length - 1] ? 'var(--accent)' : 'var(--text-secondary)'}
          >
            <title>
              {p.date}: {privacyMode ? '•••••' : formatMoney(p.totalUsd, currencyPrefs)}
            </title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

export default function OverviewTab({ prices, privacyMode, currencyPrefs }) {
  const [simulatedFills, setSimulatedFills] = useState(() => {
    try {
      const saved = localStorage.getItem('cws_v17_simulated_fills');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  });
  const [copiedId, setCopiedId] = useState(null);
  const [newsFilter, setNewsFilter] = useState('all');
  const [newsQuery, setNewsQuery] = useState('');
  const [pinnedIds, setPinnedIds] = useState(() => {
    try {
      const raw = localStorage.getItem(PINNED_NEWS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [liveNewsItems, setLiveNewsItems] = useState([]);
  const [newsSyncMeta, setNewsSyncMeta] = useState({ status: 'fallback', timeLabel: '' });
  const [tasks, setTasks] = useState(() => {
    try {
      const saved = localStorage.getItem('cws_v17_discipline_tasks');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed)
        ? parsed.filter((t) => t && typeof t === 'object' && typeof t.text === 'string')
        : DEFAULT_DISCIPLINE_TASKS;
    } catch {
      return DEFAULT_DISCIPLINE_TASKS;
    }
  });
  const [newTaskText, setNewTaskText] = useState('');
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [isEditPortfolioOpen, setIsEditPortfolioOpen] = useState(false);
  const [portfolioDraft, setPortfolioDraft] = useState(null);
  const [showAddOrder, setShowAddOrder] = useState(false);
  const [newOrderDraft, setNewOrderDraft] = useState({
    symbol: 'ONDO',
    exchange: 'okx',
    label: '',
    limitPrice: '',
    qty: '',
    note: '',
  });
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcDraft, setCalcDraft] = useState({
    symbol: 'BTC',
    budgetUsd: '400',
    entryPrice: '',
  });
  const [dcaToast, setDcaToast] = useState('');

  const fillsMountedRef = useRef(false);
  const tasksMountedRef = useRef(false);
  const portfolioMountedRef = useRef(false);

  const fmtUsdOrTwd = (usd, opts) => maskValue(privacyMode, formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    savePortfolioState(portfolio);
    if (portfolioMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      portfolioMountedRef.current = true;
    }
  }, [portfolio]);

  useEffect(() => {
    localStorage.setItem('cws_v17_simulated_fills', JSON.stringify(simulatedFills));
    if (fillsMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      fillsMountedRef.current = true;
    }
  }, [simulatedFills]);

  useEffect(() => {
    localStorage.setItem('cws_v17_discipline_tasks', JSON.stringify(tasks));
    if (tasksMountedRef.current && !isApplyingRemote()) {
      notifyLocalDataChanged();
    } else {
      tasksMountedRef.current = true;
    }
  }, [tasks]);

  useEffect(() => {
    try {
      localStorage.setItem(PINNED_NEWS_KEY, JSON.stringify(pinnedIds));
    } catch {
      // ignore quota errors
    }
  }, [pinnedIds]);

  useEffect(() => {
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (d.cws_v17_simulated_fills && typeof d.cws_v17_simulated_fills === 'object' && !Array.isArray(d.cws_v17_simulated_fills)) {
        setSimulatedFills(d.cws_v17_simulated_fills);
      }
      if (Array.isArray(d.cws_v17_discipline_tasks)) {
        setTasks(d.cws_v17_discipline_tasks);
      }
      if (d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object') {
        setPortfolio(normalizePortfolioState(d.cws_v17_portfolio_state));
      }
    };
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    return () => window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
  }, []);

  // Hourly auto-refresh (60m TTL) + Chinese-first keyless live news fetch
  const fetchLivePublicNews = async (force = false) => {
    const NEWS_TTL_MS = 60 * 60 * 1000;
    const CACHE_TIME_KEY = 'cws_v17_news_fetched_at_zh_v2';
    const CACHE_DATA_KEY = 'cws_v17_live_news_cache_zh_v2';
    const nowMs = Date.now();
    const fmtUtc8 = (ms) =>
      new Date(ms).toLocaleTimeString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

    const cachedAtRaw = Number(localStorage.getItem(CACHE_TIME_KEY) || '0');
    const cachedList = localStorage.getItem(CACHE_DATA_KEY);
    if (!force && cachedAtRaw > 0 && nowMs - cachedAtRaw < NEWS_TTL_MS && cachedList) {
      try {
        const parsed = JSON.parse(cachedList);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setLiveNewsItems(parsed);
          setNewsSyncMeta({
            status: 'cached-hourly',
            timeLabel: fmtUtc8(cachedAtRaw),
            sources: '動區 / 鏈新聞 / Google財經',
          });
          return;
        }
      } catch {
        // ignore parse failure
      }
    }

    try {
      setNewsSyncMeta((prev) => ({ ...prev, status: 'loading' }));
      let mapped = [];
      let sourcesLabel = '';

      try {
        const endpoint = force ? '/api/live-news?force=1' : '/api/live-news';
        const res = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          if (Array.isArray(json?.items) && json.items.length > 0) {
            mapped = json.items;
            sourcesLabel = Array.isArray(json.sources) ? json.sources.join(' / ') : '即時中文快訊';
          }
        }
      } catch {
        // fallback below when running locally without Vercel serverless
      }

      if (mapped.length === 0) {
        const rssRes = await fetch(
          'https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Fwww.blocktempo.com%2Ffeed%2F',
          { signal: AbortSignal.timeout(6000) }
        );
        if (rssRes.ok) {
          const rssJson = await rssRes.json();
          const raw = Array.isArray(rssJson?.items) ? rssJson.items.slice(0, 6) : [];
          mapped = raw.map((item, idx) => ({
            id: `live-bt-${idx}-${item.pubDate || idx}`,
            category: 'crypto',
            categoryLabel: '🪙 中文即時快訊',
            source: '動區動趨 BlockTempo',
            publishedAt: new Date(parseNewsDate(item.pubDate, nowMs)).toLocaleString('zh-TW', {
              timeZone: 'Asia/Taipei',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }),
            tickers: ['$BTC', '$ETH'],
            sentiment: '中性警戒',
            title: item.title,
            transmission: '繁體中文 RSS 每小時自動抓取最新頭條；點擊標題可開啟原文。',
            url: sanitizeHttpUrl(item.link),
          }));
          sourcesLabel = '動區動趨';
        }
      }

      if (mapped.length > 0) {
        setLiveNewsItems(mapped);
        localStorage.setItem(CACHE_TIME_KEY, String(nowMs));
        localStorage.setItem(CACHE_DATA_KEY, JSON.stringify(mapped));
        setNewsSyncMeta({ status: 'live-synced', timeLabel: fmtUtc8(nowMs), sources: sourcesLabel });
      } else {
        setNewsSyncMeta({ status: 'fallback', timeLabel: '', sources: '' });
      }
    } catch {
      setNewsSyncMeta({ status: 'fallback', timeLabel: '', sources: '' });
    }
  };

  useEffect(() => {
    fetchLivePublicNews(false);
    const timer = setInterval(() => {
      fetchLivePublicNews(false);
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const fallbackPrices = useMemo(() => {
    const map = {};
    for (const c of COINS_CONFIG) {
      map[c.symbol] = c.fallbackPrice;
    }
    return map;
  }, []);

  const livePrice = (sym) => prices[sym]?.price ?? fallbackPrices[sym] ?? 0;

  const btcPrice = livePrice('BTC');
  const ethPrice = livePrice('ETH');
  const adaPrice = livePrice('ADA');
  const ondoPrice = livePrice('ONDO');
  const hbarPrice = livePrice('HBAR');
  const linkPrice = livePrice('LINK');

  const orderCalculations = useMemo(() => {
    const baseOrders = Array.isArray(portfolio.deepWaterOrders) ? portfolio.deepWaterOrders : [];
    const orders = baseOrders.map((o) => {
      const exchange = o.exchange === 'okx' || o.exchange === 'binance'
        ? o.exchange
        : getDefaultExchangeForSymbol(o.symbol);
      const limitCost = o.limitPrice * o.qty;
      const marketPrice = prices[o.symbol]?.price ?? fallbackPrices[o.symbol] ?? o.limitPrice;
      const marketCost = marketPrice * o.qty;
      const savings = marketCost - limitCost;
      const realFill = portfolio.realFilledOrderIds?.[o.id] || null;
      const isRealFilled = Boolean(realFill);
      const isSimFilled = !isRealFilled && Boolean(simulatedFills[o.id]);
      const isFilled = isRealFilled || isSimFilled;
      return {
        ...o,
        exchange,
        limitCost,
        marketPrice,
        marketCost,
        savings,
        realFill,
        isRealFilled,
        isSimFilled,
        isFilled,
      };
    });

    const pendingOrders = orders.filter((o) => !o.isRealFilled);
    const totalLimitCost = pendingOrders.reduce((acc, o) => acc + o.limitCost, 0);
    const totalMarketCost = pendingOrders.reduce((acc, o) => acc + o.marketCost, 0);
    const totalSavings = totalMarketCost - totalLimitCost;

    const simOrders = pendingOrders.filter((o) => o.isSimFilled);
    const simFilledCost = simOrders.reduce((acc, o) => acc + o.limitCost, 0);
    const binanceSimFilledCost = simOrders
      .filter((o) => o.exchange === 'binance')
      .reduce((acc, o) => acc + o.limitCost, 0);
    const okxSimFilledCost = simOrders
      .filter((o) => o.exchange === 'okx')
      .reduce((acc, o) => acc + o.limitCost, 0);

    const binanceTotalLimitCost = pendingOrders
      .filter((o) => o.exchange === 'binance')
      .reduce((acc, o) => acc + o.limitCost, 0);
    const okxTotalLimitCost = pendingOrders
      .filter((o) => o.exchange === 'okx')
      .reduce((acc, o) => acc + o.limitCost, 0);

    const unfilledCost = pendingOrders.filter((o) => !o.isSimFilled).reduce((acc, o) => acc + o.limitCost, 0);

    const remainingCashAfterFills = Math.max(0, portfolio.binanceAvailableUsdt - binanceSimFilledCost);
    const okxRemainingCashAfterFills = Math.max(0, portfolio.okxAvailableUsdt - okxSimFilledCost);
    const excessAfterAllOrders = Math.max(0, portfolio.binanceAvailableUsdt - binanceTotalLimitCost);
    const binanceDca = portfolio.binanceDailyDca > 0 ? portfolio.binanceDailyDca : 0;
    const runwayDaysAfterFilled = binanceDca > 0 ? remainingCashAfterFills / binanceDca : 0;
    const runwayDaysFullLoad = binanceDca > 0 ? excessAfterAllOrders / binanceDca : 0;

    const simQtyBySymbol = {};
    const simCostBySymbol = {};
    for (const c of COINS_CONFIG) {
      simQtyBySymbol[c.symbol] = 0;
      simCostBySymbol[c.symbol] = 0;
    }
    for (const o of simOrders) {
      simQtyBySymbol[o.symbol] = (simQtyBySymbol[o.symbol] || 0) + o.qty;
      simCostBySymbol[o.symbol] = (simCostBySymbol[o.symbol] || 0) + o.limitCost;
    }

    return {
      orders,
      totalLimitCost,
      totalMarketCost,
      totalSavings,
      filledCost: simFilledCost,
      binanceSimFilledCost,
      okxSimFilledCost,
      binanceTotalLimitCost,
      okxTotalLimitCost,
      unfilledCost,
      remainingCashAfterFills,
      okxRemainingCashAfterFills,
      excessAfterAllOrders,
      runwayDaysAfterFilled,
      runwayDaysFullLoad,
      simQtyBySymbol,
      simCostBySymbol,
      btcFilledQty: simQtyBySymbol.BTC || 0,
      ethFilledQty: simQtyBySymbol.ETH || 0,
    };
  }, [prices, fallbackPrices, simulatedFills, portfolio]);

  const handleRealFill = (order) => {
    if (order.isRealFilled) return;
    const exchangeLabel = order.exchange === 'okx' ? 'OKX' : '幣安';
    if (
      !window.confirm(
        `確定將「${order.label}」設為實盤已成交入帳嗎？\n將會從 ${exchangeLabel} 可用現金扣除 $${order.limitCost.toFixed(2)} U，並把 ${order.qty} ${order.symbol}（限價 $${order.limitPrice.toLocaleString('en-US')}）加權計入真實底倉（支援隨時無損撤銷）。`
      )
    ) {
      return;
    }
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    const dateKey = todayStr.replace(/\//g, '-');
    setPortfolio((prev) => {
      const cashField = order.exchange === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
      const prevCash = Number(prev[cashField] || 0);
      const nextCash = Math.max(0, Number((prevCash - order.limitCost).toFixed(2)));
      const prevPos = prev.positions[order.symbol] || { held: 0, avgPrice: 0, target: null, note: '' };
      const prevHeld = Number(prevPos.held || 0);
      const prevAvgPrice = Number(prevPos.avgPrice || 0);
      const nextHeld = Number((prevHeld + order.qty).toFixed(8));
      const totalCost = prevHeld * prevAvgPrice + order.limitCost;
      const nextAvg = nextHeld > 0 ? totalCost / nextHeld : order.limitPrice;
      const historyItem = {
        id: `fill-${order.id}-${Date.now()}`,
        type: 'order-fill',
        timestamp: new Date().toISOString(),
        dateKey,
        exchange: order.exchange,
        totalCostUsd: Number(order.limitCost.toFixed(2)),
        prevCash,
        items: [
          {
            symbol: order.symbol,
            qty: order.qty,
            price: order.limitPrice,
            cost: Number(order.limitCost.toFixed(2)),
            prevHeld,
            prevAvgPrice,
          },
        ],
        note: `掛單實盤成交：${order.label}`,
      };
      return {
        ...prev,
        asOf: todayStr,
        [cashField]: nextCash,
        positions: {
          ...prev.positions,
          [order.symbol]: {
            ...prevPos,
            held: nextHeld,
            avgPrice: Number(nextAvg.toFixed(4)),
          },
        },
        realFilledOrderIds: {
          ...prev.realFilledOrderIds,
          [order.id]: {
            filledAt: todayStr,
            price: order.limitPrice,
            qty: order.qty,
            cost: Number(order.limitCost.toFixed(2)),
            exchange: order.exchange,
            prevHeld,
            prevAvgPrice,
            prevCash,
            deductedCash: Number((prevCash - nextCash).toFixed(2)),
          },
        },
        tradeHistory: [historyItem, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, 100),
      };
    });
    setSimulatedFills((prev) => {
      if (!prev[order.id]) return prev;
      const copy = { ...prev };
      delete copy[order.id];
      return copy;
    });
  };

  const handleUndoRealFill = (order) => {
    const snap = order.realFill;
    if (!snap) return;
    if (!window.confirm(`確定撤銷「${order.label}」的實盤入帳紀錄，並無損還原成交前的持倉顆數、均價與可用現金嗎？`)) {
      return;
    }
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    setPortfolio((prev) => {
      const ex = snap.exchange === 'okx' ? 'okx' : 'binance';
      const cashField = ex === 'okx' ? 'okxAvailableUsdt' : 'binanceAvailableUsdt';
      const prevPos = prev.positions[order.symbol] || { held: 0, avgPrice: 0, target: null, note: '' };
      const hasExactSnap = Number.isFinite(Number(snap.prevHeld)) && Number.isFinite(Number(snap.prevAvgPrice));
      let restoredHeld;
      let restoredAvg;
      if (hasExactSnap) {
        restoredHeld = Number(snap.prevHeld);
        restoredAvg = Number(snap.prevAvgPrice);
      } else {
        restoredHeld = Math.max(0, Number((prevPos.held - Number(snap.qty || order.qty)).toFixed(8)));
        const remCost = Math.max(0, prevPos.held * prevPos.avgPrice - Number(snap.cost || order.limitCost));
        restoredAvg = restoredHeld > 0 ? Number((remCost / restoredHeld).toFixed(4)) : 0;
      }
      const restoredCash = Number.isFinite(Number(snap.deductedCash))
        ? Number((Number(prev[cashField] || 0) + Number(snap.deductedCash)).toFixed(2))
        : Number((Number(prev[cashField] || 0) + Number(snap.cost || order.limitCost)).toFixed(2));

      const nextFilled = { ...(prev.realFilledOrderIds || {}) };
      delete nextFilled[order.id];

      return {
        ...prev,
        asOf: todayStr,
        [cashField]: restoredCash,
        positions: {
          ...prev.positions,
          [order.symbol]: {
            ...prevPos,
            held: restoredHeld,
            avgPrice: restoredAvg,
          },
        },
        realFilledOrderIds: nextFilled,
      };
    });
  };

  const handleAddOrder = (e) => {
    e.preventDefault();
    const limitPrice = Number(newOrderDraft.limitPrice);
    const qty = Number(newOrderDraft.qty);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !Number.isFinite(qty) || qty <= 0) return;
    const sym = newOrderDraft.symbol;
    const order = {
      id: `custom-${sym.toLowerCase()}-${Date.now()}`,
      symbol: sym,
      exchange: newOrderDraft.exchange === 'okx' ? 'okx' : 'binance',
      label: newOrderDraft.label.trim() || `${sym} 自訂限價單`,
      limitPrice,
      qty,
      note: newOrderDraft.note.trim() || '手動自訂深水單',
    };
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: [...(Array.isArray(prev.deepWaterOrders) ? prev.deepWaterOrders : []), order],
    }));
    setNewOrderDraft((d) => ({ ...d, label: '', limitPrice: '', qty: '', note: '' }));
    setShowAddOrder(false);
  };

  const handleDeleteOrder = (order) => {
    if (order.isRealFilled) {
      window.alert('此單已實盤入帳，請先點「撤銷」還原倉位後再刪除。');
      return;
    }
    if (!window.confirm(`確定刪除掛單「${order.label}」嗎？`)) return;
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: (prev.deepWaterOrders || []).filter((o) => o.id !== order.id),
    }));
  };

  const handleResetOrders = () => {
    if (!window.confirm('確定將掛單列表還原為預設 4 筆 BTC/ETH 深水限價單嗎？')) return;
    setPortfolio((prev) => ({
      ...prev,
      deepWaterOrders: createDefaultDeepWaterOrders(),
    }));
  };

  const handleExecuteDailyDca = () => {
    const weights = portfolio.dcaWeights || createDefaultDcaWeights();
    const binancePlan = [
      { sym: 'BTC', w: Number(weights.binance?.BTC || 0), price: btcPrice },
      { sym: 'ETH', w: Number(weights.binance?.ETH || 0), price: ethPrice },
      { sym: 'ADA', w: Number(weights.binance?.ADA || 0), price: adaPrice },
    ].filter((x) => x.w > 0 && x.price > 0);
    const okxPlan = [
      { sym: 'ONDO', w: Number(weights.okx?.ONDO || 0), price: ondoPrice },
      { sym: 'HBAR', w: Number(weights.okx?.HBAR || 0), price: hbarPrice },
      { sym: 'LINK', w: Number(weights.okx?.LINK || 0), price: linkPrice },
    ].filter((x) => x.w > 0 && x.price > 0);

    const bTotalW = binancePlan.reduce((s, x) => s + x.w, 0);
    const oTotalW = okxPlan.reduce((s, x) => s + x.w, 0);
    const bBudget = Math.min(portfolio.binanceAvailableUsdt, portfolio.binanceDailyDca);
    const oBudget = Math.min(portfolio.okxAvailableUsdt, portfolio.okxDailyDca);

    if (bBudget <= 0 && oBudget <= 0) {
      window.alert('幣安與 OKX 可用現金皆為 0，請先補充現金後再執行定投。');
      return;
    }

    const lines = [];
    if (bBudget > 0 && bTotalW > 0) lines.push(`• 幣安組扣 $${bBudget.toFixed(2)} U（依權重買入 BTC/ETH/ADA）`);
    if (oBudget > 0 && oTotalW > 0) lines.push(`• OKX 組扣 $${oBudget.toFixed(2)} U（依權重買入 ONDO/HBAR/LINK）`);
    if (!window.confirm(`確定依目前即時報價執行今日雙線定投並寫入實盤持倉嗎？\n\n${lines.join('\n')}`)) {
      return;
    }

    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    const dateKey = todayStr.replace(/\//g, '-');

    setPortfolio((prev) => {
      const nextPositions = { ...prev.positions };
      const items = [];
      let bSpent = 0;
      let oSpent = 0;

      const applySlice = (list, totalW, budget, exchange) => {
        if (budget <= 0 || totalW <= 0) return 0;
        let spent = 0;
        for (const sl of list) {
          const allocUsd = (budget * sl.w) / totalW;
          const qtyBought = allocUsd / sl.price;
          if (!Number.isFinite(qtyBought) || qtyBought <= 0) continue;
          const pos = nextPositions[sl.sym] || { held: 0, avgPrice: 0, target: null, note: '' };
          const prevHeld = Number(pos.held || 0);
          const prevAvgPrice = Number(pos.avgPrice || 0);
          const nextHeld = Number((prevHeld + qtyBought).toFixed(8));
          const nextAvg = nextHeld > 0 ? (prevHeld * prevAvgPrice + allocUsd) / nextHeld : sl.price;
          nextPositions[sl.sym] = {
            ...pos,
            held: nextHeld,
            avgPrice: Number(nextAvg.toFixed(4)),
          };
          items.push({
            symbol: sl.sym,
            exchange,
            qty: Number(qtyBought.toFixed(8)),
            price: sl.price,
            cost: Number(allocUsd.toFixed(2)),
            prevHeld,
            prevAvgPrice,
          });
          spent += allocUsd;
        }
        return Number(spent.toFixed(2));
      };

      bSpent = applySlice(binancePlan, bTotalW, bBudget, 'binance');
      oSpent = applySlice(okxPlan, oTotalW, oBudget, 'okx');

      const record = {
        id: `dca-${Date.now()}`,
        type: 'dca',
        timestamp: new Date().toISOString(),
        dateKey,
        exchange: 'dual',
        totalCostUsd: Number((bSpent + oSpent).toFixed(2)),
        prevBinanceCash: prev.binanceAvailableUsdt,
        prevOkxCash: prev.okxAvailableUsdt,
        bSpent,
        oSpent,
        items,
        note: `雙線定投執行 (Binance $${bSpent.toFixed(2)} + OKX $${oSpent.toFixed(2)})`,
      };

      return {
        ...prev,
        asOf: todayStr,
        binanceAvailableUsdt: Math.max(0, Number((prev.binanceAvailableUsdt - bSpent).toFixed(2))),
        okxAvailableUsdt: Math.max(0, Number((prev.okxAvailableUsdt - oSpent).toFixed(2))),
        positions: nextPositions,
        tradeHistory: [record, ...(Array.isArray(prev.tradeHistory) ? prev.tradeHistory : [])].slice(0, 100),
      };
    });

    setDcaToast('已完成今日雙線定投實盤入帳！');
    setTimeout(() => setDcaToast(''), 3200);
  };

  const latestDcaEntry = useMemo(
    () => (Array.isArray(portfolio.tradeHistory) ? portfolio.tradeHistory.find((t) => t.type === 'dca') : null),
    [portfolio.tradeHistory]
  );

  const handleUndoLatestDca = () => {
    if (!latestDcaEntry) return;
    if (!window.confirm(`確定撤銷最近一筆定投（${latestDcaEntry.note}），並還原各幣顆數與雙帳戶現金嗎？`)) {
      return;
    }
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    setPortfolio((prev) => {
      const nextPositions = { ...prev.positions };
      for (const it of latestDcaEntry.items || []) {
        const cur = nextPositions[it.symbol] || { held: 0, avgPrice: 0, target: null, note: '' };
        if (Number.isFinite(Number(it.prevHeld)) && Number.isFinite(Number(it.prevAvgPrice))) {
          nextPositions[it.symbol] = {
            ...cur,
            held: Number(it.prevHeld),
            avgPrice: Number(it.prevAvgPrice),
          };
        }
      }
      return {
        ...prev,
        asOf: todayStr,
        binanceAvailableUsdt: Number((Number(prev.binanceAvailableUsdt || 0) + Number(latestDcaEntry.bSpent || 0)).toFixed(2)),
        okxAvailableUsdt: Number((Number(prev.okxAvailableUsdt || 0) + Number(latestDcaEntry.oSpent || 0)).toFixed(2)),
        positions: nextPositions,
        tradeHistory: (prev.tradeHistory || []).filter((t) => t.id !== latestDcaEntry.id),
      };
    });
    setDcaToast('已無損撤銷最近一筆定投紀錄');
    setTimeout(() => setDcaToast(''), 3000);
  };

  const openEditPortfolioModal = () => {
    const draft = JSON.parse(JSON.stringify(portfolio));
    draft.binanceAvailableUsdt = String(draft.binanceAvailableUsdt ?? 0);
    draft.binanceDailyDca = String(draft.binanceDailyDca ?? 0);
    draft.okxAvailableUsdt = String(draft.okxAvailableUsdt ?? 0);
    draft.okxDailyDca = String(draft.okxDailyDca ?? 0);
    if (!draft.dcaWeights) draft.dcaWeights = createDefaultDcaWeights();
    if (draft.positions && typeof draft.positions === 'object') {
      for (const sym of Object.keys(draft.positions)) {
        const p = draft.positions[sym] || {};
        draft.positions[sym] = {
          ...p,
          held: String(p.held ?? 0),
          avgPrice: String(p.avgPrice ?? 0),
          target: p.target === null || p.target === undefined ? null : String(p.target),
        };
      }
    }
    setPortfolioDraft(draft);
    setIsEditPortfolioOpen(true);
  };

  const saveEditPortfolioModal = (e) => {
    e.preventDefault();
    if (!portfolioDraft) return;
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    setPortfolio(
      normalizePortfolioState({
        ...portfolioDraft,
        asOf: todayStr,
      })
    );
    setIsEditPortfolioOpen(false);
  };

  const handleResetPortfolio = () => {
    if (!window.confirm('確定要還原所有持倉、可用現金、掛單與實盤入帳紀錄回快照預設值嗎？')) {
      return;
    }
    const defaults = resetPortfolioState();
    setPortfolio(defaults);
    setSimulatedFills({});
    setIsEditPortfolioOpen(false);
  };

  const handleCopyLimit = (order) => {
    navigator.clipboard?.writeText(String(order.limitPrice))?.catch(() => {});
    setCopiedId(order.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const toggleSimulatedFill = (id) => {
    setSimulatedFills((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const togglePinNews = (id) => {
    setPinnedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 30)
    );
  };

  const filteredNews = useMemo(() => {
    const pinSet = new Set(pinnedIds);
    const q = newsQuery.trim().toLowerCase();
    const combined =
      newsFilter === 'all'
        ? [...liveNewsItems, ...FALLBACK_CROSS_MARKET_NEWS]
        : [
            ...liveNewsItems.filter((n) => (n.category || 'crypto') === newsFilter),
            ...FALLBACK_CROSS_MARKET_NEWS.filter((n) => n.category === newsFilter),
          ];
    const searched = q
      ? combined.filter((n) =>
          `${n.title || ''} ${n.source || ''} ${n.transmission || ''} ${(n.tickers || []).join(' ')}`
            .toLowerCase()
            .includes(q)
        )
      : combined;
    return [
      ...searched.filter((n) => pinSet.has(n.id)),
      ...searched.filter((n) => !pinSet.has(n.id)),
    ];
  }, [newsFilter, liveNewsItems, newsQuery, pinnedIds]);

  const posBtc = portfolio.positions.BTC;
  const posEth = portfolio.positions.ETH;
  const posAda = portfolio.positions.ADA;
  const posOndo = portfolio.positions.ONDO;
  const posHbar = portfolio.positions.HBAR;
  const posLink = portfolio.positions.LINK;

  const btcTotalHeld = posBtc.held + (orderCalculations.simQtyBySymbol.BTC || 0);
  const ethTotalHeld = posEth.held + (orderCalculations.simQtyBySymbol.ETH || 0);
  const adaTotalHeld = posAda.held + (orderCalculations.simQtyBySymbol.ADA || 0);
  const ondoTotalHeld = posOndo.held + (orderCalculations.simQtyBySymbol.ONDO || 0);
  const hbarTotalHeld = posHbar.held + (orderCalculations.simQtyBySymbol.HBAR || 0);
  const linkTotalHeld = posLink.held + (orderCalculations.simQtyBySymbol.LINK || 0);

  const btcValue = btcTotalHeld * btcPrice;
  const ethValue = ethTotalHeld * ethPrice;
  const adaValue = adaTotalHeld * adaPrice;
  const ondoValue = ondoTotalHeld * ondoPrice;
  const hbarValue = hbarTotalHeld * hbarPrice;
  const linkValue = linkTotalHeld * linkPrice;

  const btcCostBasis = posBtc.held * posBtc.avgPrice + (orderCalculations.simCostBySymbol.BTC || 0);
  const ethCostBasis = posEth.held * posEth.avgPrice + (orderCalculations.simCostBySymbol.ETH || 0);
  const adaCostBasis = posAda.held * posAda.avgPrice + (orderCalculations.simCostBySymbol.ADA || 0);
  const ondoCostBasis = posOndo.held * posOndo.avgPrice + (orderCalculations.simCostBySymbol.ONDO || 0);
  const hbarCostBasis = posHbar.held * posHbar.avgPrice + (orderCalculations.simCostBySymbol.HBAR || 0);
  const linkCostBasis = posLink.held * posLink.avgPrice + (orderCalculations.simCostBySymbol.LINK || 0);

  const btcPnl = btcValue - btcCostBasis;
  const ethPnl = ethValue - ethCostBasis;
  const adaPnl = adaValue - adaCostBasis;
  const ondoPnl = ondoValue - ondoCostBasis;
  const hbarPnl = hbarValue - hbarCostBasis;
  const linkPnl = linkValue - linkCostBasis;

  const binanceSpotTotal = btcValue + ethValue + adaValue;
  const okxSpotTotal = ondoValue + hbarValue + linkValue;
  const totalCashAfterSim = orderCalculations.remainingCashAfterFills + orderCalculations.okxRemainingCashAfterFills;
  const dualAccountTotalUsd = binanceSpotTotal + okxSpotTotal + totalCashAfterSim;
  const dualTotalPnl = btcPnl + ethPnl + adaPnl + ondoPnl + hbarPnl + linkPnl;
  const okxRunwayDays =
    portfolio.okxDailyDca > 0 ? Math.round(orderCalculations.okxRemainingCashAfterFills / portfolio.okxDailyDca) : 0;

  // Record 1 daily net-worth snapshot per Taipei date once live prices are flowing (only for real un-simulated net worth)
  const hasLiveFeed = LIVE_PRICE_SOURCES.has(prices?.BTC?.source) || LIVE_PRICE_SOURCES.has(prices?.ETH?.source);
  const realTotalNetWorth =
    posBtc.held * btcPrice +
    posEth.held * ethPrice +
    posAda.held * adaPrice +
    posOndo.held * ondoPrice +
    posHbar.held * hbarPrice +
    posLink.held * linkPrice +
    portfolio.binanceAvailableUsdt +
    portfolio.okxAvailableUsdt;

  useEffect(() => {
    if (!hasLiveFeed || !Number.isFinite(realTotalNetWorth) || realTotalNetWorth <= 0) return;
    const todayDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    setPortfolio((prev) => {
      const list = Array.isArray(prev.netWorthHistory) ? prev.netWorthHistory : [];
      const existing = list.find((item) => item.date === todayDate);
      const roundedTotal = Number(realTotalNetWorth.toFixed(2));
      if (existing && Math.abs(Number(existing.totalUsd) - roundedTotal) < 5) {
        return prev;
      }
      const bSpot = Number((posBtc.held * btcPrice + posEth.held * ethPrice + posAda.held * adaPrice).toFixed(2));
      const oSpot = Number((posOndo.held * ondoPrice + posHbar.held * hbarPrice + posLink.held * linkPrice).toFixed(2));
      const cCash = Number((prev.binanceAvailableUsdt + prev.okxAvailableUsdt).toFixed(2));
      const filtered = list.filter((item) => item.date !== todayDate);
      return {
        ...prev,
        netWorthHistory: [
          ...filtered,
          { date: todayDate, totalUsd: roundedTotal, binanceSpotUsd: bSpot, okxSpotUsd: oSpot, cashUsd: cCash },
        ].slice(-90),
      };
    });
  }, [hasLiveFeed, realTotalNetWorth, btcPrice, ethPrice, adaPrice, ondoPrice, hbarPrice, linkPrice, posBtc.held, posEth.held, posAda.held, posOndo.held, posHbar.held, posLink.held]);

  const btcProgressPct = posBtc.target > 0 ? (btcTotalHeld / posBtc.target) * 100 : 0;
  const ethProgressPct = posEth.target > 0 ? (ethTotalHeld / posEth.target) * 100 : 0;

  const btcGapQty = Math.max(0, (posBtc.target || 0) - btcTotalHeld);
  const ethGapQty = Math.max(0, (posEth.target || 0) - ethTotalHeld);
  const btcGapMarketCost = btcGapQty * btcPrice;
  const ethGapMarketCost = ethGapQty * ethPrice;
  const totalGapMarketCost = btcGapMarketCost + ethGapMarketCost;
  const cashAfterGapBuy = orderCalculations.remainingCashAfterFills - totalGapMarketCost;

  // Allocation percentages
  const allocDenom = Math.max(1, dualAccountTotalUsd);
  const binanceSpotPct = (binanceSpotTotal / allocDenom) * 100;
  const okxSpotPct = (okxSpotTotal / allocDenom) * 100;
  const cashPct = (totalCashAfterSim / allocDenom) * 100;

  // Averaging / Right-side 30% Recovery Calculator
  const calcPreview = useMemo(() => {
    const sym = calcDraft.symbol || 'BTC';
    const pos = portfolio.positions?.[sym] || { held: 0, avgPrice: 0, target: null };
    const curSpot = livePrice(sym);
    const entryP = Number(calcDraft.entryPrice) > 0 ? Number(calcDraft.entryPrice) : curSpot;
    const budget = Math.max(0, Number(calcDraft.budgetUsd) || 0);
    const addQty = entryP > 0 ? budget / entryP : 0;
    const curHeld = Number(pos.held || 0);
    const curAvg = Number(pos.avgPrice || 0);
    const nextHeld = curHeld + addQty;
    const nextAvg = nextHeld > 0 ? (curHeld * curAvg + budget) / nextHeld : 0;
    const nextBreakeven = formatBreakevenPct(nextHeld, nextAvg, curSpot);
    const nextTargetPct = pos.target > 0 ? (nextHeld / pos.target) * 100 : null;
    const ex = getDefaultExchangeForSymbol(sym);
    const exCash = ex === 'okx' ? portfolio.okxAvailableUsdt : portfolio.binanceAvailableUsdt;
    const exDca = ex === 'okx' ? portfolio.okxDailyDca : portfolio.binanceDailyDca;
    const remCash = Math.max(0, exCash - budget);
    const remRunway = exDca > 0 ? Math.round(remCash / exDca) : 0;
    return {
      sym,
      ex,
      exCash,
      curSpot,
      entryP,
      budget,
      addQty,
      nextHeld,
      nextAvg,
      nextBreakeven,
      nextTargetPct,
      remCash,
      remRunway,
    };
  }, [calcDraft, portfolio, btcPrice, ethPrice, adaPrice, ondoPrice, hbarPrice, linkPrice]);

  const toggleTask = (id) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, checked: !t.checked } : t)));
  };

  const addTask = (e) => {
    e.preventDefault();
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    setTasks((prev) => [...prev, { id: `task-${Date.now()}`, text: trimmed, checked: false }]);
    setNewTaskText('');
  };

  const removeTask = (id) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const completedTasks = tasks.filter((t) => t.checked).length;

  return (
    <div className="space-y-5">
      {/* Section 1: Core Portfolio KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Cash & Dual-Exchange DCA */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              幣安可用現金 ({portfolio.asOf})
            </span>
            <button
              type="button"
              onClick={openEditPortfolioModal}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85"
              style={{ color: 'var(--accent)' }}
              title="編輯真實持倉與可用現金"
            >
              <Edit3 className="w-3 h-3" /> 編輯持倉
            </button>
          </div>
          <div>
            <div className="font-num text-2xl font-bold">
              {fmtUsdOrTwd(portfolio.binanceAvailableUsdt)}
            </div>
            <div className="text-xs mt-1.5 space-y-1" style={{ color: 'var(--text-secondary)' }}>
              <div>• 幣安主帳戶：主流組 {maskValue(privacyMode, `$${portfolio.binanceDailyDca}`)}/天</div>
              <div>• OKX 獨立帳戶：RWA 鐵三角 {maskValue(privacyMode, `$${portfolio.okxDailyDca}`)}/天</div>
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時市價買齊缺口總需</span>
              <span className="font-num font-bold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(totalGapMarketCost)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>扣除模擬已成交後現金</span>
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {fmtUsdOrTwd(orderCalculations.remainingCashAfterFills)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: BTC Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              BTC 主流底倉（目標 {maskValue(privacyMode, String(posBtc.target ?? '-'))} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {maskValue(privacyMode, `${btcProgressPct.toFixed(2)}%`)}
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${btcTotalHeld.toFixed(5)} BTC`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, btcTotalHeld > 0 ? `$${(btcCostBasis / btcTotalHeld).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '$0')}</span>
              <span>現值 {fmtUsdOrTwd(btcValue)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, btcProgressPct)}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: btcPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(btcPnl, { signed: true })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({maskValue(privacyMode, btcGapQty.toFixed(5))})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(btcGapMarketCost)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: ETH Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ETH 主流底倉（目標 {maskValue(privacyMode, String(posEth.target ?? '-'))} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {maskValue(privacyMode, `${ethProgressPct.toFixed(2)}%`)}
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${ethTotalHeld.toFixed(4)} ETH`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, ethTotalHeld > 0 ? `$${(ethCostBasis / ethTotalHeld).toFixed(2)}` : '$0.00')}</span>
              <span>現值 {fmtUsdOrTwd(ethValue)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, ethProgressPct)}%`, backgroundColor: 'var(--info)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: ethPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(ethPnl, { signed: true })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({maskValue(privacyMode, ethGapQty.toFixed(4))})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {fmtUsdOrTwd(ethGapMarketCost)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: ADA Position + Runway */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ADA 持倉 ＋ 滿血續航力
            </span>
            <Shield className="w-4 h-4" style={{ color: 'var(--positive)' }} />
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${adaTotalHeld.toLocaleString('en-US')} ADA`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, `$${posAda.avgPrice.toFixed(4)}`)}</span>
              <span>現值 {fmtUsdOrTwd(adaValue)}</span>
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>ADA 未實現損益</span>
              <span className="font-num font-bold" style={{ color: adaPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(adaPnl, { signed: true })}
                {formatBreakevenPct(adaTotalHeld, adaTotalHeld > 0 ? adaCostBasis / adaTotalHeld : 0, adaPrice) && (
                  <span className="ml-1 text-[10px] opacity-85">
                    (回本 {formatBreakevenPct(adaTotalHeld, adaCostBasis / adaTotalHeld, adaPrice)})
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>4 筆滿血後預備金 / 續航</span>
              <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                {maskValue(privacyMode, `${formatMoney(orderCalculations.excessAfterAllOrders, currencyPrefs, { decimals: 0 })} · ${Math.round(orderCalculations.runwayDaysFullLoad)}天`)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1.5: OKX RWA Trio + Dual-Account Net Worth + One-Click DCA + Allocation & Calc */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              雙帳戶總資產淨值 × OKX RWA 鐵三角
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              整合幣安主流現貨＋現金與 OKX 獨立帳戶（ONDO / HBAR / LINK）；支援「一鍵執行今日定投」、加倉攤平試算與每日淨值追蹤。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>
                雙帳戶總淨值{orderCalculations.filledCost > 0 ? '（含模擬）' : ''}：
              </span>
              <span className="font-num font-bold text-sm" style={{ color: 'var(--accent)' }}>
                {fmtUsdOrTwd(dualAccountTotalUsd)}
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>6 幣總損益：</span>
              <span className="font-num font-bold" style={{ color: dualTotalPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {fmtUsdOrTwd(dualTotalPnl, { signed: true })}
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>OKX 現金：</span>
              <span className="font-num font-bold">
                {maskValue(privacyMode, `${formatMoney(orderCalculations.okxRemainingCashAfterFills, currencyPrefs)} (${okxRunwayDays}天)`)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleExecuteDailyDca}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
            >
              <Zap className="w-3.5 h-3.5" /> 一鍵今日定投
            </button>
            {latestDcaEntry && (
              <button
                type="button"
                onClick={handleUndoLatestDca}
                title={`撤銷最近定投：${latestDcaEntry.note}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
                style={{ color: 'var(--warning)' }}
              >
                <Undo2 className="w-3.5 h-3.5" /> 撤銷定投
              </button>
            )}
            <button
              type="button"
              onClick={() => setCalcOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl cws-elevated font-semibold hover:opacity-85"
            >
              <Calculator className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>攤平/右側試算</span>
              {calcOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={openEditPortfolioModal}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-semibold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Edit3 className="w-3.5 h-3.5" /> 編輯持倉
            </button>
          </div>
        </div>

        {dcaToast && (
          <div className="rounded-xl px-3 py-2 text-xs font-semibold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            ✓ {dcaToast}
          </div>
        )}

        {/* OKX RWA Trio Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { symbol: 'ONDO', name: 'Ondo Finance', pos: posOndo, held: ondoTotalHeld, costBasis: ondoCostBasis, price: ondoPrice, val: ondoValue, pnl: ondoPnl, decimals: 4 },
            { symbol: 'HBAR', name: 'Hedera', pos: posHbar, held: hbarTotalHeld, costBasis: hbarCostBasis, price: hbarPrice, val: hbarValue, pnl: hbarPnl, decimals: 4 },
            { symbol: 'LINK', name: 'Chainlink', pos: posLink, held: linkTotalHeld, costBasis: linkCostBasis, price: linkPrice, val: linkValue, pnl: linkPnl, decimals: 2 },
          ].map((item) => {
            const effAvg = item.held > 0 ? item.costBasis / item.held : 0;
            const breakeven = formatBreakevenPct(item.held, effAvg, item.price);
            return (
              <div key={item.symbol} className="cws-card rounded-xl p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold">
                    {item.symbol} <span className="font-normal" style={{ color: 'var(--text-muted)' }}>· {item.name}</span>
                  </span>
                  <span className="font-num font-semibold" style={{ color: 'var(--accent)' }}>
                    ${item.price.toFixed(item.decimals)}
                  </span>
                </div>
                {item.held > 0 ? (
                  <>
                    <div className="font-num text-lg font-bold">
                      {maskValue(privacyMode, `${item.held.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${item.symbol}`)}
                    </div>
                    <div className="text-xs flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                      <span>均價 {maskValue(privacyMode, `$${effAvg.toFixed(item.decimals)}`)}</span>
                      <span>現值 {fmtUsdOrTwd(item.val)}</span>
                    </div>
                    <div className="text-xs flex items-center justify-between pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
                      <span className="font-num font-semibold" style={{ color: item.pnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                        {fmtUsdOrTwd(item.pnl, { signed: true })}
                        {breakeven && <span className="ml-1 text-[10px] opacity-85">(回本 {breakeven})</span>}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="text-xs py-2 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                    <span>尚未登記持倉顆數</span>
                    <button
                      type="button"
                      onClick={openEditPortfolioModal}
                      className="underline font-semibold"
                      style={{ color: 'var(--accent)' }}
                    >
                      立即填入
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Allocation Bar + Daily Net Worth Sparkline */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
          <div className="lg:col-span-6 cws-elevated rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold">雙帳戶資產配置比例</span>
              <div className="flex flex-wrap items-center gap-3 font-num text-[11px]">
                <span style={{ color: 'var(--accent)' }}>主流現貨 {binanceSpotPct.toFixed(1)}%</span>
                <span style={{ color: 'var(--info)' }}>RWA 鐵三角 {okxSpotPct.toFixed(1)}%</span>
                <span style={{ color: 'var(--positive)' }}>USDT 現金 {cashPct.toFixed(1)}%</span>
              </div>
            </div>
            <div className="h-3 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-input)' }}>
              <div style={{ width: `${binanceSpotPct}%`, backgroundColor: 'var(--accent)' }} title="幣安主流現貨" />
              <div style={{ width: `${okxSpotPct}%`, backgroundColor: 'var(--info)' }} title="OKX RWA 現貨" />
              <div style={{ width: `${cashPct}%`, backgroundColor: 'var(--positive)' }} title="雙帳戶現金" />
            </div>
          </div>

          <div className="lg:col-span-6 cws-elevated rounded-xl p-3">
            <NetWorthSparkline
              history={portfolio.netWorthHistory}
              currencyPrefs={currencyPrefs}
              privacyMode={privacyMode}
            />
          </div>
        </div>

        {/* Collapsible Averaging / Right-Side 30% Recovery Calculator */}
        {calcOpen && (
          <div className="cws-card rounded-xl p-4 space-y-3 border" style={{ borderColor: 'var(--border-strong)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold flex items-center gap-2">
                <Calculator className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                加倉攤平 ／ 右側 30% 追回試算器（純模擬，不更動真實帳本）
              </div>
              <button
                type="button"
                onClick={() =>
                  setCalcDraft((d) => ({
                    ...d,
                    budgetUsd: String(Number((calcPreview.exCash * 0.3).toFixed(2))),
                    entryPrice: String(calcPreview.curSpot),
                  }))
                }
                className="px-2.5 py-1 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                帶入右側 30% 追回預算 ({fmtUsdOrTwd(calcPreview.exCash * 0.3)})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  選擇幣種
                </label>
                <select
                  value={calcDraft.symbol}
                  onChange={(e) => {
                    const sym = e.target.value;
                    setCalcDraft((d) => ({ ...d, symbol: sym, entryPrice: String(livePrice(sym)) }));
                  }}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num font-bold"
                >
                  {COINS_CONFIG.map((c) => (
                    <option key={c.symbol} value={c.symbol}>{c.symbol} ({c.exchange})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  預計投入金額 (USDT)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={calcDraft.budgetUsd}
                  onChange={(e) => setCalcDraft((d) => ({ ...d, budgetUsd: e.target.value }))}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  假設買入單價（留空＝現價 ${calcPreview.curSpot}）
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder={String(calcPreview.curSpot)}
                  value={calcDraft.entryPrice}
                  onChange={(e) => setCalcDraft((d) => ({ ...d, entryPrice: e.target.value }))}
                  className="cws-input rounded-xl px-3 py-2 w-full font-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>新增 / 累計總顆數</div>
                <div className="font-num font-bold mt-0.5">
                  +{calcPreview.addQty.toFixed(5)} ➔ {calcPreview.nextHeld.toFixed(5)}
                </div>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>試算後新均價</div>
                <div className="font-num font-bold mt-0.5" style={{ color: 'var(--accent)' }}>
                  ${calcPreview.nextAvg.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                  {calcPreview.nextBreakeven && (
                    <span className="ml-1 text-[10px]" style={{ color: 'var(--warning)' }}>
                      ({calcPreview.nextBreakeven})
                    </span>
                  )}
                </div>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>目標達成率</div>
                <div className="font-num font-bold mt-0.5">
                  {calcPreview.nextTargetPct !== null ? `${calcPreview.nextTargetPct.toFixed(2)}%` : '無設定目標'}
                </div>
              </div>
              <div className="cws-elevated rounded-xl px-3 py-2">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {calcPreview.ex === 'okx' ? 'OKX' : '幣安'}剩餘現金 / 續航
                </div>
                <div className="font-num font-bold mt-0.5" style={{ color: 'var(--positive)' }}>
                  {fmtUsdOrTwd(calcPreview.remCash, { decimals: 0 })} · {calcPreview.remRunway}天
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Customizable 6-Coin Deep-Water Limit Orders Interactive Table */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {orderCalculations.orders.length} 筆雙帳戶深水限價單互動戰術表（支援 6 幣自訂 ＋ 實盤撤銷）
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              支援幣安主帳戶與 OKX RWA 全自訂掛單；點擊「實盤成交」自動扣對應交易所現金，誤按可一鍵「撤銷」無損還原；複製限價維持 USDT 方便貼上交易所。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-xl px-3 py-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
              <span>即時購買缺口總價：</span>
              <span className="font-num font-bold">{fmtUsdOrTwd(totalGapMarketCost)}</span>
              <span className="ml-1.5 text-[11px] opacity-85">
                ({maskValue(
                  privacyMode,
                  cashAfterGapBuy >= 0
                    ? `買齊後剩 ${formatMoney(cashAfterGapBuy, currencyPrefs, { decimals: 0 })}`
                    : `現金尚缺 ${formatMoney(Math.abs(cashAfterGapBuy), currencyPrefs, { decimals: 0 })}`
                )})
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>深水掛單總需：</span>
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {fmtUsdOrTwd(orderCalculations.totalLimitCost)}
              </span>
            </div>
            <div className="rounded-xl px-3 py-1.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-semibold">
              <span>價差省下：</span>
              <span className="font-num">
                {maskValue(
                  privacyMode,
                  `${formatMoney(orderCalculations.totalSavings, currencyPrefs, { signed: true })} (${orderCalculations.totalMarketCost > 0 ? ((orderCalculations.totalSavings / orderCalculations.totalMarketCost) * 100).toFixed(1) : '0.0'}%)`
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAddOrder((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 新增掛單
            </button>
          </div>
        </div>

        {/* Inline Add Custom Order Form */}
        {showAddOrder && (
          <form onSubmit={handleAddOrder} className="cws-card rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
            <select
              value={newOrderDraft.symbol}
              onChange={(e) => {
                const sym = e.target.value;
                setNewOrderDraft((d) => ({
                  ...d,
                  symbol: sym,
                  exchange: getDefaultExchangeForSymbol(sym),
                }));
              }}
              className="cws-input rounded-lg px-2.5 py-2 font-num font-bold"
            >
              {COINS_CONFIG.map((c) => (
                <option key={c.symbol} value={c.symbol}>{c.symbol}</option>
              ))}
            </select>
            <select
              value={newOrderDraft.exchange}
              onChange={(e) => setNewOrderDraft((d) => ({ ...d, exchange: e.target.value }))}
              className="cws-input rounded-lg px-2.5 py-2 font-semibold"
            >
              <option value="binance">Binance</option>
              <option value="okx">OKX</option>
            </select>
            <input
              type="number"
              step="any"
              min="0"
              required
              placeholder="限價 (USDT)"
              value={newOrderDraft.limitPrice}
              onChange={(e) => setNewOrderDraft((d) => ({ ...d, limitPrice: e.target.value }))}
              className="cws-input rounded-lg px-2.5 py-2 font-num"
            />
            <input
              type="number"
              step="any"
              min="0"
              required
              placeholder="掛單顆數"
              value={newOrderDraft.qty}
              onChange={(e) => setNewOrderDraft((d) => ({ ...d, qty: e.target.value }))}
              className="cws-input rounded-lg px-2.5 py-2 font-num"
            />
            <input
              type="text"
              placeholder="名稱 / 備註 (選填)"
              value={newOrderDraft.label}
              onChange={(e) => setNewOrderDraft((d) => ({ ...d, label: e.target.value }))}
              className="cws-input rounded-lg px-2.5 py-2"
            />
            <div className="flex gap-1.5">
              <button
                type="submit"
                className="flex-1 px-3 py-2 rounded-lg font-bold"
                style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
              >
                加入
              </button>
              <button
                type="button"
                onClick={() => setShowAddOrder(false)}
                className="px-2.5 py-2 rounded-lg cws-elevated"
              >
                取消
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <th className="py-2.5 px-2">順序 / 標的</th>
                <th className="py-2.5 px-2">戰術說明</th>
                <th className="py-2.5 px-2 text-right">限價 (USDT)</th>
                <th className="py-2.5 px-2 text-right">距現價折扣</th>
                <th className="py-2.5 px-2 text-right">掛單顆數</th>
                <th className="py-2.5 px-2 text-right">預估金額</th>
                <th className="py-2.5 px-2 text-center">複製限價</th>
                <th className="py-2.5 px-2 text-center">模擬 / 實盤入帳</th>
                <th className="py-2.5 px-2 text-center">刪</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {orderCalculations.orders.map((order, idx) => {
                const distPct = ((order.limitPrice - order.marketPrice) / order.marketPrice) * 100;
                return (
                  <tr
                    key={order.id}
                    className="transition-colors"
                    style={order.isFilled ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                  >
                    <td className="py-3 px-2 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-5 h-5 rounded-full text-[11px] flex items-center justify-center font-num"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                        >
                          {idx + 1}
                        </span>
                        <span>{order.symbol}</span>
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded font-num"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                        >
                          {order.exchange === 'okx' ? 'OKX' : 'Binance'}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-2">
                      <div className="font-medium">{order.label}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {order.note}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                      ${order.limitPrice.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                    </td>
                    <td
                      className="py-3 px-2 text-right font-num font-semibold"
                      style={{ color: distPct <= 0 ? 'var(--positive)' : 'var(--warning)' }}
                    >
                      {distPct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-2 text-right font-num">
                      {maskValue(privacyMode, order.qty.toFixed(order.symbol === 'BTC' ? 5 : 4))}
                    </td>
                    <td className="py-3 px-2 text-right font-num font-semibold">
                      {fmtUsdOrTwd(order.limitCost)}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleCopyLimit(order)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border transition hover:opacity-80"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
                      >
                        {copiedId === order.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>已複製</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>複製</span>
                          </>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-2 text-center">
                      {order.isRealFilled ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                            <CheckCircle2 className="w-3.5 h-3.5" /> 已實盤
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUndoRealFill(order)}
                            title="無損撤銷實盤入帳並還原倉位與現金"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cws-elevated hover:opacity-85"
                            style={{ color: 'var(--warning)' }}
                          >
                            <Undo2 className="w-3 h-3" /> 撤銷
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleSimulatedFill(order.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition"
                            style={
                              order.isSimFilled
                                ? { backgroundColor: 'var(--positive)', color: '#052e16' }
                                : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }
                            }
                          >
                            {order.isSimFilled ? '已模擬' : '待掛模擬'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRealFill(order)}
                            title="確認已實盤成交並扣減可用現金、更新底倉均價"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition hover:opacity-90"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
                          >
                            實盤成交
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(order)}
                        title="刪除此掛單"
                        className="p-1 rounded hover:opacity-75"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="cws-elevated rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              已模擬扣款：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.filledCost)}</strong>
            </span>
            <span>
              待成交預留：<strong className="font-num">{fmtUsdOrTwd(orderCalculations.unfilledCost)}</strong>
            </span>
            <span>
              當前幣安模擬定投續航：<strong className="font-num" style={{ color: 'var(--positive)' }}>{maskValue(privacyMode, `${Math.round(orderCalculations.runwayDaysAfterFilled)} 天`)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            {Object.values(simulatedFills).some(Boolean) && (
              <button
                type="button"
                onClick={() => setSimulatedFills({})}
                className="inline-flex items-center gap-1 text-xs underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RotateCcw className="w-3 h-3" /> 清除模擬成交
              </button>
            )}
            <button
              type="button"
              onClick={handleResetOrders}
              className="inline-flex items-center gap-1 text-xs underline"
              style={{ color: 'var(--text-muted)' }}
            >
              還原預設 4 單
            </button>
          </div>
        </div>
      </div>

      {/* Section 3: Cross-Market News (Cleaned Layout + Search & Pin) + Pre-Battle Discipline Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 cols: Cross-Market News */}
        <div className="lg:col-span-7 cws-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <Newspaper className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                每小時自動更新 · 跨市場焦點快訊
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                每 60 分鐘自動抓取最新中文快訊（{newsSyncMeta.sources || '動區 / 鏈新聞 / Google財經'}），英文來源自動中文化（
                {newsSyncMeta.status === 'live-synced' || newsSyncMeta.status === 'cached-hourly'
                  ? `最近同步 ${newsSyncMeta.timeLabel || '--:--'} UTC+8`
                  : '已載入中文戰情精選備援'}
                ）
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchLivePublicNews(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs cws-elevated hover:opacity-80"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${newsSyncMeta.status === 'loading' ? 'animate-spin' : ''}`} />
              <span>刷新快訊</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {NEWS_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setNewsFilter(f.id)}
                  className="px-3 py-1 rounded-full text-xs font-semibold transition"
                  style={
                    newsFilter === f.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-2.5" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={newsQuery}
                onChange={(e) => setNewsQuery(e.target.value)}
                placeholder="搜尋快訊關鍵字 / 幣種"
                className="cws-input rounded-xl pl-7 pr-2.5 py-1 text-xs w-44 sm:w-52"
              />
            </div>
          </div>

          <div className="space-y-3">
            {filteredNews.map((item) => {
              const isPinned = pinnedIds.includes(item.id);
              const showTransmission = !isBoilerplateTransmission(item.transmission);
              return (
                <div
                  key={item.id}
                  className="cws-card rounded-xl p-3.5 space-y-2"
                  style={isPinned ? { borderColor: 'var(--accent)' } : undefined}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md font-semibold" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                        {item.categoryLabel}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {item.source} · {item.publishedAt}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${SENTIMENT_STYLE[item.sentiment] || SENTIMENT_STYLE['中性警戒']}`}>
                        {item.sentiment === '偏多' ? <TrendingUp className="w-3 h-3 inline mr-1" /> : item.sentiment === '偏空' ? <TrendingDown className="w-3 h-3 inline mr-1" /> : null}
                        {item.sentiment}
                      </span>
                      <button
                        type="button"
                        onClick={() => togglePinNews(item.id)}
                        title={isPinned ? '取消釘選' : '釘選置頂'}
                        className="p-1 rounded-lg cws-elevated hover:opacity-80"
                        style={{ color: isPinned ? 'var(--accent)' : 'var(--text-muted)' }}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <h3 className="text-sm font-semibold leading-snug">
                    {sanitizeHttpUrl(item.url) ? (
                      <a
                        href={sanitizeHttpUrl(item.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        {item.title}
                      </a>
                    ) : (
                      item.title
                    )}
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(Array.isArray(item.tickers) ? item.tickers : []).map((tk) => (
                      <span key={tk} className="font-num text-[11px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                        {tk}
                      </span>
                    ))}
                  </div>
                  {showTransmission && (
                    <div className="cws-elevated rounded-lg px-3 py-2 text-xs leading-relaxed">
                      <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                        對幣圈與掛單傳導：
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{item.transmission}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 5 cols: Pre-Battle Discipline Checklist */}
        <div className="lg:col-span-5 cws-panel rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">戰前紀律打卡清單</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  狀態自動持久化於 localStorage，開倉或數據夜前逐項打勾
                </p>
              </div>
              <span className="font-num text-xs font-bold px-2.5 py-1 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                {completedTasks} / {tasks.length}
              </span>
            </div>

            <div className="space-y-2">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="cws-card rounded-xl px-3 py-2.5 flex items-start justify-between gap-2 text-xs sm:text-sm"
                >
                  <button
                    type="button"
                    onClick={() => toggleTask(task.id)}
                    className="flex items-start gap-2.5 text-left flex-1"
                  >
                    {task.checked ? (
                      <CheckSquare className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--positive)' }} />
                    ) : (
                      <Square className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                    <span
                      className={task.checked ? 'line-through opacity-60' : ''}
                      style={{ color: task.checked ? 'var(--text-muted)' : 'var(--text-primary)' }}
                    >
                      {task.text}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTask(task.id)}
                    title="移除此項"
                    className="p-1 opacity-60 hover:opacity-100"
                    style={{ color: 'var(--negative)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addTask} className="flex gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <input
              type="text"
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              placeholder="新增自訂開倉紀律（例如：檢查合約費率 <0.03%）"
              className="cws-input rounded-xl px-3 py-2 text-xs flex-1"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 新增
            </button>
          </form>
        </div>
      </div>

      {/* Portfolio & DCA Weights Edit Modal */}
      {isEditPortfolioOpen && portfolioDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-sm">
          <form
            onSubmit={saveEditPortfolioModal}
            className="cws-panel rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                編輯雙帳戶真實持倉、可用現金與定投配比
              </h3>
              <button type="button" onClick={() => setIsEditPortfolioOpen(false)} className="p-1 rounded hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  幣安可用 USDT
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={portfolioDraft.binanceAvailableUsdt}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, binanceAvailableUsdt: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  幣安日定投 (U)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={portfolioDraft.binanceDailyDca}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, binanceDailyDca: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  OKX 可用 USDT
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={portfolioDraft.okxAvailableUsdt}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, okxAvailableUsdt: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
              <div>
                <label className="block mb-1 font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  OKX 日定投 (U)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={portfolioDraft.okxDailyDca}
                  onChange={(e) =>
                    setPortfolioDraft((d) => ({ ...d, okxDailyDca: e.target.value }))
                  }
                  className="cws-input rounded-xl px-2.5 py-2 w-full font-num"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2 px-2 text-left">幣種</th>
                    <th className="py-2 px-2 text-right">持有顆數</th>
                    <th className="py-2 px-2 text-right">持倉均價 (U)</th>
                    <th className="py-2 px-2 text-right">目標顆數 (選填)</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'].map((sym) => {
                    const pos = portfolioDraft.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                    return (
                      <tr key={sym}>
                        <td className="py-2 px-2 font-bold">{sym}</td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={pos.held}
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: { ...curPos, held: e.target.value },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={pos.avgPrice}
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: { ...curPos, avgPrice: e.target.value },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={pos.target ?? ''}
                            placeholder="無"
                            onChange={(e) =>
                              setPortfolioDraft((d) => {
                                const curPos = d.positions?.[sym] || { held: '0', avgPrice: '0', target: null };
                                return {
                                  ...d,
                                  positions: {
                                    ...d.positions,
                                    [sym]: {
                                      ...curPos,
                                      target: e.target.value === '' ? null : e.target.value,
                                    },
                                  },
                                };
                              })
                            }
                            className="cws-input rounded-lg px-2 py-1 w-full text-right font-num"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Dual-Exchange DCA Allocation Weights */}
            <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
              <div className="font-bold">每日一鍵定投權重配比（會自動依比例正規化分配）</div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {['BTC', 'ETH', 'ADA'].map((sym) => (
                  <label key={sym} className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>幣安 {sym}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={portfolioDraft.dcaWeights?.binance?.[sym] ?? 0}
                      onChange={(e) =>
                        setPortfolioDraft((d) => ({
                          ...d,
                          dcaWeights: {
                            ...d.dcaWeights,
                            binance: { ...(d.dcaWeights?.binance || {}), [sym]: e.target.value },
                          },
                        }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                ))}
                {['ONDO', 'HBAR', 'LINK'].map((sym) => (
                  <label key={sym} className="space-y-0.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>OKX {sym}</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={portfolioDraft.dcaWeights?.okx?.[sym] ?? 0}
                      onChange={(e) =>
                        setPortfolioDraft((d) => ({
                          ...d,
                          dcaWeights: {
                            ...d.dcaWeights,
                            okx: { ...(d.dcaWeights?.okx || {}), [sym]: e.target.value },
                          },
                        }))
                      }
                      className="cws-input rounded-lg px-2 py-1 w-full font-num"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={handleResetPortfolio}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ color: 'var(--negative)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> 還原快照預設
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditPortfolioOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold cws-elevated"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  儲存持倉
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
