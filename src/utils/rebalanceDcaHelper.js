const BINANCE_SYMBOLS = ['BTC', 'ETH', 'ADA'];
const OKX_SYMBOLS = ['ONDO', 'HBAR', 'LINK'];
const COCKPIT_SYMBOLS = [...BINANCE_SYMBOLS, ...OKX_SYMBOLS];

const DEFAULT_FALLBACK_WEIGHTS = {
  BTC: 40,
  ETH: 25,
  ADA: 10,
  ONDO: 9,
  HBAR: 8,
  LINK: 8,
};

const DEFAULT_BINANCE_WEIGHTS = {
  BTC: 50,
  ETH: 35,
  ADA: 15,
};

const DEFAULT_OKX_WEIGHTS = {
  ONDO: 34,
  HBAR: 33,
  LINK: 33,
};

function extractFlatWeights(currentWeights) {
  const out = {};
  const hasGrouped =
    currentWeights &&
    typeof currentWeights === 'object' &&
    ((currentWeights.binance && typeof currentWeights.binance === 'object') ||
      (currentWeights.okx && typeof currentWeights.okx === 'object'));

  for (const sym of COCKPIT_SYMBOLS) {
    let rawVal;
    if (hasGrouped) {
      rawVal =
        sym === 'BTC' || sym === 'ETH' || sym === 'ADA'
          ? currentWeights.binance?.[sym]
          : currentWeights.okx?.[sym];
    } else {
      rawVal = currentWeights?.[sym];
    }
    const num = Number(rawVal);
    out[sym] = Number.isFinite(num) && num >= 0 ? num : 0;
  }
  return out;
}

/**
 * Largest-remainder (Hamilton) integer apportionment summing strictly to targetTotal.
 * Zero-score coins strictly receive 0 weight.
 */
function apportionLargestRemainder(scoresBySym, targetTotal, symbols = COCKPIT_SYMBOLS) {
  const totalInt = Math.max(0, Math.round(Number(targetTotal) || 0));
  const result = {};
  for (const sym of symbols) {
    result[sym] = 0;
  }
  if (totalInt <= 0) return result;

  let scoreSum = 0;
  for (const sym of symbols) {
    const s = Math.max(0, Number(scoresBySym[sym]) || 0);
    scoreSum += s;
  }
  if (scoreSum <= 0) return result;

  const entries = [];
  let baseSum = 0;
  for (let i = 0; i < symbols.length; i += 1) {
    const sym = symbols[i];
    const score = Math.max(0, Number(scoresBySym[sym]) || 0);
    const exact = (score / scoreSum) * totalInt;
    const base = Math.floor(exact);
    const remainder = exact - base;
    result[sym] = base;
    baseSum += base;
    entries.push({ sym, score, remainder, order: i });
  }

  let leftover = totalInt - baseSum;
  if (leftover > 0) {
    const eligible = entries
      .filter((e) => e.score > 0)
      .sort((a, b) => {
        if (Math.abs(b.remainder - a.remainder) > 1e-12) {
          return b.remainder - a.remainder;
        }
        if (Math.abs(b.score - a.score) > 1e-12) {
          return b.score - a.score;
        }
        return a.order - b.order;
      });

    for (let i = 0; i < eligible.length && leftover > 0; i += 1) {
      result[eligible[i].sym] += 1;
      leftover -= 1;
    }
  }

  return result;
}

function resolveRowGap(row) {
  if (!row || typeof row !== 'object') {
    return { gapUsd: 0, score: 0 };
  }

  const targetUsd = Number(row.targetUsd);
  const currentUsdRaw = row.currentUsd !== undefined ? row.currentUsd : row.actualUsd;
  const currentUsd = Number(currentUsdRaw);
  const hasUsdPair =
    Number.isFinite(targetUsd) &&
    Number.isFinite(currentUsd) &&
    (targetUsd > 0 || currentUsd > 0);

  if (hasUsdPair) {
    const gapUsd = Math.max(0, targetUsd - currentUsd);
    return { gapUsd, score: gapUsd };
  }

  const targetPct = Number(row.targetPct);
  const currentPctRaw = row.currentPct !== undefined ? row.currentPct : row.actualPct;
  const currentPct = Number(currentPctRaw);
  if (Number.isFinite(targetPct) && Number.isFinite(currentPct)) {
    const gapPct = Math.max(0, targetPct - currentPct);
    const usdDelta =
      Number.isFinite(targetUsd) && Number.isFinite(currentUsd)
        ? Math.max(0, targetUsd - currentUsd)
        : 0;
    return { gapUsd: usdDelta, score: gapPct };
  }

  const deltaUsd = Number(row.deltaUsd);
  if (Number.isFinite(deltaUsd)) {
    const gapUsd = Math.max(0, deltaUsd);
    return { gapUsd, score: gapUsd };
  }

  const explicitGapUsd = Number(row.gapUsd);
  if (Number.isFinite(explicitGapUsd)) {
    const gapUsd = Math.max(0, explicitGapUsd);
    return { gapUsd, score: gapUsd };
  }

  return { gapUsd: 0, score: 0 };
}

/**
 * Accumulation-only 1-click DCA weight adjustment toward underweight cockpit coins.
 *
 * @param {object} params
 * @param {Array<object>} [params.rows]
 * @param {object} [params.currentWeights]
 * @param {number} [params.totalWeight=100]
 * @returns {{
 *   nextWeights: { BTC: number, ETH: number, ADA: number, ONDO: number, HBAR: number, LINK: number },
 *   changes: Array<{ symbol: string, oldWeight: number, newWeight: number, delta: number, gapUsd: number }>,
 *   totalGapUsd: number,
 *   unchanged: boolean,
 * }}
 */
export function computeGapAdjustedDcaWeights({
  rows = [],
  currentWeights = {},
  totalWeight = 100,
  respectTargetQtyCap = false,
} = {}) {
  const safeTotalWeight =
    Number.isFinite(Number(totalWeight)) && Number(totalWeight) > 0
      ? Math.round(Number(totalWeight))
      : 100;

  const rawOldWeights = extractFlatWeights(currentWeights);
  const oldSum = COCKPIT_SYMBOLS.reduce((sum, sym) => sum + rawOldWeights[sym], 0);
  const normalizedOldWeights = apportionLargestRemainder(
    oldSum > 0 ? rawOldWeights : DEFAULT_FALLBACK_WEIGHTS,
    safeTotalWeight
  );

  const rowBySym = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    const sym = String(row?.symbol || '').trim().toUpperCase();
    if (COCKPIT_SYMBOLS.includes(sym)) {
      rowBySym[sym] = row;
    }
  }

  const gapUsdBySym = {};
  const scoreBySym = {};
  const cappedBySym = {};
  let totalGapUsdRaw = 0;
  let totalScore = 0;

  for (const sym of COCKPIT_SYMBOLS) {
    const row = rowBySym[sym];
    const targetQty = Number(row?.targetQty);
    const heldQty = Number(row?.heldQty);
    const isQtyCapped =
      Boolean(respectTargetQtyCap) &&
      Number.isFinite(targetQty) &&
      targetQty > 0 &&
      Number.isFinite(heldQty) &&
      heldQty >= targetQty * 0.999;
    cappedBySym[sym] = isQtyCapped;
    if (isQtyCapped) {
      gapUsdBySym[sym] = 0;
      scoreBySym[sym] = 0;
      continue;
    }
    const { gapUsd, score } = resolveRowGap(row);
    gapUsdBySym[sym] = Number(gapUsd.toFixed(2));
    scoreBySym[sym] = score;
    totalGapUsdRaw += gapUsd;
    totalScore += score;
  }

  const allZeroGaps = totalScore <= 0;
  const nextWeights = allZeroGaps
    ? { ...normalizedOldWeights }
    : apportionLargestRemainder(scoreBySym, safeTotalWeight, COCKPIT_SYMBOLS);

  let anyChanged = false;
  const changes = COCKPIT_SYMBOLS.map((sym) => {
    const oldWeight = normalizedOldWeights[sym];
    const newWeight = nextWeights[sym];
    const delta = newWeight - oldWeight;
    if (delta !== 0) anyChanged = true;
    return {
      symbol: sym,
      oldWeight,
      newWeight,
      delta,
      gapUsd: gapUsdBySym[sym],
      cappedByTargetQty: Boolean(cappedBySym[sym]),
    };
  });

  // Per-exchange independent normalization (Binance 3 coins -> 100%, OKX 3 coins -> 100%)
  const buildExchangeSlice = (exchangeKey, symbols, defaultSlice) => {
    const oldSubSum = symbols.reduce((sum, sym) => sum + rawOldWeights[sym], 0);
    const oldNorm = apportionLargestRemainder(
      oldSubSum > 0 ? rawOldWeights : defaultSlice,
      100,
      symbols
    );
    const subScoreSum = symbols.reduce((sum, sym) => sum + Math.max(0, Number(scoreBySym[sym]) || 0), 0);
    const nextNorm =
      subScoreSum <= 0
        ? { ...oldNorm }
        : apportionLargestRemainder(scoreBySym, 100, symbols);
    const subChanges = symbols.map((sym) => {
      const oldW = oldNorm[sym];
      const newW = nextNorm[sym];
      return {
        exchange: exchangeKey,
        symbol: sym,
        oldWeight: oldW,
        newWeight: newW,
        delta: newW - oldW,
        gapUsd: gapUsdBySym[sym],
        cappedByTargetQty: Boolean(cappedBySym[sym]),
      };
    });
    const subChanged = subChanges.some((c) => c.delta !== 0);
    return { oldNorm, nextNorm, subChanges, subChanged, subUnchanged: subScoreSum <= 0 };
  };

  const binSlice = buildExchangeSlice('Binance', BINANCE_SYMBOLS, DEFAULT_BINANCE_WEIGHTS);
  const okxSlice = buildExchangeSlice('OKX', OKX_SYMBOLS, DEFAULT_OKX_WEIGHTS);
  const exchangeWeights = {
    binance: binSlice.nextNorm,
    okx: okxSlice.nextNorm,
  };
  const exchangeChanges = [...binSlice.subChanges, ...okxSlice.subChanges];
  const exchangeUnchanged =
    (binSlice.subUnchanged && okxSlice.subUnchanged) ||
    (!binSlice.subChanged && !okxSlice.subChanged);

  return {
    nextWeights,
    changes,
    exchangeWeights,
    exchangeChanges,
    exchangeUnchanged,
    totalGapUsd: Number(totalGapUsdRaw.toFixed(2)),
    unchanged: allZeroGaps || !anyChanged,
  };
}
