const FNG_ZH_MAP = {
  'Extreme Fear': '極度恐慌',
  Fear: '恐慌',
  Neutral: '中性',
  Greed: '貪婪',
  'Extreme Greed': '極度貪婪',
};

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
  const res = await fetch('https://api.alternative.me/fng/?limit=2', {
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
  return {
    value: Number.isFinite(value) ? value : null,
    prevValue: prevValue !== null && Number.isFinite(prevValue) ? prevValue : null,
    delta:
      Number.isFinite(value) && prevValue !== null && Number.isFinite(prevValue)
        ? value - prevValue
        : null,
    classification,
    zhLabel: FNG_ZH_MAP[classification] || classification,
    updatedAtIso: tsSec > 0 ? new Date(tsSec * 1000).toISOString() : new Date().toISOString(),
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

export default async function handler(req, res) {
  const isForce = String(req?.query?.force || '') === '1';

  const tasks = await Promise.allSettled([fetchFearAndGreed(), fetchStablecoins()]);
  const fearGreed = tasks[0].status === 'fulfilled' ? tasks[0].value : null;
  const stablecoins = tasks[1].status === 'fulfilled' ? tasks[1].value : null;
  const sources = [];
  if (fearGreed) sources.push('Alternative.me');
  if (stablecoins) sources.push('DefiLlama');

  res.setHeader(
    'Cache-Control',
    isForce || sources.length === 0 ? 'no-store' : 's-maxage=1800, stale-while-revalidate=3600'
  );

  return res.status(200).json({
    fetchedAt: new Date().toISOString(),
    sources,
    fearGreed,
    stablecoins,
  });
}
