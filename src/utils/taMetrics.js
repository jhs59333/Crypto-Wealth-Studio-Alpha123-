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
