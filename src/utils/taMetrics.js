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
 * Pearson correlation and linear Beta of percentage returns over aligned tails.
 * @param {Array<number|{close:number}>} assetCloses
 * @param {Array<number|{close:number}>} btcCloses
 * @param {number} window
 * @returns {{ correlation: number|null, beta: number|null, sampleSize: number }}
 */
export function calcCorrelationAndBeta(assetCloses, btcCloses, window = 30) {
  if (!Array.isArray(assetCloses) || !Array.isArray(btcCloses)) {
    return { correlation: null, beta: null, sampleSize: 0 };
  }
  const w = Math.trunc(Number(window));
  if (!Number.isFinite(w) || w < 2) {
    return { correlation: null, beta: null, sampleSize: 0 };
  }

  const tailLen = Math.min(assetCloses.length, btcCloses.length, w + 1);
  if (tailLen < 3) {
    return { correlation: null, beta: null, sampleSize: 0 };
  }

  const aTail = assetCloses.slice(-tailLen).map(extractClose);
  const bTail = btcCloses.slice(-tailLen).map(extractClose);

  const rA = [];
  const rB = [];
  for (let i = 1; i < tailLen; i += 1) {
    const a0 = aTail[i - 1];
    const a1 = aTail[i];
    const b0 = bTail[i - 1];
    const b1 = bTail[i];
    if (
      a0 !== null &&
      a1 !== null &&
      b0 !== null &&
      b1 !== null &&
      a0 > 0 &&
      a1 > 0 &&
      b0 > 0 &&
      b1 > 0
    ) {
      rA.push((a1 - a0) / a0);
      rB.push((b1 - b0) / b0);
    }
  }

  const sampleSize = rA.length;
  if (sampleSize < 2) {
    return { correlation: null, beta: null, sampleSize };
  }

  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < sampleSize; i += 1) {
    sumA += rA[i];
    sumB += rB[i];
  }
  const meanA = sumA / sampleSize;
  const meanB = sumB / sampleSize;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < sampleSize; i += 1) {
    const da = rA[i] - meanA;
    const db = rB[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }

  const beta = varB > 0 ? cov / varB : null;
  const denom = Math.sqrt(varA * varB);
  const correlation = denom > 0 ? Math.max(-1, Math.min(1, cov / denom)) : null;

  return {
    correlation,
    beta,
    sampleSize,
  };
}

/**
 * Timestamp-aligned Asset / BTC ratio series normalized to 0% on the first shared bar.
 * Falls back to nearest timestamp within 12h for cross-provider daily bars if exact ts matches < 2.
 * @param {Array<{ ts: number, close: number }>} assetCandles
 * @param {Array<{ ts: number, close: number }>} btcCandles
 * @returns {Array<{ ts: number, ratio: number, changePct: number }>}
 */
export function calcNormalizedRatioSeries(assetCandles, btcCandles) {
  if (!Array.isArray(assetCandles) || !Array.isArray(btcCandles)) return [];
  if (assetCandles.length === 0 || btcCandles.length === 0) return [];

  const cleanAsset = assetCandles
    .map((c) => ({ ts: toFiniteNumber(c?.ts), close: toFiniteNumber(c?.close) }))
    .filter((c) => c.ts !== null && c.close !== null && c.close > 0)
    .sort((a, b) => a.ts - b.ts);

  const cleanBtc = btcCandles
    .map((c) => ({ ts: toFiniteNumber(c?.ts), close: toFiniteNumber(c?.close) }))
    .filter((c) => c.ts !== null && c.close !== null && c.close > 0)
    .sort((a, b) => a.ts - b.ts);

  if (cleanAsset.length === 0 || cleanBtc.length === 0) return [];

  const btcMap = new Map();
  for (const b of cleanBtc) {
    btcMap.set(b.ts, b.close);
  }

  let pairs = [];
  for (const a of cleanAsset) {
    const bClose = btcMap.get(a.ts);
    if (bClose !== undefined) {
      pairs.push({ ts: a.ts, ratio: a.close / bClose });
    }
  }

  // Fallback for mixed OKX (UTC+8 1D) vs Binance (UTC 1d) daily bars
  if (pairs.length < 2) {
    const maxSkewMs = 12 * 3600 * 1000;
    const approxPairs = [];
    let j = 0;
    for (const a of cleanAsset) {
      while (j + 1 < cleanBtc.length && cleanBtc[j + 1].ts <= a.ts) {
        j += 1;
      }
      let best = cleanBtc[j];
      if (
        j + 1 < cleanBtc.length &&
        Math.abs(cleanBtc[j + 1].ts - a.ts) < Math.abs(best.ts - a.ts)
      ) {
        best = cleanBtc[j + 1];
      }
      if (best && Math.abs(best.ts - a.ts) <= maxSkewMs) {
        approxPairs.push({ ts: a.ts, ratio: a.close / best.close });
      }
    }
    if (approxPairs.length >= 2) {
      pairs = approxPairs;
    }
  }

  if (pairs.length === 0) return [];
  const baseRatio = pairs[0].ratio;
  if (!(baseRatio > 0)) return [];

  return pairs.map((pt) => ({
    ts: pt.ts,
    ratio: pt.ratio,
    changePct: ((pt.ratio - baseRatio) / baseRatio) * 100,
  }));
}

/**
 * Full structural TA + Beta + suggested support analysis for a coin.
 * @param {Array<{ ts: number, open: number, high: number, low: number, close: number }>} candles
 * @param {Array<{ ts: number, close: number }>} btcCandles
 * @param {number} [currentPrice]
 */
export function analyzeCoinStructure(candles, btcCandles, currentPrice) {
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
      corr30d: null,
      beta30d: null,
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

  const btcCloses = Array.isArray(btcCandles)
    ? btcCandles.map(extractClose).filter((v) => v !== null && v > 0)
    : [];
  const { correlation: corr30d, beta: beta30d } =
    btcCloses.length > 2
      ? calcCorrelationAndBeta(closes, btcCloses, 30)
      : { correlation: null, beta: null };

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
    corr30d,
    beta30d,
    suggestedSupports,
  };
}

function hashSymbol(symbol) {
  const s = String(symbol || 'BTC').toUpperCase();
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic fallback candles anchored near currentPrice for offline/sandbox preview.
 * @param {string} symbol
 * @param {number} currentPrice
 * @param {number} count
 * @returns {{ symbol: string, provider: string, isFallback: boolean, candles: Array<{ ts: number, open: number, high: number, low: number, close: number, volume: number }> }}
 */
export function buildOfflinePreviewCandles(symbol, currentPrice, count = 90) {
  const sym = String(symbol || 'BTC').toUpperCase();
  const n = Math.max(10, Math.min(365, Math.trunc(Number(count) || 90)));
  const rawAnchor = toFiniteNumber(currentPrice);
  const anchor = rawAnchor !== null && rawAnchor > 0 ? rawAnchor : 100;

  const seed = hashSymbol(sym);
  const phase = ((seed % 360) * Math.PI) / 180;
  const volScale = sym === 'BTC' ? 0.022 : sym === 'ETH' ? 0.029 : 0.038;
  const dayMs = 86400000;
  const endTs = Math.floor(Date.now() / dayMs) * dayMs;

  // Build deterministic relative path ending at 1.0 on the final bar
  const rawMultipliers = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / Math.max(1, n - 1);
    const wave1 = Math.sin(t * Math.PI * 3.2 + phase) * volScale * 2.1;
    const wave2 = Math.cos(t * Math.PI * 7.5 + phase * 1.7) * volScale * 0.9;
    const trend = (t - 0.5) * (sym === 'BTC' ? 0.06 : 0.1 * ((seed % 3) - 1));
    rawMultipliers[i] = Math.max(0.45, 1 + wave1 + wave2 + trend);
  }
  const endNorm = rawMultipliers[n - 1] || 1;
  const closes = rawMultipliers.map((m) => (m / endNorm) * anchor);

  const candles = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const close = closes[i];
    const prevClose = i > 0 ? closes[i - 1] : close * (1 - 0.008 * Math.cos(phase));
    const open = prevClose;
    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);
    const wickSeed = Math.abs(Math.sin((i + 1) * 12.9898 + seed));
    const wickUp = bodyMax * volScale * (0.25 + 0.55 * wickSeed);
    const wickDn = bodyMin * volScale * (0.25 + 0.55 * (1 - wickSeed));
    const high = bodyMax + wickUp;
    const low = Math.max(bodyMin * 0.5, bodyMin - wickDn);
    const baseVol = (anchor > 1000 ? 18000 : anchor > 5 ? 420000 : 18000000) * (0.7 + 0.6 * wickSeed);

    candles[i] = {
      ts: endTs - (n - 1 - i) * dayMs,
      open: roundPrice(open),
      high: roundPrice(high),
      low: roundPrice(low),
      close: roundPrice(close),
      volume: Math.round(baseVol),
    };
  }

  return {
    symbol: sym,
    provider: 'Offline Preview',
    isFallback: true,
    candles,
  };
}
