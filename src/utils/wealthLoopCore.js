import { DCA_RESERVE_USD } from './dualInvestEngine.js';

export const WEALTH_LOOP_STORAGE_KEY = 'cws_v17_wealth_loop_prefs';
export const WEALTH_LOOP_UPDATED_EVENT = 'cws-wealth-loop-updated';

export const BTC_CYCLE_ATH = 126000;
export const ETH_CYCLE_ATH = 4950;
export const FRICTION_LOGS_CAP = 60;

export const CORE_DECISION_CARDS = [
  {
    symbol: 'BTC',
    exchange: 'Binance',
    role: '核心儲值底倉',
    buyThesis: '減半週期稀缺儲值資產 ＋ 現貨 ETF 機構資金通道，熊市逢深水接針、不加槓桿。',
    exitBoundary: '協議安全嚴重受損或目標底倉達 100%（達標即停開近防低買，高賣僅守 avgPrice × 1.005 以上）。',
  },
  {
    symbol: 'ETH',
    exchange: 'Binance',
    role: '機構結算與 L2 底層',
    buyThesis: '智能合約、RWA 代幣化與 L2 結算底層 ＋ ETF 通道，依即時缺口執行雙軌定投與深水單。',
    exitBoundary: '主網共識機制失效或現貨目標缺口全數補齊（補齊前嚴守即時 deepWaterOrders 防線）。',
  },
  {
    symbol: 'ADA',
    exchange: 'Binance',
    role: '主流公鏈輪動',
    buyThesis: '高 Beta 嚴謹治理公鏈，僅透過幣安日常定投（只買不賣）動態依缺口微調權重。',
    exitBoundary: '開發與生態活躍度長期停滯或整體配置超過目標上限時停扣並保留 USDT 乾粉。',
  },
  {
    symbol: 'ONDO',
    exchange: 'OKX',
    role: 'RWA 美債代幣化',
    buyThesis: '美債與機構級現實世界資產代幣化代表標的，承接傳統金融上鏈結構性需求。',
    exitBoundary: '合規架構遭實質阻斷或 RWA 鐵三角權重達標時自動轉為觀望。',
  },
  {
    symbol: 'HBAR',
    exchange: 'OKX',
    role: '企業治理清算帳本',
    buyThesis: '大型企業理事會治理與低手續費最終確認性，聚焦企業代幣化與合規清算場景。',
    exitBoundary: '企業理事會治理停擺或鏈上採用長期萎縮時停止增量定投。',
  },
  {
    symbol: 'LINK',
    exchange: 'OKX',
    role: '跨鏈預言機基礎設施',
    buyThesis: '壟斷多鏈數據喂價、儲備證明 (PoR) 與 CCIP 跨鏈結算管線標準。',
    exitBoundary: '預言機核心市占遭結構性取代或機構整合進程實質逆轉。',
  },
];

export const CRASH_LETTER_RULES = [
  {
    id: 'cooldown',
    title: '強制冷卻，拒絕情緒操作',
    detail: '急跌觸發 -30% / -60% 深水回撤或接飛刀熔斷時，嚴禁臨時追高或恐慌割肉。',
  },
  {
    id: 'two-actions',
    title: '只做兩件事',
    detail: '維持預掛現貨深水限價單等待接針 ＋ 維持既定雙線小額定投自動扣款節奏。',
  },
  {
    id: 'no-rule-drift',
    title: '保護規則不臨時退讓',
    detail: '任何紅線、資金比例或掛單價格修改，須於 Loop Refine 明確確認後才可生效。',
  },
];

function safeNonNeg(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function createDefaultWealthLoopPrefs() {
  return {
    schemaVersion: 1,
    outsideLiquidCashUsd: 0,
    monthlyExpenseUsd: 0,
    enoughTargetMonths: 12,
    frictionLogs: [],
  };
}

export function normalizeWealthLoopPrefs(raw) {
  const defaults = createDefaultWealthLoopPrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const outsideLiquidCashUsd = safeNonNeg(raw.outsideLiquidCashUsd, 0);
  const monthlyExpenseUsd = safeNonNeg(raw.monthlyExpenseUsd, 0);
  const rawTarget = Number(raw.enoughTargetMonths);
  const enoughTargetMonths = Number.isFinite(rawTarget)
    ? Math.max(1, Math.min(120, Math.round(rawTarget)))
    : 12;

  const rawLogs = Array.isArray(raw.frictionLogs) ? raw.frictionLogs : [];
  const seenIds = new Set();
  const frictionLogs = [];
  for (const item of rawLogs) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').trim();
    if (!text) continue;
    const createdAt =
      typeof item.createdAt === 'string' && item.createdAt.trim()
        ? item.createdAt.trim()
        : new Date().toISOString();
    const dateKey =
      typeof item.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey.trim())
        ? item.dateKey.trim()
        : createdAt.slice(0, 10);
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `fric-${dateKey}-${frictionLogs.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    frictionLogs.push({
      id,
      dateKey,
      text: text.slice(0, 280),
      proposal: typeof item.proposal === 'string' ? item.proposal.trim().slice(0, 280) : '',
      createdAt,
    });
  }

  frictionLogs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return {
    schemaVersion: 1,
    outsideLiquidCashUsd,
    monthlyExpenseUsd,
    enoughTargetMonths,
    frictionLogs: frictionLogs.slice(0, FRICTION_LOGS_CAP),
  };
}

export function mergeFrictionLogs(localLogs = [], remoteLogs = []) {
  const combined = [
    ...(Array.isArray(localLogs) ? localLogs : []),
    ...(Array.isArray(remoteLogs) ? remoteLogs : []),
  ];
  return normalizeWealthLoopPrefs({ frictionLogs: combined }).frictionLogs;
}

export function readWealthLoopPrefs() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultWealthLoopPrefs();
    const raw = localStorage.getItem(WEALTH_LOOP_STORAGE_KEY);
    if (!raw) return createDefaultWealthLoopPrefs();
    return normalizeWealthLoopPrefs(JSON.parse(raw));
  } catch {
    return createDefaultWealthLoopPrefs();
  }
}

export function saveWealthLoopPrefs(nextPrefs) {
  const normalized = normalizeWealthLoopPrefs(nextPrefs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEALTH_LOOP_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore storage quota / private mode errors
  }
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(WEALTH_LOOP_UPDATED_EVENT, { detail: normalized }));
    }
  } catch {
    // ignore non-DOM environments
  }
  return normalized;
}

export function computeRunwayMetrics({
  outsideLiquidCashUsd = 0,
  monthlyExpenseUsd = 0,
  enoughTargetMonths = 12,
} = {}) {
  const cash = safeNonNeg(outsideLiquidCashUsd, 0);
  const expense = safeNonNeg(monthlyExpenseUsd, 0);
  const rawTarget = Number(enoughTargetMonths);
  const targetMonths = Number.isFinite(rawTarget)
    ? Math.max(1, Math.min(120, Math.round(rawTarget)))
    : 12;

  if (expense <= 0) {
    return {
      configured: false,
      outsideLiquidCashUsd: cash,
      monthlyExpenseUsd: 0,
      enoughTargetMonths: targetMonths,
      runwayMonths: null,
      status: 'unconfigured',
      progressPct: 0,
      label: '尚未設定月支出',
    };
  }

  const runwayMonths = Number((cash / expense).toFixed(1));
  const progressPct = Math.min(100, Math.round((runwayMonths / targetMonths) * 100));
  let status = 'safe';
  let label = '跑道充裕';
  if (runwayMonths < 6) {
    status = 'danger';
    label = '低於 6 個月安全線';
  } else if (runwayMonths < targetMonths) {
    status = 'caution';
    label = '建置中（未達目標月數）';
  }

  return {
    configured: true,
    outsideLiquidCashUsd: cash,
    monthlyExpenseUsd: expense,
    enoughTargetMonths: targetMonths,
    runwayMonths,
    status,
    progressPct,
    label,
  };
}

export function evaluateCrashLetterTrigger({ prices = {}, decision = null } = {}) {
  const btcSpot = Number(prices?.BTC?.price ?? decision?.coins?.BTC?.spot ?? 0);
  const ethSpot = Number(prices?.ETH?.price ?? decision?.coins?.ETH?.spot ?? 0);

  const btcDrawdownPct =
    Number.isFinite(btcSpot) && btcSpot > 0
      ? Number((((btcSpot - BTC_CYCLE_ATH) / BTC_CYCLE_ATH) * 100).toFixed(1))
      : null;
  const ethDrawdownPct =
    Number.isFinite(ethSpot) && ethSpot > 0
      ? Number((((ethSpot - ETH_CYCLE_ATH) / ETH_CYCLE_ATH) * 100).toFixed(1))
      : null;

  const isDeepCrash =
    (btcDrawdownPct !== null && btcDrawdownPct <= -60) ||
    (ethDrawdownPct !== null && ethDrawdownPct <= -60);
  const isModerateCrash =
    (btcDrawdownPct !== null && btcDrawdownPct <= -30) ||
    (ethDrawdownPct !== null && ethDrawdownPct <= -30);
  const isKnifeBreaker = decision?.regimeId === 'knife_circuit_breaker';

  const reasons = [];
  if (isKnifeBreaker) {
    reasons.push('觸發 3 規則急跌接飛刀熔斷（暫停近防低買）');
  }
  if (isDeepCrash) {
    const parts = [];
    if (btcDrawdownPct !== null && btcDrawdownPct <= -60) parts.push(`BTC ${btcDrawdownPct}%`);
    if (ethDrawdownPct !== null && ethDrawdownPct <= -60) parts.push(`ETH ${ethDrawdownPct}%`);
    reasons.push(`深水回撤 ≤ -60%（${parts.join(' / ')}）`);
  } else if (isModerateCrash) {
    const parts = [];
    if (btcDrawdownPct !== null && btcDrawdownPct <= -30) parts.push(`BTC ${btcDrawdownPct}%`);
    if (ethDrawdownPct !== null && ethDrawdownPct <= -30) parts.push(`ETH ${ethDrawdownPct}%`);
    reasons.push(`顯著回撤 ≤ -30%（${parts.join(' / ')}）`);
  }

  const active = isDeepCrash || isModerateCrash || isKnifeBreaker;
  const severity = isDeepCrash || isKnifeBreaker ? 'high' : isModerateCrash ? 'medium' : 'normal';

  return {
    active,
    severity,
    isDeepCrash,
    isModerateCrash,
    isKnifeBreaker,
    btcDrawdownPct,
    ethDrawdownPct,
    reasons,
  };
}

/**
 * Shared SSOT Zero Audit evaluator (used by both Web UI WealthLoopDrawer
 * and scripts/notify-wealth-loop.mjs 16:05 CST Telegram push).
 */
export function evaluateZeroAudit({ portfolio, decision, staleness, runway } = {}) {
  const reasons = [];
  const warnings = [];
  const liveCash = Number(portfolio?.binanceAvailableUsdt ?? decision?.liveAvailableCash ?? 0);
  const cashOk = Number.isFinite(liveCash) && liveCash >= DCA_RESERVE_USD;

  if (!cashOk) {
    reasons.push(`幣安可用現金低於 $${DCA_RESERVE_USD} U 定投續航防線`);
  }

  const macroCrossedOpen = Boolean(decision?.isCurrentRoundMacroAlert && Number(decision?.openCount || 0) > 0);
  const macroCaution = Boolean(
    decision?.isCurrentRoundMacroAlert ||
      decision?.currentRoundTier2Warning ||
      decision?.nextRoundMacroWarning
  );

  if (decision?.isCurrentRoundMacroAlert) {
    if (Number(decision?.openCount || 0) > 0) {
      reasons.push(`進行中雙幣鎖倉跨過 Tier-1 總經事件（${decision?.currentRoundMacroEvent?.title || 'Macro'}）`);
    } else {
      warnings.push(`Tier-1 總經事件鎖倉避險（${decision?.currentRoundMacroEvent?.title || 'Macro'}）`);
    }
  } else if (decision?.currentRoundTier2Warning || decision?.nextRoundMacroWarning) {
    warnings.push('雙幣處 15% 降載警戒模式');
  }

  if (decision?.regimeId === 'knife_circuit_breaker') {
    warnings.push('觸發急跌接飛刀熔斷（僅守現貨深水掛單）');
  }

  if (staleness?.isStale) {
    warnings.push('14 天內缺少未來 Tier-1 事件，總經行事曆將近過期');
  }

  const runwayConfigured = Boolean(runway?.configured);
  const runwayDanger = runwayConfigured && Number(runway.runwayMonths) < 3;
  const runwayCaution = runwayConfigured && Number(runway.runwayMonths) >= 3 && Number(runway.runwayMonths) < 6;
  if (runwayDanger) {
    warnings.push(`交易所外生活跑道僅 ${runway.runwayMonths} 個月（低於 3 個月紅線）`);
  } else if (runwayCaution) {
    warnings.push(`交易所外生活跑道 ${runway.runwayMonths} 個月（建議補至 6–12 個月）`);
  }

  const status = reasons.length > 0 ? 'P0_ALERT' : 'GREEN';
  const badge = status === 'P0_ALERT' ? '🚨 P0 阻斷警報' : '✅ GREEN';

  const checks = [
    {
      id: 'zero_leverage',
      label: '零高倍槓桿／零爆倉',
      status: 'pass',
      detail: '僅現貨 6 幣與 100% 擔保之 1D 雙幣理財',
    },
    {
      id: 'living_runway',
      label: '生活費隔離／自由跑道',
      status: !runwayConfigured ? 'neutral' : runwayDanger ? 'warn' : runwayCaution ? 'warn' : 'pass',
      detail: !runwayConfigured
        ? '尚未設定外帳現金與月支出（點下方填入估算）'
        : `${runway.runwayMonths} 個月 / 目標 ${runway.enoughTargetMonths} 個月`,
      isSensitive: runwayConfigured,
    },
    {
      id: 'dca_reserve',
      label: `幣安 $${DCA_RESERVE_USD} U 定投緩衝`,
      status: cashOk ? 'pass' : 'fail',
      detail: cashOk ? `緩衝充足（≥ $${DCA_RESERVE_USD} U）` : `低於 $${DCA_RESERVE_USD} U 防線，請暫停進攻開單`,
    },
    {
      id: 'macro_lock',
      label: 'Tier-1 總經鎖倉保護',
      status: macroCrossedOpen ? 'fail' : macroCaution || staleness?.isStale ? 'warn' : 'pass',
      detail: macroCrossedOpen
        ? `進行中鎖倉跨過 ${decision?.currentRoundMacroEvent?.title || 'Tier-1 事件'}`
        : decision?.isCurrentRoundMacroAlert
        ? `已觸發避險（${decision?.currentRoundMacroEvent?.title || 'Tier-1'}，預設 0% 空手）`
        : decision?.currentRoundTier2Warning || decision?.nextRoundMacroWarning
        ? '處於 15% 降載警戒模式'
        : staleness?.isStale
        ? '未來 14 天缺少 Tier-1 總經日曆，請盡快補齊'
        : '本輪鎖倉窗內無未防護之 Tier-1 事件',
    },
  ];

  return {
    status,
    badge,
    cashOk,
    liveCash,
    reasons,
    warnings,
    checks,
  };
}
