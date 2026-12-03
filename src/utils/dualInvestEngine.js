import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS } from '../data/marketSnapshot.js';
import { recordCashFlow } from './portfolioStore.js';

export const DUAL_INVEST_STORAGE_KEY = 'cws_v17_dual_invest';
export const DUAL_INVEST_UPDATED_EVENT = 'cws-dual-invest-updated';

export const DUAL_SYMBOLS = ['BTC', 'ETH'];
export const BINANCE_FLEX_APR = 1.79;
export const DEFAULT_REFERENCE_APR = 150;
export const TENOR_DAYS = 1;
export const DAYS_PER_YEAR = 365;
export const ROUNDS_PER_MONTH = 30;
export const RECORDS_CAP = 200;
export const CST_OFFSET_MS = 8 * 3600 * 1000;

export const DCA_RESERVE_USD = 600;
export const MIN_ORDER_USD = 10;
export const BTC_STRIKE_TICK = 250;
export const ETH_STRIKE_TICK = 5;

export const BTC_DEEP_WATER_LINE = 52650;
export const BTC_DEEP_WATER_TICK = 52750;
export const ETH_DEEP_WATER_LINES = [1558, 1360, 1160];
export const ETH_DEEP_WATER_TICKS = [1555, 1360, 1160];

export const MACRO_LOCK_BUFFER_MS = 2 * 3600 * 1000;
export const PRE_ROLLOVER_NOTIFY_MS = 10 * 60 * 1000; // 15:50 CST (10m before 16:00 CST)

const MAJOR_MACRO_RE = /\b(NFP|CPI|FOMC|PPI|PCE)\b|非農|通膨|利率決議|央行/i;
const ALPHA_EVENT_RE = /^alpha-|Alpha\s*競賽/i;
const LEGACY_8H_RE = /00:00–08:00|08:00–16:00|16:00–24:00|8H/i;
const sessionNotifiedEvents = new Set();

export function isLivePriceSource(src) {
  return Boolean(src && src !== 'baseline' && src !== 'cached');
}

export function claimNotificationSlot(eventKey) {
  if (!eventKey) return true;
  if (sessionNotifiedEvents.has(eventKey)) return false;
  sessionNotifiedEvents.add(eventKey);
  return true;
}

export function resetSessionNotificationClaims() {
  sessionNotifiedEvents.clear();
}

export const TIER_META = {
  conservative: {
    id: 'conservative',
    label: '-3.5% 防守',
    discountRate: 0.035,
    hintRange: { BTC: '30%–80%', ETH: '40%–95%' },
    defaultApr: { BTC: 65, ETH: 80 },
  },
  balanced: {
    id: 'balanced',
    label: '-1.8% 均衡',
    discountRate: 0.018,
    hintRange: { BTC: '120%–200%', ETH: '130%–220%' },
    defaultApr: { BTC: DEFAULT_REFERENCE_APR, ETH: DEFAULT_REFERENCE_APR },
  },
  aggressive: {
    id: 'aggressive',
    label: '-1.0% 積極',
    discountRate: 0.01,
    hintRange: { BTC: '180%–260%', ETH: '190%–280%' },
    defaultApr: { BTC: 210, ETH: 220 },
  },
  deepwater: {
    id: 'deepwater',
    label: '深水線',
    discountRate: null,
    hintRange: { BTC: '3%–15%', ETH: '3%–18%' },
    defaultApr: { BTC: 8, ETH: 10 },
  },
};

export function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function floor2(n) {
  return Math.floor((Number(n) || 0) * 100) / 100;
}

export function getTickSize(sym) {
  return String(sym).toUpperCase() === 'BTC' ? BTC_STRIKE_TICK : ETH_STRIKE_TICK;
}

export function floorToTick(val, tick) {
  const num = Number(val);
  const t = Number(tick);
  if (!Number.isFinite(num) || num <= 0 || !Number.isFinite(t) || t <= 0) return 0;
  return Math.floor(Number(num.toFixed(6)) / t) * t;
}

export function ceilToTick(val, tick) {
  const num = Number(val);
  const t = Number(tick);
  if (!Number.isFinite(num) || num <= 0 || !Number.isFinite(t) || t <= 0) return 0;
  return Math.ceil(Number(num.toFixed(6)) / t) * t;
}

export function roundPrice(sym, val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return sym === 'BTC' ? Math.round(num) : round2(num);
}

export function ensureBuyLowStrike(candidateVal, spot, tick, sym = 'BTC') {
  const safeSpot = Number(spot);
  const t = Number(tick) || getTickSize(sym);
  if (!Number.isFinite(safeSpot) || safeSpot <= 0) {
    return floorToTick(candidateVal, t);
  }
  let strike = floorToTick(candidateVal, t);
  if (strike >= safeSpot) {
    strike = floorToTick(safeSpot * 0.99, t);
  }
  if (strike >= safeSpot && strike > t) {
    strike = floorToTick(safeSpot - 0.0001, t);
  }
  if (strike <= 0 || strike >= safeSpot) {
    return roundPrice(sym, safeSpot * 0.99);
  }
  return strike;
}

export function formatDurationHms(diffMs) {
  const safe = Math.max(0, Math.floor(diffMs / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

/**
 * Binance Dual Investment 1-Day Settlement Engine (16:00 CST daily)
 * - Clearly separates:
 *   1) Active/in-flight 16:00 CST rollover node & countdown (`cycleDateKey`, `activeSettlementMs`, `activeRemainingMs`)
 *   2) Currently subscribable 1-day product settlement (`targetSettlementDateKey`, `targetSettlementMs`)
 */
export function getDailySettlementSlot(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const taipeiMs = safeNow + CST_OFFSET_MS;
  const taipeiDate = new Date(taipeiMs);
  const y = taipeiDate.getUTCFullYear();
  const m = taipeiDate.getUTCMonth();
  const d = taipeiDate.getUTCDate();

  const todayDateKey = taipeiDate.toISOString().slice(0, 10);
  const yesterday16Ms = Date.UTC(y, m, d - 1, 16, 0, 0, 0) - CST_OFFSET_MS;
  const today16Ms = Date.UTC(y, m, d, 16, 0, 0, 0) - CST_OFFSET_MS;

  const tomorrow16Taipei = new Date(Date.UTC(y, m, d + 1, 16, 0, 0, 0));
  const tomorrowDateKey = tomorrow16Taipei.toISOString().slice(0, 10);
  const tomorrow16Ms = tomorrow16Taipei.getTime() - CST_OFFSET_MS;

  const dayAfter16Taipei = new Date(Date.UTC(y, m, d + 2, 16, 0, 0, 0));
  const dayAfterDateKey = dayAfter16Taipei.toISOString().slice(0, 10);
  const dayAfter16Ms = dayAfter16Taipei.getTime() - CST_OFFSET_MS;

  const isBeforeToday16 = safeNow < today16Ms;

  const cycleDateKey = isBeforeToday16 ? todayDateKey : tomorrowDateKey;
  const activeSettlementMs = isBeforeToday16 ? today16Ms : tomorrow16Ms;
  const activeStartMs = isBeforeToday16 ? yesterday16Ms : today16Ms;
  const activeRemainingMs = Math.max(0, activeSettlementMs - safeNow);
  const activeElapsedMs = Math.max(0, safeNow - activeStartMs);
  const activeNodeLabel = `${cycleDateKey} 16:00 CST`;
  const activeCountdownLabel = isBeforeToday16
    ? '距離今日 16:00 CST 結算'
    : '距離明日 16:00 CST 結算';

  // Currently subscribable 1-day settlement on Binance orderbook is always tomorrow 16:00 CST
  const targetSettlementDateKey = tomorrowDateKey;
  const targetSettlementMs = tomorrow16Ms;
  const targetSettlementLabel = `${targetSettlementDateKey} 16:00 CST`;
  const targetSettlementDisplay = `${targetSettlementLabel} · 1 天期`;
  const subscribableHint = isBeforeToday16
    ? '明日 16:00 CST 結算（1 天期）'
    : '明日 16:00 CST 結算（1 天期新輪次）';

  const nextRoundSettlementDateKey = dayAfterDateKey;
  const nextRoundSettlementMs = dayAfter16Ms;
  const nextRoundSettlementLabel = `${nextRoundSettlementDateKey} 16:00 CST`;

  return {
    todayDateKey,
    isBeforeToday16,
    cycleDateKey,
    activeSettlementMs,
    activeStartMs,
    activeRemainingMs,
    activeElapsedMs,
    activeNodeLabel,
    activeCountdownLabel,
    countdownText: formatDurationHms(activeRemainingMs),
    targetSettlementDateKey,
    targetSettlementMs,
    targetSettlementIso: new Date(targetSettlementMs).toISOString(),
    targetSettlementLabel,
    targetSettlementDisplay,
    subscribableHint,
    nextRoundSettlementDateKey,
    nextRoundSettlementMs,
    nextRoundSettlementLabel,
    tenorDays: TENOR_DAYS,
    lockWindowEndMs: targetSettlementMs + MACRO_LOCK_BUFFER_MS,
    nextRoundLockWindowEndMs: nextRoundSettlementMs + MACRO_LOCK_BUFFER_MS,
  };
}

export function isMajorMacroEvent(ev) {
  if (!ev || typeof ev !== 'object') return false;
  const id = String(ev.id || '');
  const level = String(ev.level || '');
  const title = String(ev.title || '');
  if (ALPHA_EVENT_RE.test(id) || ALPHA_EVENT_RE.test(level)) return false;
  return (
    level === '最高級央行事件' ||
    level === '一級就業催化劑' ||
    level === '一級通膨催化劑' ||
    MAJOR_MACRO_RE.test(`${id} ${title} ${level}`)
  );
}

function formatTwTime(evMs) {
  return new Date(evMs).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function buildMacroSnapshot(ev, evMs, safeNow) {
  const diffMs = evMs - safeNow;
  const hoursAway = diffMs <= 0 ? 0 : diffMs / 3600000;
  return {
    ...ev,
    evMs,
    diffMs,
    hoursAway,
    isActive: diffMs <= 0,
    countdownText: diffMs <= 0 ? '進行中（高波動窗口）' : formatDurationHms(diffMs),
    twTime: formatTwTime(evMs),
  };
}

export function getNextMajorMacroEvent(radarEvents = RADAR_EVENTS, nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const candidates = [];
  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    if (!isMajorMacroEvent(ev)) continue;
    const evMs = Date.parse(ev.targetIso);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - safeNow;
    if (diffMs <= -MACRO_LOCK_BUFFER_MS) continue;
    candidates.push(buildMacroSnapshot(ev, evMs, safeNow));
  }
  candidates.sort((a, b) => a.diffMs - b.diffMs);
  return candidates[0] || null;
}

/**
 * Lock-window macro evaluation:
 * - Scenario A (currentRoundAlert): now < macroEventTime <= targetSettlement + 2H
 *   (or active post-release 2H shock window: now - 2H < macroEventTime <= now)
 * - Scenario B (nextRoundWarning): targetSettlement + 2H < macroEventTime <= nextRoundSettlement + 2H
 */
export function evaluateMacroLockWindow(radarEvents = RADAR_EVENTS, slot, nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const lockEndMs = slot.lockWindowEndMs;
  const nextRoundEndMs = slot.nextRoundLockWindowEndMs;

  const currentRoundEvents = [];
  const nextRoundEvents = [];
  const allUpcoming = [];

  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    if (!isMajorMacroEvent(ev)) continue;
    const evMs = Date.parse(ev.targetIso);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - safeNow;
    if (diffMs <= -MACRO_LOCK_BUFFER_MS) continue;

    const snap = buildMacroSnapshot(ev, evMs, safeNow);
    allUpcoming.push(snap);

    if (evMs > safeNow - MACRO_LOCK_BUFFER_MS && evMs <= lockEndMs) {
      currentRoundEvents.push(snap);
    } else if (evMs > lockEndMs && evMs <= nextRoundEndMs) {
      nextRoundEvents.push(snap);
    }
  }

  currentRoundEvents.sort((a, b) => a.evMs - b.evMs);
  nextRoundEvents.sort((a, b) => a.evMs - b.evMs);
  allUpcoming.sort((a, b) => a.evMs - b.evMs);

  return {
    currentRoundAlert: currentRoundEvents[0] || null,
    nextRoundWarning: currentRoundEvents.length === 0 ? nextRoundEvents[0] || null : null,
    nextMacro: allUpcoming[0] || null,
  };
}

function getFallbackCoinMeta(sym) {
  const found = COINS_CONFIG.find((c) => c.symbol === sym);
  return {
    price: Number(found?.fallbackPrice || 0),
    change24h: Number(found?.fallbackChange24h || 0),
  };
}

function isEthDeepWaterLineFilled(linePrice, ethSpot, portfolio) {
  if (ethSpot > 0 && ethSpot <= linePrice) return true;
  const filledMap = portfolio?.realFilledOrderIds || {};
  const orders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  for (const order of orders) {
    if (!order || String(order.symbol || '').toUpperCase() !== 'ETH') continue;
    if (Math.abs(Number(order.limitPrice) - linePrice) <= 5 && filledMap[order.id]) {
      return true;
    }
  }
  if (linePrice === 1558 && filledMap['eth-deep-1']) return true;
  if (linePrice === 1360 && filledMap['eth-deep-2']) return true;
  if (linePrice === 1160 && filledMap['eth-deep-3']) return true;
  return false;
}

function resolveEthDeepWaterTarget(ethSpot, portfolio) {
  if (!isEthDeepWaterLineFilled(1558, ethSpot, portfolio) && ethSpot > 1558) {
    return { line: 1558, tick: 1555, label: '$1,555（對齊 $1,558 第一槍）' };
  }
  if (!isEthDeepWaterLineFilled(1360, ethSpot, portfolio) && ethSpot > 1360) {
    return { line: 1360, tick: 1360, label: '$1,360 第二槍' };
  }
  if (!isEthDeepWaterLineFilled(1160, ethSpot, portfolio) && ethSpot > 1160) {
    return { line: 1160, tick: 1160, label: '$1,160 第三槍' };
  }
  const fallbackTick = ensureBuyLowStrike(ethSpot * 0.99, ethSpot, ETH_STRIKE_TICK, 'ETH');
  return {
    line: fallbackTick,
    tick: fallbackTick,
    label: `現價已低於深水防線，順延 ${fmtUsdText('ETH', fallbackTick)}`,
  };
}

function fmtUsdText(sym, val) {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: sym === 'BTC' ? 0 : 2,
    maximumFractionDigits: sym === 'BTC' ? 0 : 2,
  })}`;
}

export function computeDailyDualDecision({
  prices,
  portfolio,
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
  ethUseDeepWater = false,
  customAprs = {},
} = {}) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const slot = getDailySettlementSlot(safeNow);

  const btcFallback = getFallbackCoinMeta('BTC');
  const ethFallback = getFallbackCoinMeta('ETH');

  const btcSpot =
    Number(prices?.BTC?.price) > 0 ? Number(prices.BTC.price) : btcFallback.price;
  const ethSpot =
    Number(prices?.ETH?.price) > 0 ? Number(prices.ETH.price) : ethFallback.price;
  const btcChange24h = Number.isFinite(Number(prices?.BTC?.change24h))
    ? Number(prices.BTC.change24h)
    : btcFallback.change24h;
  const ethChange24h = Number.isFinite(Number(prices?.ETH?.change24h))
    ? Number(prices.ETH.change24h)
    : ethFallback.change24h;

  const btcSource = prices?.BTC?.source || 'baseline';
  const ethSource = prices?.ETH?.source || 'baseline';
  const priceSource =
    isLivePriceSource(btcSource) && isLivePriceSource(ethSource)
      ? btcSource
      : btcSource === 'cached' || ethSource === 'cached'
      ? 'cached'
      : 'baseline';

  const liveAvailableCash = Math.max(0, Number(portfolio?.binanceAvailableUsdt) || 0);
  const deployableCashCap = Math.max(0, floor2(liveAvailableCash - DCA_RESERVE_USD));

  const btcPos = portfolio?.positions?.BTC || {};
  const ethPos = portfolio?.positions?.ETH || {};
  const btcTargetQty = Number(btcPos.target) > 0 ? Number(btcPos.target) : 0;
  const ethTargetQty = Number(ethPos.target) > 0 ? Number(ethPos.target) : 0;
  const btcGapQty =
    btcTargetQty > 0 ? Math.max(0, Number((btcTargetQty - Number(btcPos.held || 0)).toFixed(8))) : 0;
  const ethGapQty =
    ethTargetQty > 0 ? Math.max(0, Number((ethTargetQty - Number(ethPos.held || 0)).toFixed(8))) : 0;

  const ethDeepTarget = resolveEthDeepWaterTarget(ethSpot, portfolio);
  const macroStatus = evaluateMacroLockWindow(radarEvents, slot, safeNow);
  const currentMacroAlert = macroStatus.currentRoundAlert;
  const nextRoundMacroWarning = macroStatus.nextRoundWarning;
  const nextMacro = macroStatus.nextMacro;

  const btcNearDeepWater = btcSpot > 0 && btcSpot <= BTC_DEEP_WATER_LINE * 1.05;
  const ethNearDeepWater =
    ethSpot > 0 && ethDeepTarget.line > 0 && ethSpot <= ethDeepTarget.line * 1.05;
  const isOversoldDip =
    btcChange24h <= -2.5 ||
    ethChange24h <= -2.5 ||
    btcNearDeepWater ||
    ethNearDeepWater;

  let regimeId;
  let regimeLabel;
  let regimeBadge;
  let deployRatio;
  let btcStrike;
  let ethStrike;
  let ethSupportStrike = 0;
  let canSwitchEthToDeepWater = false;
  let btcIsDeepWater = false;
  let ethIsDeepWater = false;
  let reasonText = '';

  if (currentMacroAlert) {
    regimeId = 'event_alert';
    regimeLabel = '🚨 本輪跨重大數據警戒';
    regimeBadge = '高波動鎖倉警戒';
    deployRatio = 0.45; // 40%–50% range

    const rawBtcAlert = floorToTick(btcSpot * 0.965, BTC_STRIKE_TICK);
    if (btcSpot > BTC_DEEP_WATER_TICK) {
      btcStrike = ensureBuyLowStrike(
        Math.max(BTC_DEEP_WATER_TICK, rawBtcAlert),
        btcSpot,
        BTC_STRIKE_TICK,
        'BTC'
      );
    } else {
      btcStrike = ensureBuyLowStrike(btcSpot * 0.99, btcSpot, BTC_STRIKE_TICK, 'BTC');
    }

    const rawEthAlert = floorToTick(ethSpot * 0.96, ETH_STRIKE_TICK);
    if (ethSpot > 1558 && !isEthDeepWaterLineFilled(1558, ethSpot, portfolio)) {
      ethStrike = ensureBuyLowStrike(Math.min(rawEthAlert, 1555), ethSpot, ETH_STRIKE_TICK, 'ETH');
    } else if (ethSpot > 1360 && !isEthDeepWaterLineFilled(1360, ethSpot, portfolio)) {
      ethStrike = ensureBuyLowStrike(Math.min(rawEthAlert, 1360), ethSpot, ETH_STRIKE_TICK, 'ETH');
    } else if (ethSpot > 1160 && !isEthDeepWaterLineFilled(1160, ethSpot, portfolio)) {
      ethStrike = ensureBuyLowStrike(Math.min(rawEthAlert, 1160), ethSpot, ETH_STRIKE_TICK, 'ETH');
    } else {
      ethStrike = ensureBuyLowStrike(
        Math.min(rawEthAlert, floorToTick(ethSpot * 0.99, ETH_STRIKE_TICK)),
        ethSpot,
        ETH_STRIKE_TICK,
        'ETH'
      );
    }

    btcIsDeepWater = btcStrike <= BTC_DEEP_WATER_TICK;
    ethIsDeepWater = ETH_DEEP_WATER_TICKS.includes(ethStrike) || ethStrike <= 1555;

    const evWhenText = currentMacroAlert.isActive
      ? '正處公布後 2 小時高波動窗口'
      : `將於 ${currentMacroAlert.twTime} CST 公布（落在本輪鎖倉區間 [now, ${slot.targetSettlementLabel} + 2H] 內）`;
    reasonText = `🚨 本輪 1 天期鎖倉區間跨過「${currentMacroAlert.title}」（${evWhenText}）。為防範數據瞬間上下插針，強制退守幣安深水刻度檔位（BTC ${fmtUsdText('BTC', btcStrike)}、ETH ${fmtUsdText('ETH', ethStrike)}），並將倉位縮減至待補缺口資金的 45%。`;
  } else if (isOversoldDip) {
    regimeId = 'oversold_dip';
    regimeLabel = '急跌超賣補倉';
    regimeBadge = '急跌超賣區';
    deployRatio = 1.0;

    btcStrike = ensureBuyLowStrike(btcSpot * 0.99, btcSpot, BTC_STRIKE_TICK, 'BTC');
    ethStrike = ensureBuyLowStrike(ethSpot * 0.988, ethSpot, ETH_STRIKE_TICK, 'ETH');

    btcIsDeepWater = btcSpot <= BTC_DEEP_WATER_LINE * 1.05;
    ethIsDeepWater = ethStrike <= ethDeepTarget.tick;

    const triggers = [];
    if (btcChange24h <= -2.5) triggers.push(`BTC 24H ${btcChange24h.toFixed(2)}%`);
    if (ethChange24h <= -2.5) triggers.push(`ETH 24H ${ethChange24h.toFixed(2)}%`);
    if (btcNearDeepWater) triggers.push(`BTC 現價逼近 $52,650 深水防線 5% 內`);
    if (ethNearDeepWater) triggers.push(`ETH 現價逼近 ${fmtUsdText('ETH', ethDeepTarget.line)} 深水防線 5% 內`);

    reasonText = `觸發急跌超賣條件：${triggers.join('、')}。急跌期間 1 天期隱含波動率（IV）飆高，點位貼近幣安盤口前兩檔（BTC -1.0% 取 $250 檔 ${fmtUsdText('BTC', btcStrike)}、ETH -1.2% 取 $5 檔 ${fmtUsdText('ETH', ethStrike)}），動用待補缺口資金的 100% 吃滿高息並準備接幣。`;
  } else {
    regimeId = 'range_yield';
    regimeLabel = '震盪／反彈常態模式';
    regimeBadge = '一般震盪／反彈區';
    deployRatio = 0.8;

    btcStrike = ensureBuyLowStrike(btcSpot * 0.982, btcSpot, BTC_STRIKE_TICK, 'BTC');
    ethSupportStrike = ensureBuyLowStrike(ethSpot * 0.985, ethSpot, ETH_STRIKE_TICK, 'ETH');

    canSwitchEthToDeepWater =
      ethSupportStrike > 1555 && ethSpot > 1558 && !isEthDeepWaterLineFilled(1558, ethSpot, portfolio);
    ethStrike = ethUseDeepWater && canSwitchEthToDeepWater ? 1555 : ethSupportStrike;
    ethIsDeepWater = ethStrike === 1555;

    const macroText = nextRoundMacroWarning
      ? `本輪於 ${slot.targetSettlementLabel} 安全結算，在「${nextRoundMacroWarning.title}」（${nextRoundMacroWarning.twTime} CST）之前先落袋，不誤傷本輪`
      : nextMacro
      ? `本輪鎖倉至 ${slot.targetSettlementLabel} (+2H) 無重大總經數據衝擊（下個事件「${nextMacro.title}」於 ${nextMacro.twTime} CST）`
      : '本輪鎖倉區間無 NFP / CPI / PCE / FOMC 重大數據衝擊';

    reasonText = `${macroText}，且 BTC (${btcChange24h >= 0 ? '+' : ''}${btcChange24h.toFixed(2)}%)、ETH (${ethChange24h >= 0 ? '+' : ''}${ethChange24h.toFixed(2)}%) 走勢穩健。採幣安 1 天期貼近盤口刻度（BTC -1.8% 取 $250 檔 ${fmtUsdText('BTC', btcStrike)}、ETH ${ethIsDeepWater ? '已手動切換至 $1,555 深水檔' : `-1.5% 取 $5 檔 ${fmtUsdText('ETH', ethStrike)}`}），動用缺口資金的 80% 穩健賺息。`;
  }

  if (nextRoundMacroWarning && !currentMacroAlert) {
    reasonText += ` ⚠️ 下輪預警：下一輪（明日 16:00 起）將跨過「${nextRoundMacroWarning.title}」，屆時建議空手或退守深水線。`;
  }

  const btcGapUsdAtStrike = btcGapQty > 0 && btcStrike > 0 ? btcGapQty * btcStrike : 0;
  const ethGapUsdAtStrike = ethGapQty > 0 && ethStrike > 0 ? ethGapQty * ethStrike : 0;
  const rawBtcAlloc = btcGapUsdAtStrike * deployRatio;
  const rawEthAlloc = ethGapUsdAtStrike * deployRatio;
  const rawTotalAlloc = rawBtcAlloc + rawEthAlloc;

  let btcPrincipalUsd = 0;
  let ethPrincipalUsd = 0;
  let isCashCapped = false;

  if (deployableCashCap > 0 && rawTotalAlloc > 0) {
    if (rawTotalAlloc <= deployableCashCap) {
      btcPrincipalUsd = floor2(rawBtcAlloc);
      ethPrincipalUsd = floor2(rawEthAlloc);
    } else {
      const scale = deployableCashCap / rawTotalAlloc;
      btcPrincipalUsd = floor2(rawBtcAlloc * scale);
      ethPrincipalUsd = floor2(rawEthAlloc * scale);
      isCashCapped = true;
    }
  } else if (rawTotalAlloc > 0 && deployableCashCap <= 0) {
    isCashCapped = true;
  }

  const btcBelowMin = btcPrincipalUsd > 0 && btcPrincipalUsd < MIN_ORDER_USD;
  const ethBelowMin = ethPrincipalUsd > 0 && ethPrincipalUsd < MIN_ORDER_USD;
  const btcFinalPrincipal = btcBelowMin ? 0 : btcPrincipalUsd;
  const ethFinalPrincipal = ethBelowMin ? 0 : ethPrincipalUsd;

  const btcSkipReason =
    btcGapQty <= 0
      ? '目標顆數已補齊／本輪無待補缺口'
      : btcFinalPrincipal <= 0
      ? '現金保留給定投／本輪建議跳過'
      : '';
  const ethSkipReason =
    ethGapQty <= 0
      ? '目標顆數已補齊／本輪無待補缺口'
      : ethFinalPrincipal <= 0
      ? '現金保留給定投／本輪建議跳過'
      : '';

  const totalAllocatedUsd = round2(btcFinalPrincipal + ethFinalPrincipal);
  const remainingCashAfterUsd = round2(Math.max(0, liveAvailableCash - totalAllocatedUsd));

  if (deployableCashCap <= 0 && rawTotalAlloc > 0) {
    reasonText += ' 注意：目前幣安可用現金未高於日常定投保留門檻，現金保留給定投，本輪建議跳過。';
  } else if (btcBelowMin || ethBelowMin) {
    reasonText += ' 最低門檻防呆生效：低於幣安最低申購額 $10 USDT 的幣種已自動跳過，現金保留給定投。';
  } else if (isCashCapped) {
    reasonText += ' 資金保護生效：已依幣安可用現金扣除定投保留金後的可動用上限等比例縮放配置。';
  }

  const btcDiscountPct = btcSpot > 0 && btcStrike > 0 ? round2(((btcSpot - btcStrike) / btcSpot) * 100) : 0;
  const ethDiscountPct = ethSpot > 0 && ethStrike > 0 ? round2(((ethSpot - ethStrike) / ethSpot) * 100) : 0;

  const buildCoinDecision = ({
    sym,
    spot,
    change24h,
    gapQty,
    gapUsdAtStrike,
    rawAlloc,
    principalUsd,
    strikePrice,
    discountPct,
    isDeepWater,
    belowMinimum,
    skipReason,
  }) => {
    const rawApr = Number(customAprs?.[sym]);
    const aprPct = Number.isFinite(rawApr) && rawApr >= 0 ? rawApr : DEFAULT_REFERENCE_APR;
    const estInterest1d = round2(principalUsd * (aprPct / 100) * (TENOR_DAYS / DAYS_PER_YEAR));
    const flex1d = round2(principalUsd * (BINANCE_FLEX_APR / 100) * (TENOR_DAYS / DAYS_PER_YEAR));
    const netExcessVsFlex1d = round2(estInterest1d - flex1d);
    return {
      symbol: sym,
      tickSize: getTickSize(sym),
      spot,
      change24h: round2(change24h),
      gapQty,
      gapUsdAtStrike: round2(gapUsdAtStrike),
      rawTargetUsd: round2(rawAlloc),
      principalUsd,
      strikePrice,
      discountPct,
      isDeepWater,
      belowMinimum,
      isSkipped: principalUsd <= 0,
      skipReason,
      suggestedAprPct: aprPct,
      estInterest1d,
      flex1d,
      netExcessVsFlex1d,
    };
  };

  return {
    schemaVersion: 3,
    evaluatedAt: new Date(safeNow).toISOString(),
    cycleDateKey: slot.cycleDateKey,
    settlementDateKey: slot.targetSettlementDateKey,
    targetSettlementIso: slot.targetSettlementIso,
    settlementLabel: slot.targetSettlementLabel,
    settlementDisplay: slot.targetSettlementDisplay,
    subscribableHint: slot.subscribableHint,
    tenorDays: TENOR_DAYS,
    lockWindowEndIso: new Date(slot.lockWindowEndMs).toISOString(),
    priceSource,
    regimeId,
    regimeLabel,
    regimeBadge,
    deployRatioPct: Math.round(deployRatio * 100),
    liveAvailableCash: round2(liveAvailableCash),
    dcaReserveUsd: DCA_RESERVE_USD,
    minOrderUsd: MIN_ORDER_USD,
    deployableCashCap,
    totalAllocatedUsd,
    remainingCashAfterUsd,
    isCashCapped,
    isCurrentRoundMacroAlert: Boolean(currentMacroAlert),
    currentRoundMacroEvent: currentMacroAlert
      ? {
          id: currentMacroAlert.id,
          title: currentMacroAlert.title,
          level: currentMacroAlert.level,
          hoursAway: round2(currentMacroAlert.hoursAway),
          isActive: currentMacroAlert.isActive,
          twTime: currentMacroAlert.twTime,
          countdownText: currentMacroAlert.countdownText,
        }
      : null,
    nextRoundMacroWarning: nextRoundMacroWarning
      ? {
          id: nextRoundMacroWarning.id,
          title: nextRoundMacroWarning.title,
          level: nextRoundMacroWarning.level,
          hoursAway: round2(nextRoundMacroWarning.hoursAway),
          twTime: nextRoundMacroWarning.twTime,
          nextRoundStartLabel: `${slot.targetSettlementLabel} 起`,
          message: `⚠️ 預警：下一輪（明日 16:00 起）將跨過 ${nextRoundMacroWarning.title}，屆時建議空手或退守深水線`,
        }
      : null,
    nextMacro: nextMacro
      ? {
          id: nextMacro.id,
          title: nextMacro.title,
          level: nextMacro.level,
          hoursAway: round2(nextMacro.hoursAway),
          isActive: nextMacro.isActive,
          twTime: nextMacro.twTime,
          countdownText: nextMacro.countdownText,
        }
      : null,
    ethUseDeepWater: Boolean(ethUseDeepWater && canSwitchEthToDeepWater),
    canSwitchEthToDeepWater,
    ethSupportStrike,
    reasonText,
    coins: {
      BTC: buildCoinDecision({
        sym: 'BTC',
        spot: btcSpot,
        change24h: btcChange24h,
        gapQty: btcGapQty,
        gapUsdAtStrike: btcGapUsdAtStrike,
        rawAlloc: rawBtcAlloc,
        principalUsd: btcFinalPrincipal,
        strikePrice: btcStrike,
        discountPct: btcDiscountPct,
        isDeepWater: btcIsDeepWater,
        belowMinimum: btcBelowMin,
        skipReason: btcSkipReason,
      }),
      ETH: buildCoinDecision({
        sym: 'ETH',
        spot: ethSpot,
        change24h: ethChange24h,
        gapQty: ethGapQty,
        gapUsdAtStrike: ethGapUsdAtStrike,
        rawAlloc: rawEthAlloc,
        principalUsd: ethFinalPrincipal,
        strikePrice: ethStrike,
        discountPct: ethDiscountPct,
        isDeepWater: ethIsDeepWater,
        belowMinimum: ethBelowMin,
        skipReason: ethSkipReason,
      }),
    },
  };
}

export function createDefaultCoinConfig(sym) {
  return {
    enabled: true,
    principalMode: 'pending',
    customPrincipalUsd: '',
    tier: 'balanced',
    targetPrice: 0,
    aprPct: DEFAULT_REFERENCE_APR,
    autoSyncToPortfolio: true,
  };
}

export function createDefaultAutoDecisionState() {
  return {
    notifyEnabled: true,
    ethUseDeepWater: false,
    lastEvaluatedSettlementDate: '',
    lastEvaluatedAt: '',
    lastNotifiedPreDate: '',
    lastNotifiedRolloverDate: '',
    recommendation: null,
  };
}

export function createDefaultDualInvestState() {
  return {
    schemaVersion: 3,
    btc: createDefaultCoinConfig('BTC'),
    eth: createDefaultCoinConfig('ETH'),
    records: [],
    autoDecision: createDefaultAutoDecisionState(),
  };
}

const LEGACY_8H_DEFAULT_APRS = new Set([6, 12, 16, 24, 32, 45, 60]);

function normalizeCoinConfig(raw, sym, isLegacySchema = false) {
  const def = createDefaultCoinConfig(sym);
  if (!raw || typeof raw !== 'object') return def;
  const validTiers = new Set(['conservative', 'balanced', 'aggressive', 'deepwater', 'custom']);
  const targetPrice = Number(raw.targetPrice);
  const rawApr = Number(raw.aprPct);
  let aprPct = Number.isFinite(rawApr) && rawApr >= 0 ? rawApr : def.aprPct;
  if (isLegacySchema && LEGACY_8H_DEFAULT_APRS.has(aprPct)) {
    aprPct = DEFAULT_REFERENCE_APR;
  }
  return {
    enabled: raw.enabled !== false,
    principalMode: raw.principalMode === 'custom' ? 'custom' : 'pending',
    customPrincipalUsd:
      raw.customPrincipalUsd === '' || raw.customPrincipalUsd === undefined || raw.customPrincipalUsd === null
        ? ''
        : String(raw.customPrincipalUsd),
    tier: validTiers.has(raw.tier) ? raw.tier : def.tier,
    targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
    aprPct,
    autoSyncToPortfolio: raw.autoSyncToPortfolio !== false,
  };
}

function normalizeDualInvestRecord(rec, isLegacySchema = false) {
  if (!rec || typeof rec !== 'object') return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  const outcome = rec.outcome === 'interest' || rec.outcome === 'exercised' ? rec.outcome : 'open';
  const principalUsd = Number(rec.principalUsd ?? rec.principal);
  const targetPrice = Number(rec.targetPrice ?? rec.strikePrice);
  const aprRaw = Number(rec.aprPct ?? rec.apr);
  if (!Number.isFinite(principalUsd) || principalUsd <= 0) return null;
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const aprPct = Number.isFinite(aprRaw) && aprRaw >= 0 ? aprRaw : 0;

  const windowSlot = typeof rec.windowSlot === 'string' ? rec.windowSlot.trim() : '';
  const nodeLabel =
    typeof rec.nodeLabel === 'string' && rec.nodeLabel.trim()
      ? rec.nodeLabel.trim()
      : windowSlot;
  const roundLabel =
    typeof rec.roundLabel === 'string' && rec.roundLabel.trim()
      ? rec.roundLabel.trim()
      : windowSlot;
  const rawDateKey =
    typeof rec.dateKey === 'string' && rec.dateKey.trim()
      ? rec.dateKey.trim().replace(/\//g, '-')
      : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  const dateKey = rawDateKey;

  const hasSettlementTime = typeof rec.settlementTime === 'string' && rec.settlementTime.trim().length > 0;
  const rawTenorDays = Number(rec.tenorDays);
  const hasTenorDays = Number.isFinite(rawTenorDays) && rawTenorDays > 0;

  const isLegacy8h =
    Boolean(windowSlot) ||
    LEGACY_8H_RE.test(`${nodeLabel} ${roundLabel} ${rec.note || ''}`) ||
    (isLegacySchema && (!hasSettlementTime || !hasTenorDays));

  const tenorDays = hasTenorDays
    ? rawTenorDays
    : isLegacy8h
    ? 8 / 24
    : TENOR_DAYS;

  const settlementTime = hasSettlementTime
    ? rec.settlementTime.trim()
    : isLegacy8h
    ? `${dateKey} (${roundLabel || nodeLabel || '8H 遷移'})`
    : `${dateKey} 16:00 CST`;

  const rawInterest = Number(rec.earnedInterestUsd ?? rec.interest);
  const earnedInterestUsd =
    Number.isFinite(rawInterest) && rawInterest >= 0
      ? rawInterest
      : outcome === 'open'
      ? Number((principalUsd * (aprPct / 100) * (tenorDays / DAYS_PER_YEAR)).toFixed(6))
      : 0;

  const rawAcquired = Number(rec.acquiredQty ?? rec.qty);
  const acquiredQty = Number.isFinite(rawAcquired) && rawAcquired >= 0 ? rawAcquired : 0;

  const rawEffEntry = Number(rec.effectiveEntryPrice);
  const effectiveEntryPrice =
    Number.isFinite(rawEffEntry) && rawEffEntry >= 0 ? rawEffEntry : 0;

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `di-${sym.toLowerCase()}-${Date.now()}`,
    symbol: sym,
    nodeLabel: nodeLabel || settlementTime,
    roundLabel: roundLabel || (isLegacy8h ? '8H 遷移' : '1 天期 (16:00 CST 結算)'),
    settlementTime,
    tenorDays,
    migratedFrom8h: Boolean(rec.migratedFrom8h || isLegacy8h),
    openedAt: typeof rec.openedAt === 'string' && rec.openedAt ? rec.openedAt : new Date().toISOString(),
    settledAt: typeof rec.settledAt === 'string' ? rec.settledAt : '',
    dateKey,
    outcome,
    principalUsd: round2(principalUsd),
    targetPrice,
    aprPct,
    earnedInterestUsd,
    acquiredQty,
    effectiveEntryPrice,
    syncedToPortfolio: Boolean(rec.syncedToPortfolio),
    portfolioSyncRefId: rec.portfolioSyncRefId ? String(rec.portfolioSyncRefId) : null,
    note: typeof rec.note === 'string' ? rec.note : '',
  };
}

function normalizeAutoDecisionState(raw, isLegacySchema = false) {
  const def = createDefaultAutoDecisionState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;

  const rawRec =
    raw.recommendation && typeof raw.recommendation === 'object' ? raw.recommendation : null;
  const isV3Rec = Boolean(
    rawRec &&
      Number(rawRec.schemaVersion) >= 3 &&
      typeof rawRec.settlementDateKey === 'string' &&
      rawRec.coins?.BTC &&
      rawRec.coins?.ETH
  );

  const lastEvaluatedSettlementDate =
    typeof raw.lastEvaluatedSettlementDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastEvaluatedSettlementDate)
      ? raw.lastEvaluatedSettlementDate
      : '';

  return {
    notifyEnabled: raw.notifyEnabled !== false,
    ethUseDeepWater: Boolean(raw.ethUseDeepWater),
    lastEvaluatedSettlementDate: isLegacySchema || !isV3Rec ? '' : lastEvaluatedSettlementDate,
    lastEvaluatedAt: isV3Rec && typeof raw.lastEvaluatedAt === 'string' ? raw.lastEvaluatedAt : '',
    lastNotifiedPreDate:
      typeof raw.lastNotifiedPreDate === 'string' ? raw.lastNotifiedPreDate : '',
    lastNotifiedRolloverDate:
      typeof raw.lastNotifiedRolloverDate === 'string' ? raw.lastNotifiedRolloverDate : '',
    recommendation: isV3Rec ? rawRec : null,
  };
}

export function normalizeDualInvestState(raw) {
  const def = createDefaultDualInvestState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const isLegacySchema = Number(raw.schemaVersion || 1) < 3;
  const records = Array.isArray(raw.records)
    ? raw.records
        .map((r) => normalizeDualInvestRecord(r, isLegacySchema))
        .filter(Boolean)
        .slice(0, RECORDS_CAP)
    : [];
  return {
    schemaVersion: 3,
    btc: normalizeCoinConfig(raw.btc, 'BTC', isLegacySchema),
    eth: normalizeCoinConfig(raw.eth, 'ETH', isLegacySchema),
    records,
    autoDecision: normalizeAutoDecisionState(raw.autoDecision, isLegacySchema),
  };
}

export function settleDualInvestRecord(record, outcome, nowIso = new Date().toISOString()) {
  if (!record || record.outcome !== 'open') return record;
  if (outcome !== 'interest' && outcome !== 'exercised') return record;

  const principalUsd = Number(record.principalUsd || 0);
  const tenorDays =
    Number.isFinite(Number(record.tenorDays)) && Number(record.tenorDays) > 0
      ? Number(record.tenorDays)
      : TENOR_DAYS;
  const fallbackInterest =
    principalUsd * (Number(record.aprPct || 0) / 100) * (tenorDays / DAYS_PER_YEAR);
  const storedInterest = Number(record.earnedInterestUsd);
  const earnedInterestUsd =
    Number.isFinite(storedInterest) && storedInterest > 0 ? storedInterest : fallbackInterest;

  const acqQty =
    outcome === 'exercised' && record.targetPrice > 0
      ? (principalUsd + earnedInterestUsd) / record.targetPrice
      : 0;
  const effEntry = outcome === 'exercised' && acqQty > 0 ? principalUsd / acqQty : 0;

  return {
    ...record,
    outcome,
    settledAt: nowIso,
    earnedInterestUsd: Number(earnedInterestUsd.toFixed(6)),
    acquiredQty: Number(acqQty.toFixed(8)),
    effectiveEntryPrice: Number(effEntry.toFixed(4)),
  };
}

export function applyDualSettlementToPortfolio(prevPortfolio, record, fallbackDateKey = '') {
  if (!prevPortfolio || typeof prevPortfolio !== 'object') return prevPortfolio;
  if (!record || record.outcome === 'open') return prevPortfolio;
  if (
    Array.isArray(prevPortfolio.tradeHistory) &&
    prevPortfolio.tradeHistory.some((t) => t && t.dualInvestRecordId === record.id)
  ) {
    return prevPortfolio;
  }

  const sym = String(record.symbol || '').toUpperCase();
  const principalUsd = Number(record.principalUsd || 0);
  const interestUsd = Number(record.earnedInterestUsd || 0);
  const acqQty = Number(record.acquiredQty || 0);
  const effEntry = Number(record.effectiveEntryPrice || record.targetPrice || 0);
  const label = record.settlementTime || record.roundLabel || record.nodeLabel || '';

  if (record.outcome === 'interest') {
    if (interestUsd <= 0) return prevPortfolio;
    const nextPortfolio = recordCashFlow(prevPortfolio, {
      type: 'deposit',
      exchange: 'binance',
      amountUsd: interestUsd,
      dateKey: record.dateKey || fallbackDateKey,
      note: `每日 16:00 雙幣低買賺息：${sym} (${label})`,
    });
    if (
      nextPortfolio === prevPortfolio ||
      !Array.isArray(nextPortfolio?.tradeHistory) ||
      nextPortfolio.tradeHistory.length === 0
    ) {
      return prevPortfolio;
    }
    const [head, ...rest] = nextPortfolio.tradeHistory;
    return {
      ...nextPortfolio,
      tradeHistory: [{ ...head, dualInvestRecordId: record.id }, ...rest],
    };
  }

  if (record.outcome === 'exercised') {
    if (principalUsd <= 0 || acqQty <= 0) return prevPortfolio;
    const prevCash = Math.max(0, Number(prevPortfolio.binanceAvailableUsdt || 0));
    const deductedCash = Math.min(prevCash, principalUsd);
    const nextCash = Math.max(0, Number((prevCash - deductedCash).toFixed(2)));
    const prevPos = prevPortfolio.positions?.[sym] || {
      held: 0,
      avgPrice: 0,
      target: null,
      note: '',
    };
    const prevHeld = Math.max(0, Number(prevPos.held || 0));
    const prevAvg = Math.max(0, Number(prevPos.avgPrice || 0));
    const nextHeld = Number((prevHeld + acqQty).toFixed(8));
    const nextAvg = nextHeld > 0 ? (prevHeld * prevAvg + principalUsd) / nextHeld : effEntry;
    const resolvedDateKey = (
      record.dateKey ||
      fallbackDateKey ||
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
    ).replace(/\//g, '-');
    const asOfStr = resolvedDateKey.replace(/-/g, '/');

    const historyItem = {
      id: `dual-fill-${record.id}`,
      dualInvestRecordId: record.id,
      type: 'order-fill',
      timestamp: new Date().toISOString(),
      dateKey: resolvedDateKey,
      exchange: 'binance',
      totalCostUsd: round2(principalUsd),
      prevCash,
      items: [
        {
          symbol: sym,
          qty: Number(acqQty.toFixed(8)),
          price: Number(effEntry.toFixed(4)),
          cost: round2(principalUsd),
          prevHeld,
          prevAvgPrice: prevAvg,
        },
      ],
      note: `每日 16:00 雙幣低買行權接幣：${sym} (${label})`,
    };

    return {
      ...prevPortfolio,
      asOf: asOfStr,
      binanceAvailableUsdt: nextCash,
      positions: {
        ...(prevPortfolio.positions || {}),
        [sym]: {
          ...prevPos,
          held: nextHeld,
          avgPrice: Number(nextAvg.toFixed(4)),
        },
      },
      tradeHistory: [
        historyItem,
        ...(Array.isArray(prevPortfolio.tradeHistory) ? prevPortfolio.tradeHistory : []),
      ].slice(0, 1000),
    };
  }

  return prevPortfolio;
}

export function readDualInvestState() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultDualInvestState();
    const raw = localStorage.getItem(DUAL_INVEST_STORAGE_KEY);
    if (raw) return normalizeDualInvestState(JSON.parse(raw));
  } catch {
    // ignore malformed localStorage state
  }
  return createDefaultDualInvestState();
}

export function saveDualInvestState(nextState, { origin = 'external' } = {}) {
  const normalized = normalizeDualInvestState(nextState);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DUAL_INVEST_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(DUAL_INVEST_UPDATED_EVENT, {
          detail: { state: normalized, origin },
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function isBrowserNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function triggerDailyRolloverNotification({ title, body }) {
  if (typeof window === 'undefined') {
    return { delivered: false, method: 'banner' };
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        tag: 'cws-daily-16h-dual-invest-rollover',
        renotify: true,
      });
      return { delivered: true, method: 'browser' };
    } catch {
      // Mobile browsers may reject `new Notification()` without SW; fall back to banner
    }
  }
  return { delivered: false, method: 'banner' };
}
