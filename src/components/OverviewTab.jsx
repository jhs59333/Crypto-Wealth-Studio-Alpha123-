import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Layers,
  Newspaper,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  DEFAULT_DISCIPLINE_TASKS,
  FALLBACK_CROSS_MARKET_NEWS,
  PORTFOLIO_BASELINE,
} from '../data/marketSnapshot';
import {
  CLOUD_APPLIED_EVENT,
  isApplyingRemote,
  notifyLocalDataChanged,
} from '../utils/gistSync';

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

function maskValue(privacyMode, formatted) {
  return privacyMode ? '•••••' : formatted;
}

export default function OverviewTab({ prices, privacyMode }) {
  const [simulatedFills, setSimulatedFills] = useState(() => {
    try {
      const saved = localStorage.getItem('cws_v17_simulated_fills');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [copiedId, setCopiedId] = useState(null);
  const [newsFilter, setNewsFilter] = useState('all');
  const [liveNewsItems, setLiveNewsItems] = useState([]);
  const [newsSyncMeta, setNewsSyncMeta] = useState({ status: 'fallback', timeLabel: '' });
  const [tasks, setTasks] = useState(() => {
    try {
      const saved = localStorage.getItem('cws_v17_discipline_tasks');
      return saved ? JSON.parse(saved) : DEFAULT_DISCIPLINE_TASKS;
    } catch {
      return DEFAULT_DISCIPLINE_TASKS;
    }
  });
  const [newTaskText, setNewTaskText] = useState('');
  const fillsMountedRef = useRef(false);
  const tasksMountedRef = useRef(false);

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
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (d.cws_v17_simulated_fills && typeof d.cws_v17_simulated_fills === 'object') {
        setSimulatedFills(d.cws_v17_simulated_fills);
      }
      if (Array.isArray(d.cws_v17_discipline_tasks)) {
        setTasks(d.cws_v17_discipline_tasks);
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

      // 1. Prefer Vercel serverless /api/live-news (Chinese RSS + auto-translated English sources)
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

      // 2. Local dev fallback via CORS-enabled rss2json (BlockTempo zh-TW RSS)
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
            publishedAt: new Date(item.pubDate || nowMs).toLocaleString('zh-TW', {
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
            url: item.link,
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

  const btcPrice = prices.BTC?.price ?? 61850;
  const ethPrice = prices.ETH?.price ?? 1742.5;
  const adaPrice = prices.ADA?.price ?? 0.362;

  const orderCalculations = useMemo(() => {
    const orders = PORTFOLIO_BASELINE.deepWaterOrders.map((o) => {
      const limitCost = o.limitPrice * o.qty;
      const marketPrice = o.symbol === 'BTC' ? btcPrice : ethPrice;
      const marketCost = marketPrice * o.qty;
      const savings = marketCost - limitCost;
      const isFilled = Boolean(simulatedFills[o.id]);
      return {
        ...o,
        limitCost,
        marketPrice,
        marketCost,
        savings,
        isFilled,
      };
    });

    const totalLimitCost = orders.reduce((acc, o) => acc + o.limitCost, 0);
    const totalMarketCost = orders.reduce((acc, o) => acc + o.marketCost, 0);
    const totalSavings = totalMarketCost - totalLimitCost;
    const filledCost = orders.filter((o) => o.isFilled).reduce((acc, o) => acc + o.limitCost, 0);
    const unfilledCost = totalLimitCost - filledCost;

    const remainingCashAfterFills = Math.max(0, PORTFOLIO_BASELINE.binanceAvailableUsdt - filledCost);
    const excessAfterAllOrders = Math.max(0, PORTFOLIO_BASELINE.binanceAvailableUsdt - totalLimitCost);
    const runwayDaysAfterFilled = remainingCashAfterFills / PORTFOLIO_BASELINE.binanceDailyDca;
    const runwayDaysFullLoad = excessAfterAllOrders / PORTFOLIO_BASELINE.binanceDailyDca;

    const btcFilledQty = orders
      .filter((o) => o.symbol === 'BTC' && o.isFilled)
      .reduce((acc, o) => acc + o.qty, 0);
    const ethFilledQty = orders
      .filter((o) => o.symbol === 'ETH' && o.isFilled)
      .reduce((acc, o) => acc + o.qty, 0);

    return {
      orders,
      totalLimitCost,
      totalMarketCost,
      totalSavings,
      filledCost,
      unfilledCost,
      remainingCashAfterFills,
      excessAfterAllOrders,
      runwayDaysAfterFilled,
      runwayDaysFullLoad,
      btcFilledQty,
      ethFilledQty,
    };
  }, [btcPrice, ethPrice, simulatedFills]);

  const handleCopyLimit = (order) => {
    navigator.clipboard?.writeText(String(order.limitPrice));
    setCopiedId(order.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const toggleSimulatedFill = (id) => {
    setSimulatedFills((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredNews = useMemo(() => {
    const combined =
      newsFilter === 'all'
        ? [...liveNewsItems, ...FALLBACK_CROSS_MARKET_NEWS]
        : [
            ...liveNewsItems.filter((n) => (n.category || 'crypto') === newsFilter),
            ...FALLBACK_CROSS_MARKET_NEWS.filter((n) => n.category === newsFilter),
          ];
    return combined;
  }, [newsFilter, liveNewsItems]);

  const posBtc = PORTFOLIO_BASELINE.positions.BTC;
  const posEth = PORTFOLIO_BASELINE.positions.ETH;
  const posAda = PORTFOLIO_BASELINE.positions.ADA;

  const btcTotalHeld = posBtc.held + orderCalculations.btcFilledQty;
  const ethTotalHeld = posEth.held + orderCalculations.ethFilledQty;
  const btcValue = btcTotalHeld * btcPrice;
  const ethValue = ethTotalHeld * ethPrice;
  const adaValue = posAda.held * adaPrice;

  const btcCostBasis =
    posBtc.held * posBtc.avgPrice +
    orderCalculations.orders
      .filter((o) => o.symbol === 'BTC' && o.isFilled)
      .reduce((s, o) => s + o.limitCost, 0);
  const ethCostBasis =
    posEth.held * posEth.avgPrice +
    orderCalculations.orders
      .filter((o) => o.symbol === 'ETH' && o.isFilled)
      .reduce((s, o) => s + o.limitCost, 0);

  const btcPnl = btcValue - btcCostBasis;
  const ethPnl = ethValue - ethCostBasis;

  const btcGapQty = Math.max(0, (posBtc.target || 0) - btcTotalHeld);
  const ethGapQty = Math.max(0, (posEth.target || 0) - ethTotalHeld);
  const btcGapMarketCost = btcGapQty * btcPrice;
  const ethGapMarketCost = ethGapQty * ethPrice;
  const totalGapMarketCost = btcGapMarketCost + ethGapMarketCost;
  const cashAfterGapBuy = orderCalculations.remainingCashAfterFills - totalGapMarketCost;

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
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              幣安可用現金基準 ({PORTFOLIO_BASELINE.asOf})
            </span>
            <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <div className="font-num text-2xl font-bold">
              {maskValue(privacyMode, `$${PORTFOLIO_BASELINE.binanceAvailableUsdt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`)}
              <span className="text-xs font-normal ml-1.5" style={{ color: 'var(--text-muted)' }}>
                USDT
              </span>
            </div>
            <div className="text-xs mt-1.5 space-y-1" style={{ color: 'var(--text-secondary)' }}>
              <div>• 幣安主帳戶：主流組 BTC/ETH/ADA ${PORTFOLIO_BASELINE.binanceDailyDca}/天</div>
              <div>• OKX 獨立帳戶：RWA 鐵三角 ONDO/HBAR/LINK ${PORTFOLIO_BASELINE.okxDailyDca}/天</div>
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時市價買齊缺口總需</span>
              <span className="font-num font-bold" style={{ color: 'var(--warning)' }}>
                {maskValue(privacyMode, `$${totalGapMarketCost.toFixed(2)} U`)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>扣除模擬已成交後現金</span>
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {maskValue(privacyMode, `$${orderCalculations.remainingCashAfterFills.toFixed(2)} U`)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: BTC Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              BTC 主流底倉（目標 {posBtc.target} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {((btcTotalHeld / posBtc.target) * 100).toFixed(2)}%
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${btcTotalHeld.toFixed(5)} BTC`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, `$${(btcCostBasis / btcTotalHeld).toLocaleString('en-US', { maximumFractionDigits: 0 })}`)}</span>
              <span>現值 {maskValue(privacyMode, `$${btcValue.toFixed(2)}`)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, (btcTotalHeld / posBtc.target) * 100)}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: btcPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {maskValue(privacyMode, `${btcPnl >= 0 ? '+' : ''}$${btcPnl.toFixed(2)} U`)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({btcGapQty.toFixed(5)})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {maskValue(privacyMode, `$${btcGapMarketCost.toFixed(2)} U`)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: ETH Position */}
        <div className="cws-card rounded-2xl p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ETH 主流底倉（目標 {posEth.target} 顆）
            </span>
            <span className="font-num text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              {((ethTotalHeld / posEth.target) * 100).toFixed(2)}%
            </span>
          </div>
          <div>
            <div className="font-num text-xl font-bold">
              {maskValue(privacyMode, `${ethTotalHeld.toFixed(4)} ETH`)}
            </div>
            <div className="text-xs mt-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
              <span>均價 {maskValue(privacyMode, `$${(ethCostBasis / ethTotalHeld).toFixed(2)}`)}</span>
              <span>現值 {maskValue(privacyMode, `$${ethValue.toFixed(2)}`)}</span>
            </div>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, (ethTotalHeld / posEth.target) * 100)}%`, backgroundColor: 'var(--info)' }}
            />
          </div>
          <div className="text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>未實現損益</span>
              <span className="font-num font-semibold" style={{ color: ethPnl >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                {maskValue(privacyMode, `${ethPnl >= 0 ? '+' : ''}$${ethPnl.toFixed(2)} U`)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>即時補齊缺口 ({ethGapQty.toFixed(4)})</span>
              <span className="font-num font-semibold" style={{ color: 'var(--warning)' }}>
                {maskValue(privacyMode, `$${ethGapMarketCost.toFixed(2)} U`)}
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
              {maskValue(privacyMode, `${posAda.held.toLocaleString('en-US')} ADA`)}
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              即時估值 {maskValue(privacyMode, `$${adaValue.toFixed(2)} U`)}
            </div>
          </div>
          <div className="cws-elevated rounded-xl px-3 py-2 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>4 筆滿血後超額預備金</span>
              <span className="font-num font-bold">{maskValue(privacyMode, `$${orderCalculations.excessAfterAllOrders.toFixed(2)} U`)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>幣安定投續航天數</span>
              <span className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                {maskValue(privacyMode, `約 ${Math.round(orderCalculations.runwayDaysFullLoad)} 天`)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: 4 Deep-Water Limit Orders Interactive Table */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              4 筆待掛深水限價單互動戰術表
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              點擊「模擬成交」可即時演練剩餘預備金、定投續航天數與補倉進度；支援一鍵複製限價到交易所貼上。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-xl px-3 py-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
              <span>即時購買缺口總價：</span>
              <span className="font-num font-bold">
                {maskValue(privacyMode, `$${totalGapMarketCost.toFixed(2)} U`)}
              </span>
              <span className="ml-1.5 text-[11px] opacity-85">
                ({cashAfterGapBuy >= 0 ? `買齊後剩 $${cashAfterGapBuy.toFixed(0)} U` : `現金尚缺 $${Math.abs(cashAfterGapBuy).toFixed(0)} U`})
              </span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>現價一次打完：</span>
              <span className="font-num font-bold">{maskValue(privacyMode, `$${orderCalculations.totalMarketCost.toFixed(2)} U`)}</span>
            </div>
            <div className="cws-elevated rounded-xl px-3 py-1.5">
              <span style={{ color: 'var(--text-muted)' }}>深水掛單總需：</span>
              <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                {maskValue(privacyMode, `$${orderCalculations.totalLimitCost.toFixed(2)} U`)}
              </span>
            </div>
            <div className="rounded-xl px-3 py-1.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-semibold">
              <span>價差省下：</span>
              <span className="font-num">
                {maskValue(
                  privacyMode,
                  `${orderCalculations.totalSavings >= 0 ? '+' : ''}$${orderCalculations.totalSavings.toFixed(2)} U (${((orderCalculations.totalSavings / orderCalculations.totalMarketCost) * 100).toFixed(1)}%)`
                )}
              </span>
            </div>
          </div>
        </div>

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
                <th className="py-2.5 px-2 text-center">模擬成交</th>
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
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-5 h-5 rounded-full text-[11px] flex items-center justify-center font-num"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                        >
                          {idx + 1}
                        </span>
                        <span>{order.symbol}</span>
                      </span>
                    </td>
                    <td className="py-3 px-2">
                      <div className="font-medium">{order.label}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {order.note}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                      ${order.limitPrice.toLocaleString('en-US')}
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
                      {maskValue(privacyMode, `$${order.limitCost.toFixed(2)} U`)}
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
                      <button
                        type="button"
                        onClick={() => toggleSimulatedFill(order.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition"
                        style={
                          order.isFilled
                            ? { backgroundColor: 'var(--positive)', color: '#052e16' }
                            : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }
                        }
                      >
                        {order.isFilled ? '已模擬成交' : '待掛模擬'}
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
              已模擬扣款：<strong className="font-num">{maskValue(privacyMode, `$${orderCalculations.filledCost.toFixed(2)} U`)}</strong>
            </span>
            <span>
              待成交預留：<strong className="font-num">{maskValue(privacyMode, `$${orderCalculations.unfilledCost.toFixed(2)} U`)}</strong>
            </span>
            <span>
              當前模擬定投續航：<strong className="font-num" style={{ color: 'var(--positive)' }}>{maskValue(privacyMode, `${Math.round(orderCalculations.runwayDaysAfterFilled)} 天`)}</strong>
            </span>
          </div>
          {Object.values(simulatedFills).some(Boolean) && (
            <button
              type="button"
              onClick={() => setSimulatedFills({})}
              className="inline-flex items-center gap-1 text-xs underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RotateCcw className="w-3 h-3" /> 清除模擬成交狀態
            </button>
          )}
        </div>
      </div>

      {/* Section 3: Cross-Market 5 News Alerts + Pre-Battle Discipline Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 cols: Cross-Market News */}
        <div className="lg:col-span-7 cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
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

          <div className="space-y-3">
            {filteredNews.map((item) => (
              <div key={item.id} className="cws-card rounded-xl p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md font-semibold" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      {item.categoryLabel}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {item.source} · {item.publishedAt}
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${SENTIMENT_STYLE[item.sentiment] || SENTIMENT_STYLE['中性警戒']}`}>
                    {item.sentiment === '偏多' ? <TrendingUp className="w-3 h-3 inline mr-1" /> : item.sentiment === '偏空' ? <TrendingDown className="w-3 h-3 inline mr-1" /> : null}
                    {item.sentiment}
                  </span>
                </div>
                <h3 className="text-sm font-semibold leading-snug">
                  {item.url ? (
                    <a
                      href={item.url}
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
                  {item.tickers.map((tk) => (
                    <span key={tk} className="font-num text-[11px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                      {tk}
                    </span>
                  ))}
                </div>
                <div className="cws-elevated rounded-lg px-3 py-2 text-xs leading-relaxed">
                  <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                    對幣圈與掛單傳導：
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }}>{item.transmission}</span>
                </div>
              </div>
            ))}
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
                  className="cws-card rounded-xl p-3 flex items-start justify-between gap-2.5 transition"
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
                      className={`text-xs sm:text-sm leading-relaxed ${task.checked ? 'line-through opacity-60' : ''}`}
                    >
                      {task.text}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTask(task.id)}
                    title="移除項目"
                    className="p-1 rounded hover:opacity-75"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <form onSubmit={addTask} className="flex gap-2">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="新增自訂紀律檢查項..."
                className="cws-input rounded-xl px-3 py-2 text-xs flex-1"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Plus className="w-3.5 h-3.5" /> 新增
              </button>
            </form>
            <button
              type="button"
              onClick={() => setTasks(DEFAULT_DISCIPLINE_TASKS)}
              className="text-xs inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              <RotateCcw className="w-3 h-3" /> 還原預設戰前紀律清單
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
