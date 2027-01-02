/**
 * Pure constants, Binance tick alignment, numeric guards, and 16:00 CST settlement clock helpers.
 * Leaf module with zero internal dependencies to prevent circular imports.
 */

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
export const LAMBDA_BULL_TRANSITION = 1.1;
export const DEFAULT_YIELD_DEFENSE_CAP_BY_SYM = { BTC: 100, ETH: 100 };
export const EXERCISE_COOLDOWN_MS = 48 * 3600 * 1000;

export const MACRO_LOCK_BUFFER_MS = 2 * 3600 * 1000;
export const PRE_ROLLOVER_NOTIFY_MS = 10 * 60 * 1000; // 15:50 CST (10m before 16:00 CST)
export const LEGACY_8H_RE = /00:00–08:00|08:00–16:00|16:00–24:00|8H/i;

export function parseYieldDefenseCap(rawVal, fallbackUsd = 100) {
  if (rawVal === '' || rawVal === null || rawVal === undefined) return fallbackUsd;
  const n = Number(rawVal);
  if (!Number.isFinite(n) || n < 0) return fallbackUsd;
  return round2(Math.min(1_000_000, n));
}

export function normalizeYieldDefenseCapBySym(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    BTC: parseYieldDefenseCap(obj.BTC, DEFAULT_YIELD_DEFENSE_CAP_BY_SYM.BTC),
    ETH: parseYieldDefenseCap(obj.ETH, DEFAULT_YIELD_DEFENSE_CAP_BY_SYM.ETH),
  };
}

export function toFiniteOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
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

export function ensureSellHighStrike(candidateVal, spot, tick, sym = 'BTC') {
  const safeSpot = Number(spot);
  const t = Number(tick) || getTickSize(sym);
  if (!Number.isFinite(safeSpot) || safeSpot <= 0) {
    return ceilToTick(candidateVal, t);
  }
  let strike = ceilToTick(candidateVal, t);
  if (strike <= safeSpot) {
    strike = ceilToTick(safeSpot + 0.0001, t);
  }
  if (strike <= safeSpot) {
    strike = ceilToTick(safeSpot * 1.01, t);
  }
  if (strike <= safeSpot) {
    return roundPrice(sym, safeSpot * 1.01);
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

export function resolveSafeNowMs(nowMs) {
  if (nowMs === null || nowMs === undefined || nowMs === '') return Date.now();
  const n = Number(nowMs);
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

/**
 * Binance Dual Investment 1-Day Settlement Engine (16:00 CST daily, 23:59 CST cutoff awareness)
 */
export function getDailySettlementSlot(nowMs = Date.now()) {
  const safeNow = resolveSafeNowMs(nowMs);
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
