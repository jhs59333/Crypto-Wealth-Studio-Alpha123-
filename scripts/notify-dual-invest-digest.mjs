import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COINS_CONFIG, PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { evaluateMacroCalendarStaleness } from '../src/utils/autopilotEngine.js';
import {
  CST_OFFSET_MS,
  classifyMacroEventTier,
  computeDailyDualDecision,
  ensureBuyLowStrike,
  getDailySettlementSlot,
  getTickSize,
  normalizeDualInvestState,
} from '../src/utils/dualInvestEngine.js';
import { GIST_FILENAME } from '../src/utils/gistSync.js';
import { normalizePortfolioState } from '../src/utils/portfolioStore.js';
import { computeDualMarketSignals } from '../src/utils/taMetrics.js';
import { dispatchMultiChannelPush } from './watch-binance-alpha-airdrops.mjs';

const BINANCE_REST_HOSTS = [
  'https://api.binance.com/api/v3',
  'https://data-api.binance.vision/api/v3',
];

const WINDOW_LABELS = {
  1605: '16:05 CST 結算覆盤',
  2230: '22:30 CST 黃金下單窗',
};

export function parseCliArgs(argv = []) {
  const args = {
    window: 'auto',
    dryRun: false,
    test: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i] || '');
    if (a === '--dry-run') {
      args.dryRun = true;
    } else if (a === '--test') {
      args.test = true;
    } else if (a.startsWith('--window=')) {
      const val = a.slice('--window='.length).trim().toLowerCase();
      if (val === '1605' || val === '2230' || val === 'auto') {
        args.window = val;
      }
    } else if (a === '--window' && argv[i + 1]) {
      const val = String(argv[i + 1]).trim().toLowerCase();
      if (val === '1605' || val === '2230' || val === 'auto') {
        args.window = val;
      }
      i += 1;
    }
  }
  return args;
}

export function resolveDigestWindow(windowFlag = 'auto', nowMs = Date.now()) {
  const raw = String(windowFlag || 'auto').trim().toLowerCase();
  if (raw === '1605' || raw === '2230') return raw;
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const taipeiDate = new Date(safeNow + CST_OFFSET_MS);
  const minsOfDay = taipeiDate.getUTCHours() * 60 + taipeiDate.getUTCMinutes();
  return minsOfDay >= 15 * 60 && minsOfDay < 20 * 60 ? '1605' : '2230';
}

function buildBaselinePrices() {
  const out = {};
  for (const sym of ['BTC', 'ETH']) {
    const found = COINS_CONFIG.find((c) => c.symbol === sym);
    out[sym] = {
      price: Number(found?.fallbackPrice || 0),
      change24h: Number(found?.fallbackChange24h || 0),
      source: 'baseline',
    };
  }
  return out;
}

function parseBinanceKlines(rows) {
  if (!Array.isArray(rows)) return [];
  const candles = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const ts = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (
      Number.isFinite(ts) &&
      ts > 0 &&
      Number.isFinite(open) &&
      open > 0 &&
      Number.isFinite(high) &&
      high > 0 &&
      Number.isFinite(low) &&
      low > 0 &&
      Number.isFinite(close) &&
      close > 0 &&
      high >= low
    ) {
      candles.push({
        ts,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }
  }
  return candles.sort((a, b) => a.ts - b.ts);
}

async function fetchJsonWithHosts(pathAndQuery, fetchImpl, timeoutMs) {
  for (const host of BINANCE_REST_HOSTS) {
    try {
      const res = await fetchImpl(`${host}${pathAndQuery}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      return await res.json();
    } catch {
      // try next host
    }
  }
  return null;
}

/**
 * Fetches live BTC & ETH 24h ticker + 1h/4h klines from Binance REST,
 * gracefully falling back to COINS_CONFIG when network is unavailable or skipped.
 */
export async function fetchBinanceDualMarketData({
  fetchImpl = fetch,
  skipNetwork = false,
  timeoutMs = 4500,
  nowMs = Date.now(),
} = {}) {
  const baselinePrices = buildBaselinePrices();
  if (skipNetwork) {
    return {
      prices: baselinePrices,
      marketSignals: {},
      usedFallback: true,
      priceSource: 'baseline',
    };
  }

  const prices = { ...baselinePrices };
  const marketSignals = {};
  let liveCount = 0;

  for (const sym of ['BTC', 'ETH']) {
    const pair = `${sym}USDT`;
    const [tickerJson, klines1hJson, klines4hJson, klines1dJson] = await Promise.all([
      fetchJsonWithHosts(`/ticker/24hr?symbol=${pair}`, fetchImpl, timeoutMs),
      fetchJsonWithHosts(`/klines?symbol=${pair}&interval=1h&limit=72`, fetchImpl, timeoutMs),
      fetchJsonWithHosts(`/klines?symbol=${pair}&interval=4h&limit=60`, fetchImpl, timeoutMs),
      fetchJsonWithHosts(`/klines?symbol=${pair}&interval=1d&limit=30`, fetchImpl, timeoutMs),
    ]);

    const lastPrice = Number(tickerJson?.lastPrice);
    const change24h = Number(tickerJson?.priceChangePercent);
    const high24h = Number(tickerJson?.highPrice);
    const low24h = Number(tickerJson?.lowPrice);

    const k1h = parseBinanceKlines(klines1hJson);
    const k4h = parseBinanceKlines(klines4hJson);
    const k1d = parseBinanceKlines(klines1dJson);

    const hasValidTicker = Number.isFinite(lastPrice) && lastPrice > 0;
    const klineFallbackClose =
      k1h[k1h.length - 1]?.close ??
      k4h[k4h.length - 1]?.close ??
      k1d[k1d.length - 1]?.close ??
      null;
    const hasLiveSpot = hasValidTicker || (Number.isFinite(klineFallbackClose) && klineFallbackClose > 0);
    const fallbackPrice = baselinePrices[sym].price;
    const spot = hasValidTicker
      ? lastPrice
      : hasLiveSpot
      ? klineFallbackClose
      : fallbackPrice;

    let derivedChange24h = Number.isFinite(change24h) ? change24h : null;
    if (derivedChange24h === null && k1h.length >= 25) {
      const refClose = k1h[k1h.length - 25]?.close;
      if (Number.isFinite(refClose) && refClose > 0) {
        derivedChange24h = Number((((spot - refClose) / refClose) * 100).toFixed(2));
      }
    }

    if (hasLiveSpot) {
      liveCount += 1;
      const tickerObj = {
        price: spot,
        change24h: derivedChange24h !== null ? derivedChange24h : baselinePrices[sym].change24h,
        ...(Number.isFinite(high24h) && high24h > 0 ? { high24h } : {}),
        ...(Number.isFinite(low24h) && low24h > 0 ? { low24h } : {}),
        source: 'binance_rest',
      };
      prices[sym] = tickerObj;
      marketSignals[sym] = computeDualMarketSignals(
        { '1H': k1h, '4H': k4h, '1D': k1d },
        tickerObj,
        sym,
        { nowMs }
      );
    }
  }

  return {
    prices,
    marketSignals,
    usedFallback: liveCount < 2,
    priceSource: liveCount === 2 ? 'binance_rest' : liveCount === 1 ? 'mixed' : 'baseline',
  };
}

function fmtUsd(sym, value) {
  const num = Number(value || 0);
  const decimals = sym === 'BTC' ? 0 : 2;
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtStrike(sym, value) {
  const num = Number(value || 0);
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function formatMacroStatusLine(decision) {
  const ratio = Number(decision?.deployRatioPct ?? 0);
  if (decision?.isCurrentRoundMacroAlert && decision?.currentRoundMacroEvent) {
    const ev = decision.currentRoundMacroEvent;
    const tier = classifyMacroEventTier(ev) || ev.tier || 1;
    return `⛔ 宏觀鎖定 Tier-${tier}「${ev.title}」(${ev.twTime} CST) ➔ 0% NO-TRADE`;
  }
  if (ratio === 0) {
    return `🔴 熔斷鎖定（${decision?.regimeLabel || 'NO-TRADE'}）➔ 0% NO-TRADE`;
  }
  if (decision?.currentRoundTier2Warning) {
    const ev = decision.currentRoundTier2Warning;
    const tier = classifyMacroEventTier(ev) || ev.tier || 2;
    return `⚠️ 宏觀謹慎 Tier-${tier}「${ev.title}」(${ev.twTime} CST) ➔ 15% 縮編模式`;
  }
  if (decision?.nextRoundMacroWarning) {
    const ev = decision.nextRoundMacroWarning;
    const tier = classifyMacroEventTier(ev) || ev.tier || 1;
    return `⚠️ 下一輪 Tier-${tier} 前夕「${ev.title}」(${ev.twTime} CST) ➔ 15% 謹慎模式`;
  }
  return `🎯 正常精確分層（${decision?.regimeLabel || '動態 ATR'}）➔ 25% 單輪上限`;
}

/**
 * Pure helper building Traditional Chinese Dual Investment digest notification.
 */
export function buildDualInvestDigestMessage({
  decision,
  slot,
  staleness,
  windowMode = '2230',
  priceSource = 'baseline',
  testMode = false,
} = {}) {
  const resolvedWindow = windowMode === '1605' ? '1605' : '2230';
  const windowLabel = WINDOW_LABELS[resolvedWindow];
  const settlementLabel = slot?.targetSettlementLabel || decision?.settlementLabel || '';
  const macroLine = formatMacroStatusLine(decision);

  const coinBlocks = [];
  const strikes = {};

  for (const sym of ['BTC', 'ETH']) {
    const coin = decision?.coins?.[sym] || {};
    const tick = getTickSize(sym);
    const spot = Number(coin.spot || 0);
    const rawNear = Number(coin?.referenceStrikes?.near?.strikePrice || coin.strikePrice || 0);
    const rawFar = Number(coin?.referenceStrikes?.far?.strikePrice || coin?.referenceStrikes?.deep?.strikePrice || coin.strikePrice || 0);
    const nearStrike = ensureBuyLowStrike(rawNear, spot, tick, sym);
    const deepStrike = ensureBuyLowStrike(rawFar, spot, tick, sym);
    const nearDiscPct = spot > 0 ? (((spot - nearStrike) / spot) * 100).toFixed(2) : '0.00';
    const deepDiscPct = spot > 0 ? (((spot - deepStrike) / spot) * 100).toFixed(2) : '0.00';
    const chg = Number(coin.change24h || 0);
    const chgStr = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
    const allocStr =
      !coin.isSkipped && Number(coin.principalUsd) >= 10
        ? `建議投入 $${Number(coin.principalUsd).toFixed(2)} U`
        : `觀望 (${coin.skipReason || '未達下單條件'})`;

    const trend = coin.trend16h;
    const trendTag = trend ? `｜16:00趨勢 ${trend.shortLabel}(${trend.trendScore >= 0 ? '+' : ''}${trend.trendScore})` : '';
    const shNear = coin.sellHighPlan?.canExecute && coin.sellHighPlan?.near?.strikePrice
      ? `｜高賣可開 ${fmtStrike(sym, coin.sellHighPlan.near.strikePrice)}`
      : '';

    strikes[sym] = { spot, nearStrike, deepStrike, tick };
    coinBlocks.push(
      `• ${sym} 現價 ${fmtUsd(sym, spot)} (${chgStr})${trendTag}｜近防 ${fmtStrike(sym, nearStrike)} (-${nearDiscPct}%) / 深防 ${fmtStrike(sym, deepStrike)} (-${deepDiscPct}%) [Tick $${tick}]｜${allocStr}${shNear}`
    );
  }

  const trendSummaryLine = decision?.marketTrend16h?.summaryText
    ? `📈 16:00→16:00 趨勢判讀：${decision.marketTrend16h.summaryText}`
    : '';

  const lines = [
    `⏰ 窗口：${windowLabel}｜結算節點：${settlementLabel}（15:30–16:00 CST 30m TWAP）`,
    `🛡️ 倉位紀律：${macroLine}`,
    ...(trendSummaryLine ? [trendSummaryLine] : []),
    ...coinBlocks,
    `📡 行情來源：${priceSource === 'binance_rest' ? 'Binance REST 即時' : priceSource === 'mixed' ? '部分即時＋快照備援' : 'COINS_CONFIG 快照備援'}`,
  ];

  if (staleness?.isStale) {
    lines.push(`⚠️ 總經行事曆過期預警（14 天內無 Tier-1 事件）：${staleness.message}`);
  }

  const prefix = testMode ? '[測試] ' : '';
  const staleTag = staleness?.isStale ? '｜⚠️ 行事曆需更新' : '';
  const ratioTag = `${Number(decision?.deployRatioPct ?? 0)}%`;
  const title = `${prefix}🎯 雙幣日報【${windowLabel}】倉位 ${ratioTag}${staleTag}`;

  return {
    title,
    body: lines.join('\n'),
    url: '',
    windowMode: resolvedWindow,
    windowLabel,
    strikes,
  };
}

/**
 * Fetches live portfolio & Dual Investment ledger from GitHub Gist when configured,
 * falling back cleanly to PORTFOLIO_BASELINE when skipped, unconfigured, or unreachable.
 */
export async function fetchDigestGistLedger({
  env = process.env,
  fetchImpl = fetch,
  skipNetwork = false,
  timeoutMs = 5000,
} = {}) {
  const token = String(env.CWS_GIST_TOKEN || '').trim();
  const gistId = String(env.CWS_GIST_ID || '').trim();
  if (skipNetwork || !token || !gistId) {
    return {
      portfolio: PORTFOLIO_BASELINE,
      openRecords: [],
      allRecords: [],
      ledgerSource: 'snapshot',
    };
  }
  try {
    const res = await fetchImpl(`https://api.github.com/gists/${gistId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        portfolio: PORTFOLIO_BASELINE,
        openRecords: [],
        allRecords: [],
        ledgerSource: 'snapshot',
      };
    }
    const gistObj = await res.json();
    const targetFile = gistObj?.files?.[GIST_FILENAME];
    let rawContent = targetFile?.content || '';
    if (targetFile?.truncated && targetFile?.raw_url) {
      const rawRes = await fetchImpl(targetFile.raw_url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (rawRes.ok) rawContent = await rawRes.text();
    }
    if (!rawContent) {
      return {
        portfolio: PORTFOLIO_BASELINE,
        openRecords: [],
        allRecords: [],
        ledgerSource: 'snapshot',
      };
    }
    const parsed = JSON.parse(rawContent);
    const portData = parsed?.data?.cws_v17_portfolio_state;
    const rawDual = parsed?.data?.cws_v17_dual_invest;
    const normalizedDual = rawDual ? normalizeDualInvestState(rawDual) : null;
    const hasPortfolio =
      portData &&
      typeof portData === 'object' &&
      portData.binanceAvailableUsdt !== null &&
      portData.binanceAvailableUsdt !== '' &&
      Number.isFinite(Number(portData.binanceAvailableUsdt));
    const allRecords = Array.isArray(normalizedDual?.records) ? normalizedDual.records : [];
    const openRecords = allRecords.filter((r) => r && r.outcome === 'open');
    return {
      portfolio: hasPortfolio ? normalizePortfolioState(portData) : PORTFOLIO_BASELINE,
      openRecords,
      allRecords,
      ledgerSource: hasPortfolio || normalizedDual ? 'gist' : 'snapshot',
    };
  } catch {
    return {
      portfolio: PORTFOLIO_BASELINE,
      openRecords: [],
      allRecords: [],
      ledgerSource: 'snapshot',
    };
  }
}

/**
 * End-to-end Dual Investment daily digest runner (supports pure unit testing via DI).
 */
export async function runDualDigest({
  window = 'auto',
  dryRun = false,
  testMode = false,
  skipNetwork,
  nowMs = Date.now(),
  portfolio: overridePortfolio = null,
  openRecords: overrideOpenRecords = null,
  allRecords: overrideAllRecords = null,
  radarEvents = RADAR_EVENTS,
  prices: overridePrices = null,
  marketSignals: overrideSignals = null,
  fetchImpl = fetch,
  env = process.env,
} = {}) {
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const windowMode = resolveDigestWindow(window, safeNow);

  const shouldSkipNetwork =
    skipNetwork !== undefined
      ? Boolean(skipNetwork)
      : Boolean((dryRun || testMode) && fetchImpl === fetch);

  const shouldFetchGist = !dryRun && !shouldSkipNetwork && !overridePortfolio;

  const [marketData, gistData] = await Promise.all([
    overridePrices
      ? Promise.resolve({
          prices: overridePrices,
          marketSignals: overrideSignals || {},
          usedFallback: false,
          priceSource: overridePrices?.BTC?.source || 'override',
        })
      : fetchBinanceDualMarketData({
          fetchImpl,
          skipNetwork: shouldSkipNetwork,
          nowMs: safeNow,
        }),
    shouldFetchGist
      ? fetchDigestGistLedger({
          env,
          fetchImpl,
          skipNetwork: shouldSkipNetwork,
        })
      : Promise.resolve({
          portfolio: overridePortfolio || PORTFOLIO_BASELINE,
          openRecords: Array.isArray(overrideOpenRecords) ? overrideOpenRecords : [],
          allRecords: Array.isArray(overrideAllRecords) ? overrideAllRecords : [],
          ledgerSource: overridePortfolio ? 'override' : 'snapshot',
        }),
  ]);

  const resolvedPortfolio = gistData.portfolio || PORTFOLIO_BASELINE;
  const resolvedOpenRecords = Array.isArray(overrideOpenRecords)
    ? overrideOpenRecords
    : gistData.openRecords || [];
  const resolvedAllRecords = Array.isArray(overrideAllRecords)
    ? overrideAllRecords
    : gistData.allRecords || [];

  const slot = getDailySettlementSlot(safeNow);
  const decision = computeDailyDualDecision({
    prices: marketData.prices,
    portfolio: resolvedPortfolio,
    radarEvents,
    nowMs: safeNow,
    marketSignals: marketData.marketSignals,
    openRecords: resolvedOpenRecords,
    allRecords: resolvedAllRecords,
  });
  const staleness = evaluateMacroCalendarStaleness(radarEvents, safeNow, 14);

  const message = buildDualInvestDigestMessage({
    decision,
    slot,
    staleness,
    windowMode,
    priceSource: marketData.priceSource,
    testMode,
  });

  const deliveries = await dispatchMultiChannelPush(message, {
    env,
    fetchImpl,
    dryRun,
  });

  const failedDeliveries =
    !dryRun && Array.isArray(deliveries) ? deliveries.filter((d) => d.ok === false) : [];

  return {
    ok: failedDeliveries.length === 0,
    dryRun: Boolean(dryRun),
    testMode: Boolean(testMode),
    windowMode,
    windowLabel: message.windowLabel,
    priceSource: marketData.priceSource,
    ledgerSource: gistData.ledgerSource,
    decision,
    staleness,
    message,
    deliveries,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const res = await runDualDigest({
    window: args.window,
    dryRun: args.dryRun,
    testMode: args.test,
  });
  console.log(
    JSON.stringify(
      {
        ok: res.ok,
        dryRun: res.dryRun,
        testMode: res.testMode,
        windowMode: res.windowMode,
        windowLabel: res.windowLabel,
        priceSource: res.priceSource,
        ledgerSource: res.ledgerSource,
        deployRatioPct: res.decision?.deployRatioPct,
        regimeId: res.decision?.regimeId,
        isStale14d: res.staleness?.isStale,
        strikes: res.message?.strikes,
        title: res.message?.title,
        body: res.message?.body,
        deliveries: res.deliveries,
      },
      null,
      2
    )
  );

  if (!args.dryRun && Array.isArray(res.deliveries)) {
    const failed = res.deliveries.filter((d) => d.ok === false);
    if (failed.length > 0) {
      console.error('[dual-invest-digest] delivery failure:', JSON.stringify(failed));
      process.exit(1);
    }
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[dual-invest-digest] fatal:', err?.message || err);
    process.exit(1);
  });
}
