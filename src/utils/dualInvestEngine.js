import { COINS_CONFIG, CORRIDOR_THRESHOLDS, RADAR_EVENTS } from '../data/marketSnapshot.js';

export const DUAL_INVEST_STORAGE_KEY = 'cws_v17_dual_invest';
export const DUAL_INVEST_UPDATED_EVENT = 'cws-dual-invest-updated';

export const DUAL_SYMBOLS = ['BTC', 'ETH'];
export const BINANCE_FLEX_APR = 1.79;
export const ROUNDS_PER_MONTH = 90;
export const ROUND_HOURS = 8;
export const HOURS_PER_YEAR = 8760;
export const RECORDS_CAP = 200;
export const CST_OFFSET_MS = 8 * 3600 * 1000;

export const DCA_RESERVE_USD = 600;
export const BTC_DEEP_WATER_LINE = 52650;
export const ETH_DEEP_WATER_LINES = [1558, 1360, 1160];
export const ETH_EVENT_LOW_SPOT_THRESHOLD = 1620;
export const PRE_ROLLOVER_NOTIFY_MS = 5 * 60 * 1000;

const MAJOR_MACRO_RE = /\b(NFP|CPI|FOMC|PPI|PCE)\b|非農|通膨|利率決議|央行/i;
const ALPHA_EVENT_RE = /^alpha-|Alpha\s*競賽/i;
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
    label: '-8% 保守',
    discountRate: 0.08,
    hintRange: { BTC: '8%–18%', ETH: '12%–26%' },
    defaultApr: { BTC: 12, ETH: 16 },
  },
  balanced: {
    id: 'balanced',
    label: '-5% 均衡',
    discountRate: 0.05,
    hintRange: { BTC: '18%–35%', ETH: '25%–48%' },
    defaultApr: { BTC: 24, ETH: 32 },
  },
  aggressive: {
    id: 'aggressive',
    label: '-3% 積極',
    discountRate: 0.03,
    hintRange: { BTC: '35%–65%', ETH: '45%–85%' },
    defaultApr: { BTC: 45, ETH: 60 },
  },
  deepwater: {
    id: 'deepwater',
    label: '深水線',
    discountRate: null,
    hintRange: { BTC: '3%–10%', ETH: '3%–10%' },
    defaultApr: { BTC: 6, ETH: 6 },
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

export function roundPrice(sym, val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return sym === 'BTC' ? Math.round(num) : round2(num);
}

export function formatDurationHms(diffMs) {
  const safe = Math.max(0, Math.floor(diffMs / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function getNext8hSettlementSlot(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const taipeiMs = safeNow + CST_OFFSET_MS;
  const taipeiDate = new Date(taipeiMs);
  const utcHour = taipeiDate.getUTCHours();
  const slotStartHour = Math.floor(utcHour / 8) * 8;
  const slotEndHour = slotStartHour + 8;

  const slotStartTaipeiMs = Date.UTC(
    taipeiDate.getUTCFullYear(),
    taipeiDate.getUTCMonth(),
    taipeiDate.getUTCDate(),
    slotStartHour,
    0,
    0,
    0
  );
  const nextTaipeiMs = Date.UTC(
    taipeiDate.getUTCFullYear(),
    taipeiDate.getUTCMonth(),
    taipeiDate.getUTCDate(),
    slotEndHour,
    0,
    0,
    0
  );
  const slotStartMs = slotStartTaipeiMs - CST_OFFSET_MS;
  const nextSettlementMs = nextTaipeiMs - CST_OFFSET_MS;
  const remainingMs = Math.max(0, nextSettlementMs - safeNow);
  const elapsedMs = Math.max(0, safeNow - slotStartMs);
  const taipeiDateKey = taipeiDate.toISOString().slice(0, 10);
  const startLabel = `${pad2(slotStartHour)}:00`;
  const endLabel = `${pad2(slotEndHour % 24)}:00`;
  const roundLabel = `${startLabel}–${pad2(slotEndHour)}:00 CST`;

  return {
    taipeiDateKey,
    roundLabel,
    nextNodeLabel: `${endLabel} CST`,
    slotId: `${taipeiDateKey} ${roundLabel}`,
    slotStartMs,
    nextSettlementMs,
    remainingMs,
    elapsedMs,
    countdownText: formatDurationHms(remainingMs),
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

export function getNextMajorMacroEvent(radarEvents = RADAR_EVENTS, nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const candidates = [];
  for (const ev of Array.isArray(radarEvents) ? radarEvents : []) {
    if (!isMajorMacroEvent(ev)) continue;
    const evMs = Date.parse(ev.targetIso);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - safeNow;
    if (diffMs <= -2 * 3600 * 1000) continue;
    const hoursAway = diffMs <= 0 ? 0 : diffMs / 3600000;
    candidates.push({
      ...ev,
      evMs,
      diffMs,
      hoursAway,
      isActive: diffMs <= 0,
      isWithin24h: diffMs <= 24 * 3600 * 1000,
      countdownText: diffMs <= 0 ? '進行中（高波動窗口）' : formatDurationHms(diffMs),
      twTime: new Date(evMs).toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    });
  }
  candidates.sort((a, b) => a.diffMs - b.diffMs);
  return candidates[0] || null;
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

function getSuggestedApr(sym, discountPct, isDeepWater) {
  if (isDeepWater) return TIER_META.deepwater.defaultApr[sym];
  if (discountPct >= 7.0) return TIER_META.conservative.defaultApr[sym];
  if (discountPct >= 4.0) return TIER_META.balanced.defaultApr[sym];
  return TIER_META.aggressive.defaultApr[sym];
}

function fmtUsdText(sym, val) {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: sym === 'BTC' ? 0 : 2,
    maximumFractionDigits: sym === 'BTC' ? 0 : 2,
  })}`;
}

export function compute8hAutoDecision({
  prices,
  portfolio,
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
  ethUseDeepWater = false,
} = {}) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const slot = getNext8hSettlementSlot(safeNow);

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

  let activeEthDeepWater = ETH_DEEP_WATER_LINES[0];
  let ethDeepLineLabel = '$1,558 第一槍';
  if (!isEthDeepWaterLineFilled(1558, ethSpot, portfolio)) {
    activeEthDeepWater = 1558;
    ethDeepLineLabel = '$1,558 第一槍';
  } else if (!isEthDeepWaterLineFilled(1360, ethSpot, portfolio)) {
    activeEthDeepWater = 1360;
    ethDeepLineLabel = '$1,360 第二槍';
  } else if (!isEthDeepWaterLineFilled(1160, ethSpot, portfolio)) {
    activeEthDeepWater = 1160;
    ethDeepLineLabel = '$1,160 第三槍';
  } else {
    activeEthDeepWater = roundPrice('ETH', ethSpot * 0.94);
    ethDeepLineLabel = '三槍皆已低位，動態 -6%';
  }

  const nextMacro = getNextMajorMacroEvent(radarEvents, safeNow);
  const isMacroAlert24h = Boolean(nextMacro && nextMacro.isWithin24h);

  const btcNearDeepWater = btcSpot > 0 && btcSpot <= BTC_DEEP_WATER_LINE * 1.05;
  const ethNearDeepWater =
    ethSpot > 0 && activeEthDeepWater > 0 && ethSpot <= activeEthDeepWater * 1.05;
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

  if (isMacroAlert24h) {
    regimeId = 'event_alert';
    regimeLabel = '24H 數據警戒';
    regimeBadge = '高波動事件警戒';
    deployRatio = 0.5;

    btcStrike = btcSpot > 0 ? Math.min(BTC_DEEP_WATER_LINE, Math.round(btcSpot * 0.90)) : BTC_DEEP_WATER_LINE;
    if (ethSpot >= ETH_EVENT_LOW_SPOT_THRESHOLD) {
      ethStrike = 1558;
    } else if (ethSpot > 1360) {
      ethStrike = 1360;
    } else if (ethSpot > 1160) {
      ethStrike = 1160;
    } else {
      ethStrike = roundPrice('ETH', ethSpot * 0.90);
    }

    btcIsDeepWater = btcStrike === BTC_DEEP_WATER_LINE;
    ethIsDeepWater = ETH_DEEP_WATER_LINES.includes(ethStrike);

    const hoursLabel =
      nextMacro.hoursAway <= 0
        ? '進行中（高波動窗口）'
        : `剩餘 ${nextMacro.hoursAway.toFixed(1)} 小時`;
    reasonText = `距離重大總經事件「${nextMacro.title}」${hoursLabel}（≤ 24H 警戒線）。為防範數據公布瞬間上下插針被洗成交，系統強制拉寬至深水安全線（BTC ${fmtUsdText('BTC', btcStrike)}、ETH ${fmtUsdText('ETH', ethStrike)}），並僅動用待補缺口資金的 50%，保留另一半現金應對極端插針。`;
  } else if (isOversoldDip) {
    regimeId = 'oversold_dip';
    regimeLabel = '急跌超賣補倉';
    regimeBadge = '急跌超賣區';
    deployRatio = 1.0;

    if (btcSpot > BTC_DEEP_WATER_LINE) {
      btcStrike = Math.max(BTC_DEEP_WATER_LINE, Math.round(btcSpot * 0.94));
    } else {
      btcStrike = Math.round(btcSpot * 0.94);
    }
    ethStrike = activeEthDeepWater;

    btcIsDeepWater = btcStrike === BTC_DEEP_WATER_LINE;
    ethIsDeepWater = ETH_DEEP_WATER_LINES.includes(ethStrike);

    const triggers = [];
    if (btcChange24h <= -2.5) triggers.push(`BTC 24H ${btcChange24h.toFixed(2)}%`);
    if (ethChange24h <= -2.5) triggers.push(`ETH 24H ${ethChange24h.toFixed(2)}%`);
    if (btcNearDeepWater) triggers.push(`BTC 現價逼近 $52,650 深水線 5% 內`);
    if (ethNearDeepWater) triggers.push(`ETH 現價逼近 ${fmtUsdText('ETH', activeEthDeepWater)} 深水線 5% 內`);

    reasonText = `觸發條件：${triggers.join('、')}。急跌超賣區隱含波動率（IV）飆高、雙幣低買年化 APR 最肥，且已進入理想接幣區間，目標價對齊核心補倉防線（BTC ${fmtUsdText('BTC', btcStrike)}、ETH ${ethDeepLineLabel}），動用剩餘缺口資金的 100% 積極賺息並準備接幣。`;
  } else {
    regimeId = 'range_yield';
    regimeLabel = '震盪賺息模式';
    regimeBadge = '震盪／反彈緩漲區';
    deployRatio = 0.8;

    const rawBtcFloor = Math.floor(Number((btcSpot * 0.955).toFixed(4)) / 100) * 100;
    btcStrike = rawBtcFloor > 0 && rawBtcFloor < btcSpot ? rawBtcFloor : Math.round(btcSpot * 0.955);

    const rawEthFloor = Math.floor(Number((ethSpot * 0.945).toFixed(4)) / 10) * 10;
    ethSupportStrike =
      rawEthFloor > 0 && rawEthFloor < ethSpot ? rawEthFloor : roundPrice('ETH', ethSpot * 0.945);

    canSwitchEthToDeepWater =
      ethSupportStrike > 1558 && ethSpot > 1558 && !isEthDeepWaterLineFilled(1558, ethSpot, portfolio);
    ethStrike = ethUseDeepWater && canSwitchEthToDeepWater ? 1558 : ethSupportStrike;
    ethIsDeepWater = ethStrike === 1558;

    const macroText = nextMacro
      ? `下一個重大總經事件「${nextMacro.title}」尚有 ${nextMacro.hoursAway.toFixed(1)} 小時（> 24H 綠燈）`
      : '近期無 24H 內重大總經數據衝擊';
    reasonText = `${macroText}，且 BTC (${btcChange24h >= 0 ? '+' : ''}${btcChange24h.toFixed(2)}%)、ETH (${ethChange24h >= 0 ? '+' : ''}${ethChange24h.toFixed(2)}%) 走勢穩健。採支撐區折價（BTC -4.5% 取百位整數 ${fmtUsdText('BTC', btcStrike)}、ETH ${ethIsDeepWater ? '已手動切換至 $1,558 深水檔' : `-5.5% 取十位整數 ${fmtUsdText('ETH', ethStrike)}`}）安穩賺取 8H 利息，動用缺口資金的 80%（保留 20% 機動緩衝）。`;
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

  const totalAllocatedUsd = round2(btcPrincipalUsd + ethPrincipalUsd);
  const remainingCashAfterUsd = round2(Math.max(0, liveAvailableCash - totalAllocatedUsd));

  if (deployableCashCap <= 0 && rawTotalAlloc > 0) {
    reasonText += ` 注意：目前幣安可用現金未高於 $${DCA_RESERVE_USD} 日常定投保留門檻，本輪建議暫停投入。`;
  } else if (isCashCapped) {
    reasonText += ` 資金保護生效：已依幣安可用現金扣除 $${DCA_RESERVE_USD} U 定投保留金後的可動用上限等比例縮放配置。`;
  }

  const btcDiscountPct = btcSpot > 0 && btcStrike > 0 ? round2(((btcSpot - btcStrike) / btcSpot) * 100) : 0;
  const ethDiscountPct = ethSpot > 0 && ethStrike > 0 ? round2(((ethSpot - ethStrike) / ethSpot) * 100) : 0;

  return {
    evaluatedAt: new Date(safeNow).toISOString(),
    windowId: slot.slotId,
    roundLabel: slot.roundLabel,
    nextNodeLabel: slot.nextNodeLabel,
    priceSource,
    regimeId,
    regimeLabel,
    regimeBadge,
    deployRatioPct: Math.round(deployRatio * 100),
    liveAvailableCash: round2(liveAvailableCash),
    dcaReserveUsd: DCA_RESERVE_USD,
    deployableCashCap,
    totalAllocatedUsd,
    remainingCashAfterUsd,
    isCashCapped,
    nextMacro: nextMacro
      ? {
          id: nextMacro.id,
          title: nextMacro.title,
          level: nextMacro.level,
          hoursAway: round2(nextMacro.hoursAway),
          isWithin24h: nextMacro.isWithin24h,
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
      BTC: {
        symbol: 'BTC',
        spot: btcSpot,
        change24h: round2(btcChange24h),
        gapQty: btcGapQty,
        gapUsdAtStrike: round2(btcGapUsdAtStrike),
        rawTargetUsd: round2(rawBtcAlloc),
        principalUsd: btcPrincipalUsd,
        strikePrice: btcStrike,
        discountPct: btcDiscountPct,
        isDeepWater: btcIsDeepWater,
        suggestedAprPct: getSuggestedApr('BTC', btcDiscountPct, btcIsDeepWater),
      },
      ETH: {
        symbol: 'ETH',
        spot: ethSpot,
        change24h: round2(ethChange24h),
        gapQty: ethGapQty,
        gapUsdAtStrike: round2(ethGapUsdAtStrike),
        rawTargetUsd: round2(rawEthAlloc),
        principalUsd: ethPrincipalUsd,
        strikePrice: ethStrike,
        discountPct: ethDiscountPct,
        isDeepWater: ethIsDeepWater,
        suggestedAprPct: getSuggestedApr('ETH', ethDiscountPct, ethIsDeepWater),
      },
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
    aprPct: TIER_META.balanced.defaultApr[sym],
    autoSyncToPortfolio: true,
  };
}

export function createDefaultAutoDecisionState() {
  return {
    notifyEnabled: true,
    ethUseDeepWater: false,
    lastEvaluatedWindow: '',
    lastEvaluatedAt: '',
    lastNotifiedPreWindow: '',
    lastNotifiedRolloverWindow: '',
    recommendation: null,
  };
}

export function createDefaultDualInvestState() {
  return {
    schemaVersion: 2,
    btc: createDefaultCoinConfig('BTC'),
    eth: createDefaultCoinConfig('ETH'),
    records: [],
    autoDecision: createDefaultAutoDecisionState(),
  };
}

function normalizeCoinConfig(raw, sym) {
  const def = createDefaultCoinConfig(sym);
  if (!raw || typeof raw !== 'object') return def;
  const validTiers = new Set(['conservative', 'balanced', 'aggressive', 'deepwater', 'custom']);
  const targetPrice = Number(raw.targetPrice);
  const aprPct = Number(raw.aprPct);
  return {
    enabled: raw.enabled !== false,
    principalMode: raw.principalMode === 'custom' ? 'custom' : 'pending',
    customPrincipalUsd:
      raw.customPrincipalUsd === '' || raw.customPrincipalUsd === undefined || raw.customPrincipalUsd === null
        ? ''
        : String(raw.customPrincipalUsd),
    tier: validTiers.has(raw.tier) ? raw.tier : def.tier,
    targetPrice: Number.isFinite(targetPrice) && targetPrice > 0 ? targetPrice : 0,
    aprPct: Number.isFinite(aprPct) && aprPct >= 0 ? aprPct : def.aprPct,
    autoSyncToPortfolio: raw.autoSyncToPortfolio !== false,
  };
}

function normalizeDualInvestRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  const outcome = rec.outcome === 'interest' || rec.outcome === 'exercised' ? rec.outcome : 'open';
  const principalUsd = Number(rec.principalUsd);
  const targetPrice = Number(rec.targetPrice);
  const aprPct = Number(rec.aprPct);
  if (!Number.isFinite(principalUsd) || principalUsd <= 0) return null;
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const earnedInterestUsd = Number(rec.earnedInterestUsd);
  const acquiredQty = Number(rec.acquiredQty);
  const effectiveEntryPrice = Number(rec.effectiveEntryPrice);

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `di-${sym.toLowerCase()}-${Date.now()}`,
    symbol: sym,
    nodeLabel: typeof rec.nodeLabel === 'string' && rec.nodeLabel ? rec.nodeLabel : '',
    roundLabel: typeof rec.roundLabel === 'string' ? rec.roundLabel : '',
    openedAt: typeof rec.openedAt === 'string' ? rec.openedAt : new Date().toISOString(),
    settledAt: typeof rec.settledAt === 'string' ? rec.settledAt : '',
    dateKey:
      typeof rec.dateKey === 'string' && rec.dateKey
        ? rec.dateKey
        : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }),
    outcome,
    principalUsd: round2(principalUsd),
    targetPrice,
    aprPct: Number.isFinite(aprPct) && aprPct >= 0 ? aprPct : 0,
    earnedInterestUsd: Number.isFinite(earnedInterestUsd) && earnedInterestUsd >= 0 ? earnedInterestUsd : 0,
    acquiredQty: Number.isFinite(acquiredQty) && acquiredQty >= 0 ? acquiredQty : 0,
    effectiveEntryPrice:
      Number.isFinite(effectiveEntryPrice) && effectiveEntryPrice >= 0 ? effectiveEntryPrice : 0,
    syncedToPortfolio: Boolean(rec.syncedToPortfolio),
    portfolioSyncRefId: rec.portfolioSyncRefId ? String(rec.portfolioSyncRefId) : null,
    note: typeof rec.note === 'string' ? rec.note : '',
  };
}

function normalizeAutoDecisionState(raw) {
  const def = createDefaultAutoDecisionState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  return {
    notifyEnabled: raw.notifyEnabled !== false,
    ethUseDeepWater: Boolean(raw.ethUseDeepWater),
    lastEvaluatedWindow:
      typeof raw.lastEvaluatedWindow === 'string' ? raw.lastEvaluatedWindow : '',
    lastEvaluatedAt: typeof raw.lastEvaluatedAt === 'string' ? raw.lastEvaluatedAt : '',
    lastNotifiedPreWindow:
      typeof raw.lastNotifiedPreWindow === 'string' ? raw.lastNotifiedPreWindow : '',
    lastNotifiedRolloverWindow:
      typeof raw.lastNotifiedRolloverWindow === 'string' ? raw.lastNotifiedRolloverWindow : '',
    recommendation:
      raw.recommendation && typeof raw.recommendation === 'object' ? raw.recommendation : null,
  };
}

export function normalizeDualInvestState(raw) {
  const def = createDefaultDualInvestState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const records = Array.isArray(raw.records)
    ? raw.records.map(normalizeDualInvestRecord).filter(Boolean).slice(0, RECORDS_CAP)
    : [];
  return {
    schemaVersion: 2,
    btc: normalizeCoinConfig(raw.btc, 'BTC'),
    eth: normalizeCoinConfig(raw.eth, 'ETH'),
    records,
    autoDecision: normalizeAutoDecisionState(raw.autoDecision),
  };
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

export function trigger8hRolloverNotification({ title, body }) {
  if (typeof window === 'undefined') {
    return { delivered: false, method: 'banner' };
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        tag: 'cws-8h-dual-invest-rollover',
        renotify: true,
      });
      return { delivered: true, method: 'browser' };
    } catch {
      // Mobile browsers may reject `new Notification()` without SW; fall back to banner
    }
  }
  return { delivered: false, method: 'banner' };
}
