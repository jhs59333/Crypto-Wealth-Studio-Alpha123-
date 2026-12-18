import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COINS_CONFIG,
  PORTFOLIO_BASELINE,
  RADAR_EVENTS,
  computeBearMarketDay,
} from '../src/data/marketSnapshot.js';
import { evaluateMacroCalendarStaleness } from '../src/utils/autopilotEngine.js';
import {
  CST_OFFSET_MS,
  DCA_RESERVE_USD,
  classifyMacroEventTier,
  computeDailyDualDecision,
  ensureBuyLowStrike,
  getDailySettlementSlot,
  getTickSize,
  normalizeDualInvestState,
} from '../src/utils/dualInvestEngine.js';
import { GIST_FILENAME } from '../src/utils/gistSync.js';
import { normalizePortfolioState } from '../src/utils/portfolioStore.js';
import { fetchBinanceDualMarketData } from './notify-dual-invest-digest.mjs';
import { dispatchMultiChannelPush } from './watch-binance-alpha-airdrops.mjs';

const BTC_CYCLE_ATH = 126000;
const ETH_CYCLE_ATH = 4950;
const HOUR_MS = 3600 * 1000;

export function parseWealthLoopArgs(argv = []) {
  const args = {
    dryRun: false,
    test: false,
    privacy: false,
  };
  for (const raw of argv) {
    const a = String(raw || '').trim().toLowerCase();
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--test') args.test = true;
    else if (a === '--privacy') args.privacy = true;
  }
  return args;
}

export async function fetchOptionalGistLedger({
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
      dualRecords: [],
      alphaAccounts: [],
      autoBalanceUnlogged: true,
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
        dualRecords: [],
        alphaAccounts: [],
        autoBalanceUnlogged: true,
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
        dualRecords: [],
        alphaAccounts: [],
        autoBalanceUnlogged: true,
        ledgerSource: 'snapshot',
      };
    }
    const parsed = JSON.parse(rawContent);
    const portData = parsed?.data?.cws_v17_portfolio_state;
    const rawDual = parsed?.data?.cws_v17_dual_invest;
    const rawAlphaAccounts = parsed?.data?.cws_v17_alpha_accounts;
    const normalizedDual = rawDual ? normalizeDualInvestState(rawDual) : null;
    const alphaAccounts = Array.isArray(rawAlphaAccounts)
      ? rawAlphaAccounts.filter((a) => a && typeof a === 'object')
      : [];
    const autoBalanceUnlogged = parsed?.data?.cws_v17_alpha_auto_balance !== false;
    const hasPortfolio =
      portData &&
      typeof portData === 'object' &&
      portData.binanceAvailableUsdt !== null &&
      portData.binanceAvailableUsdt !== '' &&
      Number.isFinite(Number(portData.binanceAvailableUsdt));
    return {
      portfolio: hasPortfolio ? normalizePortfolioState(portData) : PORTFOLIO_BASELINE,
      dualRecords: Array.isArray(normalizedDual?.records) ? normalizedDual.records : [],
      alphaAccounts,
      autoBalanceUnlogged,
      ledgerSource: hasPortfolio || normalizedDual || alphaAccounts.length > 0 ? 'gist' : 'snapshot',
    };
  } catch {
    return {
      portfolio: PORTFOLIO_BASELINE,
      dualRecords: [],
      alphaAccounts: [],
      autoBalanceUnlogged: true,
      ledgerSource: 'snapshot',
    };
  }
}

export function evaluateZeroAudit({ portfolio, decision, staleness } = {}) {
  const reasons = [];
  const warnings = [];
  const liveCash = Number(portfolio?.binanceAvailableUsdt ?? decision?.liveAvailableCash ?? 0);
  const cashOk = Number.isFinite(liveCash) && liveCash >= DCA_RESERVE_USD;

  if (!cashOk) {
    reasons.push(`幣安可用現金低於 $${DCA_RESERVE_USD} U 定投續航防線`);
  }

  if (decision?.isCurrentRoundMacroAlert) {
    if (Number(decision?.openCount || 0) > 0) {
      reasons.push(`進行中雙幣鎖倉跨過 Tier-1 總經事件（${decision?.currentRoundMacroEvent?.title || 'Macro'}）`);
    } else {
      warnings.push(`Tier-1 總經事件鎖倉避險（${decision?.currentRoundMacroEvent?.title || 'Macro'}）`);
    }
  } else if (decision?.currentRoundTier2Warning || decision?.nextRoundMacroWarning) {
    warnings.push('雙幣處 15% 降載警戒模式');
  }

  if (decision?.regimeId === 'knife_circuit_breaker') {
    warnings.push('觸發急跌接飛刀熔斷（僅守現貨深水掛單）');
  }

  if (staleness?.isStale) {
    warnings.push('14 天內缺少未來 Tier-1 事件，總經行事曆將近過期');
  }

  const status = reasons.length > 0 ? 'P0_ALERT' : 'GREEN';
  const badge = status === 'P0_ALERT' ? '🚨 P0 阻斷警報' : '✅ GREEN';

  return {
    status,
    badge,
    cashOk,
    liveCash,
    reasons,
    warnings,
  };
}

function fmtUsd(sym, val) {
  const n = Number(val || 0);
  const dec = sym === 'BTC' ? 0 : 2;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtStrike(val) {
  return `$${Math.round(Number(val || 0)).toLocaleString('en-US')}`;
}

function listUpcoming48hMacro(radarEvents = RADAR_EVENTS, nowMs) {
  const matched = [];
  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    const tier = classifyMacroEventTier(ev);
    if (tier !== 1 && tier !== 2) continue;
    const ms = Date.parse(ev?.targetIso || '');
    if (!Number.isFinite(ms)) continue;
    if (ms >= nowMs - 2 * HOUR_MS && ms <= nowMs + 48 * HOUR_MS) {
      matched.push({ ev, tier, ms });
    }
  }
  matched.sort((a, b) => a.ms - b.ms);
  return matched.map(({ ev, tier, ms }) => {
    const dt = new Date(ms + CST_OFFSET_MS);
    const md = `${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${String(dt.getUTCDate()).padStart(2, '0')} ${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
    return `Tier-${tier} ${ev.title} (${md})`;
  });
}

/**
 * Formats the <= 25-line Wealth Operating Loop Telegram message strictly following SKILL.md.
 */
export function buildWealthLoopMessage({
  decision,
  slot,
  zeroAudit,
  staleness,
  portfolio = PORTFOLIO_BASELINE,
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
  priceSource = 'baseline',
  ledgerSource = 'snapshot',
  privacyMode = false,
  testMode = false,
} = {}) {
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const dateKey = new Date(safeNow + CST_OFFSET_MS).toISOString().slice(0, 10);
  const bearDay = computeBearMarketDay(safeNow);

  const btcCoin = decision?.coins?.BTC || {};
  const ethCoin = decision?.coins?.ETH || {};
  const btcSpot = Number(btcCoin.spot || COINS_CONFIG.find((c) => c.symbol === 'BTC')?.fallbackPrice || 0);
  const ethSpot = Number(ethCoin.spot || COINS_CONFIG.find((c) => c.symbol === 'ETH')?.fallbackPrice || 0);

  const btcDd = (((btcSpot - BTC_CYCLE_ATH) / BTC_CYCLE_ATH) * 100).toFixed(1);
  const ethDd = (((ethSpot - ETH_CYCLE_ATH) / ETH_CYCLE_ATH) * 100).toFixed(1);

  const liveCash = Number(portfolio?.binanceAvailableUsdt ?? decision?.liveAvailableCash ?? 0);
  const cashText = privacyMode
    ? '•••••'
    : `$${liveCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} U`;

  const upcoming48h = listUpcoming48hMacro(radarEvents, safeNow);
  const nearestTier1Title = staleness?.nearestTier1?.title
    ? `下次：${staleness.nearestTier1.title}`
    : '14 天內無 Tier-1';
  const macro48Text = upcoming48h.length > 0 ? upcoming48h.join('、') : `無（${nearestTier1Title}）`;

  const auditNote =
    zeroAudit?.status === 'P0_ALERT'
      ? `${zeroAudit.badge}：${zeroAudit.reasons.join('；')}（暫停進攻，優先修復）`
      : zeroAudit?.warnings?.length > 0
      ? `${zeroAudit.badge}（注意：${zeroAudit.warnings.join('；')}）`
      : `${zeroAudit?.badge || '✅ GREEN'}（零槓桿｜現金緩衝 ≥ $${DCA_RESERVE_USD} U｜無違規鎖倉）`;

  // Deep-water limit order check against live spot
  const filledMap = portfolio?.realFilledOrderIds || {};
  const activeOrders = (Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : []).filter(
    (o) => o && o.id && !filledMap[o.id]
  );
  const hitOrders = activeOrders.filter((o) => {
    const sym = String(o.symbol || '').toUpperCase();
    const px = sym === 'BTC' ? btcSpot : sym === 'ETH' ? ethSpot : 0;
    return px > 0 && px <= Number(o.limitPrice || 0);
  });

  let orderAction;
  if (activeOrders.length === 0) {
    orderAction = '無待成交深水單（維持紀律觀望）';
  } else if (privacyMode) {
    orderAction =
      hitOrders.length > 0
        ? `⚡ ${hitOrders.length} 筆深水掛單已觸價（請開啟戰情室確認成交入帳）`
        : `維持既有 ${activeOrders.length} 筆深水限價單不動`;
  } else {
    const orderList = activeOrders
      .map((o) => `${o.symbol} $${Number(o.limitPrice).toLocaleString('en-US')}×${o.qty}`)
      .join('、');
    orderAction =
      hitOrders.length > 0
        ? `⚡ ${hitOrders.map((o) => `${o.symbol} $${Number(o.limitPrice).toLocaleString('en-US')}`).join('/')} 已觸價請確認成交！其餘維持 (${orderList})`
        : `維持不動（${orderList}）`;
  }

  // Dual invest 16:00 CST line (BTC & ETH ONLY, aligned ticks < spot)
  const strikes = {};
  const dualParts = [];
  for (const sym of ['BTC', 'ETH']) {
    const c = sym === 'BTC' ? btcCoin : ethCoin;
    const spot = sym === 'BTC' ? btcSpot : ethSpot;
    const tick = getTickSize(sym);
    const nearStrike = ensureBuyLowStrike(
      Number(c?.referenceStrikes?.near?.strikePrice || c?.strikePrice || spot * 0.96),
      spot,
      tick,
      sym
    );
    const deepStrike = ensureBuyLowStrike(
      Number(c?.referenceStrikes?.far?.strikePrice || c?.referenceStrikes?.deep?.strikePrice || spot * 0.94),
      spot,
      tick,
      sym
    );
    strikes[sym] = { spot, nearStrike, deepStrike, tick };
    const statusWord =
      !c.isSkipped && Number(c.principalUsd) >= 10
        ? privacyMode
          ? '建議分層開單'
          : `建議 $${Number(c.principalUsd).toFixed(0)} U`
        : c.lowGapGuard
        ? '低缺口觀望'
        : '風控空手';
    dualParts.push(`${sym} 近 ${fmtStrike(nearStrike)} / 深 ${fmtStrike(deepStrike)} (${statusWord})`);
  }
  const settlementLabel = slot?.targetSettlementLabel || decision?.settlementLabel || '明日 16:00 CST';

  const bDca = Number(portfolio?.binanceDailyDca ?? 6.07);
  const oDca = Number(portfolio?.okxDailyDca ?? 6.07);
  const dcaLine = privacyMode
    ? 'Binance + OKX 雙軌定投照常扣款（金額已遮罩）'
    : `Binance $${bDca.toFixed(2)} U + OKX $${oDca.toFixed(2)} U 雙軌照常扣款`;

  // Friction & Loop Refine proposal
  let frictionText;
  let refineProposal;
  if (hitOrders.length > 0) {
    frictionText = '深水單觸價後若未即時更新 localStorage/Gist，次日雙幣將低估已補部位';
    refineProposal = '+ [深水單已觸價 ➔ 未於看板確認入帳前，強制暫停該幣雙幣低買防重複接貨]';
  } else if (zeroAudit?.status === 'P0_ALERT') {
    frictionText = '帳號出現紅線違規時，仍可能收到夜間黃金窗開單通知造成誤判';
    refineProposal = '+ [Zero Audit 為 P0_ALERT 時，自動靜音 22:30 進攻開單建議直到現金與鎖倉修復]';
  } else if (staleness?.isStale) {
    frictionText = '14 天內缺乏 Tier-1 總經行事曆，雙幣可能誤判為正常安全窗';
    refineProposal = '+ [validate-snapshot 與 TG 日報連續 3 日出現過期警告時，強迫 22:30 降載至 15%]';
  } else if (decision?.regimeId === 'knife_circuit_breaker') {
    frictionText = '盤中急跌觸發接飛刀熔斷時，容易因主觀恐慌想手動追低或改掛單';
    refineProposal = '+ [熔斷期間僅允許現貨深水掛單等待，嚴格維持 Crash Letter 冷卻 24H 不改價]';
  } else if (ledgerSource !== 'gist') {
    frictionText = 'GitHub Actions 未綁定私有 Gist 帳本，現金與開倉單暫依快照基準推算';
    refineProposal = '+ [在 Repo Secrets 補入 CWS_GIST_TOKEN / CWS_GIST_ID，讓 16:00 TG 日報直讀最新實盤餘額]';
  } else {
    frictionText = 'BTC 已達 100% 目標且 ETH 缺口 <15%，過多 USDT 閒置於一般活期';
    refineProposal = '+ [僅當實盤 APR ≥25% 且日息 ≥$0.50 U 時，才手動解鎖 ETH ≤深水防線 15% 單檔]';
  }

  const testPrefix = testMode ? '[測試] ' : '';
  const priceTag =
    priceSource === 'binance_rest'
      ? 'Binance 即時'
      : priceSource === 'mixed'
      ? '部分即時＋快照備援'
      : '快照備援';
  const srcTag = `${priceTag}｜${ledgerSource === 'gist' ? 'Gist 實盤' : '基準帳本'}`;
  const title = `${testPrefix}🔄 Wealth Loop · ${dateKey}（熊市第 ${bearDay} 天）｜${zeroAudit?.badge || '✅ GREEN'}`;

  const bodyLines = [
    `• Observe：BTC ${fmtUsd('BTC', btcSpot)} (${btcDd}%)｜ETH ${fmtUsd('ETH', ethSpot)} (${ethDd}%)｜現金 ${cashText}｜48H：${macro48Text}`,
    `• Zero Audit：${auditNote}`,
    `• Execute（今日照表操課）：`,
    `  1. 掛單：${orderAction}`,
    `  2. 雙幣（${settlementLabel}）：${dualParts.join('｜')}`,
    `  3. 定投：${dcaLine}`,
    `• Friction：${frictionText}`,
    `• Loop Refine：${refineProposal}`,
    `• 來源：${srcTag}（於對話回覆「同意」即寫入手冊）`,
  ];

  const body = bodyLines.join('\n');
  return {
    title,
    body,
    url: '',
    dateKey,
    bearDay,
    lineCount: bodyLines.length,
    zeroAudit,
    strikes,
  };
}

export async function runWealthLoopPush({
  dryRun = false,
  testMode = false,
  privacyMode,
  skipNetwork,
  nowMs = Date.now(),
  portfolio: overridePortfolio = null,
  radarEvents = RADAR_EVENTS,
  prices: overridePrices = null,
  marketSignals: overrideSignals = null,
  fetchImpl = fetch,
  env = process.env,
} = {}) {
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const resolvedPrivacy =
    privacyMode !== undefined
      ? Boolean(privacyMode)
      : String(env.WEALTH_LOOP_PRIVACY || '').toLowerCase() === 'true';

  const shouldSkipNetwork =
    skipNetwork !== undefined
      ? Boolean(skipNetwork)
      : Boolean((dryRun || testMode) && fetchImpl === fetch);

  const [marketData, gistData] = await Promise.all([
    overridePrices
      ? Promise.resolve({
          prices: overridePrices,
          marketSignals: overrideSignals || {},
          usedFallback: false,
          priceSource: overridePrices?.BTC?.source || 'override',
        })
      : fetchBinanceDualMarketData({ fetchImpl, skipNetwork: shouldSkipNetwork, nowMs: safeNow }),
    overridePortfolio
      ? Promise.resolve({
          portfolio: overridePortfolio,
          dualRecords: [],
          ledgerSource: 'override',
        })
      : fetchOptionalGistLedger({ env, fetchImpl, skipNetwork: shouldSkipNetwork }),
  ]);

  const portfolio = gistData.portfolio || PORTFOLIO_BASELINE;
  const allRecords = Array.isArray(gistData.dualRecords) ? gistData.dualRecords : [];
  const openRecords = allRecords.filter((r) => r && r.outcome === 'open');

  const slot = getDailySettlementSlot(safeNow);
  const decision = computeDailyDualDecision({
    prices: marketData.prices,
    portfolio,
    radarEvents,
    nowMs: safeNow,
    marketSignals: marketData.marketSignals,
    openRecords,
    allRecords,
  });
  const staleness = evaluateMacroCalendarStaleness(radarEvents, safeNow, 14);
  const zeroAudit = evaluateZeroAudit({ portfolio, decision, staleness, nowMs: safeNow });

  const message = buildWealthLoopMessage({
    decision,
    slot,
    zeroAudit,
    staleness,
    portfolio,
    radarEvents,
    nowMs: safeNow,
    priceSource: marketData.priceSource,
    ledgerSource: gistData.ledgerSource,
    privacyMode: resolvedPrivacy,
    testMode,
  });

  const deliveries = await dispatchMultiChannelPush(message, {
    env,
    fetchImpl,
    dryRun,
    winNotify: false,
  });

  const failedDeliveries =
    !dryRun && Array.isArray(deliveries) ? deliveries.filter((d) => d.ok === false) : [];

  return {
    ok: failedDeliveries.length === 0,
    dryRun: Boolean(dryRun),
    testMode: Boolean(testMode),
    privacyMode: resolvedPrivacy,
    priceSource: marketData.priceSource,
    ledgerSource: gistData.ledgerSource,
    decision,
    staleness,
    zeroAudit,
    message,
    deliveries,
  };
}

async function main() {
  const args = parseWealthLoopArgs(process.argv.slice(2));
  const res = await runWealthLoopPush({
    dryRun: args.dryRun,
    testMode: args.test,
    privacyMode: args.privacy ? true : undefined,
  });

  console.log(
    JSON.stringify(
      {
        ok: res.ok,
        dryRun: res.dryRun,
        testMode: res.testMode,
        privacyMode: res.privacyMode,
        priceSource: res.priceSource,
        ledgerSource: res.ledgerSource,
        zeroAuditStatus: res.zeroAudit?.status,
        lineCount: res.message?.lineCount,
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
      console.error('[wealth-loop-push] delivery failure:', JSON.stringify(failed));
      process.exit(1);
    }
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[wealth-loop-push] fatal:', err?.message || err);
    process.exit(1);
  });
}
