import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ClipboardCopy,
  GitCompare,
  History,
  ListChecks,
  Scale,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import {
  COINS_CONFIG,
  FOUR_AGENT_ARCHIVES,
  MACRO_CHECKLIST_10,
  SCENARIO_SIMULATOR_PRESETS,
} from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import { CLOUD_APPLIED_EVENT } from '../utils/gistSync';
import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from '../utils/portfolioStore';

const INLINE_ARCHIVE_DATES = Object.keys(FOUR_AGENT_ARCHIVES).sort((a, b) => b.localeCompare(a));

const PRESET_DEFAULT_SHOCK = {
  dovish: 10,
  base: 0,
  hawkish: -12,
};

const MEASURED_BETAS_KEY = 'cws_v17_measured_betas';
const BETAS_UPDATED_EVENT = 'cws-betas-updated';
const ALT_SYMBOLS = ['ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];

function readMeasuredBetas() {
  try {
    const raw = localStorage.getItem(MEASURED_BETAS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const map = parsed?.betas && typeof parsed.betas === 'object' ? parsed.betas : parsed;
    if (!map || typeof map !== 'object') return null;
    const out = {};
    for (const sym of ALT_SYMBOLS) {
      const val = Number(map[sym]);
      if (Number.isFinite(val) && val > 0) {
        out[sym] = Math.max(0.4, Math.min(2.5, val));
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

function parseConfidencePct(str) {
  const m = String(str || '').match(/(\d+(?:\.\d+)?)\s*%/);
  return m ? Math.round(Number(m[1])) : null;
}

function countMacroBiases(macroDashboard) {
  let hawkDims = 0;
  let doveDims = 0;
  let neutralDims = 0;
  for (const row of macroDashboard || []) {
    const b = String(row?.bias || '').toLowerCase();
    if (b.includes('hawk')) hawkDims += 1;
    else if (b.includes('dove')) doveDims += 1;
    else neutralDims += 1;
  }
  return { hawkDims, doveDims, neutralDims };
}

function buildMarkdownReport(archive) {
  const { date, headline, agent4, agents } = archive;
  const lines = [
    `# 每日總經 4-Agent 戰情簡報 (${date})`,
    `> ${headline}`,
    '',
    `## 1. 今日結論`,
    agent4.conclusion,
    '',
    `## 2. 三方一句話觀點`,
    `- 🕊️ Dove：${agent4.oneLiners.dove}`,
    `- 🦅 Hawk：${agent4.oneLiners.hawk}`,
    `- ⚖️ Neutral：${agent4.oneLiners.neutral}`,
    '',
    `## 3. 最大分歧`,
    agent4.biggestDivergence,
    '',
    `## 4. 6 維度 Macro Dashboard`,
    ...agent4.macroDashboard.map((d) => `- **${d.dim}**：${d.status}`),
    '',
    `## 5. 總經情境權重 (合計 100%)`,
    ...agent4.scenarios.map(
      (s) => `- **${s.name} (${s.prob}%)**｜Trigger: ${s.trigger}｜Invalidation: ${s.invalidation}`
    ),
    '',
    `## 6. 7 大市場短中期影響`,
    ...agent4.marketImpacts7.map((m) => `- **${m.asset}**：短期 ${m.shortTerm} ／ 中期 ${m.midTerm}`),
    '',
    `## 7. What Changed Since Yesterday`,
    agent4.whatChanged,
    '',
    `## 8. 未來關鍵事件鴿鷹分叉`,
    ...agent4.eventForks.map(
      (f) => `- **${f.event}**｜🕊️ 鴿：${f.dovishPath} ｜ 🦅 鷹：${f.hawkishPath}`
    ),
    '',
    `## 9. Final Conclusion`,
    agent4.finalConclusion,
    '',
    `---`,
    `### 三方獨立報告摘要`,
    `- **Dove (${agents.dove.confidence})**：${agents.dove.coreView}`,
    `- **Hawk (${agents.hawk.confidence})**：${agents.hawk.coreView}`,
    `- **Neutral (${agents.neutral.confidence})**：${agents.neutral.coreView}`,
  ];
  return lines.join('\n');
}

export default function MultiAgentTab({ prices, privacyMode, currencyPrefs }) {
  const [selectedDate, setSelectedDate] = useState(INLINE_ARCHIVE_DATES[0]);
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffDate, setDiffDate] = useState(INLINE_ARCHIVE_DATES[1] || INLINE_ARCHIVE_DATES[0]);
  const [simKey, setSimKey] = useState('base');
  const [shockPct, setShockPct] = useState(0);
  const [copiedMd, setCopiedMd] = useState(false);
  const [archiveIndex, setArchiveIndex] = useState([]);
  const [indexTimeline, setIndexTimeline] = useState([]);
  const [loadedArchives, setLoadedArchives] = useState({});
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const [measuredBetas, setMeasuredBetas] = useState(readMeasuredBetas);

  const fetchedMonthsRef = useRef(new Set());
  const loadedArchivesRef = useRef(loadedArchives);
  loadedArchivesRef.current = loadedArchives;

  const mask = (text) => (privacyMode ? '•••••' : text);
  const maskMoney = (usd, opts) => mask(formatMoney(usd, currencyPrefs, opts));

  useEffect(() => {
    const syncP = () => setPortfolio(readPortfolioState());
    const syncBetas = () => setMeasuredBetas(readMeasuredBetas());
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, syncP);
    window.addEventListener(CLOUD_APPLIED_EVENT, syncP);
    window.addEventListener(BETAS_UPDATED_EVENT, syncBetas);
    window.addEventListener('storage', syncBetas);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, syncP);
      window.removeEventListener(CLOUD_APPLIED_EVENT, syncP);
      window.removeEventListener(BETAS_UPDATED_EVENT, syncBetas);
      window.removeEventListener('storage', syncBetas);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/archives/index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        if (Array.isArray(json.dates)) {
          setArchiveIndex(json.dates);
          if (!INLINE_ARCHIVE_DATES[1] && json.dates[0]?.date) {
            setDiffDate(json.dates[0].date);
          }
        }
        if (Array.isArray(json.timeline)) {
          setIndexTimeline(json.timeline);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const allArchiveDates = useMemo(() => {
    const set = new Set([...INLINE_ARCHIVE_DATES, ...archiveIndex.map((d) => d.date).filter(Boolean)]);
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [archiveIndex]);

  const ensureArchiveLoaded = (targetDate) => {
    if (!targetDate || FOUR_AGENT_ARCHIVES[targetDate] || loadedArchivesRef.current[targetDate]) {
      return Promise.resolve(true);
    }
    const month = targetDate.slice(0, 7);
    if (fetchedMonthsRef.current.has(month)) {
      return Promise.resolve(false);
    }
    fetchedMonthsRef.current.add(month);
    return fetch(`/archives/${month}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          setLoadedArchives((prev) => ({ ...prev, ...json }));
          return Boolean(json[targetDate]);
        }
        return false;
      })
      .catch(() => false);
  };

  useEffect(() => {
    if (!selectedDate || FOUR_AGENT_ARCHIVES[selectedDate] || loadedArchivesRef.current[selectedDate]) {
      setArchiveError('');
      setLoadingArchive(false);
      return;
    }
    const month = selectedDate.slice(0, 7);
    if (fetchedMonthsRef.current.has(month)) {
      setLoadingArchive(false);
      setArchiveError(`找不到 ${selectedDate} 的歷史歸檔（${month}.json 中無該筆資料或載入失敗）。`);
      return;
    }
    let cancelled = false;
    setArchiveError('');
    setLoadingArchive(true);
    ensureArchiveLoaded(selectedDate).then((found) => {
      if (cancelled) return;
      if (!found) {
        setArchiveError(`無法載入 ${selectedDate}（${month}.json 缺失或離線），暫時顯示 ${INLINE_ARCHIVE_DATES[0]} 基準報告。`);
      }
      setLoadingArchive(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  useEffect(() => {
    if (!diffOpen || !diffDate) return;
    ensureArchiveLoaded(diffDate);
  }, [diffOpen, diffDate]);

  const isMissingSelected = Boolean(
    selectedDate && !FOUR_AGENT_ARCHIVES[selectedDate] && !loadedArchives[selectedDate]
  );
  const archive =
    FOUR_AGENT_ARCHIVES[selectedDate] ||
    loadedArchives[selectedDate] ||
    FOUR_AGENT_ARCHIVES[INLINE_ARCHIVE_DATES[0]];

  const compareArchive =
    FOUR_AGENT_ARCHIVES[diffDate] || loadedArchives[diffDate] || null;

  const sim = SCENARIO_SIMULATOR_PRESETS[simKey];

  // Real Dual-Account Scenario Stress Calculation
  const stressPortfolioPreview = useMemo(() => {
    const getSpot = (sym) => {
      const fallback = COINS_CONFIG.find((c) => c.symbol === sym)?.fallbackPrice || 0;
      return prices?.[sym]?.price ?? fallback;
    };
    const shockMul = 1 + shockPct / 100;
    const getBeta = (sym) => {
      const val = Number(measuredBetas?.[sym]);
      return Number.isFinite(val) && val > 0 ? Math.max(0.4, Math.min(2.5, val)) : 1.2;
    };
    const ethBeta = getBeta('ETH');
    const hasMeasuredBetas = Boolean(measuredBetas && Object.keys(measuredBetas).length > 0);

    const projPrices = {
      BTC: Math.max(1, getSpot('BTC') * shockMul),
      ETH: Math.max(1, getSpot('ETH') * (1 + (shockPct * ethBeta) / 100)),
      ADA: Math.max(0.01, getSpot('ADA') * (1 + (shockPct * getBeta('ADA')) / 100)),
      ONDO: Math.max(0.01, getSpot('ONDO') * (1 + (shockPct * getBeta('ONDO')) / 100)),
      HBAR: Math.max(0.005, getSpot('HBAR') * (1 + (shockPct * getBeta('HBAR')) / 100)),
      LINK: Math.max(0.1, getSpot('LINK') * (1 + (shockPct * getBeta('LINK')) / 100)),
    };

    const triggeredOrders = (portfolio.deepWaterOrders || []).filter((o) => {
      if (portfolio.realFilledOrderIds?.[o.id]) return false;
      return shockPct < 0 && o.limitPrice >= projPrices[o.symbol];
    });

    const addHeld = {};
    const addCost = {};
    let binanceSpent = 0;
    let okxSpent = 0;
    for (const o of triggeredOrders) {
      const cost = o.limitPrice * o.qty;
      if (o.exchange === 'okx') {
        if (okxSpent + cost <= portfolio.okxAvailableUsdt) {
          okxSpent += cost;
          addHeld[o.symbol] = (addHeld[o.symbol] || 0) + o.qty;
          addCost[o.symbol] = (addCost[o.symbol] || 0) + cost;
        }
      } else if (binanceSpent + cost <= portfolio.binanceAvailableUsdt) {
        binanceSpent += cost;
        addHeld[o.symbol] = (addHeld[o.symbol] || 0) + o.qty;
        addCost[o.symbol] = (addCost[o.symbol] || 0) + cost;
      }
    }

    const remBinanceCash = Math.max(0, portfolio.binanceAvailableUsdt - binanceSpent);
    const remOkxCash = Math.max(0, portfolio.okxAvailableUsdt - okxSpent);
    let spotTotal = 0;
    let baseSpotTotal = 0;
    for (const sym of Object.keys(projPrices)) {
      const pos = portfolio.positions?.[sym] || { held: 0, avgPrice: 0 };
      baseSpotTotal += Number(pos.held || 0) * getSpot(sym);
      spotTotal += (Number(pos.held || 0) + (addHeld[sym] || 0)) * projPrices[sym];
    }

    const curTotalNetWorth = baseSpotTotal + portfolio.binanceAvailableUsdt + portfolio.okxAvailableUsdt;
    const projNetWorth = spotTotal + remBinanceCash + remOkxCash;
    const deltaUsd = projNetWorth - curTotalNetWorth;

    const postBtcHeld = (portfolio.positions?.BTC?.held || 0) + (addHeld.BTC || 0);
    const postBtcAvg =
      postBtcHeld > 0
        ? ((portfolio.positions?.BTC?.held || 0) * (portfolio.positions?.BTC?.avgPrice || 0) + (addCost.BTC || 0)) / postBtcHeld
        : 0;
    const postEthHeld = (portfolio.positions?.ETH?.held || 0) + (addHeld.ETH || 0);
    const postEthAvg =
      postEthHeld > 0
        ? ((portfolio.positions?.ETH?.held || 0) * (portfolio.positions?.ETH?.avgPrice || 0) + (addCost.ETH || 0)) / postEthHeld
        : 0;

    return {
      projBtc: projPrices.BTC,
      projEth: projPrices.ETH,
      ethBeta,
      hasMeasuredBetas,
      triggeredOrders,
      projNetWorth,
      deltaUsd,
      postBtcAvg,
      postEthAvg,
      remBinanceRunway:
        portfolio.binanceDailyDca > 0 ? Math.round(remBinanceCash / portfolio.binanceDailyDca) : 0,
    };
  }, [prices, portfolio, shockPct, measuredBetas]);

  // Cross-month confidence trend timeline (from index.json or inline fallback)
  const timelineData = useMemo(() => {
    if (indexTimeline.length > 0) return indexTimeline;
    return [...INLINE_ARCHIVE_DATES].reverse().map((dt) => {
      const a = FOUR_AGENT_ARCHIVES[dt];
      const counts = countMacroBiases(a?.agent4?.macroDashboard);
      return {
        date: dt,
        doveConf: parseConfidencePct(a?.agents?.dove?.confidence),
        hawkConf: parseConfidencePct(a?.agents?.hawk?.confidence),
        neutralConf: parseConfidencePct(a?.agents?.neutral?.confidence),
        ...counts,
      };
    });
  }, [indexTimeline]);

  const trendSvg = useMemo(() => {
    if (timelineData.length < 2) return null;
    const w = 640;
    const h = 115;
    const toX = (idx) => 24 + (idx / (timelineData.length - 1)) * (w - 48);
    const toY = (pct) => h - 22 - (Math.max(0, Math.min(100, pct ?? 50)) / 100) * (h - 34);
    const buildPath = (field) =>
      timelineData
        .map((row, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(row[field]).toFixed(1)}`)
        .join(' ');
    return {
      w,
      h,
      toX,
      toY,
      dovePath: buildPath('doveConf'),
      hawkPath: buildPath('hawkConf'),
      neutralPath: buildPath('neutralConf'),
    };
  }, [timelineData]);

  const scenarioProbSum = useMemo(
    () => archive.agent4.scenarios.reduce((acc, s) => acc + s.prob, 0),
    [archive]
  );

  const handleCopyMarkdown = () => {
    const md = buildMarkdownReport(archive);
    navigator.clipboard?.writeText(md)?.catch(() => {});
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const agentCards = [
    { key: 'dove', icon: '🕊️', accent: 'var(--positive)', data: archive.agents.dove },
    { key: 'hawk', icon: '🦅', accent: 'var(--negative)', data: archive.agents.hawk },
    { key: 'neutral', icon: '⚖️', accent: 'var(--info)', data: archive.agents.neutral },
  ];

  return (
    <div className="space-y-5">
      {/* Section 1: Interactive Dove-Hawk Balance x Real Dual-Account Scenario Stress Simulator */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              互動式「🕊️ 鴿鷹能量天平 × 實盤情境壓力模擬器」
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              結合真實雙帳戶持倉與自訂掛單：一鍵模擬 PCE / FOMC 三種情境或自由調整跌幅滑桿，即時試算預估淨值與觸發接針單。
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.values(SCENARIO_SIMULATOR_PRESETS).map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => {
                  setSimKey(preset.key);
                  setShockPct(PRESET_DEFAULT_SHOCK[preset.key] ?? 0);
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold transition"
                style={
                  simKey === preset.key
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                }
              >
                {preset.label.split(' ')[0]} {preset.label.split(' ')[1]}
              </button>
            ))}
          </div>
        </div>

        {/* Weight Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-num font-semibold">
            <span style={{ color: 'var(--positive)' }}>🕊️ 鴿派能量 {sim.doveWeight}%</span>
            <span style={{ color: 'var(--info)' }}>⚖️ 中立觀望 {sim.neutralWeight}%</span>
            <span style={{ color: 'var(--negative)' }}>🦅 鷹派能量 {sim.hawkWeight}%</span>
          </div>
          <div className="h-3.5 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div style={{ width: `${sim.doveWeight}%`, backgroundColor: 'var(--positive)' }} className="transition-all duration-300" />
            <div style={{ width: `${sim.neutralWeight}%`, backgroundColor: 'var(--info)' }} className="transition-all duration-300" />
            <div style={{ width: `${sim.hawkWeight}%`, backgroundColor: 'var(--negative)' }} className="transition-all duration-300" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="cws-card rounded-xl p-3 space-y-1">
            <div style={{ color: 'var(--text-muted)' }}>模擬觸及區間</div>
            <div className="font-num font-bold text-sm">BTC: {sim.btcTargetZone}</div>
            <div className="font-num font-bold text-sm">ETH: {sim.ethTargetZone}</div>
          </div>
          <div className="cws-card rounded-xl p-3 space-y-1 md:col-span-2">
            <div className="font-semibold" style={{ color: 'var(--accent)' }}>
              對深水掛單實戰劇本（{sim.label}）
            </div>
            <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {sim.orderAction}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
              風控提醒：{sim.riskNote}
            </p>
          </div>
        </div>

        {/* Real Portfolio Shock Stress Preview */}
        <div className="cws-card rounded-xl p-3.5 space-y-3 border" style={{ borderColor: 'var(--border-strong)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold" style={{ color: 'var(--accent)' }}>
                即時雙帳戶壓力試算（BTC {shockPct >= 0 ? `+${shockPct}` : shockPct}% / ETH {(shockPct * stressPortfolioPreview.ethBeta) >= 0 ? `+${(shockPct * stressPortfolioPreview.ethBeta).toFixed(0)}` : (shockPct * stressPortfolioPreview.ethBeta).toFixed(0)}%{stressPortfolioPreview.hasMeasuredBetas ? ' · 山寨依 30D Beta' : '・山寨同步'}）
              </span>
              <span
                className="px-2 py-0.5 rounded-full text-[11px] font-num border"
                style={{
                  borderColor: stressPortfolioPreview.hasMeasuredBetas ? 'var(--positive)' : 'var(--border-subtle)',
                  color: stressPortfolioPreview.hasMeasuredBetas ? 'var(--positive)' : 'var(--text-muted)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                {stressPortfolioPreview.hasMeasuredBetas
                  ? `實測 30D Beta (ETH ${stressPortfolioPreview.ethBeta.toFixed(2)}x)`
                  : '預設 1.2x'}
              </span>
            </div>
            <div className="flex items-center gap-2 font-num">
              <span style={{ color: 'var(--text-muted)' }}>-25%</span>
              <input
                type="range"
                min="-25"
                max="25"
                step="1"
                value={shockPct}
                onChange={(e) => setShockPct(Number(e.target.value))}
                className="w-36 sm:w-48 accent-cyan-400"
              />
              <span style={{ color: 'var(--text-muted)' }}>+25%</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="cws-elevated rounded-lg px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>模擬現價 (BTC / ETH)</div>
              <div className="font-num font-bold mt-0.5">
                ${Math.round(stressPortfolioPreview.projBtc).toLocaleString('en-US')} / ${Math.round(stressPortfolioPreview.projEth).toLocaleString('en-US')}
              </div>
            </div>
            <div className="cws-elevated rounded-lg px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>試算雙帳戶淨值</div>
              <div className="font-num font-bold mt-0.5" style={{ color: 'var(--accent)' }}>
                {maskMoney(stressPortfolioPreview.projNetWorth)}{' '}
                <span style={{ color: stressPortfolioPreview.deltaUsd >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  ({maskMoney(stressPortfolioPreview.deltaUsd, { signed: true, decimals: 0 })})
                </span>
              </div>
            </div>
            <div className="cws-elevated rounded-lg px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>自動觸發深水單</div>
              <div className="font-num font-bold mt-0.5" style={{ color: stressPortfolioPreview.triggeredOrders.length > 0 ? 'var(--positive)' : 'var(--text-secondary)' }}>
                {stressPortfolioPreview.triggeredOrders.length > 0
                  ? `${stressPortfolioPreview.triggeredOrders.length} 筆 (${stressPortfolioPreview.triggeredOrders.map((o) => o.symbol).join('/')})`
                  : '無觸發'}
              </div>
            </div>
            <div className="cws-elevated rounded-lg px-3 py-2">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>接針後均價 / 幣安續航</div>
              <div className="font-num font-bold mt-0.5">
                {mask(`$${Math.round(stressPortfolioPreview.postBtcAvg).toLocaleString('en-US')} / ${stressPortfolioPreview.remBinanceRunway}天`)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1.5: Cross-Month Dove/Hawk Confidence Evolution Chart */}
      {trendSvg && (
        <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              跨日總經信心度 & 鷹鴿演變曲線（共 {timelineData.length} 日 · 點擊節點切換日期）
            </h2>
            <div className="flex items-center gap-3 font-num">
              <span style={{ color: 'var(--positive)' }}>● Dove 信心%</span>
              <span style={{ color: 'var(--negative)' }}>● Hawk 信心%</span>
              <span style={{ color: 'var(--info)' }}>● Neutral 信心%</span>
            </div>
          </div>

          <svg viewBox={`0 0 ${trendSvg.w} ${trendSvg.h}`} className="w-full h-32 overflow-visible">
            {[25, 50, 75].map((tick) => (
              <line
                key={tick}
                x1="20"
                x2={trendSvg.w - 20}
                y1={trendSvg.toY(tick)}
                y2={trendSvg.toY(tick)}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
            ))}
            <path d={trendSvg.dovePath} fill="none" stroke="var(--positive)" strokeWidth="2" />
            <path d={trendSvg.hawkPath} fill="none" stroke="var(--negative)" strokeWidth="2" />
            <path d={trendSvg.neutralPath} fill="none" stroke="var(--info)" strokeWidth="1.8" strokeDasharray="4 2" />

            {timelineData.map((row, idx) => {
              const x = trendSvg.toX(idx);
              const active = row.date === selectedDate;
              return (
                <g key={row.date} className="cursor-pointer" onClick={() => setSelectedDate(row.date)}>
                  {active && (
                    <line
                      x1={x}
                      x2={x}
                      y1="8"
                      y2={trendSvg.h - 20}
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                    />
                  )}
                  <circle cx={x} cy={trendSvg.toY(row.doveConf)} r={active ? 4.5 : 3} fill="var(--positive)">
                    <title>{row.date} Dove {row.doveConf}%</title>
                  </circle>
                  <circle cx={x} cy={trendSvg.toY(row.hawkConf)} r={active ? 4.5 : 3} fill="var(--negative)">
                    <title>{row.date} Hawk {row.hawkConf}% (鷹維度 {row.hawkDims}/6)</title>
                  </circle>
                  <circle cx={x} cy={trendSvg.toY(row.neutralConf)} r={active ? 4 : 2.5} fill="var(--info)">
                    <title>{row.date} Neutral {row.neutralConf}%</title>
                  </circle>
                  <text
                    x={x}
                    y={trendSvg.h - 4}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight={active ? 'bold' : 'normal'}
                    fill={active ? 'var(--accent)' : 'var(--text-muted)'}
                  >
                    {row.date.slice(5)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Section 2: Agent 4 Synthesis + Archive Switcher + 2-Day Diff + Markdown Copy */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Brain className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              Agent 4（Macro Synthesis Agent）總經綜合報告
            </h2>
            <p className="text-xs mt-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
              {archive.headline}
            </p>
            {isMissingSelected && !loadingArchive && archiveError && (
              <p className="text-xs mt-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                ⚠️ {archiveError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 cws-elevated rounded-xl px-2.5 py-1.5 text-xs">
              <History className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>存檔日期：</span>
              {allArchiveDates.slice(0, 3).map((dt) => (
                <button
                  key={dt}
                  type="button"
                  onClick={() => setSelectedDate(dt)}
                  className="px-2 py-0.5 rounded-lg font-num font-semibold transition"
                  style={
                    selectedDate === dt
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {dt}
                </button>
              ))}
              {allArchiveDates.length > 3 && (
                <select
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="cws-input rounded-lg px-2 py-0.5 font-num font-semibold text-xs"
                  aria-label="選擇歷史存檔日期"
                >
                  {allArchiveDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt} {FOUR_AGENT_ARCHIVES[dt] ? '' : '(歷史歸檔)'}
                    </option>
                  ))}
                </select>
              )}
              {loadingArchive && (
                <span className="text-[11px]" style={{ color: 'var(--accent)' }}>
                  載入中...
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setDiffOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={
                diffOpen
                  ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                  : { borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-card)' }
              }
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>雙日對比 (Diff)</span>
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-card)' }}
            >
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              <span>{copiedMd ? '已複製 Markdown' : '複製 Markdown 簡報'}</span>
            </button>
          </div>
        </div>

        {/* Side-by-Side 2-Day Diff Panel */}
        {diffOpen && (
          <div className="cws-card rounded-xl p-4 space-y-3 border" style={{ borderColor: 'var(--border-strong)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold flex items-center gap-2">
                <GitCompare className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>比較基準日 ({selectedDate}) vs 對照歷史日：</span>
              </div>
              <select
                value={diffDate}
                onChange={(e) => setDiffDate(e.target.value)}
                className="cws-input rounded-lg px-2.5 py-1 font-num font-semibold"
              >
                {allArchiveDates.map((dt) => (
                  <option key={dt} value={dt}>{dt}</option>
                ))}
              </select>
            </div>

            {compareArchive ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="cws-elevated rounded-lg p-3 space-y-1.5">
                    <div className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                      {archive.date}（當前選中）
                    </div>
                    <div className="font-semibold">{archive.headline}</div>
                    <div className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      🕊️ {archive.agents.dove.confidence} · 🦅 {archive.agents.hawk.confidence} · ⚖️ {archive.agents.neutral.confidence}
                    </div>
                    <p style={{ color: 'var(--text-secondary)' }}>{archive.agent4.conclusion}</p>
                  </div>

                  <div className="cws-elevated rounded-lg p-3 space-y-1.5">
                    <div className="font-num font-bold" style={{ color: 'var(--info)' }}>
                      {compareArchive.date}（對照日）
                    </div>
                    <div className="font-semibold">{compareArchive.headline}</div>
                    <div className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      🕊️ {compareArchive.agents.dove.confidence} · 🦅 {compareArchive.agents.hawk.confidence} · ⚖️ {compareArchive.agents.neutral.confidence}
                    </div>
                    <p style={{ color: 'var(--text-secondary)' }}>{compareArchive.agent4.conclusion}</p>
                  </div>
                </div>

                <div className="cws-elevated rounded-lg p-3">
                  <div className="font-bold mb-1.5">6 維度方向變動對比</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {archive.agent4.macroDashboard.map((dim, idx) => {
                      const prevDim = compareArchive.agent4.macroDashboard?.[idx];
                      const shifted = prevDim && prevDim.bias !== dim.bias;
                      return (
                        <div key={idx} className="cws-card rounded-lg p-2 space-y-0.5 text-[11px]">
                          <div style={{ color: 'var(--text-muted)' }}>{dim.dim}</div>
                          <div className="font-semibold">
                            {prevDim?.bias || '-'} → <span style={{ color: shifted ? 'var(--warning)' : 'var(--accent)' }}>{dim.bias}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                正在載入 {diffDate} 歸檔資料...
              </div>
            )}
          </div>
        )}

        {/* 1. Conclusion & 3. Biggest Divergence */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              1. 今日結論 (Executive Summary)
            </div>
            <p className="text-xs sm:text-sm leading-relaxed">{archive.agent4.conclusion}</p>
          </div>
          <div className="lg:col-span-5 cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
              3. 三方最大分歧 (Key Divergence)
            </div>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {archive.agent4.biggestDivergence}
            </p>
          </div>
        </div>

        {/* 2. Three-way One-liners */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
            2. 三方一句話觀點
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--positive)' }}>🕊️ Dove：</span>
              <span>{archive.agent4.oneLiners.dove}</span>
            </div>
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--negative)' }}>🦅 Hawk：</span>
              <span>{archive.agent4.oneLiners.hawk}</span>
            </div>
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--info)' }}>⚖️ Neutral：</span>
              <span>{archive.agent4.oneLiners.neutral}</span>
            </div>
          </div>
        </div>

        {/* 4. 6-Dimension Macro Dashboard */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
            4. 6 維度 Macro Dashboard
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {archive.agent4.macroDashboard.map((item, idx) => (
              <div key={idx} className="cws-elevated rounded-lg p-2.5 space-y-1">
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {item.dim}
                </div>
                <div
                  className="text-xs font-bold"
                  style={{
                    color:
                      item.bias === 'dove'
                        ? 'var(--positive)'
                        : item.bias === 'hawk'
                        ? 'var(--negative)'
                        : 'var(--info)',
                  }}
                >
                  {item.status}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 5. Scenario Weights (Sum = 100%) */}
        <div className="cws-card rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold" style={{ color: 'var(--accent)' }}>
              5. 總經情境權重與 Trigger / Invalidation
            </span>
            <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
              權重總和：{scenarioProbSum}%
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {archive.agent4.scenarios.map((s, idx) => (
              <div key={idx} className="cws-elevated rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{s.name}</span>
                  <span className="font-num px-2 py-0.5 rounded-full font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    {s.prob}%
                  </span>
                </div>
                <div>
                  <span className="font-semibold" style={{ color: 'var(--positive)' }}>Trigger：</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{s.trigger}</span>
                </div>
                <div>
                  <span className="font-semibold" style={{ color: 'var(--negative)' }}>Invalidation：</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{s.invalidation}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. 7 Major Markets Impact & 7. What Changed + 8. Event Forks + 9. Final Conclusion */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-6 cws-card rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
              6. 7 大市場短中期影響矩陣
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-1.5 text-left">市場資產</th>
                    <th className="py-1.5 text-left">短期 (1-2週)</th>
                    <th className="py-1.5 text-left">中期 (1-3月)</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {archive.agent4.marketImpacts7.map((m, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 font-semibold">{m.asset}</td>
                      <td className="py-1.5" style={{ color: 'var(--text-secondary)' }}>{m.shortTerm}</td>
                      <td className="py-1.5" style={{ color: 'var(--text-secondary)' }}>{m.midTerm}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <div className="cws-card rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                7. What Changed Since Yesterday
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {archive.agent4.whatChanged}
              </p>
            </div>
            <div className="cws-card rounded-xl p-4 space-y-2">
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                8. 未來關鍵事件鴿鷹分叉
              </div>
              {archive.agent4.eventForks.map((f, idx) => (
                <div key={idx} className="cws-elevated rounded-lg p-2.5 text-xs space-y-1">
                  <div className="font-bold">{f.event}</div>
                  <div style={{ color: 'var(--positive)' }}>🕊️ 鴿：{f.dovishPath}</div>
                  <div style={{ color: 'var(--negative)' }}>🦅 鷹：{f.hawkishPath}</div>
                </div>
              ))}
            </div>
            <div className="cws-card rounded-xl p-4 space-y-1.5" style={{ borderColor: 'var(--accent)' }}>
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                9. Final Conclusion（終局戰術指導）
              </div>
              <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                {archive.agent4.finalConclusion}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Dove / Hawk / Neutral 3-Column Independent Reports */}
      <div className="space-y-2.5">
        <h2 className="text-base font-bold flex items-center gap-2 px-1">
          <Scale className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          三方獨立智庫報告（Dove / Hawk / Neutral）
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {agentCards.map(({ key, icon, accent, data }) => (
            <div key={key} className="cws-panel rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-sm font-bold">
                  {icon} {data.stance}
                </span>
                <span className="font-num font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--bg-elevated)', color: accent }}>
                  Confidence: {data.confidence}
                </span>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: accent }}>核心觀點</div>
                <p className="leading-relaxed">{data.coreView}</p>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--positive)' }}>支持證據</div>
                <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                  {data.supportingEvidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--warning)' }}>反對 / 缺口證據 (Evidence First)</div>
                <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                  {data.counterEvidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>央行政策影響</div>
                <p style={{ color: 'var(--text-secondary)' }}>{data.centralBankImpact}</p>
              </div>

              <div className="cws-elevated rounded-xl p-2.5 space-y-1">
                <div className="font-semibold mb-1">5 大資產影響</div>
                <div>• 股市：{data.assetImpacts5.equities}</div>
                <div>• 債市：{data.assetImpacts5.bonds}</div>
                <div>• 美元：{data.assetImpacts5.usd}</div>
                <div>• 黃金：{data.assetImpacts5.gold}</div>
                <div>• 加密：{data.assetImpacts5.crypto}</div>
              </div>

              <div className="pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="font-semibold" style={{ color: 'var(--negative)' }}>判斷失效條件：</span>
                <span style={{ color: 'var(--text-secondary)' }}>{data.invalidation}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Section 4: 10-Item Data Priority Checklist */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <ListChecks className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          10 項宏觀數據優先序檢核表（Evidence Priority Checklist）
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {MACRO_CHECKLIST_10.map((row) => {
            const isWarn = /insufficient|待|休市|缺|未|部分|暫/i.test(String(row.status || ''));
            return (
              <div key={row.id} className="cws-card rounded-xl p-3 flex items-start gap-2.5 text-xs">
                {isWarn ? (
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--warning)' }} />
                ) : (
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--positive)' }} />
                )}
                <div className="flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">
                      #{row.id} {row.metric}
                    </span>
                    <span
                      className={`font-num text-[10px] px-1.5 py-0.5 rounded ${
                        isWarn ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p style={{ color: 'var(--text-secondary)' }}>{row.value}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
