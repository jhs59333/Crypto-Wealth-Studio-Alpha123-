const FNG_ZH_MAP = {
  'Extreme Fear': '極度恐慌',
  Fear: '恐慌',
  Neutral: '中性',
  Greed: '貪婪',
  'Extreme Greed': '極度貪婪',
};

const YAHOO_ANCHORS = [
  { id: 'sp500', ticker: '^GSPC', kind: 'index' },
  { id: 'ndx', ticker: '^NDX', kind: 'index' },
  { id: 'us10y', ticker: '^TNX', kind: 'yield' },
  { id: 'dxy', ticker: 'DX-Y.NYB', kind: 'index' },
  { id: 'vix', ticker: '^VIX', kind: 'index' },
  { id: 'gold', ticker: 'GC=F', kind: 'commodity' },
];

const FARSIDE_URLS = {
  btc: 'https://farside.co.uk/bitcoin-etf-flow-all-data/',
  eth: 'https://farside.co.uk/ethereum-etf-flow-all-data/',
};

const FARSIDE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const MONTH_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const ZH_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const HOLIDAY_RE =
  /\b(holiday|closed|thanksgiving|christmas|good friday|new year|mlk|presidents|memorial|juneteenth|independence|labor)\b/i;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, '-')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripHtmlTags(str) {
  return decodeHtmlEntities(
    String(str || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFarsideDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  let year = 0;
  let month = 0;
  let day = 0;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s.*)?$/);
  if (m) {
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
  } else {
    // 09 Dec 2026 or 9-Dec-2026 or 09 Dec 26
    m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{2,4})$/);
    if (m) {
      day = Number(m[1]);
      month = MONTH_MAP[m[2].toLowerCase()] || 0;
      year = Number(m[3]);
      if (year < 100) year += 2000;
    } else {
      // Dec 09, 2026
      m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
      if (m) {
        month = MONTH_MAP[m[1].toLowerCase()] || 0;
        day = Number(m[2]);
        year = Number(m[3]);
      }
    }
  }

  if (year < 2020 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const weekdayZh = ZH_WEEKDAYS[utc.getUTCDay()];
  return {
    iso,
    label: `${iso} (週${weekdayZh})`,
  };
}

function parseFarsideNumber(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^(?:-|—|–|n\/a|na|tbd|\.{2,})$/i.test(text)) return null;

  let negative = false;
  let cleaned = text;
  const parenMatch = cleaned.match(/^\(\s*([^)]+?)\s*\)$/);
  if (parenMatch) {
    negative = true;
    cleaned = parenMatch[1];
  }

  cleaned = cleaned.replace(/[$,\s]/g, '');
  if (!cleaned || cleaned === '-') return null;
  if (cleaned.startsWith('-')) {
    negative = !negative;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  const signed = negative ? -num : num;
  const rounded = Math.round(signed * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeHeaderToken(cellText) {
  const upper = String(cellText || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'DATE' || /^DATE\b/.test(upper)) return 'DATE';
  if (upper === 'TOTAL' || /^TOTAL\b/.test(upper)) return 'TOTAL';
  return upper.split(/[\s(/]+/)[0];
}

function formatFlowDelta(ticker, val) {
  if (val === 0) return `${ticker} $0.0M`;
  const sign = val > 0 ? '+' : '-';
  return `${ticker} ${sign}$${Math.abs(val).toFixed(1)}M`;
}

function formatTaipeiTimestamp(date = new Date()) {
  try {
    const formatted = date.toLocaleString('sv-SE', {
      timeZone: 'Asia/Taipei',
      hour12: false,
    });
    return `${formatted.slice(0, 16)} (UTC+8)`;
  } catch {
    return date.toISOString();
  }
}

export function parseFarsideEtfHtml(html, kind = 'btc') {
  if (typeof html !== 'string' || !html.trim()) return null;

  const expectedTickers =
    kind === 'eth'
      ? new Set(['ETHA', 'FETH', 'ETHW', 'ETHE', 'ETH', 'CETH', 'ETHV', 'QETH', 'EZET', 'ETHB'])
      : new Set(['IBIT', 'FBTC', 'BITB', 'ARKB', 'GBTC', 'BTC', 'BTCO', 'EZBC', 'BRRR', 'HODL', 'BTCW']);

  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  if (tables.length === 0) return null;

  for (const tableHtml of tables) {
    const trMatches = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    if (trMatches.length < 2) continue;

    const rowsCells = trMatches.map((tr) => {
      const cells = [];
      const cellRe = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let m;
      while ((m = cellRe.exec(tr)) !== null) {
        cells.push(stripHtmlTags(m[1]));
      }
      return cells;
    });

    let headerIdx = -1;
    let headerTokens = [];

    for (let i = 0; i < rowsCells.length; i += 1) {
      const cells = rowsCells[i];
      if (cells.length < 3) continue;
      const tokens = cells.map(normalizeHeaderToken);
      const hasTotal = tokens.includes('TOTAL');
      const hasKindTicker = tokens.some((t) => expectedTickers.has(t));
      const hasDate = tokens.includes('DATE');

      if (hasTotal && hasKindTicker && (hasDate || tokens[0] === '')) {
        if (!hasDate && tokens[0] === '') tokens[0] = 'DATE';
        headerIdx = i;
        headerTokens = tokens;
        break;
      }
    }

    if (headerIdx === -1) continue;

    const dateCol = headerTokens.indexOf('DATE');
    const totalCol = headerTokens.indexOf('TOTAL');
    if (dateCol === -1 || totalCol === -1) continue;

    const parsedRows = [];
    for (let i = headerIdx + 1; i < rowsCells.length; i += 1) {
      const cells = rowsCells[i];
      if (cells.length <= Math.max(dateCol, 1)) continue;

      const dateInfo = parseFarsideDate(cells[dateCol]);
      if (!dateInfo) continue;

      const rowText = cells.join(' ');
      const isHoliday = HOLIDAY_RE.test(rowText);

      const valuesByTicker = {};
      let hasAnyNumericIssuer = false;
      for (let c = 0; c < headerTokens.length && c < cells.length; c += 1) {
        const token = headerTokens[c];
        if (!token || token === 'DATE') continue;
        const num = parseFarsideNumber(cells[c]);
        valuesByTicker[token] = num;
        if (token !== 'TOTAL' && num !== null) {
          hasAnyNumericIssuer = true;
        }
      }

      const totalM = valuesByTicker.TOTAL ?? null;
      if (!isHoliday && totalM === null && !hasAnyNumericIssuer) {
        continue;
      }

      if (kind === 'eth') {
        const ethaM = valuesByTicker.ETHA ?? null;
        const fethM = valuesByTicker.FETH ?? null;
        const etheM = valuesByTicker.ETHE ?? null;

        const excluded = new Set(['DATE', 'TOTAL', 'ETHA', 'FETH', 'ETHE']);
        const otherParts = [];
        for (const token of headerTokens) {
          if (!token || excluded.has(token)) continue;
          const v = valuesByTicker[token];
          if (v !== null && v !== 0) {
            otherParts.push(formatFlowDelta(token, v));
          }
        }

        const status = isHoliday ? '休市' : totalM === null ? '待確認' : '交易日';
        const note = isHoliday
          ? '美股休市（無現貨 ETF 交易）'
          : totalM === null
          ? otherParts.length > 0
            ? `部分發行商結算待更新（${otherParts.join(' / ')}）`
            : '部分發行商結算數據待更新'
          : otherParts.length > 0
          ? otherParts.join(' / ')
          : 'Farside 即時日流數據';

        parsedRows.push({
          iso: dateInfo.iso,
          row: {
            date: dateInfo.label,
            totalM: isHoliday ? null : totalM,
            ethaM: isHoliday ? null : ethaM,
            fethM: isHoliday ? null : fethM,
            etheM: isHoliday ? null : etheM,
            status,
            note,
          },
        });
      } else {
        const ibitM = valuesByTicker.IBIT ?? null;
        const fbtcM = valuesByTicker.FBTC ?? null;
        const gbtcVal = valuesByTicker.GBTC ?? null;
        const btcMiniVal = valuesByTicker.BTC ?? null;
        const grayscaleM =
          gbtcVal === null && btcMiniVal === null
            ? null
            : Math.round(((gbtcVal ?? 0) + (btcMiniVal ?? 0)) * 10) / 10;

        const excluded = new Set(['DATE', 'TOTAL', 'IBIT', 'FBTC', 'GBTC', 'BTC']);
        const otherParts = [];
        for (const token of headerTokens) {
          if (!token || excluded.has(token)) continue;
          const v = valuesByTicker[token];
          if (v !== null && v !== 0) {
            otherParts.push(formatFlowDelta(token, v));
          }
        }
        if (gbtcVal !== null && btcMiniVal !== null) {
          otherParts.unshift(
            `${formatFlowDelta('GBTC', gbtcVal)} / ${formatFlowDelta('BTC Mini', btcMiniVal)}`
          );
        }

        const status = isHoliday ? '休市' : totalM === null ? '待確認' : '交易日';
        const note = isHoliday
          ? '美股休市（無現貨 ETF 交易）'
          : totalM === null
          ? otherParts.length > 0
            ? `部分發行商結算待更新（${otherParts.join(' / ')}）`
            : '部分發行商結算數據待更新'
          : otherParts.length > 0
          ? otherParts.join(' / ')
          : 'Farside 即時日流數據';

        parsedRows.push({
          iso: dateInfo.iso,
          row: {
            date: dateInfo.label,
            totalM: isHoliday ? null : totalM,
            ibitM: isHoliday ? null : ibitM,
            fbtcM: isHoliday ? null : fbtcM,
            grayscaleM: isHoliday ? null : (Object.is(grayscaleM, -0) ? 0 : grayscaleM),
            status,
            note,
          },
        });
      }
    }

    if (parsedRows.length === 0) continue;

    parsedRows.sort((a, b) => b.iso.localeCompare(a.iso));
    return parsedRows.slice(0, 15).map((item) => item.row);
  }

  return null;
}

async function fetchSingleFarsideFlow(kind) {
  try {
    const url = FARSIDE_URLS[kind];
    if (!url) return null;
    const res = await fetch(url, {
      headers: FARSIDE_HEADERS,
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const html = await res.text();
    return parseFarsideEtfHtml(html, kind);
  } catch {
    return null;
  }
}

export async function fetchFarsideEtfFlows() {
  try {
    const [btcRes, ethRes] = await Promise.allSettled([
      fetchSingleFarsideFlow('btc'),
      fetchSingleFarsideFlow('eth'),
    ]);
    const btc = btcRes.status === 'fulfilled' && Array.isArray(btcRes.value) ? btcRes.value : [];
    const eth = ethRes.status === 'fulfilled' && Array.isArray(ethRes.value) ? ethRes.value : [];
    if (btc.length === 0 && eth.length === 0) return null;
    return {
      updatedAt: formatTaipeiTimestamp(new Date()),
      source: 'Farside Investors (Live)',
      btc,
      eth,
    };
  } catch {
    return null;
  }
}

export function toBillions(val) {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n / 1e9 : null;
}

function formatBillionDelta(label, deltaB) {
  if (deltaB === null || !Number.isFinite(deltaB)) return '';
  const sign = deltaB >= 0 ? '+' : '';
  return `${label} ${sign}${deltaB.toFixed(2)}B`;
}

async function fetchFearAndGreed() {
  const res = await fetch('https://api.alternative.me/fng/?limit=30', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw new Error(`Alternative.me HTTP ${res.status}`);
  const json = await res.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  if (rows.length === 0) throw new Error('Empty Fear & Greed response');
  const latest = rows[0];
  const prev = rows[1] || null;
  const rawVal = latest.value;
  const rawPrev = prev?.value;
  const value =
    rawVal === null || rawVal === undefined || String(rawVal).trim() === '' ? NaN : Number(rawVal);
  const prevValue =
    rawPrev === null || rawPrev === undefined || String(rawPrev).trim() === '' ? null : Number(rawPrev);
  const classification = String(latest.value_classification || '');
  const tsSec = Number(latest.timestamp || 0);

  const history30 = rows
    .slice(0, 30)
    .reverse()
    .map((r) => {
      const rv = r?.value;
      const v =
        rv === null || rv === undefined || String(rv).trim() === '' ? NaN : Number(rv);
      const t = Number(r?.timestamp || 0);
      return {
        date:
          Number.isFinite(t) && t > 0 && t < 8.64e12
            ? new Date(t * 1000).toISOString().slice(5, 10)
            : '',
        value: Number.isFinite(v) ? v : null,
        classification: String(r?.value_classification || ''),
      };
    })
    .filter((pt) => pt.value !== null);

  return {
    value: Number.isFinite(value) ? value : null,
    prevValue: prevValue !== null && Number.isFinite(prevValue) ? prevValue : null,
    delta:
      Number.isFinite(value) && prevValue !== null && Number.isFinite(prevValue)
        ? value - prevValue
        : null,
    classification,
    zhLabel: FNG_ZH_MAP[classification] || classification,
    updatedAtIso:
      Number.isFinite(tsSec) && tsSec > 0 && tsSec < 8.64e12
        ? new Date(tsSec * 1000).toISOString()
        : new Date().toISOString(),
    history30,
  };
}

async function fetchStablecoins() {
  const res = await fetch('https://stablecoins.llama.fi/stablecoins?includePrices=false', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw new Error(`DefiLlama HTTP ${res.status}`);
  const json = await res.json();
  const assets = Array.isArray(json?.peggedAssets) ? json.peggedAssets : [];
  const usdt = assets.find((a) => a.symbol === 'USDT');
  const usdc = assets.find((a) => a.symbol === 'USDC');
  if (!usdt) throw new Error('USDT not found in DefiLlama response');

  const usdtB = toBillions(usdt.circulating?.peggedUSD);
  const usdtPrevDayB = toBillions(usdt.circulatingPrevDay?.peggedUSD);
  const usdtPrevWeekB = toBillions(usdt.circulatingPrevWeek?.peggedUSD);
  const usdtPrevMonthB = toBillions(usdt.circulatingPrevMonth?.peggedUSD);
  const usdcB = usdc ? toBillions(usdc.circulating?.peggedUSD) : null;

  const usdtDelta24hB = usdtB !== null && usdtPrevDayB !== null ? usdtB - usdtPrevDayB : null;
  const usdtDelta7dB = usdtB !== null && usdtPrevWeekB !== null ? usdtB - usdtPrevWeekB : null;
  const usdtDelta30dB = usdtB !== null && usdtPrevMonthB !== null ? usdtB - usdtPrevMonthB : null;

  const deltaParts = [
    formatBillionDelta('7D', usdtDelta7dB),
    formatBillionDelta('30D', usdtDelta30dB),
  ].filter(Boolean);

  const usdtFormatted =
    usdtB !== null
      ? `$${usdtB.toFixed(2)}B${deltaParts.length > 0 ? ` (${deltaParts.join(' / ')})` : ''}`
      : null;

  return {
    usdtB,
    usdtDelta24hB,
    usdtDelta7dB,
    usdtDelta30dB,
    usdcB,
    usdtFormatted,
  };
}

async function fetchYahooChartJson(pathAndQuery, timeoutMs = 4500) {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = null;
  for (const host of hosts) {
    try {
      const res = await fetch(`https://${host}${pathAndQuery}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.json();
      lastErr = new Error(`Yahoo ${host} HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Yahoo Finance unreachable');
}

async function fetchYahooAnchor({ id, ticker, kind }) {
  try {
    const json = await fetchYahooChartJson(
      `/v8/finance/chart/${encodeURIComponent(ticker)}?range=2d&interval=1d`,
      4500
    );
    const meta = json?.chart?.result?.[0]?.meta;
    const rawPrice = Number(meta?.regularMarketPrice);
    const prevClose = Number(meta?.chartPreviousClose ?? meta?.previousClose);
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) return null;

    // ^TNX is quoted in tenths of a percent on some feeds or raw percent; normalize if > 15
    const price = kind === 'yield' && rawPrice > 15 ? rawPrice / 10 : rawPrice;
    const prev =
      Number.isFinite(prevClose) && prevClose > 0
        ? kind === 'yield' && prevClose > 15
          ? prevClose / 10
          : prevClose
        : null;
    const pctChange = prev ? ((price - prev) / prev) * 100 : null;
    const sign = pctChange !== null && pctChange >= 0 ? '+' : '';

    let valueStr;
    if (kind === 'yield') {
      valueStr = `${price.toFixed(2)}%`;
    } else if (kind === 'oil' || kind === 'commodity') {
      valueStr = `$${price.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    } else {
      valueStr = price.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }

    const changeStr =
      kind === 'yield'
        ? pctChange !== null
          ? `盤中 ${price.toFixed(2)}% (${sign}${pctChange.toFixed(2)}%)`
          : `即時 ${price.toFixed(2)}%`
        : pctChange !== null
        ? `即時 ${sign}${pctChange.toFixed(2)}%`
        : '即時報價';

    const positive =
      kind === 'yield' || id === 'dxy' || id === 'vix' || kind === 'oil'
        ? pctChange !== null && pctChange <= 0
        : pctChange !== null && pctChange >= 0;

    return {
      id,
      price,
      pctChange,
      value: valueStr,
      change: changeStr,
      positive,
    };
  } catch {
    return null;
  }
}

async function fetchLiveMacroAnchors() {
  const results = await Promise.all(YAHOO_ANCHORS.map((cfg) => fetchYahooAnchor(cfg)));
  const anchors = {};
  let hitCount = 0;
  for (const r of results) {
    if (r) {
      anchors[r.id] = r;
      hitCount += 1;
    }
  }
  return hitCount > 0 ? anchors : null;
}

async function fetchUs10yHistory() {
  const json = await fetchYahooChartJson('/v8/finance/chart/%5ETNX?range=10y&interval=1wk', 5500);
  const result = json?.chart?.result?.[0];
  const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const closes = Array.isArray(result?.indicators?.quote?.[0]?.close)
    ? result.indicators.quote[0].close
    : [];
  const points = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = Number(timestamps[i]);
    const rawVal = closes[i];
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') continue;
    const raw = Number(rawVal);
    if (!Number.isFinite(ts) || ts <= 0 || ts >= 8.64e12 || !Number.isFinite(raw) || raw <= 0) continue;
    const yieldPct = raw > 15 ? raw / 10 : raw;
    const date = new Date(ts * 1000).toISOString().slice(0, 10);
    points.push({ date, yieldPct: Number(yieldPct.toFixed(3)) });
  }
  return points;
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');

  const method = req?.method ? String(req.method).toUpperCase() : 'GET';
  if (method === 'OPTIONS') {
    res.setHeader('Cache-Control', 'no-store');
    return typeof res.end === 'function' ? res.status(204).end() : res.status(204).json({});
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const isForce = String(req?.query?.force || '') === '1';

  if (String(req?.query?.us10yHistory || '') === '1') {
    try {
      const points = await fetchUs10yHistory();
      res.setHeader(
        'Cache-Control',
        isForce || points.length === 0
          ? 'no-store'
          : 'public, max-age=0, s-maxage=300, stale-while-revalidate=600'
      );
      return res.status(200).json({
        ok: points.length > 0,
        source: 'Yahoo Finance (^TNX)',
        updatedAt: new Date().toISOString(),
        points,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        ok: false,
        source: 'Yahoo Finance (^TNX)',
        points: [],
      });
    }
  }

  try {
    const tasks = await Promise.allSettled([
      fetchFearAndGreed(),
      fetchStablecoins(),
      fetchLiveMacroAnchors(),
      fetchFarsideEtfFlows(),
    ]);
    const fearGreed = tasks[0].status === 'fulfilled' ? tasks[0].value : null;
    const stablecoins = tasks[1].status === 'fulfilled' ? tasks[1].value : null;
    const anchors = tasks[2].status === 'fulfilled' ? tasks[2].value : null;
    const etfFlows = tasks[3].status === 'fulfilled' ? tasks[3].value : null;
    const sources = [];
    if (fearGreed) sources.push('Alternative.me');
    if (stablecoins) sources.push('DefiLlama');
    if (anchors) sources.push('Yahoo Finance');
    if (etfFlows && ((etfFlows.btc?.length || 0) > 0 || (etfFlows.eth?.length || 0) > 0)) {
      sources.push('Farside ETF');
    }

    res.setHeader(
      'Cache-Control',
      isForce || sources.length === 0
        ? 'no-store'
        : 'public, max-age=0, s-maxage=60, stale-while-revalidate=120'
    );

    return res.status(200).json({
      fetchedAt: new Date().toISOString(),
      sources,
      fearGreed,
      stablecoins,
      anchors,
      etfFlows,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      fetchedAt: new Date().toISOString(),
      sources: [],
      fearGreed: null,
      stablecoins: null,
      anchors: null,
      etfFlows: null,
      error: err?.message || 'Failed to fetch macro data',
    });
  }
}
