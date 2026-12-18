export const ALPHA_STORAGE_KEY = 'cws_v17_alpha_accounts';
export const ALPHA_ACTIVE_ACC_KEY = 'cws_v17_alpha_active_account';
export const ALPHA_AUTO_BAL_KEY = 'cws_v17_alpha_auto_balance';
export const ALPHA_UTC_CUTOFF_KEY = 'cws_v17_alpha_utc_cutoff';
export const ALPHA_UPDATED_EVENT = 'cws-alpha-updated';

function round2(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function getDefaultTaipeiMonthPrefix() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).slice(0, 7);
}

export function getEntryAirdrops(entry) {
  if (!entry || typeof entry !== 'object') return [];
  if (Array.isArray(entry.airdrops) && entry.airdrops.length > 0) {
    return entry.airdrops
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        name: String(a.name || '').trim(),
        income: Number(a.income || 0),
      }))
      .filter((a) => a.name || a.income > 0);
  }
  const inc = Number(entry.airdropIncome || 0);
  const nm = String(entry.airdropName || '').trim();
  if (nm || inc > 0) {
    return [{ name: nm || '空投', income: inc }];
  }
  return [];
}

export function readAlphaAccounts() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ALPHA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function summarizeAlphaLedger(accounts, monthPrefix) {
  const list = Array.isArray(accounts) ? accounts.filter((a) => a && typeof a === 'object') : [];
  const activeMonth =
    typeof monthPrefix === 'string' && monthPrefix.trim()
      ? monthPrefix.trim().replace(/-$/, '').slice(0, 7)
      : getDefaultTaipeiMonthPrefix();

  let totalAirdropIncome = 0;
  let totalWearCost = 0;
  let monthAirdropIncome = 0;
  let monthWearCost = 0;
  let totalClaims = 0;
  const dailyMap = new Map();

  for (const acc of list) {
    const entries = acc?.entries && typeof acc.entries === 'object' ? acc.entries : {};
    for (const [dateKey, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== 'object') continue;
      const wearRaw = Number(entry.wearCost || 0);
      const wear = Number.isFinite(wearRaw) ? wearRaw : 0;
      const drops = getEntryAirdrops(entry);
      const rawIncome =
        drops.length > 0
          ? drops.reduce((sum, d) => sum + (Number.isFinite(Number(d.income)) ? Number(d.income) : 0), 0)
          : Number(entry.airdropIncome || 0);
      const income = Number.isFinite(rawIncome) ? rawIncome : 0;

      totalAirdropIncome += income;
      totalWearCost += wear;
      if (drops.length > 0 || income > 0 || Number(entry.claimDeductPts || 0) > 0) {
        totalClaims += Math.max(1, drops.length);
      }

      if (typeof dateKey === 'string' && dateKey.slice(0, 7) === activeMonth) {
        monthAirdropIncome += income;
        monthWearCost += wear;
      }

      if (typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        const cur = dailyMap.get(dateKey) || { income: 0, wear: 0 };
        cur.income += income;
        cur.wear += wear;
        dailyMap.set(dateKey, cur);
      }
    }
  }

  const sortedDates = [...dailyMap.keys()].sort((a, b) => a.localeCompare(b));
  let runningCum = 0;
  const dailyNetSeries = sortedDates.map((date) => {
    const day = dailyMap.get(date);
    const dayIncome = round2(day.income);
    const dayWear = round2(day.wear);
    const dailyNet = round2(day.income - day.wear);
    runningCum += day.income - day.wear;
    return {
      date,
      dailyNet,
      cumulativeNet: round2(runningCum),
      income: dayIncome,
      wear: dayWear,
    };
  });

  return {
    totalAirdropIncome: round2(totalAirdropIncome),
    totalWearCost: round2(totalWearCost),
    totalNetProfit: round2(totalAirdropIncome - totalWearCost),
    monthAirdropIncome: round2(monthAirdropIncome),
    monthWearCost: round2(monthWearCost),
    monthNetProfit: round2(monthAirdropIncome - monthWearCost),
    totalClaims,
    accountCount: list.length,
    dailyNetSeries,
  };
}

export const NON_ALPHA_TICKER_TOKENS = new Set([
  'UTC',
  'USD',
  'USDT',
  'USDC',
  'TGE',
  'API',
  'APR',
  'APY',
  'CST',
  'FAQ',
  'NEW',
  'LIVE',
  'ALPHA',
  'BINANCE',
  'AIRDROP',
  'BOX',
  'BNB',
]);

/**
 * Extract the primary Alpha token ticker from either a title string or `{ symbol, title }`.
 */
export function extractAlphaTokenSymbol(input = {}) {
  const { symbol, title } =
    typeof input === 'string' ? { symbol: '', title: input } : input || {};
  const direct = String(symbol || '')
    .trim()
    .replace(/^\$/, '')
    .toUpperCase();
  if (
    direct &&
    /^[A-Z0-9][A-Z0-9_-]{0,15}$/.test(direct) &&
    !NON_ALPHA_TICKER_TOKENS.has(direct)
  ) {
    return direct;
  }
  const rawTitle = String(title || '');
  for (const m of rawTitle.matchAll(/\(\$?([A-Za-z0-9]{2,12})\)/g)) {
    const cand = m[1].toUpperCase();
    if (!NON_ALPHA_TICKER_TOKENS.has(cand)) return cand;
  }
  const dollarMatch = rawTitle.match(/\$([A-Za-z0-9]{2,12})\b/);
  if (dollarMatch) {
    const cand = dollarMatch[1].toUpperCase();
    if (!NON_ALPHA_TICKER_TOKENS.has(cand)) return cand;
  }
  const listMatch = rawTitle.match(
    /(?:will\s+(?:list|feature|launch)|lists|airdrop(?:\s+for)?|上線|空投)\s+([A-Z0-9]{2,12})\b/
  );
  if (listMatch && !NON_ALPHA_TICKER_TOKENS.has(listMatch[1])) {
    return listMatch[1];
  }
  return '';
}

function safeAlphaNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function calcTradePts(effectiveVol) {
  if (!effectiveVol || effectiveVol < 2) return 0;
  return Math.floor(Math.log2(effectiveVol));
}

export function computeEntryDayNet(acc, dateKey, entry, autoBalanceUnlogged = true) {
  const hasAnyEntry = Object.keys(acc?.entries || {}).length > 0;
  let dayGross = 0;
  let dayDeduct = 0;
  if (entry) {
    const eff = safeAlphaNum(entry.actualVolume) * (safeAlphaNum(entry.multiplier, 1) || 1);
    const tPts = calcTradePts(eff);
    const bPts = safeAlphaNum(entry.balancePts ?? acc?.defaultBalancePts, 0);
    dayGross = eff > 0 ? tPts + bPts : bPts;
    dayDeduct = safeAlphaNum(entry.claimDeductPts);
  } else if (autoBalanceUnlogged && hasAnyEntry) {
    dayGross = safeAlphaNum(acc?.defaultBalancePts);
  }
  return { dayGross, dayDeduct };
}

/**
 * Compute 15-day rolling net points for an Alpha account.
 * Accepts either a `YYYY-MM-DD` anchor string (timezone-safe UTC calendar math) or a `Date`.
 */
export function computeAccountRolling15(acc, anchorDate = new Date(), autoBalanceUnlogged = true) {
  const entries = acc?.entries && typeof acc.entries === 'object' ? acc.entries : {};
  let grossPts = 0;
  let totalDeducted = 0;
  let expiringTomorrowPts = 0;

  const isIsoAnchor = typeof anchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(anchorDate.trim());
  const parsedParts = isIsoAnchor ? anchorDate.trim().split('-').map(Number) : null;
  const baseDate = isIsoAnchor
    ? null
    : anchorDate instanceof Date && Number.isFinite(anchorDate.getTime())
    ? anchorDate
    : new Date();

  for (let offset = 0; offset < 15; offset += 1) {
    let key = '';
    if (parsedParts) {
      const dt = new Date(Date.UTC(parsedParts[0], parsedParts[1] - 1, parsedParts[2] - offset));
      key = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    } else {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() - offset);
      key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    }
    const { dayGross, dayDeduct } = computeEntryDayNet(acc, key, entries[key], autoBalanceUnlogged);
    grossPts += dayGross;
    totalDeducted += dayDeduct;
    if (offset === 14) {
      expiringTomorrowPts = dayGross - dayDeduct;
    }
  }

  return {
    netPts: grossPts - totalDeducted,
    grossPts,
    totalDeducted,
    expiringTomorrowPts,
  };
}

/**
 * Evaluate multi-account readiness against an airdrop points threshold without leaking USD balances or private IDs.
 */
export function evaluateAlphaAccountsForAirdrop({
  accounts = [],
  pointsThreshold = 200,
  anchorDate = new Date(),
  autoBalanceUnlogged = true,
  claimCostPts = 15,
  privacyMode = false,
} = {}) {
  const validAccounts = Array.isArray(accounts)
    ? accounts.filter((a) => a && typeof a === 'object' && !Array.isArray(a))
    : [];
  if (validAccounts.length === 0) {
    return {
      hasAccounts: false,
      totalAccounts: 0,
      qualifiedCount: 0,
      minGapPts: null,
      tomorrowRiskCount: 0,
      summaryLine: '',
    };
  }

  const threshold = Number.isFinite(Number(pointsThreshold)) && Number(pointsThreshold) > 0
    ? Math.round(Number(pointsThreshold))
    : 200;
  const cost = Number.isFinite(Number(claimCostPts)) && Number(claimCostPts) >= 0
    ? Math.round(Number(claimCostPts))
    : 15;

  let qualifiedCount = 0;
  let minGapPts = null;
  let tomorrowRiskCount = 0;

  for (const acc of validAccounts) {
    const r15 = computeAccountRolling15(acc, anchorDate, autoBalanceUnlogged);
    if (r15.netPts >= threshold) {
      qualifiedCount += 1;
      const projectedTomorrow = r15.netPts - cost - r15.expiringTomorrowPts;
      if (projectedTomorrow < threshold) {
        tomorrowRiskCount += 1;
      }
    } else {
      const gap = Math.max(1, Math.ceil(threshold - r15.netPts));
      minGapPts = minGapPts === null ? gap : Math.min(minGapPts, gap);
    }
  }

  const totalAccounts = validAccounts.length;
  const gapText =
    qualifiedCount === totalAccounts
      ? '全員達標'
      : minGapPts !== null
      ? `最近還差 ${minGapPts} 分`
      : '尚有帳號未達標';
  const riskText =
    tomorrowRiskCount > 0 ? `｜扣 ${cost} 分後明日 ${tomorrowRiskCount} 帳號有續航風險` : '';
  const summaryLine = privacyMode
    ? `🎯 帳號門檻（≥${threshold} 分）：${qualifiedCount}/${totalAccounts} 達標（${gapText}）${riskText}`
    : `🎯 實盤帳號門檻（≥${threshold} 分）：${qualifiedCount}/${totalAccounts} 帳號達標（${gapText}）${riskText}`;

  return {
    hasAccounts: true,
    totalAccounts,
    qualifiedCount,
    minGapPts,
    tomorrowRiskCount,
    threshold,
    summaryLine,
  };
}
