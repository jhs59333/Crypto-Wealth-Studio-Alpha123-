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
