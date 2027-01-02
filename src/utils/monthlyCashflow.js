/**
 * Pure Monthly Passive Cashflow Scorecard summarizer.
 * Rolls up monthly (Taipei UTC+8 `YYYY-MM` + cumulative `ALL`):
 *  - Dual Investment realized Buy-Low USDT interest & Sell-High bonus coin interest (`outcome === 'interest'`)
 *  - Alpha monthly net profit (`airdrop - wear`), ROI%, claims & check-in counts
 *  - Realized sell P&L strictly split between plain spot sells and Dual Sell-High exercises (zero double-counting!)
 */
import { getEntryAirdrops } from './alphaStore.js';
import { CST_OFFSET_MS, TENOR_DAYS, round2 } from './dualInvestMath.js';

const MONTH_KEY_RE = /^(\d{4})-(\d{2})/;

function getDateKeyTaipei(raw, fallbackMs = Date.now()) {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/\//g, '-');
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return new Date(parsed + CST_OFFSET_MS).toISOString().slice(0, 10);
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
  } else if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return new Date(raw + CST_OFFSET_MS).toISOString().slice(0, 10);
  }
  const safeNow = Number.isFinite(Number(fallbackMs)) && Number(fallbackMs) > 0 ? Number(fallbackMs) : Date.now();
  return new Date(safeNow + CST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Extracts Taipei (UTC+8) `YYYY-MM` month key from ISO string, dateKey (`YYYY-MM-DD`), or ms timestamp.
 */
export function getMonthKeyTaipei(raw, fallbackMs = Date.now()) {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/\//g, '-');
    const m = MONTH_KEY_RE.exec(trimmed);
    if (m && !trimmed.includes('T')) {
      return `${m[1]}-${m[2]}`;
    }
  }
  return getDateKeyTaipei(raw, fallbackMs).slice(0, 7);
}

function createEmptyBucket(key) {
  return {
    key,
    dualBuyLowInterestUsd: 0,
    dualSellHighInterestUsd: 0,
    dualSellHighInterestCoinBySym: { BTC: 0, ETH: 0 },
    dualInterestTotalUsd: 0,
    dualSettledCount: 0,
    dualInterestCount: 0,
    dualExercisedCount: 0,
    dualInterestTenorDays: 0,
    alphaAirdropUsd: 0,
    alphaWearUsd: 0,
    alphaNetUsd: 0,
    alphaRoiPct: null,
    alphaClaimsCount: 0,
    alphaCheckinsCount: 0,
    spotSellRealizedPnlUsd: 0,
    dualExercisedSellPnlUsd: 0,
    realizedSellTotalUsd: 0,
    spotSellCount: 0,
    dualExercisedSellCount: 0,
    totalCashflowUsd: 0,
    dcaCoverageDays: 0,
  };
}

function finalizeBucket(b, dailyDcaTotalUsd) {
  b.dualBuyLowInterestUsd = round2(b.dualBuyLowInterestUsd);
  b.dualSellHighInterestUsd = round2(b.dualSellHighInterestUsd);
  b.dualSellHighInterestCoinBySym = {
    BTC: Number(b.dualSellHighInterestCoinBySym.BTC.toFixed(8)),
    ETH: Number(b.dualSellHighInterestCoinBySym.ETH.toFixed(8)),
  };
  b.dualInterestTotalUsd = round2(b.dualBuyLowInterestUsd + b.dualSellHighInterestUsd);
  b.alphaAirdropUsd = round2(b.alphaAirdropUsd);
  b.alphaWearUsd = round2(b.alphaWearUsd);
  b.alphaNetUsd = round2(b.alphaAirdropUsd - b.alphaWearUsd);
  b.alphaRoiPct =
    b.alphaWearUsd > 0 ? Number(((b.alphaNetUsd / b.alphaWearUsd) * 100).toFixed(1)) : null;
  b.spotSellRealizedPnlUsd = round2(b.spotSellRealizedPnlUsd);
  b.dualExercisedSellPnlUsd = round2(b.dualExercisedSellPnlUsd);
  b.realizedSellTotalUsd = round2(b.spotSellRealizedPnlUsd + b.dualExercisedSellPnlUsd);
  b.totalCashflowUsd = round2(b.dualInterestTotalUsd + b.alphaNetUsd + b.realizedSellTotalUsd);
  b.dcaCoverageDays =
    dailyDcaTotalUsd > 0 && b.totalCashflowUsd > 0
      ? Number((b.totalCashflowUsd / dailyDcaTotalUsd).toFixed(1))
      : 0;
  return b;
}

function getSpotPrice(prices, sym) {
  const val = prices?.[sym];
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  const nested = Number(val?.price);
  return Number.isFinite(nested) && nested > 0 ? nested : 0;
}

/**
 * Pure monthly passive cashflow rollup across Dual Investment, Binance Alpha, and Spot/Exercised sells.
 */
export function summarizeMonthlyPassiveCashflow({
  dualRecords = [],
  alphaAccounts = [],
  tradeHistory = [],
  prices = {},
  dailyDcaTotalUsd = 0,
  monthKey = null,
  nowMs = Date.now(),
} = {}) {
  const safeDca = Number.isFinite(Number(dailyDcaTotalUsd)) && Number(dailyDcaTotalUsd) > 0
    ? Number(dailyDcaTotalUsd)
    : 0;
  const currentMonthKey = getMonthKeyTaipei(nowMs, nowMs);
  const byMonth = {};
  const allBucket = createEmptyBucket('ALL');

  const ensureBucket = (mk) => {
    if (!byMonth[mk]) byMonth[mk] = createEmptyBucket(mk);
    return byMonth[mk];
  };

  ensureBucket(currentMonthKey);

  // 1. Dual Investment settled records (interest income ONLY here; exercised sell P&L comes from tradeHistory `type: 'sell'`)
  const safeDual = Array.isArray(dualRecords) ? dualRecords : [];
  for (const rec of safeDual) {
    if (!rec || (rec.outcome !== 'interest' && rec.outcome !== 'exercised')) continue;
    const sym = String(rec.symbol || '').toUpperCase();
    if (sym !== 'BTC' && sym !== 'ETH') continue;
    const mk = getMonthKeyTaipei(rec.dateKey || rec.settledAt || rec.openedAt, nowMs);
    const bucket = ensureBucket(mk);
    const isSellHigh = String(rec.side || '').trim().toLowerCase() === 'sell_high';
    const tenor = Number(rec.tenorDays) > 0 ? Number(rec.tenorDays) : TENOR_DAYS;

    bucket.dualSettledCount += 1;
    allBucket.dualSettledCount += 1;

    if (rec.outcome === 'exercised') {
      bucket.dualExercisedCount += 1;
      allBucket.dualExercisedCount += 1;
      continue;
    }

    // outcome === 'interest'
    bucket.dualInterestCount += 1;
    allBucket.dualInterestCount += 1;
    bucket.dualInterestTenorDays += tenor;
    allBucket.dualInterestTenorDays += tenor;

    if (isSellHigh) {
      const coinQty = Math.max(0, Number(rec.earnedCoinQty || rec.acquiredQty || 0));
      const spot = getSpotPrice(prices, sym);
      const refPx = spot > 0 ? spot : Math.max(0, Number(rec.targetPrice || 0));
      const usdVal = coinQty > 0 && refPx > 0
        ? coinQty * refPx
        : Math.max(0, Number(rec.earnedInterestUsd || 0));
      bucket.dualSellHighInterestCoinBySym[sym] += coinQty;
      allBucket.dualSellHighInterestCoinBySym[sym] += coinQty;
      bucket.dualSellHighInterestUsd += usdVal;
      allBucket.dualSellHighInterestUsd += usdVal;
    } else {
      const usdVal = Math.max(0, Number(rec.earnedInterestUsd || 0));
      bucket.dualBuyLowInterestUsd += usdVal;
      allBucket.dualBuyLowInterestUsd += usdVal;
    }
  }

  // 2. Binance Alpha monthly airdrop & wear rollup
  const safeAlpha = Array.isArray(alphaAccounts) ? alphaAccounts : [];
  for (const acc of safeAlpha) {
    if (!acc || typeof acc !== 'object') continue;
    const entries = acc.entries && typeof acc.entries === 'object' ? acc.entries : {};
    for (const [dateKey, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== 'object') continue;
      if (!/^\d{4}[-/]\d{2}/.test(String(dateKey || ''))) continue;
      const mk = getMonthKeyTaipei(dateKey, nowMs);
      const bucket = ensureBucket(mk);

      const wearRaw = Number(entry.wearCost || 0);
      const wear = Number.isFinite(wearRaw) && wearRaw > 0 ? wearRaw : 0;
      const drops = getEntryAirdrops(entry);
      const rawIncome =
        drops.length > 0
          ? drops.reduce((sum, d) => sum + (Number.isFinite(Number(d.income)) ? Math.max(0, Number(d.income)) : 0), 0)
          : Math.max(0, Number(entry.airdropIncome || 0));
      const income = Number.isFinite(rawIncome) ? rawIncome : 0;

      bucket.alphaCheckinsCount += 1;
      allBucket.alphaCheckinsCount += 1;
      bucket.alphaWearUsd += wear;
      allBucket.alphaWearUsd += wear;
      bucket.alphaAirdropUsd += income;
      allBucket.alphaAirdropUsd += income;

      if (drops.length > 0 || income > 0 || Number(entry.claimDeductPts || 0) > 0) {
        const claims = Math.max(1, drops.length);
        bucket.alphaClaimsCount += claims;
        allBucket.alphaClaimsCount += claims;
      }
    }
  }

  // 3. Trade history realized sells ONLY (never double-count Dual Buy-Low `type: 'deposit'` cashflows!)
  const safeTrades = Array.isArray(tradeHistory) ? tradeHistory : [];
  for (const row of safeTrades) {
    if (!row || row.type !== 'sell') continue;
    const mk = getMonthKeyTaipei(row.dateKey || row.timestamp, nowMs);
    const bucket = ensureBucket(mk);
    const pnl = Number(row.realizedPnlUsd);
    const safePnl = Number.isFinite(pnl) ? pnl : 0;
    const isDualExercised = Boolean(row.dualInvestRecordId);

    if (isDualExercised) {
      bucket.dualExercisedSellPnlUsd += safePnl;
      allBucket.dualExercisedSellPnlUsd += safePnl;
      bucket.dualExercisedSellCount += 1;
      allBucket.dualExercisedSellCount += 1;
    } else {
      bucket.spotSellRealizedPnlUsd += safePnl;
      allBucket.spotSellRealizedPnlUsd += safePnl;
      bucket.spotSellCount += 1;
      allBucket.spotSellCount += 1;
    }
  }

  const availableMonths = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
  for (const mk of availableMonths) {
    finalizeBucket(byMonth[mk], safeDca);
  }
  finalizeBucket(allBucket, safeDca);

  let selectedMonthKey = monthKey === 'ALL'
    ? 'ALL'
    : typeof monthKey === 'string' && byMonth[monthKey]
    ? monthKey
    : currentMonthKey;

  // When no explicit month was passed and current month is completely empty, fall back to latest active month
  if (monthKey === null || monthKey === undefined) {
    const cur = byMonth[currentMonthKey];
    const hasCurData =
      cur &&
      (cur.dualSettledCount > 0 ||
        cur.alphaCheckinsCount > 0 ||
        cur.spotSellCount > 0 ||
        cur.dualExercisedSellCount > 0);
    if (!hasCurData) {
      const firstWithData = availableMonths.find((mk) => {
        const b = byMonth[mk];
        return (
          b.dualSettledCount > 0 ||
          b.alphaCheckinsCount > 0 ||
          b.spotSellCount > 0 ||
          b.dualExercisedSellCount > 0
        );
      });
      if (firstWithData) selectedMonthKey = firstWithData;
    }
  }

  const baseSummary = selectedMonthKey === 'ALL' ? allBucket : byMonth[selectedMonthKey] || createEmptyBucket(selectedMonthKey);
  let prevMonthKey = null;
  let momDeltaUsd = null;
  if (selectedMonthKey !== 'ALL') {
    const idx = availableMonths.indexOf(selectedMonthKey);
    if (idx >= 0 && idx + 1 < availableMonths.length) {
      prevMonthKey = availableMonths[idx + 1];
      momDeltaUsd = round2(baseSummary.totalCashflowUsd - byMonth[prevMonthKey].totalCashflowUsd);
    }
  }

  return {
    currentMonthKey,
    selectedMonthKey,
    availableMonths,
    summary: {
      ...baseSummary,
      prevMonthKey,
      momDeltaUsd,
    },
    byMonth,
    all: allBucket,
  };
}
