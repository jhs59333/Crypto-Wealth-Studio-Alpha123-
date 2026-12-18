/**
 * Pure ESM Technical Analysis & Market Structure Metrics
 * Zero external dependencies. Safe for both browser (Vite) and Node ESM tests.
 */

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

function extractClose(item) {
  if (item && typeof item === 'object') {
    return toFiniteNumber(item.close);
  }
  return toFiniteNumber(item);
}

function lastNonNull(arr) {
  if (!Array.isArray(arr)) return null;
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i] !== null && Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}

function roundPrice(price) {
  if (!Number.isFinite(price) || price <= 0) return price;
  return Number(price.toPrecision(6));
}

/**
 * Simple Moving Average.
 * @param {Array<number|null>} values
 * @param {number} period
 * @returns {Array<number|null>}
 */
export function calcSMA(values, period) {
  if (!Array.isArray(values)) return [];
  const p = Math.trunc(Number(period));
  if (!Number.isFinite(p) || p <= 0) {
    return values.map(() => null);
  }

  const out = new Array(values.length).fill(null);
  if (values.length < p) return out;

  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let valid = true;
    for (let j = i - p + 1; j <= i; j += 1) {
      const v = toFiniteNumber(values[j]);
      if (v === null) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (valid) {
      out[i] = sum / p;
    }
  }
  return out;
}

export function calcEMA(values, period) {
  if (!Array.isArray(values)) return [];
  const p = Math.trunc(Number(period));
  if (!Number.isFinite(p) || p <= 0) {
    return values.map(() => null);
  }

  const out = new Array(values.length).fill(null);
  if (values.length < p) return out;

  const k = 2 / (p + 1);
  let seedIdx = -1;
  let sum = 0;
  let validRun = 0;

  for (let i = 0; i < values.length; i += 1) {
    const v = toFiniteNumber(values[i]);
    if (v === null) {
      sum = 0;
      validRun = 0;
      continue;
    }
    sum += v;
    validRun += 1;
    if (validRun === p) {
      seedIdx = i;
      out[seedIdx] = sum / p;
      break;
    }
  }

  if (seedIdx < 0) return out;

  for (let i = seedIdx + 1; i < values.length; i += 1) {
    const v = toFiniteNumber(values[i]);
    const prev = out[i - 1];
    if (v !== null && prev !== null && Number.isFinite(prev)) {
      out[i] = v * k + prev * (1 - k);
    }
  }
  return out;
}

/**
 * TradingView Bull Market Support Band · W (20W SMA + 21W EMA).
 */
export function calcBullMarketSupportBand(weeklyCandles, livePrice = null) {
  if (!Array.isArray(weeklyCandles) || weeklyCandles.length === 0) {
    return {
      points: [],
      latestSma20W: null,
      latestEma21W: null,
      bandUpper: null,
      bandLower: null,
      position: 'unknown',
    };
  }

  const sorted = [...weeklyCandles]
    .filter((c) => c && Number.isFinite(Number(c.ts)) && Number.isFinite(Number(c.close)) && Number(c.close) > 0)
    .sort((a, b) => Number(a.ts) - Number(b.ts));

  if (sorted.length === 0) {
    return {
      points: [],
      latestSma20W: null,
      latestEma21W: null,
      bandUpper: null,
      bandLower: null,
      position: 'unknown',
    };
  }

  const closes = sorted.map((c) => Number(c.close));
  const live = toFiniteNumber(livePrice);
  if (live !== null && live > 0 && closes.length > 0) {
    closes[closes.length - 1] = live;
  }

  const sma20Arr = calcSMA(closes, 20);
  const ema21Arr = calcEMA(closes, 21);

  const points = sorted.map((c, idx) => ({
    ts: Number(c.ts),
    sma20W: sma20Arr[idx] !== null && Number.isFinite(sma20Arr[idx]) ? sma20Arr[idx] : null,
    ema21W: ema21Arr[idx] !== null && Number.isFinite(ema21Arr[idx]) ? ema21Arr[idx] : null,
  }));

  const latestSma20W = lastNonNull(sma20Arr);
  const latestEma21W = lastNonNull(ema21Arr);
  const bandUpper =
    latestSma20W !== null && latestEma21W !== null ? Math.max(latestSma20W, latestEma21W) : null;
  const bandLower =
    latestSma20W !== null && latestEma21W !== null ? Math.min(latestSma20W, latestEma21W) : null;

  const refPrice = live !== null && live > 0 ? live : closes[closes.length - 1];
  let position = 'unknown';
  if (bandUpper !== null && bandLower !== null && Number.isFinite(refPrice)) {
    if (refPrice > bandUpper) position = 'above';
    else if (refPrice < bandLower) position = 'below';
    else position = 'inside';
  }

  return {
    points,
    latestSma20W,
    latestEma21W,
    bandUpper,
    bandLower,
    position,
  };
}

/**
 * Aligns weekly Bull Market Support Band values cleanly onto 1W, 1D, or 4H candles.
 */
export function mapWeeklyBmsbToCandles(candles, weeklyBmsbPoints, bar = '1D') {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  if (!Array.isArray(weeklyBmsbPoints) || weeklyBmsbPoints.length === 0) {
    return candles.map(() => ({ sma20W: null, ema21W: null }));
  }

  const byTs = new Map();
  for (const w of weeklyBmsbPoints) {
    if (w && Number.isFinite(Number(w.ts))) {
      byTs.set(Number(w.ts), w);
    }
  }

  if (String(bar).toUpperCase() === '1W') {
    return candles.map((c, idx) => {
      const exact = byTs.get(Number(c?.ts));
      if (exact) return { sma20W: exact.sma20W, ema21W: exact.ema21W };
      // Fallback: find latest weekly point <= c.ts (or matching index)
      const cTs = Number(c?.ts);
      let picked = weeklyBmsbPoints[idx] || null;
      if (Number.isFinite(cTs)) {
        for (let j = weeklyBmsbPoints.length - 1; j >= 0; j -= 1) {
          if (weeklyBmsbPoints[j].ts <= cTs) {
            picked = weeklyBmsbPoints[j];
            break;
          }
        }
      }
      return {
        sma20W: picked ? picked.sma20W : null,
        ema21W: picked ? picked.ema21W : null,
      };
    });
  }

  // Smooth linear interpolation across weekly nodes for 1D / 4H charts
  const lerpVal = (v0, v1, frac) => {
    if (v0 !== null && v1 !== null) return v0 + (v1 - v0) * frac;
    return v0 !== null ? v0 : v1;
  };

  return candles.map((c) => {
    const cTs = Number(c?.ts);
    if (!Number.isFinite(cTs)) return { sma20W: null, ema21W: null };

    if (cTs < weeklyBmsbPoints[0].ts) {
      return { sma20W: null, ema21W: null };
    }

    let leftIdx = 0;
    for (let i = 0; i < weeklyBmsbPoints.length; i += 1) {
      if (weeklyBmsbPoints[i].ts <= cTs) leftIdx = i;
      else break;
    }

    const w0 = weeklyBmsbPoints[leftIdx];
    const w1 = weeklyBmsbPoints[leftIdx + 1] || null;
    if (!w1 || w1.ts <= w0.ts) {
      return { sma20W: w0.sma20W, ema21W: w0.ema21W };
    }

    const frac = Math.max(0, Math.min(1, (cTs - w0.ts) / (w1.ts - w0.ts)));
    return {
      sma20W: lerpVal(w0.sma20W, w1.sma20W, frac),
      ema21W: lerpVal(w0.ema21W, w1.ema21W, frac),
    };
  });
}

/**
 * Relative Strength Index with Wilder's smoothing.
 * @param {Array<number>} closes
 * @param {number} period
 * @returns {{ series: Array<number|null>, latest: number|null }}
 */
export function calcRSI(closes, period = 14) {
  if (!Array.isArray(closes)) return { series: [], latest: null };
  const p = Math.trunc(Number(period));
  const series = new Array(closes.length).fill(null);
  if (!Number.isFinite(p) || p <= 0 || closes.length <= p) {
    return { series, latest: null };
  }

  const nums = closes.map(extractClose);
  if (nums.some((v) => v === null)) {
    // Process contiguous finite suffix or skip invalid points carefully
    let startIdx = -1;
    for (let i = nums.length - 1; i >= 0; i -= 1) {
      if (nums[i] === null) {
        startIdx = i + 1;
        break;
      }
    }
    if (startIdx < 0) startIdx = 0;
    if (nums.length - startIdx <= p) {
      return { series, latest: null };
    }
    const sub = calcRSI(nums.slice(startIdx), p);
    for (let k = 0; k < sub.series.length; k += 1) {
      series[startIdx + k] = sub.series[k];
    }
    return { series, latest: sub.latest };
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= p; i += 1) {
    const delta = nums[i] - nums[i - 1];
    if (delta > 0) gainSum += delta;
    else if (delta < 0) lossSum += -delta;
  }

  let avgGain = gainSum / p;
  let avgLoss = lossSum / p;

  const computeRsi = (g, l) => {
    if (l === 0) return g === 0 ? 50 : 100;
    if (g === 0) return 0;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  series[p] = computeRsi(avgGain, avgLoss);

  for (let i = p + 1; i < nums.length; i += 1) {
    const delta = nums[i] - nums[i - 1];
    const g = delta > 0 ? delta : 0;
    const l = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (p - 1) + g) / p;
    avgLoss = (avgLoss * (p - 1) + l) / p;
    series[i] = computeRsi(avgGain, avgLoss);
  }

  return {
    series,
    latest: lastNonNull(series),
  };
}

/**
 * Average True Range with Wilder's smoothing.
 * @param {Array<{ high: number, low: number, close: number }>} candles
 * @param {number} period
 * @returns {{ series: Array<number|null>, latest: number|null, latestPct: number|null }}
 */
export function calcATR(candles, period = 14) {
  if (!Array.isArray(candles)) {
    return { series: [], latest: null, latestPct: null };
  }
  const p = Math.trunc(Number(period));
  const series = new Array(candles.length).fill(null);
  if (!Number.isFinite(p) || p <= 0 || candles.length < p) {
    return { series, latest: null, latestPct: null };
  }

  const trs = new Array(candles.length).fill(null);
  for (let i = 0; i < candles.length; i += 1) {
    const cur = candles[i];
    const high = toFiniteNumber(cur?.high);
    const low = toFiniteNumber(cur?.low);
    const close = toFiniteNumber(cur?.close);
    if (high === null || low === null || close === null || high < low) {
      trs[i] = null;
      continue;
    }
    if (i === 0) {
      trs[i] = high - low;
    } else {
      const prevClose = toFiniteNumber(candles[i - 1]?.close);
      trs[i] =
        prevClose === null
          ? high - low
          : Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    }
  }

  // Ensure initial p bars have valid TRs (fallback to contiguous suffix if gaps exist)
  let initStart = 0;
  let validRun = 0;
  let firstValidIdx = -1;
  for (let i = 0; i < trs.length; i += 1) {
    if (trs[i] !== null) {
      if (validRun === 0) initStart = i;
      validRun += 1;
      if (validRun === p) {
        firstValidIdx = i;
        break;
      }
    } else {
      validRun = 0;
    }
  }

  if (firstValidIdx < 0) {
    return { series, latest: null, latestPct: null };
  }

  let trSum = 0;
  for (let i = initStart; i <= firstValidIdx; i += 1) {
    trSum += trs[i];
  }
  let atr = trSum / p;
  series[firstValidIdx] = atr;

  for (let i = firstValidIdx + 1; i < trs.length; i += 1) {
    if (trs[i] === null) {
      series[i] = null;
      continue;
    }
    atr = (atr * (p - 1) + trs[i]) / p;
    series[i] = atr;
  }

  const latest = lastNonNull(series);
  let latestClose = null;
  for (let i = candles.length - 1; i >= 0; i -= 1) {
    const c = toFiniteNumber(candles[i]?.close);
    if (c !== null && c > 0) {
      latestClose = c;
      break;
    }
  }

  const latestPct =
    latest !== null && latestClose !== null && latestClose > 0
      ? (latest / latestClose) * 100
      : null;

  return { series, latest, latestPct };
}

/**
 * Full structural TA + suggested support analysis for a coin.
 * @param {Array<{ ts: number, open: number, high: number, low: number, close: number }>} candles
 * @param {number} [currentPrice]
 */
export function analyzeCoinStructure(candles, currentPrice) {
  const validCandles = Array.isArray(candles)
    ? candles.filter(
        (c) =>
          toFiniteNumber(c?.high) !== null &&
          toFiniteNumber(c?.low) !== null &&
          toFiniteNumber(c?.close) !== null &&
          c.close > 0
      )
    : [];

  if (validCandles.length === 0) {
    return {
      ma20: null,
      ma50: null,
      ma200: null,
      ma200DevPct: null,
      rsi14: null,
      atr14: null,
      atrPct: null,
      periodHigh: null,
      periodLow: null,
      suggestedSupports: [],
    };
  }

  const closes = validCandles.map((c) => Number(c.close));
  const lastClose = closes[closes.length - 1];
  const liveNum = toFiniteNumber(currentPrice);
  const refPrice = liveNum !== null && liveNum > 0 ? liveNum : lastClose;

  const ma20 = lastNonNull(calcSMA(closes, 20));
  const ma50 = lastNonNull(calcSMA(closes, 50));
  const ma200 = lastNonNull(calcSMA(closes, 200));
  const ma200DevPct =
    ma200 !== null && ma200 > 0 && refPrice > 0 ? ((refPrice - ma200) / ma200) * 100 : null;

  const { latest: rsi14 } = calcRSI(closes, 14);
  const atrResult = calcATR(validCandles, 14);
  const atr14 = atrResult.latest;
  const atrPct = atr14 !== null && refPrice > 0 ? (atr14 / refPrice) * 100 : atrResult.latestPct;

  let periodHigh = -Infinity;
  let periodLow = Infinity;
  for (const c of validCandles) {
    const h = Number(c.high);
    const l = Number(c.low);
    if (h > periodHigh) periodHigh = h;
    if (l < periodLow) periodLow = l;
  }
  if (!Number.isFinite(periodHigh)) periodHigh = null;
  if (!Number.isFinite(periodLow)) periodLow = null;

  const suggestedSupports = [];
  if (ma200 !== null && Number.isFinite(ma200) && ma200 > 0) {
    suggestedSupports.push({
      id: 'ma200',
      label: 'MA200 支撐',
      price: roundPrice(ma200),
    });
  }
  if (periodLow !== null && Number.isFinite(periodLow) && periodLow > 0) {
    suggestedSupports.push({
      id: 'periodLow',
      label: `${validCandles.length}D 區間低點`,
      price: roundPrice(periodLow),
    });
  }
  if (atr14 !== null && Number.isFinite(atr14) && atr14 > 0) {
    const p1 = refPrice - atr14;
    if (p1 > 0) {
      suggestedSupports.push({
        id: 'atr1',
        label: '現價 - 1×ATR',
        price: roundPrice(p1),
      });
    }
    const p2 = refPrice - 2 * atr14;
    if (p2 > 0) {
      suggestedSupports.push({
        id: 'atr2',
        label: '現價 - 2×ATR',
        price: roundPrice(p2),
      });
    }
  }

  return {
    ma20,
    ma50,
    ma200,
    ma200DevPct,
    rsi14,
    atr14,
    atrPct,
    periodHigh,
    periodLow,
    suggestedSupports,
  };
}

function extractValidCandles(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.candles) ? raw.candles : [];
  return list
    .filter(
      (c) =>
        toFiniteNumber(c?.high) !== null &&
        toFiniteNumber(c?.low) !== null &&
        toFiniteNumber(c?.close) !== null &&
        Number(c.close) > 0 &&
        Number(c.high) >= Number(c.low)
    )
    .map((c) => ({
      ts: toFiniteNumber(c.ts) || 0,
      open: toFiniteNumber(c.open) || Number(c.close),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: toFiniteNumber(c.volume) || 0,
    }))
    .sort((a, b) => a.ts - b.ts);
}

const TA_CST_OFFSET_MS = 8 * 3600 * 1000;

function computeCycle16hAnchors(c1h, spot, nowMs) {
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const taipeiDate = new Date(safeNow + TA_CST_OFFSET_MS);
  const y = taipeiDate.getUTCFullYear();
  const m = taipeiDate.getUTCMonth();
  const d = taipeiDate.getUTCDate();
  const today16Ms = Date.UTC(y, m, d, 16, 0, 0, 0) - TA_CST_OFFSET_MS;
  const yesterday16Ms = Date.UTC(y, m, d - 1, 16, 0, 0, 0) - TA_CST_OFFSET_MS;
  const activeStartMs = safeNow < today16Ms ? yesterday16Ms : today16Ms;
  const prevCycleStartMs = activeStartMs - 86400_000;

  const empty = {
    activeStartMs,
    prevCycleStartMs,
    anchor16hPrice: null,
    prevAnchor16hPrice: null,
    since16hReturnPct: null,
    prevCycleReturnPct: null,
    since16hHigh: null,
    since16hLow: null,
    since16hPosition: null,
    anchorSource: 'unavailable',
  };

  if (!Array.isArray(c1h) || c1h.length === 0) return empty;
  const firstTs = c1h[0].ts;
  const lastTs = c1h[c1h.length - 1].ts;
  if (!(firstTs > 0 && lastTs > 0)) return empty;

  const findNearestBarPrice = (targetMs) => {
    let best = null;
    let bestDist = Infinity;
    for (const bar of c1h) {
      const dist = Math.abs(bar.ts - targetMs);
      if (dist < bestDist) {
        bestDist = dist;
        best = bar;
      }
    }
    if (!best || bestDist > 90 * 60 * 1000) return null;
    if (best.ts < targetMs && targetMs - best.ts > 30 * 60 * 1000) {
      return best.close > 0 ? best.close : best.open;
    }
    return best.open > 0 ? best.open : best.close;
  };

  const anchor16hPrice = findNearestBarPrice(activeStartMs);
  const prevAnchor16hPrice = findNearestBarPrice(prevCycleStartMs);

  let since16hHigh = null;
  let since16hLow = null;
  const windowBars = c1h.filter((b) => b.ts >= activeStartMs && b.ts <= safeNow + 3600_000);
  if (anchor16hPrice !== null && (windowBars.length > 0 || (spot !== null && spot > 0))) {
    let hi = windowBars.length > 0 ? -Infinity : anchor16hPrice;
    let lo = windowBars.length > 0 ? Infinity : anchor16hPrice;
    for (const b of windowBars) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    if (spot !== null && spot > 0) {
      if (spot > hi) hi = spot;
      if (spot < lo) lo = spot;
    }
    if (Number.isFinite(hi) && hi > 0) since16hHigh = hi;
    if (Number.isFinite(lo) && lo > 0) since16hLow = lo;
  }

  const since16hReturnPct =
    anchor16hPrice !== null && anchor16hPrice > 0 && spot !== null && spot > 0
      ? ((spot - anchor16hPrice) / anchor16hPrice) * 100
      : null;

  const prevCycleReturnPct =
    anchor16hPrice !== null &&
    anchor16hPrice > 0 &&
    prevAnchor16hPrice !== null &&
    prevAnchor16hPrice > 0
      ? ((anchor16hPrice - prevAnchor16hPrice) / prevAnchor16hPrice) * 100
      : null;

  const since16hPosition =
    since16hHigh !== null &&
    since16hLow !== null &&
    since16hHigh > since16hLow &&
    spot !== null &&
    spot > 0
      ? Math.max(0, Math.min(1, (spot - since16hLow) / (since16hHigh - since16hLow)))
      : null;

  return {
    activeStartMs,
    prevCycleStartMs,
    anchor16hPrice: anchor16hPrice !== null ? roundPrice(anchor16hPrice) : null,
    prevAnchor16hPrice: prevAnchor16hPrice !== null ? roundPrice(prevAnchor16hPrice) : null,
    since16hReturnPct: since16hReturnPct !== null ? Number(since16hReturnPct.toFixed(3)) : null,
    prevCycleReturnPct: prevCycleReturnPct !== null ? Number(prevCycleReturnPct.toFixed(3)) : null,
    since16hHigh: since16hHigh !== null ? roundPrice(since16hHigh) : null,
    since16hLow: since16hLow !== null ? roundPrice(since16hLow) : null,
    since16hPosition: since16hPosition !== null ? Number(since16hPosition.toFixed(4)) : null,
    anchorSource: anchor16hPrice !== null ? '1h_16h_cst' : 'unavailable',
  };
}

function computeEmaSummary(candles) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { ema9: null, ema21: null, ema50: null, spreadPct: null, slopePct: null };
  }
  const closes = candles.map((c) => c.close);
  const ema9Arr = calcEMA(closes, 9);
  const ema21Arr = calcEMA(closes, 21);
  const ema50Arr = calcEMA(closes, 50);
  const ema9 = lastNonNull(ema9Arr);
  const ema21 = lastNonNull(ema21Arr);
  const ema50 = lastNonNull(ema50Arr);

  const spreadPct =
    ema9 !== null && ema21 !== null && ema21 > 0 ? ((ema9 - ema21) / ema21) * 100 : null;

  let slopePct = null;
  const lookback = 3;
  if (ema21Arr.length > lookback) {
    const cur = ema21Arr[ema21Arr.length - 1];
    const prev = ema21Arr[ema21Arr.length - 1 - lookback];
    if (cur !== null && prev !== null && prev > 0) {
      slopePct = ((cur - prev) / prev) * 100;
    }
  }

  return {
    ema9: ema9 !== null ? roundPrice(ema9) : null,
    ema21: ema21 !== null ? roundPrice(ema21) : null,
    ema50: ema50 !== null ? roundPrice(ema50) : null,
    spreadPct: spreadPct !== null ? Number(spreadPct.toFixed(3)) : null,
    slopePct: slopePct !== null ? Number(slopePct.toFixed(3)) : null,
  };
}

function classify4hSwingStructure(c4h) {
  if (!Array.isArray(c4h) || c4h.length < 6) return 'unknown';
  const windowSize = c4h.length >= 12 ? 6 : Math.floor(c4h.length / 2);
  const prevBars = c4h.slice(-windowSize * 2, -windowSize);
  const currBars = c4h.slice(-windowSize);
  if (prevBars.length === 0 || currBars.length === 0) return 'unknown';

  const prevHigh = Math.max(...prevBars.map((b) => b.high));
  const prevLow = Math.min(...prevBars.map((b) => b.low));
  const currHigh = Math.max(...currBars.map((b) => b.high));
  const currLow = Math.min(...currBars.map((b) => b.low));

  const hiEps = prevHigh * 0.0015;
  const loEps = prevLow * 0.0015;

  if (currHigh > prevHigh + hiEps && currLow > prevLow + loEps) return 'hh_hl';
  if (currHigh < prevHigh - hiEps && currLow < prevLow - loEps) return 'lh_ll';
  if (currHigh <= prevHigh + hiEps && currLow >= prevLow - loEps) return 'compression';
  if (currHigh > prevHigh + hiEps && currLow < prevLow - loEps) return 'expansion';
  return 'mixed';
}

/**
 * Computes real-time volatility, crash-velocity, range-position, and 16:00→16:00 CST trend signals
 * for BTC/ETH Dual Investment without external third-party dependencies.
 * Gracefully degrades from 1H/4H/1D Klines -> 24H high/low ticker -> safe defaults.
 */
export function computeDualMarketSignals(klinesByBar = {}, liveTicker = {}, symbol = 'BTC', options = {}) {
  const sym = String(symbol || 'BTC').toUpperCase();
  const c1h = extractValidCandles(klinesByBar['1H'] || klinesByBar['1h']);
  const c4h = extractValidCandles(klinesByBar['4H'] || klinesByBar['4h']);
  const c1d = extractValidCandles(klinesByBar['1D'] || klinesByBar['1d']);

  const latestCandleClose =
    (c1h.length > 0 && c1h[c1h.length - 1].close) ||
    (c4h.length > 0 && c4h[c4h.length - 1].close) ||
    (c1d.length > 0 && c1d[c1d.length - 1].close) ||
    null;

  const tickerSpot = toFiniteNumber(liveTicker?.price);
  const spot = tickerSpot !== null && tickerSpot > 0 ? tickerSpot : latestCandleClose;

  const atr1dRes = calcATR(c1d, 14);
  const atr4hRes = calcATR(c4h, 14);
  const atr1dAbs = atr1dRes.latest;
  const atr4hAbs = atr4hRes.latest;

  const atr1dPct =
    atr1dAbs !== null && spot !== null && spot > 0
      ? (atr1dAbs / spot) * 100
      : atr1dRes.latestPct;
  const atr4hPct =
    atr4hAbs !== null && spot !== null && spot > 0
      ? (atr4hAbs / spot) * 100
      : atr4hRes.latestPct;

  let change1hPct = null;
  if (c1h.length >= 2 && spot !== null && spot > 0) {
    const prevClose = c1h[c1h.length - 2].close;
    if (prevClose > 0) {
      change1hPct = ((spot - prevClose) / prevClose) * 100;
    }
  } else if (c1h.length === 1 && spot !== null && spot > 0) {
    const open1h = c1h[0].open;
    if (open1h > 0) {
      change1hPct = ((spot - open1h) / open1h) * 100;
    }
  }

  let change4hPct = null;
  if (c4h.length >= 2 && spot !== null && spot > 0) {
    const prev4h = c4h[c4h.length - 2].close;
    if (prev4h > 0) change4hPct = ((spot - prev4h) / prev4h) * 100;
  } else if (c1h.length >= 5 && spot !== null && spot > 0) {
    const prev4h = c1h[c1h.length - 5].close;
    if (prev4h > 0) change4hPct = ((spot - prev4h) / prev4h) * 100;
  }

  let drawdown4hAtr = null;
  if (c4h.length > 0 && atr4hAbs !== null && atr4hAbs > 0 && spot !== null && spot > 0) {
    const recentWindow = c4h.slice(-3);
    let recentHigh4h = -Infinity;
    for (const bar of recentWindow) {
      if (bar.high > recentHigh4h) recentHigh4h = bar.high;
    }
    if (Number.isFinite(recentHigh4h)) {
      drawdown4hAtr = Math.max(0, (recentHigh4h - spot) / atr4hAbs);
    }
  }

  let low7d = null;
  let high7d = null;
  const lowSource = c1d.length >= 7 ? c1d.slice(-7) : c4h.slice(-42);
  if (lowSource.length > 0) {
    let minL = Infinity;
    let maxH = -Infinity;
    for (const bar of lowSource) {
      if (bar.low < minL) minL = bar.low;
      if (bar.high > maxH) maxH = bar.high;
    }
    if (Number.isFinite(minL) && minL > 0) low7d = minL;
    if (Number.isFinite(maxH) && maxH > 0) high7d = maxH;
  }
  const rangePosition7d =
    high7d !== null && low7d !== null && high7d > low7d && spot !== null && spot > 0
      ? Math.max(0, Math.min(1, (spot - low7d) / (high7d - low7d)))
      : null;

  const rsiSource = c1d.length > 14 ? c1d : c4h;
  const { latest: rsi14 } = calcRSI(
    rsiSource.map((b) => b.close),
    14
  );
  const { latest: rsi1h } = calcRSI(
    c1h.map((b) => b.close),
    14
  );
  const { latest: rsi4h } = calcRSI(
    c4h.map((b) => b.close),
    14
  );

  const ema1h = computeEmaSummary(c1h);
  const ema4h = computeEmaSummary(c4h);
  const structure4h = classify4hSwingStructure(c4h);
  const cycle16h = computeCycle16hAnchors(c1h, spot, options?.nowMs);

  let volumeRatio1h = null;
  if (c1h.length >= 10) {
    const recentVolBars = c1h.slice(-21, -1);
    const volSum = recentVolBars.reduce((acc, b) => acc + (b.volume || 0), 0);
    const avgVol = recentVolBars.length > 0 ? volSum / recentVolBars.length : 0;
    const latestVol = c1h[c1h.length - 1]?.volume || 0;
    if (avgVol > 0 && latestVol > 0) {
      volumeRatio1h = Number((latestVol / avgVol).toFixed(2));
    }
  }

  const high24h = toFiniteNumber(liveTicker?.high24h);
  const low24h = toFiniteNumber(liveTicker?.low24h);
  const range24hPct =
    high24h !== null && low24h !== null && low24h > 0 && high24h >= low24h
      ? ((high24h - low24h) / low24h) * 100
      : null;
  const position24h =
    high24h !== null && low24h !== null && high24h > low24h && spot !== null && spot > 0
      ? Math.max(0, Math.min(1, (spot - low24h) / (high24h - low24h)))
      : null;

  const sigmaCandidates = [
    atr1dPct !== null && atr1dPct > 0 ? atr1dPct : null,
    atr4hPct !== null && atr4hPct > 0 ? Math.sqrt(6) * atr4hPct : null,
    range24hPct !== null && range24hPct > 0 ? 0.65 * range24hPct : null,
  ].filter((v) => v !== null && Number.isFinite(v));

  const fallbackSigmaPct = sym === 'ETH' ? 4.2 : 3.0;
  const sigmaEffPct =
    sigmaCandidates.length > 0 ? Math.max(...sigmaCandidates) : fallbackSigmaPct;

  const signalQuality =
    atr1dPct !== null || atr4hPct !== null || change1hPct !== null
      ? 'full_klines'
      : range24hPct !== null
        ? 'ticker_only'
        : 'fallback';

  return {
    symbol: sym,
    spot,
    sigmaEffPct: Number(sigmaEffPct.toFixed(3)),
    atr1dPct: atr1dPct !== null ? Number(atr1dPct.toFixed(3)) : null,
    atr4hPct: atr4hPct !== null ? Number(atr4hPct.toFixed(3)) : null,
    atr4hAbs: atr4hAbs !== null ? Number(atr4hAbs.toFixed(4)) : null,
    change1hPct: change1hPct !== null ? Number(change1hPct.toFixed(3)) : null,
    change4hPct: change4hPct !== null ? Number(change4hPct.toFixed(3)) : null,
    drawdown4hAtr: drawdown4hAtr !== null ? Number(drawdown4hAtr.toFixed(3)) : null,
    range24hPct: range24hPct !== null ? Number(range24hPct.toFixed(3)) : null,
    position24h: position24h !== null ? Number(position24h.toFixed(4)) : null,
    low7d: low7d !== null ? roundPrice(low7d) : null,
    high7d: high7d !== null ? roundPrice(high7d) : null,
    rangePosition7d: rangePosition7d !== null ? Number(rangePosition7d.toFixed(4)) : null,
    rsi14: rsi14 !== null ? Number(rsi14.toFixed(2)) : null,
    rsi1h: rsi1h !== null ? Number(rsi1h.toFixed(2)) : null,
    rsi4h: rsi4h !== null ? Number(rsi4h.toFixed(2)) : null,
    ema1h,
    ema4h,
    structure4h,
    cycle16h,
    volumeRatio1h,
    signalQuality,
  };
}
