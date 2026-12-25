import {
  createDefaultPortfolioState,
  getDefaultExchangeForSymbol,
  normalizePortfolioState,
} from './portfolioStore.js';
import {
  CST_OFFSET_MS,
  DAYS_PER_YEAR,
  TENOR_DAYS,
  createDefaultDualInvestState,
  normalizeDualInvestState,
} from './dualInvestEngine.js';

const COCKPIT_SPOT_BY_EXCHANGE = {
  Binance: new Set(['BTC', 'ETH', 'ADA']),
  OKX: new Set(['ONDO', 'HBAR', 'LINK']),
};

const DUAL_ALLOWED_SYMBOLS = new Set(['BTC', 'ETH']);
const STABLE_QUOTES = new Set(['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'USD']);
const KNOWN_QUOTE_SUFFIXES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'USD', 'BTC', 'ETH'];
const ONE_DAY_MS = 24 * 3600 * 1000;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round8(n) {
  return Number((Number(n) || 0).toFixed(8));
}

/**
 * Deterministic pure-JS FNV-1a 64-bit (split 2x32-bit) hex hash.
 * Works identically in browser and Node without crypto dependencies.
 */
function hashString64(input) {
  const str = String(input || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

/**
 * Pure JS RFC-4180 CSV parser supporting UTF-8 BOM, CRLF/LF/CR,
 * quoted fields with embedded commas, and escaped double quotes ("").
 */
function parseCsvMatrix(csvText) {
  let text = String(csvText || '');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  if (!text.trim()) return [];

  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeHeaderKey(header) {
  return String(header || '')
    .replace(/\uFEFF/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ' ');
}

function parseNumericWithOptionalUnit(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const str = String(raw ?? '').trim();
  if (!str) return NaN;
  const cleaned = str.replace(/[,$%\s]/g, '');
  const match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(cleaned);
  if (!match) return NaN;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : NaN;
}

function extractUnitSuffix(raw) {
  const str = String(raw ?? '').trim();
  const match = /[A-Za-z]{2,10}$/.exec(str);
  return match ? match[0].toUpperCase() : '';
}

function toTaipeiDateKey(ms) {
  if (!Number.isFinite(ms)) {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  }
  return new Date(ms + CST_OFFSET_MS).toISOString().slice(0, 10);
}

function parseTimestampToIsoAndDateKey(rawValue, { isUtcHeader = false, isSettlementDate = false } = {}) {
  const raw = String(rawValue || '').trim();
  if (!raw) {
    const nowMs = Date.now();
    return {
      timestampIso: new Date(nowMs).toISOString(),
      dateKey: toTaipeiDateKey(nowMs),
      ms: nowMs,
    };
  }

  const normalized = raw.replace(/\//g, '-');
  const dateOnlyMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]);
    const d = Number(dateOnlyMatch[3]);
    const ms = isSettlementDate
      ? Date.UTC(y, m - 1, d, 16, 0, 0, 0) - CST_OFFSET_MS
      : Date.UTC(y, m - 1, d, 12, 0, 0, 0) - CST_OFFSET_MS;
    const padM = String(m).padStart(2, '0');
    const padD = String(d).padStart(2, '0');
    return {
      timestampIso: new Date(ms).toISOString(),
      dateKey: `${y}-${padM}-${padD}`,
      ms,
    };
  }

  const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  let candidate = normalized;
  const ymdHmsMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(
    normalized
  );
  if (ymdHmsMatch) {
    const [, y, m, d, hh, mm, ss] = ymdHmsMatch;
    const isoBody = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}:${ss || '00'}`;
    candidate = isoBody + (isUtcHeader ? 'Z' : '+08:00');
  } else if (!hasExplicitTz && isUtcHeader && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(normalized)) {
    candidate = `${normalized}Z`;
  }

  let parsedMs = Date.parse(candidate);
  if (!Number.isFinite(parsedMs)) {
    parsedMs = Date.parse(normalized);
  }
  if (!Number.isFinite(parsedMs)) {
    const nowMs = Date.now();
    return {
      timestampIso: new Date(nowMs).toISOString(),
      dateKey: toTaipeiDateKey(nowMs),
      ms: nowMs,
    };
  }

  return {
    timestampIso: new Date(parsedMs).toISOString(),
    dateKey: toTaipeiDateKey(parsedMs),
    ms: parsedMs,
  };
}

function splitTradingPair(rawPair) {
  const cleaned = String(rawPair || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!cleaned) return { base: '', quote: '', raw: '' };

  if (cleaned.includes('-') || cleaned.includes('/')) {
    const parts = cleaned.split(/[-/]/).filter(Boolean);
    return {
      base: parts[0] || '',
      quote: parts[1] || '',
      raw: cleaned,
    };
  }

  for (const suffix of KNOWN_QUOTE_SUFFIXES) {
    if (cleaned.endsWith(suffix) && cleaned.length > suffix.length) {
      return {
        base: cleaned.slice(0, cleaned.length - suffix.length),
        quote: suffix,
        raw: cleaned,
      };
    }
  }

  return { base: cleaned, quote: '', raw: cleaned };
}

function findColumnIndex(normalizedHeaders, aliases) {
  for (const alias of aliases) {
    const idx = normalizedHeaders.findIndex((h) => h === alias);
    if (idx >= 0) return idx;
  }
  for (const alias of aliases) {
    const idx = normalizedHeaders.findIndex((h) => h.includes(alias));
    if (idx >= 0) return idx;
  }
  return -1;
}

function getCell(row, idx) {
  if (idx < 0 || idx >= row.length) return '';
  return String(row[idx] ?? '').trim();
}

function detectCsvFormat(headers, sampleRows, sourceHint = 'auto') {
  const hint = String(sourceHint || 'auto').trim().toLowerCase();
  if (hint === 'binance_spot' || hint === 'binance_dual' || hint === 'okx_spot') {
    return hint;
  }

  const joined = headers.map(normalizeHeaderKey).join(' | ');

  const hasDualHeaders =
    /(target price|strike|掛鉤價|挂钩价|目標價|目标价|行權價|行权价|雙幣|双币|buy low|sell high|年化|apr|apy|申購|申购|訂閱|订阅|subscription)/.test(
      joined
    );
  if (hasDualHeaders) {
    return 'binance_dual';
  }

  const hasOkxHeaders =
    /(instrument|instid|fillpx|fillsz|filltime|filled value|quote size|訂單號|订单号|買賣方向|买卖方向|委託時間|委托时间|產品|产品|state|狀態|状态)/.test(
      joined
    ) && !/date\(utc\)/.test(joined);

  const hasOkxHyphenPair = sampleRows.slice(0, 8).some((row) =>
    row.some((cell) => /^[A-Z0-9]{2,10}-USDT$/i.test(String(cell || '').trim()))
  );

  if (hint === 'okx') return 'okx_spot';
  if (hint === 'binance') return hasDualHeaders ? 'binance_dual' : 'binance_spot';

  if (hasOkxHeaders || hasOkxHyphenPair) {
    return 'okx_spot';
  }

  const hasSpotHeaders =
    /(pair|market|symbol|交易對|交易对|市場|市场|幣對|币对)/.test(joined) &&
    /(side|type|direction|方向|類型|类型|買賣|买卖)/.test(joined) &&
    /(price|executed|amount|qty|quantity|filled|價格|价格|成交均價|成交均价|數量|数量|已成交|成交額|成交额)/.test(
      joined
    );

  if (hasSpotHeaders) {
    return 'binance_spot';
  }

  return 'unknown';
}

function normalizeSpotSide(rawSide) {
  const s = String(rawSide || '').trim().toUpperCase();
  if (/^(BUY|BID|買入|买入|買|买|LONG)$/.test(s) || /BUY|買入|买入/.test(s)) {
    return 'BUY';
  }
  if (/^(SELL|ASK|賣出|卖出|賣|卖|SHORT)$/.test(s) || /SELL|賣出|卖出/.test(s)) {
    return 'SELL';
  }
  return '';
}

function normalizeDualSide(rawSide, investedAsset, targetAsset) {
  const s = String(rawSide || '').trim().toUpperCase();
  if (/SELL[_ ]?HIGH|高賣|高卖|高拋|高抛|CALL|看漲|看涨/.test(s)) {
    return 'SELL_HIGH';
  }
  if (/BUY[_ ]?LOW|低買|低买|低吸|PUT|看跌|看空/.test(s)) {
    return 'BUY_LOW';
  }
  const inv = String(investedAsset || '').trim().toUpperCase();
  const tgt = String(targetAsset || '').trim().toUpperCase();
  if (STABLE_QUOTES.has(inv) && tgt && !STABLE_QUOTES.has(tgt)) return 'BUY_LOW';
  if (inv && !STABLE_QUOTES.has(inv) && STABLE_QUOTES.has(tgt)) return 'SELL_HIGH';
  return 'BUY_LOW';
}

function normalizeDualOutcome(rawStatus, { side, settledAsset, settlementPrice, strikePrice }) {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (/OPEN|PENDING|SUBSCRIBED|HOLDING|ACTIVE|待結算|待结算|進行中|进行中|申購中|申购中|持倉中|持仓中/.test(s)) {
    return 'open';
  }
  if (/NOT[_ ]?EXERCISED|UNEXERCISED|INTEREST|未行權|未行权|賺息|赚息|未觸發|未触发|不觸發|不触发/.test(s)) {
    return 'not_exercised';
  }
  if (/EXERCISED|CONVERTED|已行權|已行权|行權|行权|接幣|接币|高賣成交|高卖成交/.test(s)) {
    return 'exercised';
  }

  const sAsset = String(settledAsset || '').trim().toUpperCase();
  if (sAsset) {
    if (side === 'BUY_LOW') {
      return STABLE_QUOTES.has(sAsset) ? 'not_exercised' : 'exercised';
    }
    return STABLE_QUOTES.has(sAsset) ? 'exercised' : 'not_exercised';
  }

  if (Number.isFinite(settlementPrice) && settlementPrice > 0 && Number.isFinite(strikePrice) && strikePrice > 0) {
    if (side === 'BUY_LOW') {
      return settlementPrice <= strikePrice ? 'exercised' : 'not_exercised';
    }
    return settlementPrice >= strikePrice ? 'exercised' : 'not_exercised';
  }

  return 'open';
}

function isCanceledOrEmptyOrder(rawStatus) {
  const s = String(rawStatus || '').trim().toUpperCase();
  return /^(CANCELED|CANCELLED|EXPIRED|REJECTED|FAILED|已取消|已撤銷|已撤销|失敗|失败)$/.test(s);
}

function parseSpotRow(row, idxMap, exchange, rowNum, seenHashes) {
  const statusVal = getCell(row, idxMap.status);
  if (statusVal && isCanceledOrEmptyOrder(statusVal)) {
    return { skipReason: `第 ${rowNum} 列：已取消／未成交委託 (${statusVal})` };
  }

  const rawPair = getCell(row, idxMap.pair);
  const { base, quote } = splitTradingPair(rawPair);
  if (!base) {
    return { error: `第 ${rowNum} 列：缺少交易對欄位 (${rawPair || '空值'})` };
  }

  if (quote && !STABLE_QUOTES.has(quote)) {
    return {
      skipReason: `第 ${rowNum} 列：${rawPair} 非 USDT/穩定幣計價交易對`,
    };
  }

  const allowedSet = COCKPIT_SPOT_BY_EXCHANGE[exchange];
  if (!allowedSet || !allowedSet.has(base)) {
    return {
      skipReason: `第 ${rowNum} 列：${base} 不在 ${exchange} 6 幣白名單（僅允許 ${Array.from(allowedSet || []).join('/')}）`,
    };
  }

  const rawSide = getCell(row, idxMap.side);
  const side = normalizeSpotSide(rawSide);
  if (!side) {
    return {
      skipReason: `第 ${rowNum} 列：非買賣交易方向 (${rawSide || '空值'})`,
    };
  }

  const price = parseNumericWithOptionalUnit(getCell(row, idxMap.price));
  const qty = parseNumericWithOptionalUnit(getCell(row, idxMap.qty));
  const rawTotal = parseNumericWithOptionalUnit(getCell(row, idxMap.total));
  const feeRaw = parseNumericWithOptionalUnit(getCell(row, idxMap.fee));
  const feeCoin = getCell(row, idxMap.feeCoin).toUpperCase() || extractUnitSuffix(getCell(row, idxMap.fee));

  if (!Number.isFinite(qty) || qty <= 0) {
    return { skipReason: `第 ${rowNum} 列：成交數量為 0 或無效` };
  }
  const resolvedPrice =
    Number.isFinite(price) && price > 0
      ? price
      : Number.isFinite(rawTotal) && rawTotal > 0
      ? rawTotal / qty
      : NaN;
  if (!Number.isFinite(resolvedPrice) || resolvedPrice <= 0) {
    return { error: `第 ${rowNum} 列：價格無效 (${getCell(row, idxMap.price)})` };
  }

  const amountUsdt =
    Number.isFinite(rawTotal) && rawTotal > 0 ? round2(rawTotal) : round2(qty * resolvedPrice);
  const feeUsd =
    Number.isFinite(feeRaw) && feeRaw >= 0
      ? !feeCoin || STABLE_QUOTES.has(feeCoin)
        ? feeRaw
        : feeCoin === base
        ? feeRaw * resolvedPrice
        : 0
      : 0;

  const rawTime = getCell(row, idxMap.time);
  const { timestampIso, dateKey } = parseTimestampToIsoAndDateKey(rawTime, {
    isUtcHeader: idxMap.timeIsUtc,
  });

  const externalId = getCell(row, idxMap.orderId);
  const canonicalKey = [
    exchange,
    'spot',
    base,
    side,
    dateKey,
    timestampIso,
    resolvedPrice.toFixed(6),
    qty.toFixed(8),
    amountUsdt.toFixed(2),
    externalId,
  ].join('|');

  let rowHash = hashString64(canonicalKey);
  if (seenHashes.has(rowHash)) {
    const dupIdx = (seenHashes.get(rowHash) || 1) + 1;
    seenHashes.set(rowHash, dupIdx);
    rowHash = hashString64(`${canonicalKey}#${dupIdx}`);
  } else {
    seenHashes.set(rowHash, 1);
  }

  const id = `csv-spot-${rowHash}`;
  const rawSummary = `${exchange} ${side} ${qty} ${base} @ $${resolvedPrice} ($${amountUsdt.toFixed(2)} U)`;

  return {
    parsedRow: {
      id,
      rowHash,
      kind: 'spot',
      exchange,
      symbol: base,
      side,
      price: Number(resolvedPrice.toFixed(6)),
      qty: round8(qty),
      amountUsdt,
      feeUsd: round2(feeUsd),
      timestampIso,
      dateKey,
      rawSummary,
    },
  };
}

function parseDualRow(row, idxMap, rowNum, seenHashes) {
  const statusVal = getCell(row, idxMap.status);
  if (statusVal && isCanceledOrEmptyOrder(statusVal)) {
    return { skipReason: `第 ${rowNum} 列：已取消雙幣紀錄 (${statusVal})` };
  }

  const rawInvested = getCell(row, idxMap.asset);
  const rawTarget = getCell(row, idxMap.targetAsset);
  const rawProduct = getCell(row, idxMap.product);
  const rawSide = getCell(row, idxMap.side);

  const candidates = [];
  for (const val of [rawTarget, rawInvested, rawProduct]) {
    const { base, quote } = splitTradingPair(val);
    if (base && !STABLE_QUOTES.has(base)) candidates.push(base);
    if (quote && !STABLE_QUOTES.has(quote)) candidates.push(quote);
  }
  // Check embedded coin keywords inside product strings like "BTC-USDT Buy Low"
  const upperProd = `${rawProduct} ${rawTarget} ${rawInvested}`.toUpperCase();
  const tokenMatches = upperProd.match(/\b[A-Z0-9]{2,10}\b/g) || [];
  for (const tok of tokenMatches) {
    if (
      !STABLE_QUOTES.has(tok) &&
      !['BUY', 'LOW', 'SELL', 'HIGH', 'DUAL', 'INVESTMENT', 'DAY', '1D'].includes(tok)
    ) {
      candidates.push(tok);
    }
  }

  const symbol = candidates.find((c) => DUAL_ALLOWED_SYMBOLS.has(c)) || candidates[0] || '';
  if (!symbol) {
    return { error: `第 ${rowNum} 列：無法識別雙幣標的幣種` };
  }
  if (!DUAL_ALLOWED_SYMBOLS.has(symbol)) {
    return {
      skipReason: `第 ${rowNum} 列：${symbol} 不在雙幣白名單（僅支援 BTC / ETH）`,
    };
  }

  const side = normalizeDualSide(`${rawSide} ${rawProduct}`, rawInvested, rawTarget);
  const strikePrice = parseNumericWithOptionalUnit(getCell(row, idxMap.strike));
  const rawPrincipal = parseNumericWithOptionalUnit(getCell(row, idxMap.principal));
  const principalUnit =
    extractUnitSuffix(getCell(row, idxMap.principal)) || rawInvested.toUpperCase();
  const aprPctRaw = parseNumericWithOptionalUnit(getCell(row, idxMap.apr));
  const aprPct = Number.isFinite(aprPctRaw) && aprPctRaw >= 0 ? round2(aprPctRaw) : 0;

  if (!Number.isFinite(strikePrice) || strikePrice <= 0) {
    return { error: `第 ${rowNum} 列：雙幣目標價無效 (${getCell(row, idxMap.strike)})` };
  }
  if (!Number.isFinite(rawPrincipal) || rawPrincipal <= 0) {
    return { error: `第 ${rowNum} 列：雙幣本金無效 (${getCell(row, idxMap.principal)})` };
  }

  const settledAmountRaw = parseNumericWithOptionalUnit(getCell(row, idxMap.settledAmount));
  const settledAssetRaw =
    getCell(row, idxMap.settledAsset).toUpperCase() ||
    extractUnitSuffix(getCell(row, idxMap.settledAmount));
  const settlementPriceRaw = parseNumericWithOptionalUnit(getCell(row, idxMap.settlementPrice));
  const settlementPrice =
    Number.isFinite(settlementPriceRaw) && settlementPriceRaw > 0 ? settlementPriceRaw : null;

  const outcome = normalizeDualOutcome(statusVal, {
    side,
    settledAsset: settledAssetRaw,
    settlementPrice,
    strikePrice,
  });

  const principalUsd =
    side === 'SELL_HIGH' && principalUnit === symbol
      ? round2(rawPrincipal * strikePrice)
      : round2(rawPrincipal);

  const estInterestUsd = round2(principalUsd * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR));

  let settledQty = Number.isFinite(settledAmountRaw) && settledAmountRaw > 0 ? settledAmountRaw : 0;
  let settledAsset = settledAssetRaw;
  if (!settledAsset) {
    if (side === 'BUY_LOW') {
      settledAsset = outcome === 'exercised' ? symbol : 'USDT';
    } else {
      settledAsset = outcome === 'exercised' ? 'USDT' : symbol;
    }
  }
  if (settledQty <= 0 && outcome !== 'open') {
    if (side === 'BUY_LOW') {
      settledQty =
        outcome === 'exercised'
          ? round8((principalUsd + estInterestUsd) / strikePrice)
          : round2(principalUsd + estInterestUsd);
    } else {
      const baseCoinPrincipal = principalUnit === symbol ? rawPrincipal : principalUsd / strikePrice;
      const coinInterest = baseCoinPrincipal * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
      settledQty =
        outcome === 'exercised'
          ? round2((baseCoinPrincipal + coinInterest) * strikePrice)
          : round8(baseCoinPrincipal + coinInterest);
    }
  }

  const openTimeInfo = parseTimestampToIsoAndDateKey(getCell(row, idxMap.openTime), {
    isUtcHeader: idxMap.openTimeIsUtc,
  });
  const rawSettleTime = getCell(row, idxMap.settlementTime);
  const settleTimeInfo = rawSettleTime
    ? parseTimestampToIsoAndDateKey(rawSettleTime, {
        isUtcHeader: idxMap.settleTimeIsUtc,
        isSettlementDate: true,
      })
    : {
        timestampIso: new Date(openTimeInfo.ms + ONE_DAY_MS).toISOString(),
        dateKey: toTaipeiDateKey(openTimeInfo.ms + ONE_DAY_MS),
      };

  const externalId = getCell(row, idxMap.orderId);
  const canonicalKey = [
    'Binance',
    'dual',
    symbol,
    side,
    strikePrice.toFixed(2),
    principalUsd.toFixed(2),
    settleTimeInfo.dateKey,
    outcome,
    externalId,
  ].join('|');

  let rowHash = hashString64(canonicalKey);
  if (seenHashes.has(rowHash)) {
    const dupIdx = (seenHashes.get(rowHash) || 1) + 1;
    seenHashes.set(rowHash, dupIdx);
    rowHash = hashString64(`${canonicalKey}#${dupIdx}`);
  } else {
    seenHashes.set(rowHash, 1);
  }

  const id = `csv-dual-${rowHash}`;
  const displayQty =
    side === 'BUY_LOW'
      ? outcome === 'exercised'
        ? round8(settledQty)
        : round8(principalUsd / strikePrice)
      : round8(principalUnit === symbol ? rawPrincipal : principalUsd / strikePrice);

  const rawSummary = `Binance Dual ${side === 'BUY_LOW' ? '低買' : '高賣'} ${symbol} @ $${strikePrice} · $${principalUsd} U (${outcome})`;

  return {
    parsedRow: {
      id,
      rowHash,
      kind: 'dual',
      exchange: 'Binance',
      symbol,
      side,
      price: strikePrice,
      qty: displayQty,
      amountUsdt: principalUsd,
      timestampIso: openTimeInfo.timestampIso,
      dateKey: settleTimeInfo.dateKey,
      rawSummary,
      strikePrice,
      principalUsd,
      aprPct,
      settlementIso: settleTimeInfo.timestampIso,
      settledQty: round8(settledQty),
      settledAsset,
      outcome,
      ...(settlementPrice !== null ? { settlementPrice } : {}),
    },
  };
}

/**
 * Parses Binance Spot, Binance Dual Investment, and OKX Spot CSV exports locally.
 * Zero network calls, zero API keys.
 */
export function parseExchangeCsv(csvText, { sourceHint = 'auto' } = {}) {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return {
      format: 'unknown',
      exchange: 'Unknown',
      totalRows: 0,
      parsedRows: [],
      skippedCount: 0,
      skippedReasons: [],
      errors: ['CSV 內容為空'],
    };
  }

  const headers = matrix[0];
  const dataRows = matrix.slice(1);
  const normHeaders = headers.map(normalizeHeaderKey);
  const format = detectCsvFormat(headers, dataRows, sourceHint);

  if (format === 'unknown') {
    return {
      format: 'unknown',
      exchange: 'Unknown',
      totalRows: dataRows.length,
      parsedRows: [],
      skippedCount: 0,
      skippedReasons: [],
      errors: ['無法識別 CSV 欄位格式（支援 Binance 現貨、Binance 雙幣、OKX 現貨之中英文匯出檔）。'],
    };
  }

  const exchange = format === 'okx_spot' ? 'OKX' : 'Binance';
  const parsedRows = [];
  const skippedReasons = [];
  const errors = [];
  let skippedCount = 0;
  const seenHashes = new Map();

  if (format === 'binance_dual') {
    const openTimeIdx = findColumnIndex(normHeaders, [
      'subscription date',
      'create time',
      'purchase time',
      'date(utc)',
      '申購時間',
      '申购时间',
      '認購日期',
      '认购日期',
      '日期',
      '時間',
      '时间',
    ]);
    const settleTimeIdx = findColumnIndex(normHeaders, [
      'settlement date',
      'settlement time',
      '結算時間',
      '结算时间',
      '結算日期',
      '结算日期',
      '到期時間',
      '到期时间',
    ]);
    const idxMap = {
      orderId: findColumnIndex(normHeaders, ['order id', 'subscription id', '訂單號', '订单号', '單號', '单号', 'id']),
      openTime: openTimeIdx,
      openTimeIsUtc: openTimeIdx >= 0 && /utc/.test(normHeaders[openTimeIdx]),
      settlementTime: settleTimeIdx,
      settleTimeIsUtc: settleTimeIdx >= 0 && /utc/.test(normHeaders[settleTimeIdx]),
      asset: findColumnIndex(normHeaders, ['invested asset', 'subscription asset', 'asset', '投入幣種', '投入币种', '幣種', '币种']),
      targetAsset: findColumnIndex(normHeaders, ['target asset', 'underlying', '目標幣種', '目标币种', '標的資產', '标的资产']),
      product: findColumnIndex(normHeaders, ['product', 'pair', '產品', '产品', '交易對', '交易对']),
      side: findColumnIndex(normHeaders, ['direction', 'option type', 'type', 'side', '方向', '類型', '类型']),
      strike: findColumnIndex(normHeaders, ['target price', 'strike price', 'strike', '目標價', '目标价', '掛鉤價', '挂钩价', '行權價', '行权价']),
      principal: findColumnIndex(normHeaders, ['subscription amount', 'principal', 'amount', '申購金額', '申购金额', '投入金額', '投入金额', '本金']),
      apr: findColumnIndex(normHeaders, ['apr', 'apy', '年化收益率', '參考年化', '参考年化', '年化']),
      settlementPrice: findColumnIndex(normHeaders, ['settlement price', '結算價', '结算价']),
      settledAmount: findColumnIndex(normHeaders, ['settlement amount', 'settled amount', 'returned amount', '結算金額', '结算金额', '回款金額', '回款金额', '到賬金額', '到账金额']),
      settledAsset: findColumnIndex(normHeaders, ['settled asset', 'return asset', '結算幣種', '结算币种', '到賬幣種', '到账币种']),
      status: findColumnIndex(normHeaders, ['status', 'outcome', 'state', '狀態', '状态', '結果', '结果']),
    };

    for (let i = 0; i < dataRows.length; i += 1) {
      const res = parseDualRow(dataRows[i], idxMap, i + 2, seenHashes);
      if (res.parsedRow) {
        parsedRows.push(res.parsedRow);
      } else if (res.skipReason) {
        skippedCount += 1;
        skippedReasons.push(res.skipReason);
      } else if (res.error) {
        errors.push(res.error);
      }
    }
  } else {
    const timeIdx = findColumnIndex(normHeaders, [
      'date(utc)',
      'filltime',
      'fill time',
      'created time',
      'time',
      'date',
      '日期(utc)',
      '成交時間',
      '成交时间',
      '委託時間',
      '委托时间',
      '時間',
      '时间',
      '日期',
    ]);
    const qtyIdx = findColumnIndex(normHeaders, [
      'executed',
      'filled amount',
      'fillsz',
      'filled',
      'quantity',
      'qty',
      'size',
      'amount',
      '成交數量',
      '成交数量',
      '已成交',
      '數量',
      '数量',
    ]);
    let totalIdx = findColumnIndex(normHeaders, [
      'trading total',
      'filled value',
      'quote size',
      'volume',
      'total',
      '成交金額',
      '成交金额',
      '成交額',
      '成交额',
      '總金額',
      '总金额',
    ]);
    if (totalIdx === -1) {
      const amountAltIdx = findColumnIndex(normHeaders, ['amount', '金額', '金额']);
      if (amountAltIdx >= 0 && amountAltIdx !== qtyIdx) {
        totalIdx = amountAltIdx;
      }
    }
    const idxMap = {
      orderId: findColumnIndex(normHeaders, ['trade id', 'order id', 'bill id', '成交id', '訂單號', '订单号', '訂單id', '订单id']),
      time: timeIdx,
      timeIsUtc: timeIdx >= 0 && /utc/.test(normHeaders[timeIdx]),
      pair: findColumnIndex(normHeaders, ['pair', 'market', 'instrument', 'instid', 'trading pair', 'symbol', '交易對', '交易对', '市場', '市场', '幣對', '币对', '合約/幣對', '產品', '产品']),
      side: findColumnIndex(normHeaders, ['side', 'direction', 'action', 'type', '方向', '買賣方向', '买卖方向', '買賣', '买卖', '類型', '类型']),
      price: findColumnIndex(normHeaders, ['filled price', 'avgtrading price', 'avg price', 'fillpx', 'order price', 'price', '成交均價', '成交均价', '成交價', '成交价', '委託價格', '委托价格', '價格', '价格']),
      qty: qtyIdx,
      total: totalIdx,
      fee: findColumnIndex(normHeaders, ['fee', '手續費', '手续费']),
      feeCoin: findColumnIndex(normHeaders, ['fee currency', 'fee coin', '手續費幣種', '手续费币种']),
      status: findColumnIndex(normHeaders, ['state', 'status', '狀態', '状态']),
    };

    for (let i = 0; i < dataRows.length; i += 1) {
      const res = parseSpotRow(dataRows[i], idxMap, exchange, i + 2, seenHashes);
      if (res.parsedRow) {
        parsedRows.push(res.parsedRow);
      } else if (res.skipReason) {
        skippedCount += 1;
        skippedReasons.push(res.skipReason);
      } else if (res.error) {
        errors.push(res.error);
      }
    }
  }

  return {
    format,
    exchange,
    totalRows: dataRows.length,
    parsedRows,
    skippedCount,
    skippedReasons,
    errors,
  };
}

function collectExistingSpotEntries(portfolio) {
  const entries = [];
  if (!portfolio || typeof portfolio !== 'object') return entries;

  const tradeSources = [
    ...(Array.isArray(portfolio.tradeHistory) ? portfolio.tradeHistory : []),
    ...(Array.isArray(portfolio.trades) ? portfolio.trades : []),
  ];

  for (const t of tradeSources) {
    if (!t || typeof t !== 'object') continue;
    if (t.type === 'deposit' || t.type === 'withdraw') continue;

    const side = t.type === 'sell' || t.side === 'SELL' ? 'SELL' : 'BUY';
    const timeMs = Date.parse(t.timestamp || '') || Date.parse(`${String(t.dateKey || '').replace(/\//g, '-')}T12:00:00+08:00`) || 0;

    if (Array.isArray(t.items) && t.items.length > 0) {
      for (const it of t.items) {
        if (!it || !it.symbol) continue;
        entries.push({
          id: t.id || '',
          rowHash: t.csvRowHash || t.rowHash || '',
          symbol: String(it.symbol).toUpperCase(),
          side,
          qty: Number(it.qty || 0),
          price: Number(it.price || 0),
          amountUsdt: Number(it.cost || it.proceeds || t.totalCostUsd || t.totalProceedsUsd || 0),
          timeMs,
          dateKey: String(t.dateKey || '').replace(/\//g, '-'),
          isPendingOrder: false,
        });
      }
    } else if (t.symbol) {
      entries.push({
        id: t.id || '',
        rowHash: t.csvRowHash || t.rowHash || '',
        symbol: String(t.symbol).toUpperCase(),
        side,
        qty: Number(t.qty || 0),
        price: Number(t.price || 0),
        amountUsdt: Number(t.amountUsdt || t.costUsd || t.totalCostUsd || 0),
        timeMs,
        dateKey: String(t.dateKey || '').replace(/\//g, '-'),
        isPendingOrder: false,
      });
    }
  }

  const filledOrdersList = Array.isArray(portfolio.filledOrders)
    ? portfolio.filledOrders
    : portfolio.realFilledOrderIds && typeof portfolio.realFilledOrderIds === 'object'
    ? Object.entries(portfolio.realFilledOrderIds).map(([id, val]) => ({ id, ...(val || {}) }))
    : [];

  for (const fo of filledOrdersList) {
    if (!fo || typeof fo !== 'object') continue;
    const sym = String(fo.symbol || '').toUpperCase();
    if (!sym) continue;
    const timeMs = Date.parse(fo.filledAt ? String(fo.filledAt).replace(/\//g, '-') : fo.timestamp || '') || 0;
    entries.push({
      id: fo.id || '',
      rowHash: fo.rowHash || fo.csvRowHash || '',
      symbol: sym,
      side: String(fo.side || 'BUY').toUpperCase(),
      qty: Number(fo.qty || 0),
      price: Number(fo.price || fo.limitPrice || 0),
      amountUsdt: Number(fo.cost || fo.amountUsdt || 0),
      timeMs,
      dateKey: '',
      isPendingOrder: false,
    });
  }

  const deepOrders = Array.isArray(portfolio.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  for (const dwo of deepOrders) {
    if (!dwo || typeof dwo !== 'object' || !dwo.symbol) continue;
    const timeMs = Date.parse(dwo.filledAt || dwo.timestamp || '') || 0;
    entries.push({
      id: dwo.id || '',
      rowHash: dwo.rowHash || '',
      symbol: String(dwo.symbol).toUpperCase(),
      side: 'BUY',
      qty: Number(dwo.qty || 0),
      price: Number(dwo.limitPrice || dwo.price || 0),
      amountUsdt: Number(dwo.limitPrice || 0) * Number(dwo.qty || 0),
      timeMs,
      dateKey: String(dwo.dateKey || '').replace(/\//g, '-'),
      isPendingOrder: !timeMs && !dwo.filled,
    });
  }

  return entries;
}

function getRowTimeMs(row) {
  const ts = Date.parse(row.timestampIso || '');
  if (Number.isFinite(ts)) return ts;
  const dk = Date.parse(`${String(row.dateKey || '').replace(/\//g, '-')}T12:00:00+08:00`);
  return Number.isFinite(dk) ? dk : 0;
}

function matchSpotRow(row, existingEntries) {
  const exact = existingEntries.find(
    (e) => (row.id && e.id === row.id) || (row.rowHash && e.rowHash && e.rowHash === row.rowHash)
  );
  if (exact) {
    return {
      status: 'matched',
      matchReason: '已匯入（交易 ID / Hash 完全吻合）',
    };
  }

  const rowMs = getRowTimeMs(row);
  let bestPartial = null;

  for (const e of existingEntries) {
    if (e.symbol !== row.symbol || e.side !== row.side) continue;

    if (!e.isPendingOrder && e.timeMs > 0 && rowMs > 0) {
      if (Math.abs(rowMs - e.timeMs) > ONE_DAY_MS) continue;
    }

    const qtyBase = Math.max(e.qty, row.qty, 1e-12);
    const qtyDiffRatio = Math.abs(row.qty - e.qty) / qtyBase;
    const priceBase = Math.max(e.price, row.price, 1e-12);
    const priceDiffRatio = e.price > 0 && row.price > 0 ? Math.abs(row.price - e.price) / priceBase : 0;

    if (qtyDiffRatio <= 0.02 && priceDiffRatio <= 0.05) {
      return {
        status: 'matched',
        matchReason: e.isPendingOrder
          ? '對應現有深水掛單（幣別／數量／價格 ±2% 吻合）'
          : '帳本已存在吻合紀錄（±2% 數量與 ±24H 時間內）',
      };
    }

    if (qtyDiffRatio <= 0.25 && priceDiffRatio <= 0.1) {
      bestPartial = {
        status: 'partial_diff',
        matchReason:
          qtyDiffRatio > 0.02
            ? '同日同幣別掛單部分成交或數量微差（請核對後決定是否補登）'
            : '同日同幣別與數量相近，但成交價格／金額有差異',
      };
    }
  }

  if (bestPartial) return bestPartial;

  return {
    status: 'new',
    matchReason: '帳本尚無對應現貨成交（漏記待補）',
  };
}

function normalizeOutcomeForCompare(outcome) {
  const o = String(outcome || '').toLowerCase();
  if (o === 'interest' || o === 'not_exercised') return 'not_exercised';
  if (o === 'exercised') return 'exercised';
  return 'open';
}

function getDualRecordSide(rec) {
  const rawSide = String(rec.side || '').toUpperCase();
  if (rawSide === 'SELL_HIGH' || rawSide === 'BUY_LOW') return rawSide;
  if (/SELL_HIGH|高賣|高拋/i.test(`${rec.note || ''} ${rec.roundLabel || ''}`)) {
    return 'SELL_HIGH';
  }
  return 'BUY_LOW';
}

function getDualRecordDateMs(rec) {
  const settleMatch = /^(\d{4}-\d{2}-\d{2})/.exec(String(rec.settlementTime || ''));
  const dateStr = settleMatch
    ? settleMatch[1]
    : rec.dateKey
    ? String(rec.dateKey).replace(/\//g, '-')
    : '';
  if (dateStr) {
    const ms = Date.parse(`${dateStr}T16:00:00+08:00`);
    if (Number.isFinite(ms)) return ms;
  }
  const settledMs = Date.parse(rec.settledAt || '');
  if (Number.isFinite(settledMs)) return settledMs;
  const openedMs = Date.parse(rec.openedAt || '');
  return Number.isFinite(openedMs) ? openedMs : 0;
}

function matchDualRow(row, dualRecords) {
  const exact = dualRecords.find(
    (r) =>
      r &&
      ((row.id && r.id === row.id) || (row.rowHash && r.csvRowHash && r.csvRowHash === row.rowHash))
  );
  if (exact) {
    return {
      status: 'matched',
      matchReason: '已匯入（雙幣紀錄 ID / Hash 完全吻合）',
    };
  }

  const rowDateMs =
    Date.parse(row.settlementIso || '') ||
    Date.parse(`${row.dateKey}T16:00:00+08:00`) ||
    Date.parse(row.timestampIso || '') ||
    0;

  let bestPartial = null;

  for (const r of dualRecords) {
    if (!r || String(r.symbol || '').toUpperCase() !== row.symbol) continue;
    const recSide = getDualRecordSide(r);
    if (recSide !== row.side) continue;

    const recDateMs = getDualRecordDateMs(r);
    if (recDateMs > 0 && rowDateMs > 0 && Math.abs(rowDateMs - recDateMs) > ONE_DAY_MS) {
      continue;
    }

    const recStrike = Number(r.targetPrice ?? r.strikePrice ?? 0);
    const recPrincipal = Number(r.principalUsd ?? r.principal ?? 0);
    const strikeDiffRatio =
      recStrike > 0 && row.strikePrice > 0 ? Math.abs(row.strikePrice - recStrike) / recStrike : 1;
    const principalDiffUsd = Math.abs(row.principalUsd - recPrincipal);

    if (strikeDiffRatio <= 0.01 && principalDiffUsd <= 1) {
      const recOut = normalizeOutcomeForCompare(r.outcome);
      const rowOut = normalizeOutcomeForCompare(row.outcome);
      if (recOut === rowOut) {
        return {
          status: 'matched',
          matchReason: '雙幣紀錄已存在（幣別／方向／目標價 ±1%／本金 ±$1／±1 日吻合）',
        };
      }
      return {
        status: 'partial_diff',
        matchReason:
          recOut === 'open'
            ? `帳本為進行中，CSV 顯示已結算 (${row.outcome})`
            : `同條件雙幣紀錄結算結果不同（帳本 ${recOut} vs CSV ${rowOut}）`,
      };
    }

    if (strikeDiffRatio <= 0.03 && principalDiffUsd <= 25) {
      bestPartial = {
        status: 'partial_diff',
        matchReason: '同日同方向雙幣單條件接近，但目標價或本金微差',
      };
    }
  }

  if (bestPartial) return bestPartial;

  return {
    status: 'new',
    matchReason: '帳本尚無對應雙幣紀錄（漏記待補）',
  };
}

function computeRowCashDelta(item) {
  if (!item) return 0;
  if (item.kind === 'spot') {
    const amt = Number(item.amountUsdt || 0);
    return item.side === 'SELL' ? amt : -amt;
  }
  if (item.kind === 'dual') {
    const principal = Number(item.principalUsd || item.amountUsdt || 0);
    const apr = Number(item.aprPct || 0);
    const estInterest = principal * (apr / 100) * (TENOR_DAYS / DAYS_PER_YEAR);
    if (item.side === 'BUY_LOW') {
      if (item.outcome === 'exercised') return -principal;
      if (item.outcome === 'not_exercised') return estInterest;
      return 0;
    }
    if (item.side === 'SELL_HIGH' && item.outcome === 'exercised') {
      return Number(item.settledQty || principal);
    }
    return 0;
  }
  return 0;
}

/**
 * Reconciles parsed CSV rows against current portfolio and Dual Investment state.
 */
export function reconcileCsvRows(parsedRows = [], { portfolio, dualState } = {}) {
  const existingSpot = collectExistingSpotEntries(portfolio);
  const dualRecords = Array.isArray(dualState?.records) ? dualState.records : [];

  let newCount = 0;
  let matchedCount = 0;
  let diffCount = 0;
  let totalUsdtDelta = 0;

  const items = (Array.isArray(parsedRows) ? parsedRows : []).map((row) => {
    const match =
      row?.kind === 'dual'
        ? matchDualRow(row, dualRecords)
        : matchSpotRow(row, existingSpot);

    if (match.status === 'new') {
      newCount += 1;
      totalUsdtDelta += computeRowCashDelta(row);
    } else if (match.status === 'matched') {
      matchedCount += 1;
    } else {
      diffCount += 1;
    }

    return {
      ...row,
      status: match.status,
      matchReason: match.matchReason,
      selected: match.status === 'new',
    };
  });

  return {
    items,
    newCount,
    matchedCount,
    diffCount,
    totalUsdtDelta: round2(totalUsdtDelta),
  };
}

function resolveDateKeyFallback(isoOrDate) {
  const s = String(isoOrDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ms = Date.parse(s);
  return toTaipeiDateKey(Number.isFinite(ms) ? ms : Date.now());
}

/**
 * Purely and idempotently records missing spot fills into portfolio matching portfolioStore.js semantics.
 *
 * Cash & position semantics:
 * - BUY: deducts amountUsdt from binanceAvailableUsdt/okxAvailableUsdt (clamped >= 0),
 *   increases positions[symbol].held, and updates weighted-average avgPrice.
 * - SELL: adds net proceeds (amountUsdt - feeUsd) to binanceAvailableUsdt/okxAvailableUsdt,
 *   reduces positions[symbol].held (resetting avgPrice to 0 if depleted), and accumulates realizedPnlTotal.
 * - Logs deterministic id `csv-spot-<hash>` in tradeHistory so re-applying is a strict no-op.
 */
export function applyReconciledSpotRows(portfolio, selectedItems = []) {
  const basePortfolio = normalizePortfolioState(
    portfolio && typeof portfolio === 'object' ? portfolio : createDefaultPortfolioState()
  );

  const candidates = (Array.isArray(selectedItems) ? selectedItems : [])
    .filter((item) => item && item.kind === 'spot' && item.selected !== false)
    .slice()
    .sort((a, b) => {
      const diff = (Date.parse(a.timestampIso || '') || 0) - (Date.parse(b.timestampIso || '') || 0);
      if (diff !== 0) return diff;
      if (a.side !== b.side) return a.side === 'BUY' ? -1 : 1;
      return 0;
    });

  let nextPositions = { ...(basePortfolio.positions || {}) };
  let nextTradeHistory = Array.isArray(basePortfolio.tradeHistory)
    ? [...basePortfolio.tradeHistory]
    : [];
  let binanceCash = Number(basePortfolio.binanceAvailableUsdt || 0);
  let okxCash = Number(basePortfolio.okxAvailableUsdt || 0);
  let realizedPnlTotal = Number(basePortfolio.realizedPnlTotal || 0);
  let asOf = basePortfolio.asOf;
  let appliedCount = 0;
  let binanceCashDelta = 0;
  let okxCashDelta = 0;

  for (const item of candidates) {
    const sym = String(item.symbol || '').toUpperCase();
    const expectedExchange = getDefaultExchangeForSymbol(sym) === 'okx' ? 'OKX' : 'Binance';
    const allowedSet = COCKPIT_SPOT_BY_EXCHANGE[expectedExchange];
    if (!allowedSet || !allowedSet.has(sym)) continue;
    if (item.exchange && String(item.exchange).toLowerCase() !== expectedExchange.toLowerCase()) {
      continue;
    }

    const qty = Number(item.qty || 0);
    const price = Number(item.price || 0);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) continue;

    const hashPart =
      item.rowHash ||
      hashString64(`${expectedExchange}|${sym}|${item.side}|${item.dateKey}|${price}|${qty}`);
    const detId =
      item.id && String(item.id).startsWith('csv-spot-') ? item.id : `csv-spot-${hashPart}`;

    const alreadyLogged = nextTradeHistory.some(
      (t) => t && (t.id === detId || (item.rowHash && t.csvRowHash === item.rowHash))
    );
    if (alreadyLogged) continue;

    const exKey = expectedExchange === 'OKX' ? 'okx' : 'binance';
    const amountUsdt =
      Number.isFinite(Number(item.amountUsdt)) && Number(item.amountUsdt) > 0
        ? round2(Number(item.amountUsdt))
        : round2(qty * price);
    const feeUsd = Math.max(0, Number(item.feeUsd || 0));
    const dateKey = item.dateKey || resolveDateKeyFallback(item.timestampIso);
    const prevPos = nextPositions[sym] || { held: 0, avgPrice: 0, target: null, note: '' };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvgPrice = Math.max(0, Number(prevPos.avgPrice || 0));

    let historyItem;
    if (item.side === 'SELL') {
      const actualDeductQty = prevHeld > 0 ? Math.min(prevHeld, qty) : 0;
      const rawRem = prevHeld - qty;
      const remainingHeld = rawRem <= 1e-8 ? 0 : round8(rawRem);
      const nextAvgPrice = remainingHeld <= 1e-8 ? 0 : prevAvgPrice;
      const netProceeds = Math.max(0, round2(amountUsdt - feeUsd));
      const realizedPnl =
        prevAvgPrice > 0 && actualDeductQty > 0
          ? round2((price - prevAvgPrice) * actualDeductQty - feeUsd)
          : 0;

      if (exKey === 'okx') {
        okxCash = round2(okxCash + netProceeds);
        okxCashDelta = round2(okxCashDelta + netProceeds);
      } else {
        binanceCash = round2(binanceCash + netProceeds);
        binanceCashDelta = round2(binanceCashDelta + netProceeds);
      }
      realizedPnlTotal = round2(realizedPnlTotal + realizedPnl);

      nextPositions = {
        ...nextPositions,
        [sym]: {
          ...prevPos,
          held: remainingHeld,
          avgPrice: nextAvgPrice,
        },
      };

      historyItem = {
        id: detId,
        csvRowHash: item.rowHash || hashPart,
        source: 'csv-reconcile',
        type: 'sell',
        timestamp: item.timestampIso || new Date().toISOString(),
        dateKey,
        exchange: exKey,
        totalProceedsUsd: netProceeds,
        realizedPnlUsd: realizedPnl,
        feeUsd: round2(feeUsd),
        items: [
          {
            symbol: sym,
            qty: round8(qty),
            price,
            avgCostAtSell: prevAvgPrice,
            proceeds: netProceeds,
            realizedPnl,
            prevHeld,
            prevAvgPrice,
          },
        ],
        note: `CSV 對帳補登賣出：${sym}${item.rawSummary ? ` (${item.rawSummary})` : ''}`,
      };
    } else {
      const prevCash = exKey === 'okx' ? okxCash : binanceCash;
      const nextCash = Math.max(0, round2(prevCash - amountUsdt));
      const cashDiff = round2(nextCash - prevCash);
      if (exKey === 'okx') {
        okxCash = nextCash;
        okxCashDelta = round2(okxCashDelta + cashDiff);
      } else {
        binanceCash = nextCash;
        binanceCashDelta = round2(binanceCashDelta + cashDiff);
      }

      const nextHeld = round8(prevHeld + qty);
      const nextAvg =
        nextHeld > 0 ? Number(((prevHeld * prevAvgPrice + amountUsdt) / nextHeld).toFixed(4)) : price;

      nextPositions = {
        ...nextPositions,
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: nextAvg,
        },
      };

      historyItem = {
        id: detId,
        csvRowHash: item.rowHash || hashPart,
        source: 'csv-reconcile',
        type: 'order-fill',
        timestamp: item.timestampIso || new Date().toISOString(),
        dateKey,
        exchange: exKey,
        totalCostUsd: amountUsdt,
        prevCash,
        items: [
          {
            symbol: sym,
            qty: round8(qty),
            price,
            cost: amountUsdt,
            prevHeld,
            prevAvgPrice,
          },
        ],
        note: `CSV 對帳補登買入：${sym}${item.rawSummary ? ` (${item.rawSummary})` : ''}`,
      };
    }

    const curAsOfNorm = String(asOf || '').replace(/\//g, '-');
    if (!curAsOfNorm || dateKey > curAsOfNorm) {
      asOf = dateKey.replace(/-/g, '/');
    }

    nextTradeHistory = [historyItem, ...nextTradeHistory];
    appliedCount += 1;
  }

  if (appliedCount === 0) {
    return {
      nextPortfolio: basePortfolio,
      appliedCount: 0,
      cashImpactUsd: { binance: 0, okx: 0, total: 0 },
      semantics:
        'BUY 扣減對應交易所可用 USDT 並加權更新持倉均價；SELL 增加可用 USDT 並扣減持倉與累計已實現損益；重複匯入相同 csv-spot-<hash> 自動略過（冪等）。',
    };
  }

  const nextPortfolio = normalizePortfolioState({
    ...basePortfolio,
    asOf,
    binanceAvailableUsdt: binanceCash,
    okxAvailableUsdt: okxCash,
    realizedPnlTotal,
    positions: nextPositions,
    tradeHistory: nextTradeHistory,
  });

  return {
    nextPortfolio,
    appliedCount,
    cashImpactUsd: {
      binance: binanceCashDelta,
      okx: okxCashDelta,
      total: round2(binanceCashDelta + okxCashDelta),
    },
    semantics:
      'BUY 扣減對應交易所可用 USDT 並加權更新持倉均價；SELL 增加可用 USDT 並扣減持倉與累計已實現損益；重複匯入相同 csv-spot-<hash> 自動略過（冪等）。',
  };
}

/**
 * Purely and idempotently merges missing BTC/ETH 1D 16:00 CST Dual Investment rows
 * into dualState.records with schemaVersion 3 compatibility.
 */
export function applyReconciledDualRows(dualState, selectedItems = [], options = {}) {
  const markSynced = Boolean(options?.markSynced);
  const baseState = normalizeDualInvestState(
    dualState && typeof dualState === 'object' ? dualState : createDefaultDualInvestState()
  );

  const candidates = (Array.isArray(selectedItems) ? selectedItems : []).filter(
    (item) =>
      item &&
      item.kind === 'dual' &&
      item.selected !== false &&
      DUAL_ALLOWED_SYMBOLS.has(String(item.symbol || '').toUpperCase())
  );

  let nextRecords = Array.isArray(baseState.records) ? [...baseState.records] : [];
  let appliedCount = 0;

  for (const item of candidates) {
    const sym = String(item.symbol || '').toUpperCase();
    const strikePrice = Number(item.strikePrice || item.price || 0);
    const principalUsd = Number(item.principalUsd || item.amountUsdt || 0);
    if (!Number.isFinite(strikePrice) || strikePrice <= 0) continue;
    if (!Number.isFinite(principalUsd) || principalUsd <= 0) continue;

    const hashPart =
      item.rowHash ||
      hashString64(
        `Binance|dual|${sym}|${item.side}|${strikePrice}|${principalUsd}|${item.dateKey}|${item.outcome}`
      );
    const detId =
      item.id && String(item.id).startsWith('csv-dual-') ? item.id : `csv-dual-${hashPart}`;

    if (nextRecords.some((r) => r && (r.id === detId || (item.rowHash && r.csvRowHash === item.rowHash)))) {
      continue;
    }

    const aprPct = Number.isFinite(Number(item.aprPct)) && Number(item.aprPct) >= 0 ? Number(item.aprPct) : 0;
    const mappedOutcome =
      item.outcome === 'exercised'
        ? 'exercised'
        : item.outcome === 'not_exercised' || item.outcome === 'interest'
        ? 'interest'
        : 'open';

    const settleDateKey =
      item.dateKey || resolveDateKeyFallback(item.settlementIso || item.timestampIso);
    const isSellHigh = item.side === 'SELL_HIGH';
    const estInterestUsd = Number(
      (principalUsd * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR)).toFixed(6)
    );
    const shCoinQty = isSellHigh
      ? Number(item.qty || 0) > 0
        ? round8(Number(item.qty))
        : round8(principalUsd / strikePrice)
      : 0;
    const rawSettledQty = Number(item.settledQty || 0);
    const shEarnedCoinQty = isSellHigh
      ? mappedOutcome === 'interest' && rawSettledQty > shCoinQty
        ? round8(rawSettledQty - shCoinQty)
        : round8(shCoinQty * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR))
      : 0;
    const shProceedsUsd =
      isSellHigh && mappedOutcome === 'exercised'
        ? Number(item.settledQty || 0) > 0
          ? round2(Number(item.settledQty))
          : round2((shCoinQty + shEarnedCoinQty) * strikePrice)
        : 0;

    const acquiredQty = isSellHigh
      ? mappedOutcome === 'interest'
        ? shEarnedCoinQty
        : shCoinQty
      : mappedOutcome === 'exercised'
      ? Number(item.settledQty || 0) > 0
        ? round8(Number(item.settledQty))
        : round8((principalUsd + estInterestUsd) / strikePrice)
      : 0;
    const effectiveEntryPrice = isSellHigh
      ? strikePrice
      : acquiredQty > 0
      ? Number((principalUsd / acquiredQty).toFixed(4))
      : 0;

    const sideLabel = isSellHigh ? '高賣 (SELL_HIGH)' : '低買 (BUY_LOW)';
    const recordToInsert = {
      id: detId,
      symbol: sym,
      side: item.side === 'SELL_HIGH' ? 'sell_high' : 'buy_low',
      ...(isSellHigh && shCoinQty > 0 ? { coinQty: shCoinQty } : {}),
      ...(isSellHigh && shEarnedCoinQty > 0 ? { earnedCoinQty: shEarnedCoinQty } : {}),
      ...(shProceedsUsd > 0 ? { proceedsUsd: shProceedsUsd } : {}),
      trancheRole: 'single',
      nodeLabel: `${settleDateKey} 16:00 CST`,
      roundLabel: `1 天期 (16:00 CST 結算 · ${sideLabel})`,
      settlementTime: `${settleDateKey} 16:00 CST`,
      tenorDays: TENOR_DAYS,
      openedAt: item.timestampIso || new Date().toISOString(),
      settledAt:
        mappedOutcome === 'open'
          ? ''
          : item.settlementIso || item.timestampIso || new Date().toISOString(),
      dateKey: settleDateKey,
      outcome: mappedOutcome,
      principalUsd: round2(principalUsd),
      targetPrice: strikePrice,
      ...(Number.isFinite(Number(item.settlementPrice)) && Number(item.settlementPrice) > 0
        ? { settlementPrice: Number(item.settlementPrice) }
        : {}),
      aprPct,
      earnedInterestUsd: estInterestUsd,
      acquiredQty,
      effectiveEntryPrice,
      csvRowHash: item.rowHash ? String(item.rowHash) : '',
      syncedToPortfolio: mappedOutcome !== 'open' && markSynced,
      note: `CSV 對帳匯入 ${sideLabel}${item.rawSummary ? ` · ${item.rawSummary}` : ''}`,
    };

    nextRecords = [recordToInsert, ...nextRecords];
    appliedCount += 1;
  }

  if (appliedCount === 0) {
    return {
      nextDualState: baseState,
      appliedCount: 0,
    };
  }

  const nextDualState = normalizeDualInvestState({
    ...baseState,
    records: nextRecords,
  });

  return {
    nextDualState,
    appliedCount,
  };
}
