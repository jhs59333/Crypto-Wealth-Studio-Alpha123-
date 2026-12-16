import {
  COINS_CONFIG,
  CORRIDOR_THRESHOLDS,
  RADAR_EVENTS,
  SETTLED_DUAL_SEED_RECORDS,
} from '../data/marketSnapshot.js';
import { createDefaultDeepWaterOrders, reconcileSpotFillSeeds, recordCashFlow } from './portfolioStore.js';
import { computeDualMarketSignals } from './taMetrics.js';

export const DUAL_INVEST_STORAGE_KEY = 'cws_v17_dual_invest';
export const DUAL_INVEST_UPDATED_EVENT = 'cws-dual-invest-updated';

export const DUAL_SYMBOLS = ['BTC', 'ETH'];
export const BINANCE_FLEX_APR = 1.79;
export const DEFAULT_REFERENCE_APR = 150;
export const TENOR_DAYS = 1;
export const DAYS_PER_YEAR = 365;
export const ROUNDS_PER_MONTH = 30;
export const RECORDS_CAP = 200;
export const CST_OFFSET_MS = 8 * 3600 * 1000;

export const DCA_RESERVE_USD = 600;
export const MIN_ORDER_USD = 10;
export const MIN_SPLIT_COIN_USD = 40;
export const BTC_STRIKE_TICK = 250;
export const ETH_STRIKE_TICK = 5;

export const BTC_DEEP_WATER_LINE = 52650;
export const BTC_DEEP_WATER_TICK = 52750;
export const ETH_DEEP_WATER_LINES = [1558, 1360, 1160];
export const ETH_DEEP_WATER_TICKS = [1555, 1360, 1160];

export const NORMAL_DEPLOY_CAP_RATIO = 0.25;
export const CAUTION_DEPLOY_CAP_RATIO = 0.15;
export const DEEP_WATER_RESERVE_RATIO = 0.5;
export const LOW_REMAINING_GAP_RATIO = 0.15;
export const MIN_APR_LIMIT_BETTER_PCT = 25;
export const MIN_NET_INTEREST_USD = 0.5;
export const LAMBDA_BEAR_DEFAULT = 1.35;
export const EXERCISE_COOLDOWN_MS = 48 * 3600 * 1000;

export const MACRO_LOCK_BUFFER_MS = 2 * 3600 * 1000;
export const PRE_ROLLOVER_NOTIFY_MS = 10 * 60 * 1000; // 15:50 CST (10m before 16:00 CST)

const TIER1_MACRO_RE =
  /\b(FOMC|NFP|CPI|PCE|PPI)\b|最高級央行事件|一級就業催化劑|一級通膨催化劑|非農|通膨|利率決議|央行/i;
const TIER2_MACRO_RE =
  /\b(ISM|PMI|ADP|CLAIMS|RETAIL)\b|一級就業與服務業數據|初領失業金|失業金|服務業|製造業|零售銷售/i;
const ALPHA_EVENT_RE = /^alpha-|Alpha\s*競賽/i;
const LEGACY_8H_RE = /00:00–08:00|08:00–16:00|16:00–24:00|8H/i;
const sessionNotifiedEvents = new Set();

export function isLivePriceSource(src) {
  return Boolean(src && src !== 'baseline' && src !== 'cached');
}

export function claimNotificationSlot(eventKey) {
  if (!eventKey) return true;
  if (sessionNotifiedEvents.has(eventKey)) return false;
  sessionNotifiedEvents.add(eventKey);
  return true;
}

export function resetSessionNotificationClaims() {
  sessionNotifiedEvents.clear();
}

export const TIER_META = {
  conservative: {
    id: 'conservative',
    label: '-3.5% 防守',
    discountRate: 0.035,
    hintRange: { BTC: '30%–80%', ETH: '40%–95%' },
    defaultApr: { BTC: 65, ETH: 80 },
  },
  balanced: {
    id: 'balanced',
    label: '-1.8% 均衡',
    discountRate: 0.018,
    hintRange: { BTC: '120%–200%', ETH: '130%–220%' },
    defaultApr: { BTC: DEFAULT_REFERENCE_APR, ETH: DEFAULT_REFERENCE_APR },
  },
  aggressive: {
    id: 'aggressive',
    label: '-1.0% 積極',
    discountRate: 0.01,
    hintRange: { BTC: '180%–260%', ETH: '190%–280%' },
    defaultApr: { BTC: 210, ETH: 220 },
  },
  deepwater: {
    id: 'deepwater',
    label: '深水線',
    discountRate: null,
    hintRange: { BTC: '3%–15%', ETH: '3%–18%' },
    defaultApr: { BTC: 8, ETH: 10 },
  },
};

export function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function floor2(n) {
  return Math.floor((Number(n) || 0) * 100) / 100;
}

export function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function getTickSize(sym) {
  return String(sym).toUpperCase() === 'BTC' ? BTC_STRIKE_TICK : ETH_STRIKE_TICK;
}

export function floorToTick(val, tick) {
  const num = Number(val);
  const t = Number(tick);
  if (!Number.isFinite(num) || num <= 0 || !Number.isFinite(t) || t <= 0) return 0;
  return Math.floor(Number(num.toFixed(6)) / t) * t;
}

export function ceilToTick(val, tick) {
  const num = Number(val);
  const t = Number(tick);
  if (!Number.isFinite(num) || num <= 0 || !Number.isFinite(t) || t <= 0) return 0;
  return Math.ceil(Number(num.toFixed(6)) / t) * t;
}

export function roundPrice(sym, val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return sym === 'BTC' ? Math.round(num) : round2(num);
}

export function ensureBuyLowStrike(candidateVal, spot, tick, sym = 'BTC') {
  const safeSpot = Number(spot);
  const t = Number(tick) || getTickSize(sym);
  if (!Number.isFinite(safeSpot) || safeSpot <= 0) {
    return floorToTick(candidateVal, t);
  }
  let strike = floorToTick(candidateVal, t);
  if (strike >= safeSpot) {
    strike = floorToTick(safeSpot * 0.99, t);
  }
  if (strike >= safeSpot && strike > t) {
    strike = floorToTick(safeSpot - 0.0001, t);
  }
  if (strike <= 0 || strike >= safeSpot) {
    return roundPrice(sym, safeSpot * 0.99);
  }
  return strike;
}

export function formatDurationHms(diffMs) {
  const safe = Math.max(0, Math.floor(diffMs / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function classifyEntryWindowCst(taipeiDate, isBeforeToday16, remainingToTargetMs) {
  const hh = taipeiDate.getUTCHours();
  const mm = taipeiDate.getUTCMinutes();
  const minsOfDay = hh * 60 + mm;
  const hoursRemaining = Number((remainingToTargetMs / 3600000).toFixed(2));

  if (isBeforeToday16) {
    return {
      id: 'extended_lock',
      label: '跨夜長鎖倉窗 (00:00–15:59)',
      badgeTone: 'warning',
      hoursRemaining,
      note: `已過昨夜 23:59 CST 截單；若現在開單實際鎖倉約 ${hoursRemaining.toFixed(1)} 小時（> 24H），建議等今日 16:00 後再開或由 √τ 自動拓寬刻度。`,
    };
  }
  if (minsOfDay >= 22 * 60 + 30 && minsOfDay <= 23 * 60 + 45) {
    return {
      id: 'golden',
      label: '黃金進場窗 (22:30–23:45 CST)',
      badgeTone: 'positive',
      hoursRemaining,
      note: `已避開 21:30 美國數據與 22:30 美股開盤首小時插針，趕在 23:59 截單前僅承險約 ${hoursRemaining.toFixed(1)} 小時領滿 1 天息。`,
    };
  }
  if (minsOfDay > 23 * 60 + 45) {
    return {
      id: 'cutoff_soon',
      label: '即將截單 (23:46–23:59 CST)',
      badgeTone: 'warning',
      hoursRemaining,
      note: `距離幣安 23:59 CST 截單僅剩數分鐘，實際承險約 ${hoursRemaining.toFixed(1)} 小時，請確認幣安實盤 APR 再送出。`,
    };
  }
  return {
    id: 'standard',
    label: '常態新輪窗 (16:00–22:29 CST)',
    badgeTone: 'info',
    hoursRemaining,
    note: `距離明日 16:00 結算約 ${hoursRemaining.toFixed(1)} 小時；若今晚有美盤數據或非急單，可優先等到 22:30–23:45 CST 黃金窗再開。`,
  };
}

/**
 * Binance Dual Investment 1-Day Settlement Engine (16:00 CST daily, 23:59 CST cutoff awareness)
 */
export function getDailySettlementSlot(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const taipeiMs = safeNow + CST_OFFSET_MS;
  const taipeiDate = new Date(taipeiMs);
  const y = taipeiDate.getUTCFullYear();
  const m = taipeiDate.getUTCMonth();
  const d = taipeiDate.getUTCDate();

  const todayDateKey = taipeiDate.toISOString().slice(0, 10);
  const yesterday16Ms = Date.UTC(y, m, d - 1, 16, 0, 0, 0) - CST_OFFSET_MS;
  const today16Ms = Date.UTC(y, m, d, 16, 0, 0, 0) - CST_OFFSET_MS;

  const tomorrow16Taipei = new Date(Date.UTC(y, m, d + 1, 16, 0, 0, 0));
  const tomorrowDateKey = tomorrow16Taipei.toISOString().slice(0, 10);
  const tomorrow16Ms = tomorrow16Taipei.getTime() - CST_OFFSET_MS;

  const dayAfter16Taipei = new Date(Date.UTC(y, m, d + 2, 16, 0, 0, 0));
  const dayAfterDateKey = dayAfter16Taipei.toISOString().slice(0, 10);
  const dayAfter16Ms = dayAfter16Taipei.getTime() - CST_OFFSET_MS;

  const isBeforeToday16 = safeNow < today16Ms;

  const cycleDateKey = isBeforeToday16 ? todayDateKey : tomorrowDateKey;
  const activeSettlementMs = isBeforeToday16 ? today16Ms : tomorrow16Ms;
  const activeStartMs = isBeforeToday16 ? yesterday16Ms : today16Ms;
  const activeRemainingMs = Math.max(0, activeSettlementMs - safeNow);
  const activeElapsedMs = Math.max(0, safeNow - activeStartMs);
  const activeNodeLabel = `${cycleDateKey} 16:00 CST`;
  const activeCountdownLabel = isBeforeToday16
    ? '距離今日 16:00 CST 結算'
    : '距離明日 16:00 CST 結算';

  const targetSettlementDateKey = tomorrowDateKey;
  const targetSettlementMs = tomorrow16Ms;
  const targetSettlementLabel = `${targetSettlementDateKey} 16:00 CST`;
  const targetSettlementDisplay = `${targetSettlementLabel} · 1 天期`;
  const subscribableHint = isBeforeToday16
    ? '明日 16:00 CST 結算（1 天期）'
    : '明日 16:00 CST 結算（1 天期新輪次）';

  const nextRoundSettlementDateKey = dayAfterDateKey;
  const nextRoundSettlementMs = dayAfter16Ms;
  const nextRoundSettlementLabel = `${nextRoundSettlementDateKey} 16:00 CST`;

  const remainingToTargetMs = Math.max(0, targetSettlementMs - safeNow);
  const tauDays = Number(clamp(remainingToTargetMs / (24 * 3600 * 1000), 0.5, 1.75).toFixed(4));
  const entryWindow = classifyEntryWindowCst(taipeiDate, isBeforeToday16, remainingToTargetMs);

  return {
    todayDateKey,
    isBeforeToday16,
    cycleDateKey,
    activeSettlementMs,
    activeStartMs,
    activeRemainingMs,
    activeElapsedMs,
    activeNodeLabel,
    activeCountdownLabel,
    countdownText: formatDurationHms(activeRemainingMs),
    targetSettlementDateKey,
    targetSettlementMs,
    targetSettlementIso: new Date(targetSettlementMs).toISOString(),
    targetSettlementLabel,
    targetSettlementDisplay,
    subscribableHint,
    nextRoundSettlementDateKey,
    nextRoundSettlementMs,
    nextRoundSettlementLabel,
    remainingToTargetMs,
    tauDays,
    entryWindow,
    tenorDays: TENOR_DAYS,
    lockWindowEndMs: targetSettlementMs + MACRO_LOCK_BUFFER_MS,
    nextRoundLockWindowEndMs: nextRoundSettlementMs + MACRO_LOCK_BUFFER_MS,
  };
}

/**
 * Classifies macro radar events:
 * - 1: Tier-1 (FOMC / NFP / CPI / PCE / PPI) -> triggers 0% NO-TRADE when inside lock-in window
 * - 2: Tier-2 (ISM / PMI / ADP / Initial Claims / Retail) -> triggers caution downsize + US-session delay advisory
 * - 0: Non-macro (e.g., Alpha trading competition deadlines)
 */
export function classifyMacroEventTier(ev) {
  if (!ev || typeof ev !== 'object') return 0;
  const id = String(ev.id || '');
  const level = String(ev.level || '');
  const title = String(ev.title || '');
  if (ALPHA_EVENT_RE.test(id) || ALPHA_EVENT_RE.test(level)) return 0;

  const haystack = `${id} ${title} ${level}`;
  if (
    level === '最高級央行事件' ||
    level === '一級就業催化劑' ||
    level === '一級通膨催化劑' ||
    TIER1_MACRO_RE.test(haystack)
  ) {
    return 1;
  }
  if (TIER2_MACRO_RE.test(haystack)) {
    return 2;
  }
  return 0;
}

export function isMajorMacroEvent(ev) {
  return classifyMacroEventTier(ev) > 0;
}

function formatTwTime(evMs) {
  return new Date(evMs).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function buildMacroSnapshot(ev, evMs, safeNow, tier) {
  const diffMs = evMs - safeNow;
  const hoursAway = diffMs <= 0 ? 0 : diffMs / 3600000;
  return {
    ...ev,
    tier,
    evMs,
    diffMs,
    hoursAway,
    isActive: diffMs <= 0,
    countdownText: diffMs <= 0 ? '進行中（高波動窗口）' : formatDurationHms(diffMs),
    twTime: formatTwTime(evMs),
  };
}

export function getNextMajorMacroEvent(radarEvents = RADAR_EVENTS, nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const candidates = [];
  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    const tier = classifyMacroEventTier(ev);
    if (tier === 0) continue;
    const evMs = Date.parse(ev.targetIso);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - safeNow;
    if (diffMs <= -MACRO_LOCK_BUFFER_MS) continue;
    candidates.push(buildMacroSnapshot(ev, evMs, safeNow, tier));
  }
  candidates.sort((a, b) => a.diffMs - b.diffMs);
  return candidates[0] || null;
}

/**
 * Lock-window macro evaluation (`[now, targetSettlement16:00 + 2H]`):
 * - Tier-1 inside [now - 2H, targetSettlement + 2H] -> `currentRoundTier1` (`0% NO-TRADE` default)
 * - Tier-2 inside [now - 2H, targetSettlement + 2H] -> `currentRoundTier2` (15% downsize + delay advisory)
 * - Tier-1 inside (targetSettlement + 2H, nextRoundSettlement + 2H] -> `nextRoundTier1` (15% downsize + yellow next-round warning)
 */
export function evaluateMacroLockWindow(radarEvents = RADAR_EVENTS, slot, nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const lockEndMs = slot.lockWindowEndMs;
  const nextRoundEndMs = slot.nextRoundLockWindowEndMs;

  const currentTier1 = [];
  const currentTier2 = [];
  const nextTier1 = [];
  const allUpcoming = [];

  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    const tier = classifyMacroEventTier(ev);
    if (tier === 0) continue;
    const evMs = Date.parse(ev.targetIso);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - safeNow;
    if (diffMs <= -MACRO_LOCK_BUFFER_MS) continue;

    const snap = buildMacroSnapshot(ev, evMs, safeNow, tier);
    allUpcoming.push(snap);

    if (evMs > safeNow - MACRO_LOCK_BUFFER_MS && evMs <= lockEndMs) {
      if (tier === 1) currentTier1.push(snap);
      else currentTier2.push(snap);
    } else if (evMs > lockEndMs && evMs <= nextRoundEndMs && tier === 1) {
      nextTier1.push(snap);
    }
  }

  currentTier1.sort((a, b) => a.evMs - b.evMs);
  currentTier2.sort((a, b) => a.evMs - b.evMs);
  nextTier1.sort((a, b) => a.evMs - b.evMs);
  allUpcoming.sort((a, b) => a.evMs - b.evMs);

  const currentRoundTier1 = currentTier1[0] || null;
  const currentRoundTier2 = currentTier2[0] || null;
  const nextRoundTier1 = nextTier1[0] || null;

  return {
    currentRoundTier1,
    currentRoundTier2,
    nextRoundTier1,
    currentRoundAlert: currentRoundTier1,
    currentRoundTier2Warning: currentRoundTier2,
    nextRoundWarning: currentRoundTier1 ? null : nextRoundTier1,
    nextMacro: allUpcoming[0] || null,
  };
}

/**
 * Standard Normal CDF via Abramowitz-Stegun (max error < 7.5e-8). Pure JS, zero dependencies.
 */
export function normalCdf(x) {
  const z = Number(x);
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const absX = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
    Math.exp(-absX * absX);
  const erf = 1 - poly;
  return 0.5 * (1 + sign * erf);
}

/**
 * Computes minimum fair APR (`minFairApr`) compensating left-tail downside risk of a 1D cash-secured put
 * with bear-market negative skewness multiplier `lambdaBear` (default 1.35).
 */
export function computeMinFairApr({
  spot,
  strikePrice,
  sigmaEffPct,
  tauDays = 1,
  lambdaBear = LAMBDA_BEAR_DEFAULT,
} = {}) {
  const s = Number(spot);
  const k = Number(strikePrice);
  const sigmaEff = Number(sigmaEffPct);
  const tau = clamp(tauDays, 0.5, 1.75);
  const lambda = Number.isFinite(Number(lambdaBear)) && Number(lambdaBear) > 0 ? Number(lambdaBear) : LAMBDA_BEAR_DEFAULT;

  if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(k) || k <= 0 || k >= s) {
    return { minFairAprPct: 0, impliedExerciseProbPct: 0, sigma1dPct: 0, zScore: 0 };
  }

  const sigma1dPct = Math.max(0.8, (Number.isFinite(sigmaEff) && sigmaEff > 0 ? sigmaEff : 3.0) * 0.8);
  const sigma1d = sigma1dPct / 100;
  const volTau = sigma1d * Math.sqrt(tau);
  const d = (s - k) / s;
  const z = d / volTau;
  const pdf = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  const pExercise = normalCdf(-z);
  const yFair = Math.max(0, volTau * pdf - d * pExercise);
  const minFairAprPct = round2(Math.max(5, lambda * yFair * (DAYS_PER_YEAR / tau) * 100));

  return {
    minFairAprPct,
    impliedExerciseProbPct: round2(pExercise * 100),
    sigma1dPct: round2(sigma1dPct),
    zScore: round2(z),
  };
}

/**
 * Evaluates whether Binance's offered APR justifies locking liquidity & 15:30–16:00 TWAP risk.
 */
export function evaluateAprEdge({
  aprPct = DEFAULT_REFERENCE_APR,
  principalUsd = 0,
  minFairAprPct = 0,
  tenorDays = TENOR_DAYS,
} = {}) {
  const apr = Number.isFinite(Number(aprPct)) && Number(aprPct) >= 0 ? Number(aprPct) : 0;
  const principal = Math.max(0, Number(principalUsd) || 0);
  const t = Number.isFinite(Number(tenorDays)) && Number(tenorDays) > 0 ? Number(tenorDays) : TENOR_DAYS;
  const estInterestUsd = round2(principal * (apr / 100) * (t / DAYS_PER_YEAR));

  if (apr < MIN_APR_LIMIT_BETTER_PCT || (principal >= MIN_ORDER_USD && estInterestUsd < MIN_NET_INTEREST_USD)) {
    return {
      status: 'low_yield_limit_better',
      label: '建議改掛現貨限價單＋活期',
      tone: 'warning',
      aprPct: apr,
      estInterestUsd,
      minFairAprPct,
      message: `APR ${apr.toFixed(1)}% 過低（實領約 $${estInterestUsd.toFixed(2)}），且雙幣只看 15:30–16:00 均價容易漏接盤中插針；直接留現貨深水限價單＋活期更划算。`,
    };
  }

  if (minFairAprPct > 0 && apr < minFairAprPct) {
    return {
      status: 'negative_ev',
      label: '負期望值（息不夠補風險）',
      tone: 'negative',
      aprPct: apr,
      estInterestUsd,
      minFairAprPct,
      message: `實盤 APR ${apr.toFixed(1)}% 低於最低合理門檻 ${minFairAprPct.toFixed(1)}%（未補償熊市尾部波動），建議跳過或退遠一檔。`,
    };
  }

  return {
    status: 'fair_ev',
    label: '正期望值（可申購）',
    tone: 'positive',
    aprPct: apr,
    estInterestUsd,
    minFairAprPct,
    message: `APR ${apr.toFixed(1)}% 高於公平風險補償門檻 ${minFairAprPct.toFixed(1)}%，期望值合理。`,
  };
}

/**
 * 3-Rule High-SNR Falling-Knife Circuit Breaker (replaces legacy `oversold_dip`).
 */
export function evaluateFallingKnife({ sym, change24h = 0, signal = null } = {}) {
  const s = String(sym || 'BTC').toUpperCase();
  const chg24 = Number.isFinite(Number(change24h)) ? Number(change24h) : 0;
  const reasons = [];

  const c1h = signal?.change1hPct;
  const dd4hAtr = signal?.drawdown4hAtr;
  const pos24 = signal?.position24h;

  const h1Thresh = s === 'BTC' ? -1.5 : -2.0;
  const d24ExtremeThresh = s === 'BTC' ? -4.5 : -6.0;

  if (Number.isFinite(c1h) && c1h <= h1Thresh) {
    reasons.push(`1H 急殺 ${c1h.toFixed(2)}%（≤ ${h1Thresh}%）`);
  } else if (Number.isFinite(dd4hAtr) && dd4hAtr >= 1.5) {
    reasons.push(`4H 高點回撤達 ${dd4hAtr.toFixed(2)}×ATR`);
  }

  if (Number.isFinite(pos24) && pos24 < 0.20 && chg24 <= -2.5) {
    reasons.push(`24H 貼底陰跌（區間位置 ${(pos24 * 100).toFixed(0)}% 且跌幅 ${chg24.toFixed(2)}%）`);
  }

  if (chg24 <= d24ExtremeThresh) {
    reasons.push(`單日極端重挫 ${chg24.toFixed(2)}%（≤ ${d24ExtremeThresh}%）`);
  }

  return {
    symbol: s,
    triggered: reasons.length > 0,
    contagionFromBtc: false,
    reasons,
  };
}

/**
 * Parse a Dual Investment settlementTime (`YYYY-MM-DD HH:mm CST`) or fallback `dateKey` (`YYYY-MM-DD`)
 * strictly in UTC+8 (CST_OFFSET_MS), avoiding JS `Date.parse('... CST')` US Central UTC-6 shift.
 */
export function parseSettlementTimeMs(settlementTime, dateKey = '') {
  const raw = String(settlementTime || '').trim();
  const cstMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*CST\b/i.exec(
    raw
  );
  if (cstMatch) {
    const [, y, m, d, hh, mm, ss] = cstMatch;
    return (
      Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss || 0), 0) -
      CST_OFFSET_MS
    );
  }
  const localMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (localMatch) {
    const [, y, m, d, hh, mm, ss] = localMatch;
    return (
      Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss || 0), 0) -
      CST_OFFSET_MS
    );
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const isoMs = Date.parse(raw);
    if (Number.isFinite(isoMs)) return isoMs;
  }
  const rawDateMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
  if (rawDateMatch) {
    const [, y, m, d] = rawDateMatch;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), 16, 0, 0, 0) - CST_OFFSET_MS;
  }
  const dkMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(dateKey || '').trim());
  if (dkMatch) {
    const [, y, m, d] = dkMatch;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), 16, 0, 0, 0) - CST_OFFSET_MS;
  }
  return NaN;
}

export function getOpenDualInvestSummary(openRecords = [], nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const list = Array.isArray(openRecords) ? openRecords.filter((r) => r && r.outcome === 'open') : [];
  let openLockedUsd = 0;
  const openPotentialQtyBySym = { BTC: 0, ETH: 0 };
  const dueRecords = [];

  for (const r of list) {
    const p = Math.max(0, Number(r.principalUsd) || 0);
    const sym = String(r.symbol || '').toUpperCase();
    const isSellHigh = String(r.side || '').trim().toLowerCase() === 'sell_high';
    if (!isSellHigh) {
      openLockedUsd += p;
      if (sym === 'BTC' || sym === 'ETH') {
        const qty =
          Number(r.acquiredQty) > 0
            ? Number(r.acquiredQty)
            : r.targetPrice > 0
            ? (p + Number(r.earnedInterestUsd || 0)) / Number(r.targetPrice)
            : 0;
        openPotentialQtyBySym[sym] += qty;
      }
    }

    const settleMs = parseSettlementTimeMs(r.settlementTime, r.dateKey);
    if (Number.isFinite(settleMs) && safeNow >= settleMs) {
      const settlementDate = new Date(settleMs + CST_OFFSET_MS).toISOString().slice(0, 10);
      dueRecords.push({ id: r.id, symbol: sym, settlementDate, settleMs });
    }
  }

  return {
    openCount: list.length,
    openLockedUsd: round2(openLockedUsd),
    openPotentialQtyBySym: {
      BTC: Number(openPotentialQtyBySym.BTC.toFixed(8)),
      ETH: Number(openPotentialQtyBySym.ETH.toFixed(8)),
    },
    dueRecords,
    dueNowCount: dueRecords.length,
  };
}

export function computeSellHighGuard({ sym, spot = 0, avgPrice = 0, lastExercisedEffectivePrice = 0 } = {}) {
  const s = String(sym || 'BTC').toUpperCase();
  const tick = getTickSize(s);
  const avg = Math.max(0, Number(avgPrice) || 0);
  const lastEx = Math.max(0, Number(lastExercisedEffectivePrice) || 0);
  const costFloorPrice = Math.max(avg, lastEx);
  const minSellHighStrike = costFloorPrice > 0 ? ceilToTick(costFloorPrice * 1.005, tick) : 0;
  const curSpot = Math.max(0, Number(spot) || 0);
  const belowFloorPct =
    costFloorPrice > 0 && curSpot > 0 ? round2(((curSpot - costFloorPrice) / costFloorPrice) * 100) : 0;
  const isUnlocked = costFloorPrice > 0 && curSpot >= costFloorPrice * 1.005;

  const baseAnchor = Math.max(curSpot, costFloorPrice);
  const suggestedNearStrike =
    baseAnchor > 0
      ? Math.max(minSellHighStrike, ceilToTick(Math.max(curSpot * 1.03, costFloorPrice * 1.015), tick))
      : 0;
  const suggestedFarStrike =
    baseAnchor > 0
      ? Math.max(
          suggestedNearStrike + tick,
          ceilToTick(Math.max(curSpot * 1.06, costFloorPrice * 1.05), tick)
        )
      : 0;

  return {
    symbol: s,
    costFloorPrice: roundPrice(s, costFloorPrice),
    minSellHighStrike,
    suggestedNearStrike,
    suggestedFarStrike,
    belowFloorPct,
    isUnlocked,
    reason:
      costFloorPrice <= 0
        ? '尚無持倉均價資料'
        : isUnlocked
        ? `現價已站上成本保護線 (${fmtUsdText(s, costFloorPrice)})，高賣最低安全檔位 ${fmtUsdText(s, minSellHighStrike)}`
        : `現價低於持倉均價 ${Math.abs(belowFloorPct).toFixed(2)}%（高賣地板 ${fmtUsdText(s, minSellHighStrike)}），嚴禁虧本賣飛`,
  };
}

export function getPostExerciseStatus(allRecords = [], sym, nowMs = Date.now(), portfolio = null) {
  const s = String(sym || 'BTC').toUpperCase();
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const list = Array.isArray(allRecords) ? allRecords : [];
  const exercised = list
    .filter((r) => r && String(r.symbol || '').toUpperCase() === s && r.outcome === 'exercised')
    .map((r) => {
      const ts = Date.parse(r.settledAt || r.openedAt || '');
      return {
        ...r,
        settledMs: Number.isFinite(ts) ? ts : 0,
      };
    })
    .filter((r) => r.settledMs > 0)
    .sort((a, b) => b.settledMs - a.settledMs);

  const latest = exercised[0] || null;
  const elapsedMs = latest ? Math.max(0, safeNow - latest.settledMs) : Infinity;
  const inCooldown48h = Boolean(latest && elapsedMs < EXERCISE_COOLDOWN_MS);
  const hoursRemainingCooldown = inCooldown48h
    ? Number(((EXERCISE_COOLDOWN_MS - elapsedMs) / 3600000).toFixed(1))
    : 0;
  const avgPrice = Number(portfolio?.positions?.[s]?.avgPrice || 0);
  const lastExercisedEffectivePrice = Number(latest?.effectiveEntryPrice || latest?.targetPrice || 0);

  return {
    symbol: s,
    inCooldown48h,
    hoursRemainingCooldown,
    lastExercisedAt: latest?.settledAt || '',
    lastExercisedTargetPrice: Number(latest?.targetPrice || 0),
    lastExercisedEffectivePrice,
    avgPrice,
  };
}

export function computeUnfilledDeepWaterUsd(portfolio) {
  const filledMap = portfolio?.realFilledOrderIds || {};
  const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  let sum = 0;
  for (const o of orders) {
    if (!o) continue;
    const sym = String(o.symbol || '').toUpperCase();
    const exchange = String(o.exchange || (sym === 'BTC' || sym === 'ETH' || sym === 'ADA' ? 'binance' : 'okx')).toLowerCase();
    if (exchange !== 'binance' || (sym !== 'BTC' && sym !== 'ETH')) continue;
    if (filledMap[o.id]) continue;
    sum += (Number(o.limitPrice) || 0) * (Number(o.qty) || 0);
  }
  return round2(sum);
}

/**
 * Evaluates Binance settlement using 15:30–16:00 CST 30-min TWAP price vs strike.
 */
export function evaluateTwapSettlement(record, twapData) {
  if (!record || !twapData || !twapData.ok || !Number.isFinite(Number(twapData.twapPrice))) {
    return null;
  }
  const twapPrice = Number(twapData.twapPrice);
  const strike = Number(record.targetPrice || 0);
  const suggestedOutcome = twapPrice <= strike ? 'exercised' : 'interest';
  const diffPct = strike > 0 ? round2(((twapPrice - strike) / strike) * 100) : 0;
  return {
    recordId: record.id,
    symbol: record.symbol,
    settlementDate: twapData.settlementDate,
    twapPrice,
    minPrice: Number(twapData.minPrice || twapPrice),
    maxPrice: Number(twapData.maxPrice || twapPrice),
    candleCount: Number(twapData.candleCount || 0),
    provider: twapData.provider || 'Public',
    suggestedOutcome,
    diffPct,
    label:
      suggestedOutcome === 'exercised'
        ? `15:30–16:00 均價 ${fmtUsdText(record.symbol, twapPrice)} ≤ 目標價（預判已行權接幣）`
        : `15:30–16:00 均價 ${fmtUsdText(record.symbol, twapPrice)} > 目標價（預判未行權賺息）`,
  };
}

function getFallbackCoinMeta(sym) {
  const found = COINS_CONFIG.find((c) => c.symbol === sym);
  return {
    price: Number(found?.fallbackPrice || 0),
    change24h: Number(found?.fallbackChange24h || 0),
  };
}

function isEthDeepWaterLineFilled(linePrice, ethSpot, portfolio) {
  if (ethSpot > 0 && ethSpot <= linePrice) return true;
  const filledMap = portfolio?.realFilledOrderIds || {};
  const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  for (const order of orders) {
    if (!order || String(order.symbol || '').toUpperCase() !== 'ETH') continue;
    if (Math.abs(Number(order.limitPrice) - linePrice) <= 5 && filledMap[order.id]) {
      return true;
    }
  }
  if (linePrice === 1558 && filledMap['eth-deep-1']) return true;
  if (linePrice === 1360 && filledMap['eth-deep-2']) return true;
  if (linePrice === 1160 && filledMap['eth-deep-3']) return true;
  return false;
}

function resolveEthDeepWaterTarget(ethSpot, portfolio) {
  const filledMap = portfolio?.realFilledOrderIds || {};
  const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  const ethOrders = orders.filter(
    (order) => order && String(order.symbol || '').toUpperCase() === 'ETH' && Number(order.limitPrice) > 0
  );

  // Dynamically derive the highest active unfilled ETH deep-water anchor below live spot
  const activeBelowSpot = ethOrders
    .filter((order) => !filledMap[order.id] && Number(order.limitPrice) < ethSpot)
    .sort((a, b) => Number(b.limitPrice) - Number(a.limitPrice));

  if (activeBelowSpot.length > 0) {
    const bestOrder = activeBelowSpot[0];
    const line = Number(bestOrder.limitPrice);
    const tick = ensureBuyLowStrike(line, ethSpot, ETH_STRIKE_TICK, 'ETH');
    return {
      line,
      tick,
      label: bestOrder.label ? `${fmtUsdText('ETH', tick)}（對齊 ${bestOrder.label}）` : `${fmtUsdText('ETH', tick)} 深水掛單`,
    };
  }

  // Fallback for synthetic/legacy test portfolios without explicit deepWaterOrders
  if (ethOrders.length === 0) {
    if (!isEthDeepWaterLineFilled(1558, ethSpot, portfolio) && ethSpot > 1558) {
      return { line: 1558, tick: 1555, label: '$1,555（對齊 $1,558 第一槍）' };
    }
    if (!isEthDeepWaterLineFilled(1360, ethSpot, portfolio) && ethSpot > 1360) {
      return { line: 1360, tick: 1360, label: '$1,360 第二槍' };
    }
    if (!isEthDeepWaterLineFilled(1160, ethSpot, portfolio) && ethSpot > 1160) {
      return { line: 1160, tick: 1160, label: '$1,160 第三槍' };
    }
  }

  const fallbackTick = ensureBuyLowStrike(ethSpot * 0.95, ethSpot, ETH_STRIKE_TICK, 'ETH');
  return {
    line: fallbackTick,
    tick: fallbackTick,
    label: `現價已低於深水防線，順延 ${fmtUsdText('ETH', fallbackTick)}`,
  };
}

function fmtUsdText(sym, val) {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: sym === 'BTC' ? 0 : 2,
    maximumFractionDigits: sym === 'BTC' ? 0 : 2,
  })}`;
}

function resolveWickAwareStrike({ spot, targetDiscountFrac, sym, low7d, deepLine }) {
  const tick = getTickSize(sym);
  let candidate = spot * (1 - targetDiscountFrac);
  const anchors = [low7d, deepLine].filter((v) => Number.isFinite(v) && v > 0 && v < spot);
  for (const anchor of anchors) {
    // Avoid clustering right on or ≤1.5% above obvious liquidity sweep levels
    if (candidate >= anchor * 0.995 && candidate <= anchor * 1.015) {
      candidate = Math.min(candidate, anchor - tick);
    }
  }
  return ensureBuyLowStrike(candidate, spot, tick, sym);
}

/**
 * Precision 1-Day Dual Investment Decision Engine (BTC & ETH ONLY).
 */
export function computeDailyDualDecision({
  prices,
  portfolio,
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
  ethUseDeepWater = false,
  customAprs = {},
  marketSignals = {},
  openRecords = [],
  allRecords = [],
  allowTier1DeepOverride = false,
  allowLowGapDeepOverride = false,
} = {}) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const slot = getDailySettlementSlot(safeNow);

  const btcFallback = getFallbackCoinMeta('BTC');
  const ethFallback = getFallbackCoinMeta('ETH');

  const btcSpot = Number(prices?.BTC?.price) > 0 ? Number(prices.BTC.price) : btcFallback.price;
  const ethSpot = Number(prices?.ETH?.price) > 0 ? Number(prices.ETH.price) : ethFallback.price;
  const btcChange24h = Number.isFinite(Number(prices?.BTC?.change24h))
    ? Number(prices.BTC.change24h)
    : btcFallback.change24h;
  const ethChange24h = Number.isFinite(Number(prices?.ETH?.change24h))
    ? Number(prices.ETH.change24h)
    : ethFallback.change24h;

  const btcSource = prices?.BTC?.source || 'baseline';
  const ethSource = prices?.ETH?.source || 'baseline';
  const priceSource =
    isLivePriceSource(btcSource) && isLivePriceSource(ethSource)
      ? btcSource
      : btcSource === 'cached' || ethSource === 'cached'
      ? 'cached'
      : 'baseline';

  const resolvedSignals = {
    BTC:
      marketSignals?.BTC && Number.isFinite(Number(marketSignals.BTC.sigmaEffPct))
        ? marketSignals.BTC
        : computeDualMarketSignals({}, prices?.BTC || { price: btcSpot, change24h: btcChange24h }, 'BTC'),
    ETH:
      marketSignals?.ETH && Number.isFinite(Number(marketSignals.ETH.sigmaEffPct))
        ? marketSignals.ETH
        : computeDualMarketSignals({}, prices?.ETH || { price: ethSpot, change24h: ethChange24h }, 'ETH'),
  };

  const mergedAllRecords = Array.isArray(allRecords) && allRecords.length > 0 ? allRecords : openRecords;
  const resolvedOpenRecords =
    Array.isArray(openRecords) && openRecords.length > 0
      ? openRecords.filter((r) => r && r.outcome === 'open')
      : (mergedAllRecords || []).filter((r) => r && r.outcome === 'open');

  const openSummary = getOpenDualInvestSummary(resolvedOpenRecords, safeNow);
  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);
  const unfilledDeepWaterUsd = computeUnfilledDeepWaterUsd(portfolio);
  const deepWaterReserveUsd = floor2(unfilledDeepWaterUsd * DEEP_WATER_RESERVE_RATIO);
  const freeCashBeforeDeepWater = Math.max(
    0,
    floor2(liveAvailableCash - openSummary.openLockedUsd - DCA_RESERVE_USD)
  );
  const freeCashStandard = Math.max(0, floor2(freeCashBeforeDeepWater - deepWaterReserveUsd));

  const btcPos = portfolio?.positions?.BTC || {};
  const ethPos = portfolio?.positions?.ETH || {};
  const btcTargetQty = Number(btcPos.target) > 0 ? Number(btcPos.target) : 0;
  const ethTargetQty = Number(ethPos.target) > 0 ? Number(ethPos.target) : 0;
  const btcGapQty =
    btcTargetQty > 0
      ? Math.max(0, Number((btcTargetQty - Number(btcPos.held || 0) - openSummary.openPotentialQtyBySym.BTC).toFixed(8)))
      : 0;
  const ethGapQty =
    ethTargetQty > 0
      ? Math.max(0, Number((ethTargetQty - Number(ethPos.held || 0) - openSummary.openPotentialQtyBySym.ETH).toFixed(8)))
      : 0;
  const btcLowGapGuard = btcTargetQty > 0 && btcGapQty / btcTargetQty < LOW_REMAINING_GAP_RATIO;
  const ethLowGapGuard = ethTargetQty > 0 && ethGapQty / ethTargetQty < LOW_REMAINING_GAP_RATIO;

  const ethDeepTarget = resolveEthDeepWaterTarget(ethSpot, portfolio);
  const macroStatus = evaluateMacroLockWindow(radarEvents, slot, safeNow);
  const currentTier1 = macroStatus.currentRoundTier1;
  const currentTier2 = macroStatus.currentRoundTier2;
  const nextRoundMacroWarning = macroStatus.nextRoundWarning;
  const nextMacro = macroStatus.nextMacro;

  const btcKnifeRaw = evaluateFallingKnife({
    sym: 'BTC',
    change24h: btcChange24h,
    signal: resolvedSignals.BTC,
  });
  const ethKnifeRaw = evaluateFallingKnife({
    sym: 'ETH',
    change24h: ethChange24h,
    signal: resolvedSignals.ETH,
  });
  const knifeBySym = {
    BTC: btcKnifeRaw,
    ETH: btcKnifeRaw.triggered
      ? {
          symbol: 'ETH',
          triggered: true,
          contagionFromBtc: !ethKnifeRaw.triggered,
          reasons: [
            ...ethKnifeRaw.reasons,
            'BTC 觸發急跌熔斷（單向連坐鎖定 ETH）',
          ],
        }
      : ethKnifeRaw,
  };

  const postExercise = {
    BTC: getPostExerciseStatus(mergedAllRecords, 'BTC', safeNow, portfolio),
    ETH: getPostExerciseStatus(mergedAllRecords, 'ETH', safeNow, portfolio),
  };
  const sellHighGuards = {
    BTC: computeSellHighGuard({
      sym: 'BTC',
      spot: btcSpot,
      avgPrice: postExercise.BTC.avgPrice,
      lastExercisedEffectivePrice: postExercise.BTC.lastExercisedEffectivePrice,
    }),
    ETH: computeSellHighGuard({
      sym: 'ETH',
      spot: ethSpot,
      avgPrice: postExercise.ETH.avgPrice,
      lastExercisedEffectivePrice: postExercise.ETH.lastExercisedEffectivePrice,
    }),
  };

  let regimeId;
  let regimeLabel;
  let regimeBadge;
  let deployRatio;
  let kNear;
  let kFar;
  let reasonText = '';

  const isBothKnifeLocked = knifeBySym.BTC.triggered && knifeBySym.ETH.triggered;
  const isCautionMacro = Boolean(!currentTier1 && (currentTier2 || nextRoundMacroWarning));

  if (currentTier1) {
    regimeId = 'tier1_macro_lock';
    regimeLabel = allowTier1DeepOverride ? '🛡️ Tier-1 數據深水覆寫' : '⛔ Tier-1 重大數據禁單 (0%)';
    regimeBadge = 'Tier-1 數據封鎖';
    deployRatio = allowTier1DeepOverride ? CAUTION_DEPLOY_CAP_RATIO : 0;
    kNear = 1.6;
    kFar = 1.8;
    reasonText = allowTier1DeepOverride
      ? `鎖倉區間跨過一級數據「${currentTier1.title}」(${currentTier1.twTime} CST)，已啟用「深水線手動覆寫」模式：強制退守深水刻度（BTC ≤ $52,750 / ETH ≤ $1,555），上限縮至 15%。`
      : `鎖倉區間 [now, ${slot.targetSettlementLabel} + 2H] 跨過一級數據「${currentTier1.title}」（${currentTier1.twTime} CST）。依熊市紀律預設 0% 空手觀望，保留現金與深水限價單；若確定只要深水極端接針可手動開啟深水覆寫。`;
  } else if (isBothKnifeLocked) {
    regimeId = 'knife_circuit_breaker';
    regimeLabel = '🔴 急跌接飛刀熔斷 (NO-TRADE)';
    regimeBadge = '接飛刀硬熔斷';
    deployRatio = 0;
    kNear = 1.35;
    kFar = 1.65;
    reasonText = `偵測到短線急跌或貼底陰跌動能（${[...knifeBySym.BTC.reasons, ...knifeBySym.ETH.reasons].slice(0, 2).join('；')}），徹底廢除貼價接刀，本輪強制 0% NO-TRADE 等 1H/4H 止穩。`;
  } else if (isCautionMacro) {
    regimeId = 'macro_caution';
    regimeLabel = '⚠️ 數據降載謹慎模式 (15%)';
    regimeBadge = '前夕 / Tier-2 預警';
    deployRatio = CAUTION_DEPLOY_CAP_RATIO;
    kNear = 1.05;
    kFar = 1.55;
    const macroDesc = currentTier2
      ? `本輪跨 Tier-2 數據「${currentTier2.title}」（建議延至美盤 23:15 CST 消化後再開或跳過）`
      : `下一輪將跨「${nextRoundMacroWarning.title}」（數據前夕易提前去風險）`;
    reasonText = `${macroDesc}，單輪缺口上限收緊至 15% 並外推至 k=1.05/1.55 動態刻度，避免高位被洗成交。`;
  } else {
    regimeId = 'normal_precision';
    regimeLabel = knifeBySym.ETH.triggered
      ? '⚡ ETH 單幣熔斷 · BTC 精確分層'
      : '🎯 每日 16:00 動態精度模式';
    regimeBadge = '動態 ATR 雙檔';
    deployRatio = NORMAL_DEPLOY_CAP_RATIO;
    kNear = 0.85;
    kFar = 1.35;
    reasonText = `以實時 σ_eff（BTC ${resolvedSignals.BTC.sigmaEffPct.toFixed(2)}% / ETH ${resolvedSignals.ETH.sigmaEffPct.toFixed(2)}%）搭配 √τ（${slot.entryWindow.hoursRemaining.toFixed(1)}H 承險）計算雙檔刻度，單輪缺口鎖在 25% 並拆為 40% 收息層 + 60% 深防層。`;
  }

  if (nextRoundMacroWarning && !currentTier1) {
    reasonText += ` ${nextRoundMacroWarning.message}。`;
  }

  const computeCoinStrikes = (sym) => {
    const spot = sym === 'BTC' ? btcSpot : ethSpot;
    const tick = getTickSize(sym);
    const sig = resolvedSignals[sym];
    const deepLine = sym === 'BTC' ? BTC_DEEP_WATER_LINE : ethDeepTarget.line;
    const deepTick = sym === 'BTC' ? BTC_DEEP_WATER_TICK : ethDeepTarget.tick;
    const dMin = sym === 'BTC' ? 0.022 : 0.032;
    const dMax = 0.14;
    const sigmaFrac = (sig.sigmaEffPct || (sym === 'BTC' ? 3.0 : 4.2)) / 100;
    const sqrtTau = Math.sqrt(slot.tauDays);

    const effectiveKNear = currentTier1 ? 1.05 : kNear;
    const effectiveKFar = currentTier1 ? 1.6 : kFar;
    const cooldownBoost = postExercise[sym].inCooldown48h ? 1.25 : 1;
    const dNear = clamp(effectiveKNear * cooldownBoost * sigmaFrac * sqrtTau, dMin, dMax);
    const dFar = clamp(Math.max(effectiveKFar * cooldownBoost * sigmaFrac * sqrtTau, dNear + 0.012), dMin, dMax);

    const dynamicNearStrike = resolveWickAwareStrike({
      spot,
      targetDiscountFrac: dNear,
      sym,
      low7d: sig.low7d,
      deepLine,
    });
    const dynamicFarStrike = resolveWickAwareStrike({
      spot,
      targetDiscountFrac: dFar,
      sym,
      low7d: sig.low7d,
      deepLine,
    });

    if (currentTier1) {
      // Fix: BTC uses Math.min (same defensive direction as ETH), never Math.max
      const rawDeep = floorToTick(spot * 0.94, tick);
      const alertStrike =
        spot > deepTick
          ? ensureBuyLowStrike(Math.min(deepTick, rawDeep), spot, tick, sym)
          : Math.min(
              dynamicFarStrike,
              ensureBuyLowStrike(spot * (sym === 'BTC' ? 0.95 : 0.94), spot, tick, sym)
            );
      return {
        nearStrike: dynamicNearStrike,
        farStrike: alertStrike,
        alertStrike,
        isSingleStrike: true,
        isDeepWater: true,
        canSwitchEthDeep: false,
        ethSupportStrike: dynamicNearStrike,
      };
    }

    const nearStrike = dynamicNearStrike;
    let farStrike = dynamicFarStrike;

    const ethSupportStrike = nearStrike;
    const ethMinDiscLimit = ensureBuyLowStrike(
      ethSpot * (1 - 0.032),
      ethSpot,
      ETH_STRIKE_TICK,
      'ETH'
    );
    const canSwitchEthDeep =
      sym === 'ETH' &&
      !currentTier1 &&
      ethSpot > ethDeepTarget.tick &&
      ethDeepTarget.tick <= ethMinDiscLimit &&
      ethDeepTarget.tick <= dynamicNearStrike;

    if (sym === 'ETH' && ethUseDeepWater && canSwitchEthDeep) {
      farStrike = ensureBuyLowStrike(ethDeepTarget.tick, ethSpot, ETH_STRIKE_TICK, 'ETH');
      return {
        nearStrike: dynamicNearStrike,
        farStrike,
        alertStrike: farStrike,
        isSingleStrike: true,
        isDeepWater: true,
        canSwitchEthDeep,
        ethSupportStrike,
      };
    }

    if (farStrike >= nearStrike) {
      farStrike = ensureBuyLowStrike(nearStrike - tick, spot, tick, sym);
    }

    const isDeepFar = sym === 'BTC' ? farStrike <= BTC_DEEP_WATER_TICK : farStrike <= ethDeepTarget.tick;
    return {
      nearStrike,
      farStrike,
      alertStrike: farStrike,
      isSingleStrike: nearStrike <= farStrike,
      isDeepWater: isDeepFar && nearStrike <= farStrike,
      canSwitchEthDeep,
      ethSupportStrike,
    };
  };

  const rawBtcStrikes = computeCoinStrikes('BTC');
  const rawEthStrikes = computeCoinStrikes('ETH');

  const applyLowGapDeepOverride = (sym, baseStrikes, spot, gap, lowGap) => {
    const unlocked = Boolean(
      allowLowGapDeepOverride &&
        lowGap &&
        gap > 0 &&
        !knifeBySym[sym].triggered &&
        (!currentTier1 || allowTier1DeepOverride) &&
        deployRatio > 0
    );
    if (!unlocked) {
      return { ...baseStrikes, isLowGapDeepUnlocked: false };
    }
    const tick = getTickSize(sym);
    const deepCeiling = sym === 'BTC' ? BTC_DEEP_WATER_TICK : ethDeepTarget.tick;
    const candidate =
      spot > deepCeiling ? Math.min(baseStrikes.farStrike, deepCeiling) : baseStrikes.farStrike;
    const lockedDeepStrike = ensureBuyLowStrike(candidate, spot, tick, sym);
    return {
      ...baseStrikes,
      farStrike: lockedDeepStrike,
      alertStrike: lockedDeepStrike,
      isSingleStrike: true,
      isDeepWater: true,
      isLowGapDeepUnlocked: true,
    };
  };

  const btcStrikes = applyLowGapDeepOverride('BTC', rawBtcStrikes, btcSpot, btcGapQty, btcLowGapGuard);
  const ethStrikes = applyLowGapDeepOverride('ETH', rawEthStrikes, ethSpot, ethGapQty, ethLowGapGuard);

  const isBlockedForCoin = (sym) => {
    const gap = sym === 'BTC' ? btcGapQty : ethGapQty;
    const lowGap = sym === 'BTC' ? btcLowGapGuard : ethLowGapGuard;
    const lowGapUnlocked = sym === 'BTC' ? btcStrikes.isLowGapDeepUnlocked : ethStrikes.isLowGapDeepUnlocked;
    if (gap <= 0) return true;
    if (lowGap && !lowGapUnlocked) return true;
    if (currentTier1 && !allowTier1DeepOverride) return true;
    if (knifeBySym[sym].triggered) return true;
    if (deployRatio <= 0) return true;
    return false;
  };

  const rawCoinBudget = (sym, gapQty, primaryStrike) => {
    if (isBlockedForCoin(sym) || primaryStrike <= 0) return 0;
    return floor2(gapQty * primaryStrike * deployRatio);
  };

  const btcRawBudget = rawCoinBudget(
    'BTC',
    btcGapQty,
    btcStrikes.isLowGapDeepUnlocked ? btcStrikes.farStrike : btcStrikes.nearStrike
  );
  const ethRawBudget = rawCoinBudget(
    'ETH',
    ethGapQty,
    ethStrikes.isLowGapDeepUnlocked ? ethStrikes.farStrike : ethStrikes.nearStrike
  );

  const btcUnlockDeep = btcStrikes.farStrike <= BTC_DEEP_WATER_TICK;
  const ethUnlockDeep = ethStrikes.farStrike <= ethDeepTarget.tick;
  const totalCashCap =
    btcUnlockDeep || ethUnlockDeep ? freeCashBeforeDeepWater : freeCashStandard;

  const rawTotal = btcRawBudget + ethRawBudget;
  let btcFinalBudget = 0;
  let ethFinalBudget = 0;
  let isCashCapped = false;

  if (rawTotal > 0) {
    if (totalCashCap <= 0) {
      isCashCapped = true;
    } else if (rawTotal <= totalCashCap) {
      btcFinalBudget = btcRawBudget;
      ethFinalBudget = ethRawBudget;
    } else {
      const scale = totalCashCap / rawTotal;
      btcFinalBudget = floor2(btcRawBudget * scale);
      ethFinalBudget = floor2(ethRawBudget * scale);
      isCashCapped = true;
    }
  }

  const buildTranchesAndCoin = (sym, budgetUsd, strikes, gapQty, lowGapGuard, spot, change24h) => {
    const sig = resolvedSignals[sym];
    const knife = knifeBySym[sym];
    const postEx = postExercise[sym];
    const shGuard = sellHighGuards[sym];
    const tick = getTickSize(sym);
    const rawApr = Number(customAprs?.[sym]);
    const aprPct = Number.isFinite(rawApr) && rawApr >= 0 ? rawApr : DEFAULT_REFERENCE_APR;

    const belowMinimum = budgetUsd > 0 && budgetUsd < MIN_ORDER_USD;
    const effectiveBudget = belowMinimum ? 0 : budgetUsd;

    const makeTranche = (role, label, usd, strikePrice) => {
      const discountPct = spot > 0 && strikePrice > 0 ? round2(((spot - strikePrice) / spot) * 100) : 0;
      const fairMeta = computeMinFairApr({
        spot,
        strikePrice,
        sigmaEffPct: sig.sigmaEffPct,
        tauDays: slot.tauDays,
      });
      const estInterest1d = round2(usd * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR));
      const flex1d = round2(usd * (BINANCE_FLEX_APR / 100) * (TENOR_DAYS / DAYS_PER_YEAR));
      const aprEvaluation = evaluateAprEdge({
        aprPct,
        principalUsd: usd,
        minFairAprPct: fairMeta.minFairAprPct,
        tenorDays: TENOR_DAYS,
      });
      return {
        role,
        label,
        principalUsd: usd,
        strikePrice,
        discountPct,
        isDeepWater: sym === 'BTC' ? strikePrice <= BTC_DEEP_WATER_TICK : strikePrice <= ethDeepTarget.tick,
        minFairAprPct: fairMeta.minFairAprPct,
        impliedExerciseProbPct: fairMeta.impliedExerciseProbPct,
        estInterest1d,
        flex1d,
        netExcessVsFlex1d: round2(estInterest1d - flex1d),
        aprEvaluation,
      };
    };

    const tranches = [];
    if (effectiveBudget >= MIN_ORDER_USD) {
      if (strikes.isSingleStrike || effectiveBudget < MIN_SPLIT_COIN_USD) {
        const singleLabel = strikes.isLowGapDeepUnlocked
          ? '低缺口深水單檔'
          : strikes.isDeepWater
          ? '深防單檔'
          : '精準單檔';
        tranches.push(makeTranche('far', singleLabel, effectiveBudget, strikes.farStrike));
      } else {
        const nearUsd = floor2(effectiveBudget * 0.4);
        const farUsd = floor2(effectiveBudget - nearUsd);
        if (nearUsd < MIN_ORDER_USD || farUsd < MIN_ORDER_USD) {
          tranches.push(makeTranche('far', '遠檔集中', effectiveBudget, strikes.farStrike));
        } else {
          tranches.push(makeTranche('near', '近防收息層 (40%)', nearUsd, strikes.nearStrike));
          tranches.push(makeTranche('far', '深防接針層 (60%)', farUsd, strikes.farStrike));
        }
      }
    }

    const totalCoinPrincipal = round2(tranches.reduce((s, t) => s + t.principalUsd, 0));
    const primaryTranche = tranches[0] || makeTranche('reference', '觀望參考檔', 0, strikes.farStrike);
    const deepTickTarget = sym === 'BTC' ? BTC_DEEP_WATER_TICK : ethDeepTarget.tick;
    const fallbackDeep = ensureBuyLowStrike(
      spot * (sym === 'BTC' ? 0.92 : 0.9),
      spot,
      tick,
      sym
    );
    const maxAllowedDeep =
      strikes.farStrike > tick
        ? ensureBuyLowStrike(strikes.farStrike - tick, spot, tick, sym)
        : strikes.farStrike;
    const dMinSym = sym === 'BTC' ? 0.022 : 0.032;
    const minDiscDeepLimit = ensureBuyLowStrike(spot * (1 - dMinSym), spot, tick, sym);
    const deepLineCandidate =
      spot > deepTickTarget &&
      deepTickTarget < strikes.farStrike &&
      deepTickTarget <= minDiscDeepLimit
        ? deepTickTarget
        : Math.min(maxAllowedDeep, fallbackDeep);
    const deepRefStrike = ensureBuyLowStrike(deepLineCandidate, spot, tick, sym);
    const referenceStrikes = {
      near: makeTranche('ref_near', '近防收息點位', 0, strikes.nearStrike),
      far: makeTranche('ref_far', currentTier1 ? '深水防線點位' : '深防接針點位', 0, strikes.farStrike),
      deep: makeTranche('ref_deep', '極端深水線', 0, deepRefStrike),
    };
    const totalEstInterest1d = round2(tranches.reduce((s, t) => s + t.estInterest1d, 0));
    const totalFlex1d = round2(tranches.reduce((s, t) => s + t.flex1d, 0));

    let skipReason = '';
    if (gapQty <= 0) skipReason = '目標顆數已補齊（扣除在途進行中單據）／無待補缺口';
    else if (lowGapGuard) skipReason = '剩餘缺口低於 15%，自動停止雙幣低買並保留給現貨深水單';
    else if (currentTier1 && !allowTier1DeepOverride) skipReason = `Tier-1 數據封鎖（${currentTier1.title}）➔ 本輪 0% NO-TRADE`;
    else if (knife.triggered) skipReason = `接飛刀熔斷觸發：${knife.reasons.join('；')}`;
    else if (totalCoinPrincipal < MIN_ORDER_USD) skipReason = '現金保留給定投／深水保護／低於幣安最低申購額 $10';

    return {
      symbol: sym,
      tickSize: tick,
      spot,
      change24h: round2(change24h),
      gapQty,
      targetQty: sym === 'BTC' ? btcTargetQty : ethTargetQty,
      gapUsdAtStrike: round2(gapQty * primaryTranche.strikePrice),
      rawTargetUsd: sym === 'BTC' ? btcRawBudget : ethRawBudget,
      principalUsd: totalCoinPrincipal,
      strikePrice: primaryTranche.strikePrice,
      discountPct: primaryTranche.discountPct,
      isDeepWater: strikes.isDeepWater,
      lowGapGuard,
      isLowGapDeepUnlocked: Boolean(strikes.isLowGapDeepUnlocked),
      belowMinimum,
      isSkipped: totalCoinPrincipal <= 0,
      skipReason,
      suggestedAprPct: aprPct,
      minFairAprPct: primaryTranche.minFairAprPct,
      impliedExerciseProbPct: primaryTranche.impliedExerciseProbPct,
      aprEvaluation: primaryTranche.aprEvaluation,
      estInterest1d: totalEstInterest1d,
      flex1d: totalFlex1d,
      netExcessVsFlex1d: round2(totalEstInterest1d - totalFlex1d),
      sigmaEffPct: sig.sigmaEffPct,
      signalQuality: sig.signalQuality,
      marketSignal: sig,
      knifeStatus: knife,
      inCooldown48h: postEx.inCooldown48h,
      hoursRemainingCooldown: postEx.hoursRemainingCooldown,
      sellHighGuard: shGuard,
      referenceStrikes,
      tranches,
    };
  };

  const btcDecision = buildTranchesAndCoin(
    'BTC',
    btcFinalBudget,
    btcStrikes,
    btcGapQty,
    btcLowGapGuard,
    btcSpot,
    btcChange24h
  );
  const ethDecision = buildTranchesAndCoin(
    'ETH',
    ethFinalBudget,
    ethStrikes,
    ethGapQty,
    ethLowGapGuard,
    ethSpot,
    ethChange24h
  );

  const totalAllocatedUsd = round2(btcDecision.principalUsd + ethDecision.principalUsd);
  const remainingFreeAfterUsd = round2(Math.max(0, freeCashBeforeDeepWater - totalAllocatedUsd));
  const remainingCashAfterUsd = round2(
    Math.max(0, liveAvailableCash - openSummary.openLockedUsd - totalAllocatedUsd)
  );

  if (totalCashCap <= 0 && rawTotal > 0) {
    reasonText += ' 注意：扣除進行中鎖倉、50% 深水保護與 $600 定投預備金後無剩餘可用 USDT。';
  } else if (isCashCapped) {
    reasonText += ' 資金保護生效：已依扣除鎖倉＋定投＋深水保留金後之淨額等比例縮放。';
  }

  return {
    schemaVersion: 4,
    evaluatedAt: new Date(safeNow).toISOString(),
    cycleDateKey: slot.cycleDateKey,
    settlementDateKey: slot.targetSettlementDateKey,
    targetSettlementIso: slot.targetSettlementIso,
    settlementLabel: slot.targetSettlementLabel,
    settlementDisplay: slot.targetSettlementDisplay,
    subscribableHint: slot.subscribableHint,
    entryWindow: slot.entryWindow,
    tauDays: slot.tauDays,
    tenorDays: TENOR_DAYS,
    lockWindowEndIso: new Date(slot.lockWindowEndMs).toISOString(),
    priceSource,
    regimeId,
    regimeLabel,
    regimeBadge,
    deployRatioPct: Math.round(deployRatio * 100),
    liveAvailableCash: round2(liveAvailableCash),
    openLockedUsd: openSummary.openLockedUsd,
    openCount: openSummary.openCount,
    dueNowCount: openSummary.dueNowCount,
    unfilledDeepWaterUsd,
    deepWaterReserveUsd,
    dcaReserveUsd: DCA_RESERVE_USD,
    minOrderUsd: MIN_ORDER_USD,
    deployableCashCap: freeCashStandard,
    deployableCashWithDeepWater: freeCashBeforeDeepWater,
    totalAllocatedUsd,
    remainingFreeAfterUsd,
    remainingCashAfterUsd,
    isCashCapped,
    allowTier1DeepOverride: Boolean(allowTier1DeepOverride),
    allowLowGapDeepOverride: Boolean(allowLowGapDeepOverride),
    hasLowGapUnlockCandidate: Boolean(
      (btcGapQty > 0 && btcLowGapGuard && btcGapQty * btcStrikes.farStrike * Math.max(deployRatio, 0.15) >= MIN_ORDER_USD) ||
        (ethGapQty > 0 && ethLowGapGuard && ethGapQty * ethStrikes.farStrike * Math.max(deployRatio, 0.15) >= MIN_ORDER_USD)
    ),
    isCurrentRoundMacroAlert: Boolean(currentTier1),
    currentRoundMacroEvent: currentTier1
      ? {
          id: currentTier1.id,
          title: currentTier1.title,
          level: currentTier1.level,
          tier: 1,
          hoursAway: round2(currentTier1.hoursAway),
          isActive: currentTier1.isActive,
          twTime: currentTier1.twTime,
          countdownText: currentTier1.countdownText,
        }
      : null,
    currentRoundTier2Warning: currentTier2
      ? {
          id: currentTier2.id,
          title: currentTier2.title,
          level: currentTier2.level,
          tier: 2,
          hoursAway: round2(currentTier2.hoursAway),
          isActive: currentTier2.isActive,
          twTime: currentTier2.twTime,
          countdownText: currentTier2.countdownText,
          message: `⚠️ 本輪跨 Tier-2 數據「${currentTier2.title}」（${currentTier2.twTime} CST），已縮編至 15%，建議延至 23:15 CST 消化後再開或跳過`,
        }
      : null,
    nextRoundMacroWarning: nextRoundMacroWarning
      ? {
          id: nextRoundMacroWarning.id,
          title: nextRoundMacroWarning.title,
          level: nextRoundMacroWarning.level,
          tier: nextRoundMacroWarning.tier,
          hoursAway: round2(nextRoundMacroWarning.hoursAway),
          twTime: nextRoundMacroWarning.twTime,
          nextRoundStartLabel: `${slot.targetSettlementLabel} 起`,
          message: `⚠️ 預警：下一輪（明日 16:00 起）將跨過 ${nextRoundMacroWarning.title}，本輪已自動收緊倉位至 15% 並外推安全檔位`,
        }
      : null,
    nextMacro: nextMacro
      ? {
          id: nextMacro.id,
          title: nextMacro.title,
          level: nextMacro.level,
          tier: nextMacro.tier,
          hoursAway: round2(nextMacro.hoursAway),
          isActive: nextMacro.isActive,
          twTime: nextMacro.twTime,
          countdownText: nextMacro.countdownText,
        }
      : null,
    ethUseDeepWater: Boolean(ethUseDeepWater && ethStrikes.canSwitchEthDeep),
    canSwitchEthToDeepWater: ethStrikes.canSwitchEthDeep,
    ethSupportStrike: ethStrikes.ethSupportStrike,
    reasonText,
    coins: {
      BTC: btcDecision,
      ETH: ethDecision,
    },
  };
}

export function createDefaultCoinConfig(sym) {
  return {
    enabled: true,
    principalMode: 'pending',
    customPrincipalUsd: '',
    tier: 'balanced',
    targetPrice: 0,
    aprPct: DEFAULT_REFERENCE_APR,
    autoSyncToPortfolio: true,
  };
}

export function createDefaultAutoDecisionState() {
  return {
    notifyEnabled: true,
    ethUseDeepWater: false,
    allowTier1DeepOverride: false,
    allowLowGapDeepOverride: false,
    lastEvaluatedSettlementDate: '',
    lastEvaluatedAt: '',
    lastNotifiedPreDate: '',
    lastNotifiedRolloverDate: '',
    recommendation: null,
  };
}

export function createDefaultDualInvestState() {
  const seedRecords = (Array.isArray(SETTLED_DUAL_SEED_RECORDS) ? SETTLED_DUAL_SEED_RECORDS : [])
    .map((r) => normalizeDualInvestRecord(r, false))
    .filter(Boolean);
  return {
    schemaVersion: 3,
    btc: createDefaultCoinConfig('BTC'),
    eth: createDefaultCoinConfig('ETH'),
    records: seedRecords,
    autoDecision: createDefaultAutoDecisionState(),
  };
}

const LEGACY_8H_DEFAULT_APRS = new Set([6, 12, 16, 24, 32, 45, 60]);

function normalizeCoinConfig(raw, sym, isLegacySchema = false) {
  const def = createDefaultCoinConfig(sym);
  if (!raw || typeof raw !== 'object') return def;
  const validTiers = new Set(['conservative', 'balanced', 'aggressive', 'deepwater', 'custom']);
  const targetPrice = Number(raw.targetPrice);
  const rawApr = Number(raw.aprPct);
  let aprPct = Number.isFinite(rawApr) && rawApr >= 0 ? rawApr : def.aprPct;
  if (isLegacySchema && LEGACY_8H_DEFAULT_APRS.has(aprPct)) {
    aprPct = DEFAULT_REFERENCE_APR;
  }
  return {
    enabled: raw.enabled !== false,
    principalMode: raw.principalMode === 'custom' ? 'custom' : 'pending',
    customPrincipalUsd:
      raw.customPrincipalUsd === '' || raw.customPrincipalUsd === undefined || raw.customPrincipalUsd === null
        ? ''
        : String(raw.customPrincipalUsd),
    tier: validTiers.has(raw.tier) ? raw.tier : def.tier,
    targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
    aprPct,
    autoSyncToPortfolio: raw.autoSyncToPortfolio !== false,
  };
}

function normalizeDualInvestRecord(rec, isLegacySchema = false) {
  if (!rec || typeof rec !== 'object') return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  const outcome = rec.outcome === 'interest' || rec.outcome === 'exercised' ? rec.outcome : 'open';
  const principalUsd = Number(rec.principalUsd ?? rec.principal);
  const targetPrice = Number(rec.targetPrice ?? rec.strikePrice);
  const aprRaw = Number(rec.aprPct ?? rec.apr);
  if (!Number.isFinite(principalUsd) || principalUsd <= 0) return null;
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const aprPct = Number.isFinite(aprRaw) && aprRaw >= 0 ? aprRaw : 0;

  const windowSlot = typeof rec.windowSlot === 'string' ? rec.windowSlot.trim() : '';
  const nodeLabel =
    typeof rec.nodeLabel === 'string' && rec.nodeLabel.trim()
      ? rec.nodeLabel.trim()
      : windowSlot;
  const roundLabel =
    typeof rec.roundLabel === 'string' && rec.roundLabel.trim()
      ? rec.roundLabel.trim()
      : windowSlot;
  const rawDateKey =
    typeof rec.dateKey === 'string' && rec.dateKey.trim()
      ? rec.dateKey.trim().replace(/\//g, '-')
      : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  const dateKey = rawDateKey;

  const hasSettlementTime = typeof rec.settlementTime === 'string' && rec.settlementTime.trim().length > 0;
  const rawTenorDays = Number(rec.tenorDays);
  const hasTenorDays = Number.isFinite(rawTenorDays) && rawTenorDays > 0;

  const isLegacy8h =
    Boolean(windowSlot) ||
    LEGACY_8H_RE.test(`${nodeLabel} ${roundLabel} ${rec.note || ''}`) ||
    (isLegacySchema && (!hasSettlementTime || !hasTenorDays));

  const tenorDays = hasTenorDays
    ? rawTenorDays
    : isLegacy8h
    ? 8 / 24
    : TENOR_DAYS;

  const settlementTime = hasSettlementTime
    ? rec.settlementTime.trim()
    : isLegacy8h
    ? `${dateKey} (${roundLabel || nodeLabel || '8H 遷移'})`
    : `${dateKey} 16:00 CST`;

  const rawInterest = Number(rec.earnedInterestUsd ?? rec.interest);
  const earnedInterestUsd =
    Number.isFinite(rawInterest) && rawInterest >= 0
      ? rawInterest
      : outcome === 'open'
      ? Number((principalUsd * (aprPct / 100) * (tenorDays / DAYS_PER_YEAR)).toFixed(6))
      : 0;

  const rawAcquired = Number(rec.acquiredQty ?? rec.qty);
  const acquiredQty = Number.isFinite(rawAcquired) && rawAcquired >= 0 ? rawAcquired : 0;

  const rawEffEntry = Number(rec.effectiveEntryPrice);
  const effectiveEntryPrice =
    Number.isFinite(rawEffEntry) && rawEffEntry >= 0 ? rawEffEntry : 0;

  const rawSettlementPrice = Number(rec.settlementPrice);
  const settlementPrice =
    Number.isFinite(rawSettlementPrice) && rawSettlementPrice > 0 ? rawSettlementPrice : null;

  const rawSide = String(rec.side || '').trim().toLowerCase();
  const side =
    rawSide === 'sell_high' ? 'sell_high' : rawSide === 'buy_low' ? 'buy_low' : '';

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `di-${sym.toLowerCase()}-${Date.now()}`,
    symbol: sym,
    ...(side ? { side } : {}),
    trancheRole: typeof rec.trancheRole === 'string' ? rec.trancheRole : 'single',
    nodeLabel: nodeLabel || settlementTime,
    roundLabel: roundLabel || (isLegacy8h ? '8H 遷移' : '1 天期 (16:00 CST 結算)'),
    settlementTime,
    tenorDays,
    migratedFrom8h: Boolean(rec.migratedFrom8h || isLegacy8h),
    openedAt: typeof rec.openedAt === 'string' && rec.openedAt ? rec.openedAt : new Date().toISOString(),
    settledAt: typeof rec.settledAt === 'string' ? rec.settledAt : '',
    dateKey,
    outcome,
    principalUsd: round2(principalUsd),
    targetPrice,
    ...(settlementPrice !== null ? { settlementPrice } : {}),
    aprPct,
    earnedInterestUsd,
    acquiredQty,
    effectiveEntryPrice,
    syncedToPortfolio: Boolean(rec.syncedToPortfolio),
    portfolioSyncRefId: rec.portfolioSyncRefId ? String(rec.portfolioSyncRefId) : null,
    note: typeof rec.note === 'string' ? rec.note : '',
  };
}

function normalizeAutoDecisionState(raw, isLegacySchema = false) {
  const def = createDefaultAutoDecisionState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;

  const rawRec =
    raw.recommendation && typeof raw.recommendation === 'object' ? raw.recommendation : null;
  const isCurrentRec = Boolean(
    rawRec &&
      Number(rawRec.schemaVersion) >= 3 &&
      typeof rawRec.settlementDateKey === 'string' &&
      rawRec.coins?.BTC &&
      rawRec.coins?.ETH
  );

  const lastEvaluatedSettlementDate =
    typeof raw.lastEvaluatedSettlementDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.lastEvaluatedSettlementDate)
      ? raw.lastEvaluatedSettlementDate
      : '';

  return {
    notifyEnabled: raw.notifyEnabled !== false,
    ethUseDeepWater: Boolean(raw.ethUseDeepWater),
    allowTier1DeepOverride: Boolean(raw.allowTier1DeepOverride),
    allowLowGapDeepOverride: Boolean(raw.allowLowGapDeepOverride),
    lastEvaluatedSettlementDate: isLegacySchema || !isCurrentRec ? '' : lastEvaluatedSettlementDate,
    lastEvaluatedAt: isCurrentRec && typeof raw.lastEvaluatedAt === 'string' ? raw.lastEvaluatedAt : '',
    lastNotifiedPreDate:
      typeof raw.lastNotifiedPreDate === 'string' ? raw.lastNotifiedPreDate : '',
    lastNotifiedRolloverDate:
      typeof raw.lastNotifiedRolloverDate === 'string' ? raw.lastNotifiedRolloverDate : '',
    recommendation: isCurrentRec ? rawRec : null,
  };
}

export function normalizeDualInvestState(raw) {
  const def = createDefaultDualInvestState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const isLegacySchema = Number(raw.schemaVersion || 1) < 3;
  const records = Array.isArray(raw.records)
    ? raw.records
        .map((r) => normalizeDualInvestRecord(r, isLegacySchema))
        .filter(Boolean)
        .slice(0, RECORDS_CAP)
    : [];
  return {
    schemaVersion: 3,
    btc: normalizeCoinConfig(raw.btc, 'BTC', isLegacySchema),
    eth: normalizeCoinConfig(raw.eth, 'ETH', isLegacySchema),
    records,
    autoDecision: normalizeAutoDecisionState(raw.autoDecision, isLegacySchema),
  };
}

export function settleDualInvestRecord(record, outcome, nowIso = new Date().toISOString()) {
  if (!record || record.outcome !== 'open') return record;
  if (outcome !== 'interest' && outcome !== 'exercised') return record;

  const principalUsd = Number(record.principalUsd || 0);
  const tenorDays =
    Number.isFinite(Number(record.tenorDays)) && Number(record.tenorDays) > 0
      ? Number(record.tenorDays)
      : TENOR_DAYS;
  const fallbackInterest =
    principalUsd * (Number(record.aprPct || 0) / 100) * (tenorDays / DAYS_PER_YEAR);
  const storedInterest = Number(record.earnedInterestUsd);
  const earnedInterestUsd =
    Number.isFinite(storedInterest) && storedInterest > 0 ? storedInterest : fallbackInterest;

  const acqQty =
    outcome === 'exercised' && record.targetPrice > 0
      ? (principalUsd + earnedInterestUsd) / record.targetPrice
      : 0;
  const effEntry = outcome === 'exercised' && acqQty > 0 ? principalUsd / acqQty : 0;

  return {
    ...record,
    outcome,
    settledAt: nowIso,
    earnedInterestUsd: Number(earnedInterestUsd.toFixed(6)),
    acquiredQty: Number(acqQty.toFixed(8)),
    effectiveEntryPrice: Number(effEntry.toFixed(4)),
  };
}

export function applyDualSettlementToPortfolio(prevPortfolio, record, fallbackDateKey = '') {
  if (!prevPortfolio || typeof prevPortfolio !== 'object') return prevPortfolio;
  if (!record || record.outcome === 'open') return prevPortfolio;
  if (
    Array.isArray(prevPortfolio.tradeHistory) &&
    prevPortfolio.tradeHistory.some((t) => t && t.dualInvestRecordId === record.id)
  ) {
    return prevPortfolio;
  }

  const sym = String(record.symbol || '').toUpperCase();
  const principalUsd = Number(record.principalUsd || 0);
  const interestUsd = Number(record.earnedInterestUsd || 0);
  const acqQty = Number(record.acquiredQty || 0);
  const effEntry = Number(record.effectiveEntryPrice || record.targetPrice || 0);
  const label = record.settlementTime || record.roundLabel || record.nodeLabel || '';

  if (record.outcome === 'interest') {
    if (interestUsd <= 0) return prevPortfolio;
    const nextPortfolio = recordCashFlow(prevPortfolio, {
      type: 'deposit',
      exchange: 'binance',
      amountUsd: interestUsd,
      dateKey: record.dateKey || fallbackDateKey,
      note: `每日 16:00 雙幣低買賺息：${sym} (${label})`,
    });
    if (
      nextPortfolio === prevPortfolio ||
      !Array.isArray(nextPortfolio?.tradeHistory) ||
      nextPortfolio.tradeHistory.length === 0
    ) {
      return prevPortfolio;
    }
    const [head, ...rest] = nextPortfolio.tradeHistory;
    return {
      ...nextPortfolio,
      tradeHistory: [{ ...head, dualInvestRecordId: record.id }, ...rest],
    };
  }

  if (record.outcome === 'exercised') {
    if (principalUsd <= 0 || acqQty <= 0) return prevPortfolio;
    const prevCash = Math.max(0, Number(prevPortfolio.binanceAvailableUsdt || 0));
    const deductedCash = Math.min(prevCash, principalUsd);
    const nextCash = Math.max(0, Number((prevCash - deductedCash).toFixed(2)));
    const prevPos = prevPortfolio.positions?.[sym] || {
      held: 0,
      avgPrice: 0,
      target: null,
      note: '',
    };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
    const nextHeld = Number((prevHeld + acqQty).toFixed(8));
    const nextAvg = nextHeld > 0 ? (prevHeld * prevAvg + principalUsd) / nextHeld : effEntry;
    const resolvedDateKey = (
      record.dateKey ||
      fallbackDateKey ||
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
    ).replace(/\//g, '-');
    const asOfStr = resolvedDateKey.replace(/-/g, '/');

    const historyItem = {
      id: `dual-fill-${record.id}`,
      dualInvestRecordId: record.id,
      type: 'order-fill',
      timestamp: new Date().toISOString(),
      dateKey: resolvedDateKey,
      exchange: 'binance',
      totalCostUsd: round2(principalUsd),
      prevCash,
      items: [
        {
          symbol: sym,
          qty: Number(acqQty.toFixed(8)),
          price: Number(effEntry.toFixed(4)),
          cost: round2(principalUsd),
          prevHeld,
          prevAvgPrice: prevAvg,
        },
      ],
      note: `每日 16:00 雙幣低買行權接幣：${sym} (${label})`,
    };

    return {
      ...prevPortfolio,
      asOf: asOfStr,
      binanceAvailableUsdt: nextCash,
      positions: {
        ...(prevPortfolio.positions || {}),
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: Number(nextAvg.toFixed(4)),
        },
      },
      tradeHistory: [
        historyItem,
        ...(Array.isArray(prevPortfolio.tradeHistory) ? prevPortfolio.tradeHistory : []),
      ].slice(0, 1000),
    };
  }

  return prevPortfolio;
}

/**
 * Idempotently reconciles verified settled Dual Investment seeds (e.g. 2026-12-04 16:00 CST)
 * into existing browser / Gist portfolio & Dual Investment state without double-counting.
 */
export function reconcileSettledSeedDualRecords(portfolio, dualState) {
  const seeds = Array.isArray(SETTLED_DUAL_SEED_RECORDS) ? SETTLED_DUAL_SEED_RECORDS : [];
  if (seeds.length === 0 || !portfolio || typeof portfolio !== 'object' || !dualState || typeof dualState !== 'object') {
    return { portfolio, dualState, changed: false };
  }

  let nextPortfolio = {
    ...portfolio,
    appliedSeedSettlementIds:
      portfolio.appliedSeedSettlementIds &&
      typeof portfolio.appliedSeedSettlementIds === 'object' &&
      !Array.isArray(portfolio.appliedSeedSettlementIds)
        ? { ...portfolio.appliedSeedSettlementIds }
        : {},
  };
  let nextRecords = Array.isArray(dualState.records) ? [...dualState.records] : [];
  let changed = false;
  let appliedAnyHoldingToPortfolio = false;

  for (const seed of seeds) {
    if (!seed?.id) continue;
    const sym = String(seed.symbol || '').toUpperCase();
    const alreadyInAppliedMap = nextPortfolio.appliedSeedSettlementIds[seed.id] === true;
    const alreadyInTradeHistory =
      Array.isArray(nextPortfolio.tradeHistory) &&
      nextPortfolio.tradeHistory.some((t) => t && t.dualInvestRecordId === seed.id);

    if (alreadyInAppliedMap || alreadyInTradeHistory) {
      if (!alreadyInAppliedMap) {
        nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
        changed = true;
      }
      continue;
    }

    const preThreshold = sym === 'BTC' ? 0.0185 : 1.0;
    const currentHeld = Number(nextPortfolio.positions?.[sym]?.held || 0);

    // 1) Check if an already-settled matching record exists
    const settledMatch = nextRecords.find(
      (r) =>
        r &&
        r.outcome === 'exercised' &&
        String(r.symbol || '').toUpperCase() === sym &&
        String(r.dateKey || '').replace(/\//g, '-') === seed.dateKey &&
        Math.abs(Number(r.principalUsd || 0) - seed.principalUsd) <= 1
    );

    if (settledMatch) {
      nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
      changed = true;
      continue;
    }

    // 2) Check if an open matching record exists (upgrade in-place)
    const openMatchIdx = nextRecords.findIndex(
      (r) =>
        r &&
        r.outcome === 'open' &&
        String(r.symbol || '').toUpperCase() === sym &&
        Math.abs(Number(r.principalUsd || 0) - seed.principalUsd) <= 1 &&
        Math.abs(Number(r.targetPrice || 0) - seed.targetPrice) <= 5
    );

    if (openMatchIdx >= 0) {
      const existingOpen = nextRecords[openMatchIdx];
      const upgraded = normalizeDualInvestRecord(
        {
          ...existingOpen,
          outcome: 'exercised',
          settlementTime: seed.settlementTime,
          settledAt: seed.settledAt,
          dateKey: seed.dateKey,
          settlementPrice: seed.settlementPrice,
          aprPct: seed.aprPct,
          earnedInterestUsd: seed.earnedInterestUsd,
          acquiredQty: seed.acquiredQty,
          effectiveEntryPrice: seed.effectiveEntryPrice,
          syncedToPortfolio: true,
          note: seed.note,
        },
        false
      );
      if (upgraded) {
        nextRecords[openMatchIdx] = upgraded;
        if (currentHeld < preThreshold) {
          const updatedPortfolio = applyDualSettlementToPortfolio(
            nextPortfolio,
            upgraded,
            seed.dateKey
          );
          if (updatedPortfolio !== nextPortfolio) {
            nextPortfolio = {
              ...updatedPortfolio,
              appliedSeedSettlementIds: { ...nextPortfolio.appliedSeedSettlementIds },
            };
            appliedAnyHoldingToPortfolio = true;
          }
        }
      }
      nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
      changed = true;
      continue;
    }

    // 3) No matching record: prepend seed record, and apply holding delta only if pre-settlement
    const normalizedSeed = normalizeDualInvestRecord(seed, false);
    if (normalizedSeed) {
      nextRecords = [normalizedSeed, ...nextRecords].slice(0, RECORDS_CAP);
      if (currentHeld < preThreshold) {
        const updatedPortfolio = applyDualSettlementToPortfolio(
          nextPortfolio,
          normalizedSeed,
          seed.dateKey
        );
        if (updatedPortfolio !== nextPortfolio) {
          nextPortfolio = {
            ...updatedPortfolio,
            appliedSeedSettlementIds: { ...nextPortfolio.appliedSeedSettlementIds },
          };
          appliedAnyHoldingToPortfolio = true;
        }
      }
    }
    nextPortfolio.appliedSeedSettlementIds[seed.id] = true;
    changed = true;
  }

  if (appliedAnyHoldingToPortfolio) {
    const orders = Array.isArray(nextPortfolio.deepWaterOrders) ? nextPortfolio.deepWaterOrders : [];
    const hasNoRealFills = Object.keys(nextPortfolio.realFilledOrderIds || {}).length === 0;
    const isLegacyPre1204Orders = orders.some(
      (o) =>
        o &&
        ((o.id === 'btc-deep-1' && Math.abs(Number(o.qty) - 0.00491) < 1e-6) ||
          (o.id === 'eth-deep-1' && Math.abs(Number(o.qty) - 0.2) < 1e-6))
    );
    if (hasNoRealFills && isLegacyPre1204Orders) {
      nextPortfolio = {
        ...nextPortfolio,
        deepWaterOrders: createDefaultDeepWaterOrders(),
      };
    }
  }

  const spotFillRes = reconcileSpotFillSeeds(nextPortfolio);
  if (spotFillRes.changed) {
    nextPortfolio = spotFillRes.portfolio;
    changed = true;
  }

  if (!changed) {
    return { portfolio, dualState, changed: false };
  }

  return {
    portfolio: nextPortfolio,
    dualState: {
      ...dualState,
      records: nextRecords,
    },
    changed: true,
  };
}

export function readDualInvestState() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultDualInvestState();
    const raw = localStorage.getItem(DUAL_INVEST_STORAGE_KEY);
    if (raw) return normalizeDualInvestState(JSON.parse(raw));
  } catch {
    // ignore malformed localStorage state
  }
  return createDefaultDualInvestState();
}

export function saveDualInvestState(nextState, { origin = 'external' } = {}) {
  const normalized = normalizeDualInvestState(nextState);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DUAL_INVEST_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(DUAL_INVEST_UPDATED_EVENT, {
          detail: { state: normalized, origin },
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function isBrowserNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function triggerDailyRolloverNotification({ title, body }) {
  if (typeof window === 'undefined') {
    return { delivered: false, method: 'banner' };
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        tag: 'cws-daily-16h-dual-invest-rollover',
        renotify: true,
      });
      return { delivered: true, method: 'browser' };
    } catch {
      // Mobile browsers may reject `new Notification()` without SW; fall back to banner
    }
  }
  return { delivered: false, method: 'banner' };
}

/**
 * Pure helper validating and formatting a single-leg Buy-Low execution ticket
 * against live spot and Binance tick/minimum invariants.
 */
export function buildBuyLowExecutionTicket({
  sym,
  strikePrice,
  principalUsd,
  aprPct = DEFAULT_REFERENCE_APR,
  spot,
  settlementLabel = '',
  settlementDateKey = '',
  trancheLabel = '深防低買',
  privacyMode = false,
} = {}) {
  const cleanSym = String(sym || '').trim().toUpperCase();
  if (cleanSym !== 'BTC' && cleanSym !== 'ETH') {
    return { ok: false, error: '雙幣投資僅支援 BTC 與 ETH' };
  }
  const liveSpot = Number(spot);
  if (!Number.isFinite(liveSpot) || liveSpot <= 0) {
    return { ok: false, error: '無有效現價，請等待行情連線後重試' };
  }
  const tick = getTickSize(cleanSym);
  const rawStrike = Number(strikePrice);
  if (!Number.isFinite(rawStrike) || rawStrike <= 0) {
    return { ok: false, error: '請提供有效的買低目標價' };
  }
  if (rawStrike >= liveSpot) {
    return { ok: false, error: `${cleanSym} 目標買低價必須嚴格低於即時現價` };
  }
  const alignedStrike = ensureBuyLowStrike(rawStrike, liveSpot, tick, cleanSym);
  if (!(alignedStrike > 0 && alignedStrike < liveSpot)) {
    return { ok: false, error: `${cleanSym} 目標買低價必須嚴格低於即時現價` };
  }
  const cleanPrincipal = round2(Number(principalUsd));
  if (!Number.isFinite(cleanPrincipal) || cleanPrincipal < MIN_ORDER_USD) {
    return { ok: false, error: `申購本金需達幣安最低門檻 $${MIN_ORDER_USD} U` };
  }

  const cleanApr =
    Number.isFinite(Number(aprPct)) && Number(aprPct) >= 0 ? Number(aprPct) : DEFAULT_REFERENCE_APR;
  const discountPct = round2(((liveSpot - alignedStrike) / liveSpot) * 100);
  const rate1d = (cleanApr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
  const estInterest1d = Number((cleanPrincipal * rate1d).toFixed(6));
  const acquiredQty = Number(((cleanPrincipal + estInterest1d) / alignedStrike).toFixed(8));
  const effectiveEntryPrice =
    acquiredQty > 0 ? Number((cleanPrincipal / acquiredQty).toFixed(4)) : 0;

  const strikeText =
    cleanSym === 'BTC'
      ? Math.round(alignedStrike).toLocaleString('en-US')
      : alignedStrike.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const settleText = settlementLabel || (settlementDateKey ? `${settlementDateKey} 16:00 CST` : '明日 16:00 CST');
  const clipboardText = privacyMode
    ? `[幣安雙幣 1D 買低] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (-${discountPct.toFixed(2)}%) | 本金 ••••• | APR ${cleanApr}% | 結算 ${settleText}`
    : `[幣安雙幣 1D 買低] ${cleanSym}/USDT (${trancheLabel}) | 目標價 $${strikeText} (-${discountPct.toFixed(2)}%) | 本金 $${cleanPrincipal.toFixed(2)} U | APR ${cleanApr}% | 預估接幣 ${acquiredQty.toFixed(6)} ${cleanSym} | 結算 ${settleText}`;

  return {
    ok: true,
    error: '',
    symbol: cleanSym,
    trancheLabel,
    strikePrice: alignedStrike,
    principalUsd: cleanPrincipal,
    aprPct: cleanApr,
    discountPct,
    estInterest1d,
    acquiredQty,
    effectiveEntryPrice,
    settlementLabel: settleText,
    settlementDateKey,
    clipboardText,
  };
}
