export const US_DEBT_CACHE_KEY = 'cws_us_debt_cache';
export const US_DEBT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
export const US_DEBT_API_URL =
  'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?fields=record_date,tot_pub_debt_out_amt&sort=-record_date&page[size]=2500';

export const US10Y_HISTORY_CACHE_KEY = 'cws_us10y_history_cache';
export const US10Y_HISTORY_TTL_MS = 5 * 60 * 1000;

export const US_DEBT_RANGES = [
  { id: '1Y', label: '1Y', years: 1 },
  { id: '3Y', label: '3Y', years: 3 },
  { id: '5Y', label: '5Y', years: 5 },
  { id: 'MAX', label: 'MAX', years: null },
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoUtcMs(isoDate) {
  if (!ISO_DATE_RE.test(String(isoDate || ''))) return NaN;
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return NaN;
  }
  return ms;
}

export function subtractDaysIso(isoDate, days) {
  const baseMs = parseIsoUtcMs(isoDate);
  if (!Number.isFinite(baseMs) || !Number.isFinite(Number(days))) return '';
  const target = new Date(baseMs - Number(days) * 86400_000);
  return target.toISOString().slice(0, 10);
}

export function subtractYearsIso(isoDate, years) {
  if (!Number.isFinite(parseIsoUtcMs(isoDate)) || !Number.isFinite(Number(years))) return '';
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const targetYear = y - Math.trunc(Number(years));
  const lastDayOfMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfMonth);
  return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function daysBetweenIso(startIso, endIso) {
  const a = parseIsoUtcMs(startIso);
  const b = parseIsoUtcMs(endIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400_000);
}

export function formatIsoDateTaipei(ms = Date.now()) {
  const safeMs = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
  try {
    return new Date(safeMs).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  } catch {
    return new Date(safeMs).toISOString().slice(0, 10);
  }
}

export function parseFiscalDebtRows(rawRows) {
  if (!Array.isArray(rawRows)) return [];
  const byDate = new Map();
  for (const item of rawRows) {
    const date = String(item?.record_date || item?.date || '').trim();
    if (!Number.isFinite(parseIsoUtcMs(date))) continue;

    let debtT = null;
    if (item?.tot_pub_debt_out_amt !== undefined && item?.tot_pub_debt_out_amt !== null) {
      const rawUsd = Number(String(item.tot_pub_debt_out_amt).replace(/,/g, '').trim());
      if (Number.isFinite(rawUsd) && rawUsd > 0) {
        debtT = rawUsd / 1e12;
      }
    } else if (item?.debtT !== undefined && item?.debtT !== null) {
      const valT = Number(item.debtT);
      if (Number.isFinite(valT) && valT > 0) {
        debtT = valT;
      }
    }
    if (debtT === null || !Number.isFinite(debtT) || debtT <= 0) continue;
    byDate.set(date, { date, debtT });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function findClosestPointOnOrBefore(rows, targetIso) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (!targetIso) return rows[0];
  let lo = 0;
  let hi = rows.length - 1;
  let bestIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].date <= targetIso) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return bestIdx >= 0 ? rows[bestIdx] : rows[0];
}

export function filterDebtRowsByRange(rows, rangeId = '5Y') {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const cfg = US_DEBT_RANGES.find((r) => r.id === rangeId);
  if (!cfg || !cfg.years) return rows;
  const latest = rows[rows.length - 1];
  const cutoff = subtractYearsIso(latest.date, cfg.years);
  if (!cutoff) return rows;
  const filtered = rows.filter((r) => r.date >= cutoff);
  if (filtered.length >= 2) return filtered;
  return rows.slice(-Math.min(rows.length, 2));
}

export function computeDebtKpis(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const latest = rows[rows.length - 1];

  // 1) YoY (~365 calendar days ago)
  const targetYoyDate = subtractDaysIso(latest.date, 365);
  const yoyBase = findClosestPointOnOrBefore(rows, targetYoyDate);
  const yoyDays = yoyBase ? daysBetweenIso(yoyBase.date, latest.date) : 0;
  const hasValidYoy = Boolean(yoyBase && yoyBase.date !== latest.date && yoyDays >= 330 && yoyBase.debtT > 0);
  const yoyDeltaT = hasValidYoy ? latest.debtT - yoyBase.debtT : null;
  const yoyPct = hasValidYoy ? (yoyDeltaT / yoyBase.debtT) * 100 : null;

  // 2) Recent 90-day daily average pace (in 億美元 / day; 1T = 10,000 億)
  const target90Date = subtractDaysIso(latest.date, 90);
  const base90 = findClosestPointOnOrBefore(rows, target90Date);
  const days90 = base90 ? daysBetweenIso(base90.date, latest.date) : 0;
  const hasValid90 = Boolean(base90 && base90.date !== latest.date && days90 >= 14);
  const delta90T = hasValid90 ? latest.debtT - base90.debtT : null;
  const dailyPaceYi = hasValid90 ? (delta90T * 10000) / days90 : null;

  return {
    latest,
    yoy: {
      available: hasValidYoy,
      deltaT: yoyDeltaT,
      pct: yoyPct,
      baseDate: yoyBase?.date || '',
      baseDebtT: yoyBase?.debtT ?? null,
    },
    pace90d: {
      available: hasValid90,
      dailyYi: dailyPaceYi,
      deltaT: delta90T,
      days: days90,
      baseDate: base90?.date || '',
    },
  };
}

export function computeRangeStats(filteredRows) {
  if (!Array.isArray(filteredRows) || filteredRows.length === 0) {
    return null;
  }
  const start = filteredRows[0];
  const end = filteredRows[filteredRows.length - 1];
  const deltaT = end.debtT - start.debtT;
  const pct = start.debtT > 0 ? (deltaT / start.debtT) * 100 : 0;
  let minDebtT = Infinity;
  let maxDebtT = -Infinity;
  for (const r of filteredRows) {
    if (r.debtT < minDebtT) minDebtT = r.debtT;
    if (r.debtT > maxDebtT) maxDebtT = r.debtT;
  }
  return {
    startDate: start.date,
    startDebtT: start.debtT,
    endDate: end.date,
    endDebtT: end.debtT,
    deltaT,
    pct,
    minDebtT,
    maxDebtT,
  };
}

export function alignYieldToDebtRows(debtRows, yieldPoints, maxStaleDays = 14) {
  if (!Array.isArray(debtRows) || debtRows.length === 0) return [];
  if (!Array.isArray(yieldPoints) || yieldPoints.length === 0) {
    return debtRows.map(() => null);
  }
  const sortedYields = yieldPoints
    .filter((p) => p && Number.isFinite(parseIsoUtcMs(p.date)) && Number.isFinite(Number(p.yieldPct)))
    .map((p) => ({ date: p.date, yieldPct: Number(p.yieldPct) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sortedYields.length === 0) return debtRows.map(() => null);

  const out = new Array(debtRows.length).fill(null);
  let j = 0;
  for (let i = 0; i < debtRows.length; i += 1) {
    const dDate = debtRows[i].date;
    while (j + 1 < sortedYields.length && sortedYields[j + 1].date <= dDate) {
      j += 1;
    }
    const candidate = sortedYields[j];
    if (candidate && candidate.date <= dDate) {
      const gap = daysBetweenIso(candidate.date, dDate);
      if (gap >= 0 && gap <= maxStaleDays) {
        out[i] = candidate.yieldPct;
      }
    }
  }
  return out;
}

export function formatDebtAxisTick(valT, spanT) {
  if (!Number.isFinite(valT)) return '';
  if (Number.isFinite(spanT) && spanT < 0.8) {
    return `$${valT.toFixed(2)}T`;
  }
  if (Number.isFinite(spanT) && spanT < 4) {
    return `$${valT.toFixed(1)}T`;
  }
  return `$${Math.round(valT)}T`;
}

export function readUsDebtCache(nowMs = Date.now(), storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(US_DEBT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const rows = parseFiscalDebtRows(parsed?.rows);
    if (rows.length === 0) return null;
    const fetchedAtMs = Number(parsed?.fetchedAtMs || 0);
    const isFresh = fetchedAtMs > 0 && nowMs - fetchedAtMs < US_DEBT_CACHE_TTL_MS;
    const updatedDate =
      typeof parsed?.updatedDate === 'string' && ISO_DATE_RE.test(parsed.updatedDate)
        ? parsed.updatedDate
        : fetchedAtMs > 0
        ? formatIsoDateTaipei(fetchedAtMs)
        : rows[rows.length - 1].date;
    return {
      rows,
      fetchedAtMs,
      updatedDate,
      isFresh,
    };
  } catch {
    return null;
  }
}

export function writeUsDebtCache(rows, nowMs = Date.now(), storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || !Array.isArray(rows) || rows.length === 0) return null;
  const compactRows = rows
    .filter((r) => r && typeof r.date === 'string' && Number.isFinite(Number(r.debtT)))
    .map((r) => ({
      date: r.date,
      debtT: Number(Number(r.debtT).toFixed(6)),
    }));
  if (compactRows.length === 0) return null;
  const updatedDate = formatIsoDateTaipei(nowMs);
  const payload = {
    fetchedAtMs: nowMs,
    updatedDate,
    rows: compactRows,
  };
  try {
    storage.setItem(US_DEBT_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
  return payload;
}

export function readUs10yHistoryCache(
  nowMs = Date.now(),
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(US10Y_HISTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const points = Array.isArray(parsed?.points)
      ? parsed.points.filter((p) => p && ISO_DATE_RE.test(p.date) && Number.isFinite(Number(p.yieldPct)))
      : [];
    if (points.length === 0) return null;
    const fetchedAtMs = Number(parsed?.fetchedAtMs || 0);
    const isFresh = fetchedAtMs > 0 && nowMs - fetchedAtMs < US10Y_HISTORY_TTL_MS;
    return { points, fetchedAtMs, isFresh };
  } catch {
    return null;
  }
}

export function writeUs10yHistoryCache(
  points,
  nowMs = Date.now(),
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage || !Array.isArray(points) || points.length === 0) return null;
  const payload = {
    fetchedAtMs: nowMs,
    points: points.map((p) => ({ date: p.date, yieldPct: Number(Number(p.yieldPct).toFixed(3)) })),
  };
  try {
    storage.setItem(US10Y_HISTORY_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
  return payload;
}
