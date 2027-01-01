/**
 * Pure Whale & On-Chain Flow Radar Engine (browser + Node / Vercel API shared ESM).
 * Classifies public whale/on-chain channel posts & DeFiLlama stablecoin net flows.
 * Strictly informational — NEVER alters Dual Investment formulas or tracks personal Alpha addresses.
 */

export const CORE_PORTFOLIO_SYMBOLS = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];
const CORE_SET = new Set(CORE_PORTFOLIO_SYMBOLS);

export const WHALE_DIRECTION_META = {
  exchange_inflow: {
    id: 'exchange_inflow',
    label: '轉入交易所（賣壓）',
    shortLabel: '轉入所',
    badgeClass: 'cws-badge-neg',
    tone: 'bearish',
  },
  exchange_outflow: {
    id: 'exchange_outflow',
    label: '提幣出所（吸籌）',
    shortLabel: '提幣出所',
    badgeClass: 'cws-badge-pos',
    tone: 'bullish',
  },
  whale_accumulation: {
    id: 'whale_accumulation',
    label: '巨鯨買入／建倉',
    shortLabel: '巨鯨買入',
    badgeClass: 'cws-badge-pos',
    tone: 'bullish',
  },
  stablecoin_mint: {
    id: 'stablecoin_mint',
    label: '穩定幣鑄造／進場',
    shortLabel: '穩定幣鑄造',
    badgeClass: 'cws-badge-info',
    tone: 'liquidity',
  },
  whale_transfer: {
    id: 'whale_transfer',
    label: '大額鏈上異動',
    shortLabel: '大額轉帳',
    badgeClass: 'cws-badge-warn',
    tone: 'neutral',
  },
};

const DEDICATED_WHALE_SOURCE_RE = /(lookonchain|ai姨|餘燼|embercn|whale alert)/i;

const WHALE_KEYWORD_RE =
  /(whale|巨鯨|鯨魚|大戶|地址|轉入|充值|存入|轉出|提幣|提出|增發|鑄造|銷毀|deposited|transferred|withdrew|minted|burned|accumulat|bought\s+\$?\d|sold\s+\$?\d|cold wallet|unknown wallet|treasury)/i;

const EXCHANGE_RE =
  /(binance|幣安|coinbase|okx|kraken|bitfinex|bybit|upbit|bithumb|htx|huobi|kucoin|robinhood|exchange|交易所|cex)/i;

const INFLOW_RE =
  /(transferred\b.*?\bto\s+#?(?:binance|coinbase|okx|kraken|bitfinex|bybit|upbit|htx|kucoin|robinhood|exchange)|deposit(?:s|ed|ing)?\b.*?\b(?:to|into|on)\s+#?(?:binance|coinbase|okx|kraken|bitfinex|bybit|upbit|htx|kucoin|robinhood|exchange)|deposit(?:s|ed|ing)?\b.*?#?(?:binance|coinbase|okx|kraken|bitfinex|bybit|upbit|htx|kucoin|robinhood)|轉入.*(?:幣安|binance|coinbase|okx|kraken|交易所|bybit|upbit)|充值.*(?:幣安|binance|coinbase|okx|交易所)|存入.*(?:幣安|binance|coinbase|okx|交易所)|向.*(?:幣安|binance|coinbase|okx|交易所).*(?:轉入|充值|存入))/i;

const OUTFLOW_RE =
  /(transferred\b.*?\bfrom\s+#?(?:binance|coinbase|okx|kraken|bitfinex|bybit|upbit|htx|kucoin|robinhood|exchange)|withdrew|withdrawn|withdrawal\s+from\s+#?(?:binance|coinbase|okx|kraken|bitfinex|bybit|upbit|htx|kucoin|robinhood|exchange)|從.*(?:幣安|binance|coinbase|okx|kraken|交易所|bybit|upbit).*(?:提幣|提出|轉出)|提幣出所|提取)/i;

const STABLE_MINT_RE =
  /(?:usdt|usdc|usde|pyusd|fdusd|tether|circle).*(?:minted|\bmint\b|burned|\bburn\b|鑄造|增發|銷毀)|(?:minted|\bmint\b|burned|\bburn\b|鑄造|增發|銷毀).*(?:usdt|usdc|usde|pyusd|fdusd|tether|circle)/i;

const ACCUMULATION_RE =
  /(bought|purchased|accumulat|added\s+more|went\s+long|買入|加倉|建倉|掃貨|吸籌|抄底)/i;

const NOISE_RE = /(trump says|white house|tariff|election|gdp|cpi|fomc|senate|congress|sec chair|airdrop|trading competition)/i;

const KNOWN_TICKERS = [
  'BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK',
  'SOL', 'XRP', 'DOGE', 'BNB', 'SUI', 'AVAX', 'AAVE', 'UNI',
  'HYPE', 'ENA', 'TAO', 'RENDER', 'NEAR', 'ARB', 'OP', 'TRX',
  'PEPE', 'WBTC', 'STETH', 'USDT', 'USDC', 'USDE', 'PYUSD', 'FDUSD', 'MKR', 'LDO', 'PENDLE',
];

function sanitizeHttpUrl(url) {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function formatCompactUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Parses English/Chinese USD magnitudes from whale alert text into numeric USD.
 */
export function parseUsdAmountFromText(text) {
  const s = String(text || '');
  if (!s) return null;

  const candidates = [];
  // English: $1.2B, $42.5M, $500K, 12.3 million USD, $500,000
  const enRegex =
    /(?:\$\s*|\bUSD\s*)([0-9][0-9,]*(?:\.[0-9]+)?)\s*(billion|million|thousand|[bmkBmk])?\b|([0-9][0-9,]*(?:\.[0-9]+)?)\s*(billion|million)\s*(?:dollars|usd|usdt|usdc)/gi;
  let m;
  while ((m = enRegex.exec(s)) !== null) {
    const rawNum = Number(String(m[1] || m[3] || '').replace(/,/g, ''));
    const unit = String(m[2] || m[4] || '').toLowerCase();
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    let mult = 1;
    if (unit === 'b' || unit === 'billion') mult = 1e9;
    else if (unit === 'm' || unit === 'million') mult = 1e6;
    else if (unit === 'k' || unit === 'thousand') mult = 1e3;
    const val = rawNum * mult;
    if (val >= 100_000 && val <= 1e12) candidates.push(val);
  }

  // Trailing currency format (Whale Alert): "(85,420,000 USD)", "50,000,000 USDT", "25,000,000 USDC"
  const trailingRegex = /\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:usd|usdt|usdc|dollars)\b/gi;
  while ((m = trailingRegex.exec(s)) !== null) {
    const rawNum = Number(String(m[1] || '').replace(/,/g, ''));
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    if (rawNum >= 100_000 && rawNum <= 1e12) candidates.push(rawNum);
  }

  // Chinese: 1.2 億美元 / 5,000 萬美元 / 8000萬U / 3.5億美金
  const zhRegex = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(億|萬)\s*(?:美元|美金|u|usdt|usdc)/gi;
  while ((m = zhRegex.exec(s)) !== null) {
    const rawNum = Number(String(m[1] || '').replace(/,/g, ''));
    const unit = m[2];
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    const mult = unit === '億' ? 1e8 : 1e4;
    const val = rawNum * mult;
    if (val >= 100_000 && val <= 1e12) candidates.push(val);
  }

  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

function extractWhaleSymbols(text) {
  const s = String(text || '');
  const found = new Set();

  // Explicit $TICKER or #TICKER tags
  const tagRegex = /[$#]([A-Za-z]{2,10})\b/g;
  let m;
  while ((m = tagRegex.exec(s)) !== null) {
    const upper = m[1].toUpperCase();
    if (KNOWN_TICKERS.includes(upper)) found.add(upper);
  }

  // Word-boundary exact uppercase (prevents lowercase English "link" matching $LINK)
  for (const sym of KNOWN_TICKERS) {
    if (sym === 'LINK') {
      if (/\bLINK\b|\$LINK|#LINK|Chainlink/i.test(s) && /\bLINK\b|\$LINK|#LINK|Chainlink/.test(s)) {
        found.add('LINK');
      }
      continue;
    }
    const re = new RegExp(`\\b${sym}\\b`);
    if (re.test(s)) found.add(sym);
  }

  // Chinese coin aliases
  if (/比特幣|大餅/.test(s)) found.add('BTC');
  if (/以太坊|以太幣|二餅/.test(s)) found.add('ETH');
  if (/鏈上預言機/.test(s)) found.add('LINK');

  return Array.from(found);
}

/**
 * Classifies a raw discussion / Telegram channel item into a structured Whale Flow Event,
 * or returns null if the item is unrelated noise.
 */
export function classifyWhaleFlowEvent(item) {
  if (!item || typeof item !== 'object') return null;
  const source = String(item.source || '');
  const title = String(item.title || item.originalTitle || '').trim();
  const rawTitle = String(item.originalTitle || title).trim();
  const excerpt = String(item.excerpt || '').trim();
  if (!title) return null;

  const fullText = `${rawTitle} ${title} ${excerpt}`.trim();
  const isDedicatedSource = DEDICATED_WHALE_SOURCE_RE.test(source);
  const hasWhaleKeyword = WHALE_KEYWORD_RE.test(fullText);
  const hasExchange = EXCHANGE_RE.test(fullText);

  if (!isDedicatedSource && !hasWhaleKeyword) return null;
  if (!isDedicatedSource && NOISE_RE.test(fullText) && !EXCHANGE_RE.test(fullText)) return null;
  if (isDedicatedSource && NOISE_RE.test(fullText) && !hasWhaleKeyword && !hasExchange) return null;

  const isMint = STABLE_MINT_RE.test(fullText);
  const isInflow = INFLOW_RE.test(fullText);
  const isOutflow = OUTFLOW_RE.test(fullText);
  const isAccum = ACCUMULATION_RE.test(fullText);

  let direction = 'whale_transfer';
  if (isMint) direction = 'stablecoin_mint';
  else if (isInflow && !isOutflow) direction = 'exchange_inflow';
  else if (isOutflow && !isInflow) direction = 'exchange_outflow';
  else if (isAccum) direction = 'whale_accumulation';
  else if (!isDedicatedSource && !hasExchange && !parseUsdAmountFromText(fullText)) {
    return null;
  }

  const usdValue = parseUsdAmountFromText(fullText);
  const symbols = extractWhaleSymbols(fullText);
  const portfolioSymbols = symbols.filter((s) => CORE_SET.has(s));

  let severity = 'low';
  const hasBtcEth = portfolioSymbols.includes('BTC') || portfolioSymbols.includes('ETH');
  if ((usdValue !== null && usdValue >= 50_000_000) || (hasBtcEth && direction === 'exchange_inflow' && (usdValue === null || usdValue >= 20_000_000))) {
    severity = 'high';
  } else if ((usdValue !== null && usdValue >= 5_000_000) || portfolioSymbols.length > 0) {
    severity = 'medium';
  }

  const meta = WHALE_DIRECTION_META[direction] || WHALE_DIRECTION_META.whale_transfer;
  const publishedTs = Number.isFinite(Number(item.publishedTs)) ? Number(item.publishedTs) : Date.now();

  return {
    id: String(item.id || `wf-${publishedTs}-${title.slice(0, 12)}`),
    source,
    title: title.slice(0, 180),
    excerpt: excerpt.slice(0, 220),
    direction,
    directionLabel: meta.label,
    directionShort: meta.shortLabel,
    badgeClass: meta.badgeClass,
    tone: meta.tone,
    usdValue,
    usdLabel: usdValue ? formatCompactUsd(usdValue) : '',
    symbols: symbols.slice(0, 5),
    portfolioSymbols,
    isCore6: portfolioSymbols.length > 0,
    severity,
    url: sanitizeHttpUrl(item.url),
    publishedAt: String(item.publishedAt || ''),
    publishedTs,
    viewsBadge: String(item.viewsBadge || ''),
  };
}

/**
 * Summarizes DeFiLlama stablecoins API payload into total supply + 7D net inflow/outflow.
 */
export function summarizeStablecoinFlows(rawLlama) {
  const list = Array.isArray(rawLlama?.peggedAssets)
    ? rawLlama.peggedAssets
    : Array.isArray(rawLlama)
    ? rawLlama
    : [];
  if (list.length === 0) return null;

  let totalCurrent = 0;
  let totalPrev7d = 0;
  const tracked = [];

  for (const asset of list) {
    const sym = String(asset?.symbol || '').toUpperCase();
    const cur = Number(asset?.circulating?.peggedUSD ?? 0);
    const prev7 = Number(asset?.circulatingPrevWeek?.peggedUSD ?? cur);
    if (!Number.isFinite(cur) || cur <= 0) continue;
    totalCurrent += cur;
    totalPrev7d += Number.isFinite(prev7) && prev7 > 0 ? prev7 : cur;

    if (sym === 'USDT' || sym === 'USDC' || sym === 'USDE') {
      const delta = cur - (Number.isFinite(prev7) && prev7 > 0 ? prev7 : cur);
      const pct = prev7 > 0 ? (delta / prev7) * 100 : 0;
      tracked.push({
        symbol: sym,
        circulatingUsd: cur,
        circulatingLabel: formatCompactUsd(cur),
        change7dUsd: delta,
        change7dLabel: `${delta >= 0 ? '+' : '-'}${formatCompactUsd(Math.abs(delta)) || '$0'}`,
        change7dPct: Number(pct.toFixed(2)),
      });
    }
  }

  if (totalCurrent <= 0) return null;
  const change7dUsd = totalCurrent - totalPrev7d;
  const change7dPct = totalPrev7d > 0 ? (change7dUsd / totalPrev7d) * 100 : 0;
  tracked.sort((a, b) => b.circulatingUsd - a.circulatingUsd);

  return {
    totalCirculatingUsd: totalCurrent,
    totalCirculatingLabel: formatCompactUsd(totalCurrent),
    change7dUsd,
    change7dLabel: `${change7dUsd >= 0 ? '+' : '-'}${formatCompactUsd(Math.abs(change7dUsd)) || '$0'}`,
    change7dPct: Number(change7dPct.toFixed(2)),
    topAssets: tracked.slice(0, 3),
  };
}

/**
 * Aggregates whale events + DeFiLlama stablecoin 7D net flows into UI summary + Dual tab pure-reference badge.
 */
export function buildWhaleFlowSummary({
  discussions = [],
  stablecoins = null,
  nowMs = Date.now(),
} = {}) {
  const safeNow = Number.isFinite(Number(nowMs)) && Number(nowMs) > 0 ? Number(nowMs) : Date.now();
  const seen = new Set();
  const events = [];

  for (const item of Array.isArray(discussions) ? discussions : []) {
    const ev = classifyWhaleFlowEvent(item);
    if (!ev) continue;
    const dedupKey = ev.url || `${ev.source}:${ev.title.slice(0, 48).toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    events.push(ev);
  }

  const sevRank = { high: 3, medium: 2, low: 1 };
  events.sort((a, b) => {
    const tsDiff = (b.publishedTs || 0) - (a.publishedTs || 0);
    if (Math.abs(tsDiff) > 6 * 3600_000) return tsDiff;
    const sevDiff = (sevRank[b.severity] || 0) - (sevRank[a.severity] || 0);
    if (sevDiff !== 0) return sevDiff;
    return (b.usdValue || 0) - (a.usdValue || 0);
  });

  const capped = events.slice(0, 30);
  const cutoff24h = safeNow - 24 * 3600_000;

  let inflowCount = 0;
  let outflowCount = 0;
  let accumulationCount = 0;
  let mintCount = 0;
  let transferCount = 0;
  let core6Count = 0;
  let btcEthInflowCount = 0;
  let btcEthOutflowCount = 0;
  let btcEthTotal24h = 0;

  for (const ev of capped) {
    if (ev.direction === 'exchange_inflow') inflowCount += 1;
    else if (ev.direction === 'exchange_outflow') outflowCount += 1;
    else if (ev.direction === 'whale_accumulation') accumulationCount += 1;
    else if (ev.direction === 'stablecoin_mint') mintCount += 1;
    else transferCount += 1;
    if (ev.isCore6) core6Count += 1;

    const isRecent = !ev.publishedTs || ev.publishedTs >= cutoff24h;
    const isBtcEth = ev.portfolioSymbols.includes('BTC') || ev.portfolioSymbols.includes('ETH');
    if (isRecent && isBtcEth) {
      btcEthTotal24h += 1;
      if (ev.direction === 'exchange_inflow') btcEthInflowCount += 1;
      if (ev.direction === 'exchange_outflow' || ev.direction === 'whale_accumulation') {
        btcEthOutflowCount += 1;
      }
    }
  }

  let netBiasLabel = '中性均衡';
  if (inflowCount > outflowCount + accumulationCount + 1) netBiasLabel = '偏轉入交易所（留意賣壓）';
  else if (outflowCount + accumulationCount > inflowCount + 1) netBiasLabel = '偏提幣／吸籌';

  let dualRefBadge = { show: false, tone: 'info', label: '', detail: '' };
  if (btcEthTotal24h > 0) {
    if (btcEthInflowCount > btcEthOutflowCount) {
      dualRefBadge = {
        show: true,
        tone: 'warn',
        label: `🐋 24H BTC/ETH 轉入所 ${btcEthInflowCount} 筆（純參考）`,
        detail: `近 24 小時偵測到 BTC/ETH 轉入交易所 ${btcEthInflowCount} 筆、提幣/吸籌 ${btcEthOutflowCount} 筆`,
      };
    } else if (btcEthOutflowCount > btcEthInflowCount) {
      dualRefBadge = {
        show: true,
        tone: 'pos',
        label: `🐋 24H BTC/ETH 巨鯨吸籌 ${btcEthOutflowCount} 筆（純參考）`,
        detail: `近 24 小時偵測到 BTC/ETH 提幣/吸籌 ${btcEthOutflowCount} 筆、轉入交易所 ${btcEthInflowCount} 筆`,
      };
    } else {
      dualRefBadge = {
        show: true,
        tone: 'info',
        label: `🐋 24H BTC/ETH 巨鯨異動 ${btcEthTotal24h} 筆（純參考）`,
        detail: `近 24 小時偵測到 BTC/ETH 鏈上異動共 ${btcEthTotal24h} 筆`,
      };
    }
  }

  return {
    updatedAtMs: safeNow,
    events: capped,
    stats: {
      totalCount: capped.length,
      inflowCount,
      outflowCount,
      accumulationCount,
      mintCount,
      transferCount,
      core6Count,
      btcEthInflowCount,
      btcEthOutflowCount,
      netBiasLabel,
    },
    stablecoinFlow: summarizeStablecoinFlows(stablecoins),
    dualRefBadge,
  };
}
