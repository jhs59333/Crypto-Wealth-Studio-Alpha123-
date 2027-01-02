import { COINS_CONFIG, RADAR_EVENTS } from '../data/marketSnapshot.js';
import {
  CST_OFFSET_MS,
  classifyMacroEventTier,
  computeDailyDualDecision,
  evaluateMacroLockWindow,
  getDailySettlementSlot,
  getOpenDualInvestSummary,
  isLivePriceSource,
  parseSettlementTimeMs,
} from './dualInvestEngine.js';
import { buildDailyDcaPreview } from './portfolioStore.js';

const MS_PER_DAY = 86400_000;

function resolveSafeNowMs(nowMs) {
  if (nowMs === null || nowMs === undefined || nowMs === '') return Date.now();
  const n = Number(nowMs);
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

function getTaipeiDateKey(nowMs = Date.now()) {
  const safe = resolveSafeNowMs(nowMs);
  return new Date(safe + CST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Pure guard checking whether at least one Tier-1 macro catalyst (FOMC/NFP/CPI/PCE/PPI)
 * is scheduled inside (nowMs, nowMs + horizonDays * 86400_000].
 */
export function evaluateMacroCalendarStaleness(
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
  horizonDays = 14
) {
  const safeNow = resolveSafeNowMs(nowMs);
  const safeHorizonDays =
    Number.isFinite(Number(horizonDays)) && Number(horizonDays) > 0 ? Number(horizonDays) : 14;
  const horizonEndMs = safeNow + safeHorizonDays * MS_PER_DAY;
  const list = Array.isArray(radarEvents) ? radarEvents : [];

  const upcomingTier1 = [];
  for (const ev of list) {
    if (classifyMacroEventTier(ev) !== 1) continue;
    const evMs = Date.parse(ev?.targetIso || '');
    if (!Number.isFinite(evMs)) continue;
    if (evMs > safeNow && evMs <= horizonEndMs) {
      upcomingTier1.push({ ev, evMs });
    }
  }

  upcomingTier1.sort((a, b) => a.evMs - b.evMs);
  const upcomingTier1Count = upcomingTier1.length;
  const isStale = upcomingTier1Count === 0;
  const first = upcomingTier1[0] || null;
  const nearestTier1 = first ? { ...first.ev, evMs: first.evMs } : null;
  const daysUntilNext = first ? Number(((first.evMs - safeNow) / MS_PER_DAY).toFixed(2)) : null;

  const message = isStale
    ? `未來 ${safeHorizonDays} 天內無任何 Tier-1 總經催化劑（FOMC/NFP/CPI/PCE/PPI），請更新 marketSnapshot.js 總經行事曆，以免雙幣 0% 宏觀鎖定失效。`
    : `未來 ${safeHorizonDays} 天內已排程 ${upcomingTier1Count} 筆 Tier-1 總經事件（最近：${nearestTier1.title}，約 ${daysUntilNext} 天後）。`;

  return {
    isStale,
    upcomingTier1Count,
    nearestTier1,
    daysUntilNext,
    message,
  };
}

/**
 * Pure deterministic Daily Autopilot action detector across all cockpit workflows.
 * Strictly obeys AGENTS.md: 6 coins only, Dual Invest BTC/ETH 1D 16:00 CST only,
 * and zero-leak privacyMode formatting.
 */
export function buildDailyAutopilotActions({
  portfolio,
  dualState,
  prices,
  radarEvents = RADAR_EVENTS,
  alphaUnreadCount = 0,
  alphaLatestTitle = '',
  alphaAccounts = [],
  twapMap = {},
  marketSignals = null,
  derivatives = null,
  cycleRegime = null,
  nowMs = Date.now(),
  privacyMode = false,
} = {}) {
  const safeNow = resolveSafeNowMs(nowMs);
  const todayKey = getTaipeiDateKey(safeNow);
  const slot = getDailySettlementSlot(safeNow);
  const actions = [];

  const records = Array.isArray(dualState?.records) ? dualState.records : [];
  const openRecords = records.filter((r) => r && r.outcome === 'open');
  const overdueDual = openRecords.filter((r) => {
    const settleMs = parseSettlementTimeMs(r.settlementTime, r.dateKey);
    return Number.isFinite(settleMs) && settleMs <= safeNow;
  });

  if (overdueDual.length > 0) {
    const readyTwapCount = overdueDual.filter((r) => {
      const dateStr = String(r.dateKey || r.settlementTime || '').slice(0, 10).replace(/\//g, '-');
      const twapKey = `${String(r.symbol || '').toUpperCase()}:${dateStr}`;
      return Boolean(twapMap?.[twapKey]?.twapPrice);
    }).length;
    const labelCoins = [...new Set(overdueDual.map((r) => String(r.symbol || '').toUpperCase()))].join('/');
    actions.push({
      id: `dual-settle-${overdueDual.map((r) => r.id).join(',')}`,
      kind: 'dual_settlement_due',
      severity: 'high',
      title: `${overdueDual.length} 筆雙幣已過 16:00 CST 結算（${labelCoins}）`,
      detail:
        readyTwapCount > 0
          ? `15:30–16:00 TWAP 均價已預抓完成（${readyTwapCount}/${overdueDual.length} 筆可一鍵結算）`
          : '點擊前往雙幣看板自動驗證 15:30–16:00 CST 30m TWAP 並一鍵入帳',
      actionLabel: readyTwapCount > 0 ? '前往一鍵結算' : '前往雙幣結算',
      tab: 'overview',
      section: 'dual',
      payload: { count: overdueDual.length, readyTwapCount },
    });
  }

  // Deep-water orders hit by spot price
  const deepOrders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  const filledMap = portfolio?.realFilledOrderIds || {};
  for (const order of deepOrders) {
    if (!order || !order.id || filledMap[order.id]) continue;
    const sym = String(order.symbol || '').toUpperCase();
    const quote = prices?.[sym];
    const livePrice = Number(quote?.price || 0);
    if (!Number.isFinite(livePrice) || livePrice <= 0) continue;
    // Allow live ticks or valid prices to detect deep-water hit
    const limitPrice = Number(order.limitPrice);
    const qty = Number(order.qty);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !Number.isFinite(qty) || qty <= 0) {
      continue;
    }
    if (livePrice <= limitPrice) {
      const limitCost = limitPrice * qty;
      actions.push({
        id: `deep-hit-${order.id}`,
        kind: 'deep_water_hit',
        severity: 'high',
        title: `深水限價單已觸及：${order.label}`,
        detail: privacyMode
          ? `${sym} 現價已達掛單區間，可一鍵寫入持倉並扣減可用現金`
          : `${sym} 現價 $${livePrice.toLocaleString('en-US')} <= 掛單 $${Number(order.limitPrice).toLocaleString('en-US')}（約 $${limitCost.toFixed(2)} U）`,
        actionLabel: '確認成交入帳',
        tab: 'overview',
        section: 'orders',
        payload: { order },
      });
    }
  }

  // Take-profit ladder targets reached
  const tpPlans = portfolio?.takeProfitPlans || {};
  for (const sym of Object.keys(tpPlans)) {
    const held = Number(portfolio?.positions?.[sym]?.held || 0);
    if (!Number.isFinite(held) || held <= 0) continue;
    const livePrice = Number(prices?.[sym]?.price || 0);
    if (!Number.isFinite(livePrice) || livePrice <= 0) continue;
    const tranches = Array.isArray(tpPlans[sym]) ? tpPlans[sym] : [];
    for (const tranche of tranches) {
      if (!tranche || tranche.status === 'executed') continue;
      if (!(Number(tranche.targetPrice) > 0) || !(Number(tranche.sellPct) > 0)) continue;
      if (livePrice >= Number(tranche.targetPrice)) {
        actions.push({
          id: `tp-hit-${sym}-${tranche.id}`,
          kind: 'take_profit_hit',
          severity: 'medium',
          title: `止盈梯隊到價：${sym} ${tranche.label || '目標檔位'}`,
          detail: privacyMode
            ? `${sym} 已達設定止盈目標，可預填賣出比例 ${tranche.sellPct}%`
            : `${sym} 現價 $${livePrice.toLocaleString('en-US')} >= 目標 $${Number(tranche.targetPrice).toLocaleString('en-US')}（建議減倉 ${tranche.sellPct}%）`,
          actionLabel: '預填賣出單',
          tab: 'wealth',
          payload: { symbol: sym, tranche, livePrice, sellPct: Number(tranche.sellPct) },
        });
      }
    }
  }

  // Unread Binance Alpha official airdrop announcements
  if (Number(alphaUnreadCount) > 0) {
    actions.push({
      id: `alpha-unread-${todayKey}`,
      kind: 'alpha_airdrop_unread',
      severity: 'high',
      title: `有 ${alphaUnreadCount} 則未讀 Binance Alpha 空投／活動公告`,
      detail: alphaLatestTitle ? `最新：${alphaLatestTitle}` : '點擊查看官方公告並決定是否領取或備戰積分',
      actionLabel: '前往 Alpha 雷達',
      tab: 'alpha',
      payload: { unreadCount: alphaUnreadCount },
    });
  }

  // Daily dual-line DCA check-in
  const history = Array.isArray(portfolio?.tradeHistory) ? portfolio.tradeHistory : [];
  const dcaDoneToday = history.some((t) => t && t.type === 'dca' && String(t.dateKey || '') === todayKey);
  const dcaPreview = buildDailyDcaPreview(portfolio, prices);
  if (!dcaDoneToday && dcaPreview.executable) {
    const totalTodayUsd = dcaPreview.bBudget + dcaPreview.oBudget;
    actions.push({
      id: `dca-pending-${todayKey}`,
      kind: 'dca_pending',
      severity: 'medium',
      title: `今日 (${todayKey}) 雙線定投尚未入帳`,
      detail: privacyMode
        ? '可一鍵依設定權重買入並寫入幣安 / OKX 實盤持倉（支援無損撤銷）'
        : `預計扣款 $${totalTodayUsd.toFixed(2)} U（幣安 $${dcaPreview.bBudget.toFixed(2)} + OKX $${dcaPreview.oBudget.toFixed(2)}）`,
      actionLabel: '一鍵今日定投',
      tab: 'overview',
      section: 'orders',
      payload: { dateKey: todayKey, totalTodayUsd },
    });
  }

  // Dual investment golden / post-rollover entry window when no open order targets tomorrow's 16:00 slot
  const targetOpenExists = openRecords.some((r) => {
    const dk = String(r.dateKey || '').replace(/\//g, '-');
    return dk === slot.targetSettlementDateKey;
  });
  if (!targetOpenExists && !slot.isBeforeToday16) {
    const autoDecision = computeDailyDualDecision({
      prices: prices || {},
      portfolio,
      radarEvents,
      nowMs: safeNow,
      ethUseDeepWater: Boolean(dualState?.autoDecision?.ethUseDeepWater),
      allowTier1DeepOverride: Boolean(dualState?.autoDecision?.allowTier1DeepOverride),
      allowLowGapDeepOverride: Boolean(dualState?.autoDecision?.allowLowGapDeepOverride),
      yieldDefenseEnabled: dualState?.autoDecision?.yieldDefenseEnabled !== false,
      yieldDefenseCapBySym: dualState?.autoDecision?.yieldDefenseCapBySym,
      openRecords,
      allRecords: records,
      marketSignals,
      derivatives,
    });
    const activeCoins = ['BTC', 'ETH'].filter((sym) => {
      const c = autoDecision?.coins?.[sym];
      return c && !c.isSkipped && Number(c.principalUsd ?? c.orderUsd ?? 0) >= 10;
    });
    if (activeCoins.length > 0) {
      const inGolden = slot.entryWindow?.id === 'golden' || slot.entryWindow?.id === 'cutoff_soon';
      const trendLabel = autoDecision?.marketTrend16h?.shortLabel || '中性';
      const strikeSummary = activeCoins
        .map((sym) => `${sym} $${Number(autoDecision.coins[sym].strikePrice).toLocaleString('en-US')}`)
        .join(' / ');
      actions.push({
        id: `dual-entry-${slot.targetSettlementDateKey}-${inGolden ? 'golden' : 'ready'}`,
        kind: 'dual_golden_window',
        severity: inGolden ? 'medium' : 'low',
        title: inGolden
          ? `16:00 雙幣黃金下單窗進行中（${slot.targetSettlementLabel}）`
          : `明日 16:00 CST 雙幣新輪次待檢視`,
        detail: privacyMode
          ? `16:00→16:00 趨勢偏「${trendLabel}」｜${activeCoins.join('/')} 已算好安全折扣刻度與 40/60 分層`
          : `16:00→16:00 趨勢「${trendLabel}」｜建議：${strikeSummary}（點擊一鍵帶入）`,
        actionLabel: '檢視建議點位',
        tab: 'overview',
        section: 'dual',
        payload: {
          settlementDateKey: slot.targetSettlementDateKey,
          coins: activeCoins,
        },
      });
    }
  }

  // Alpha multi-account daily log reminder (only if user tracks accounts and has at least one unlogged today with past pattern)
  if (Array.isArray(alphaAccounts) && alphaAccounts.length > 0) {
    const unlogged = alphaAccounts.filter((acc) => {
      if (!acc || !acc.entries) return false;
      return !acc.entries[todayKey] && Object.keys(acc.entries).length > 0;
    });
    if (unlogged.length > 0) {
      actions.push({
        id: `alpha-checkin-${todayKey}`,
        kind: 'alpha_checkin_pending',
        severity: 'low',
        title: `${unlogged.length} 個 Alpha 帳號今日尚未打卡刷分`,
        detail: '可前往 Alpha 記帳頁使用「一鍵沿用昨日配置打卡」快速入帳',
        actionLabel: '前往一鍵打卡',
        tab: 'alpha',
        payload: { count: unlogged.length },
      });
    }
  }

  // Tier-1 macro calendar 14-day staleness guard
  const macroStaleness = evaluateMacroCalendarStaleness(radarEvents, safeNow, 14);
  if (macroStaleness.isStale) {
    actions.push({
      id: 'macro-calendar-stale-14d',
      kind: 'macro_calendar_stale',
      severity: 'medium',
      title: '總經行事曆將近過期（未來 14 天無 Tier-1 事件）',
      detail: macroStaleness.message,
      actionLabel: '檢查行事曆同步',
      tab: 'overview',
      section: 'radar',
      payload: { horizonDays: 14, upcomingTier1Count: 0 },
    });
  }

  // 6-coin allocation drift / underweight gap advisory
  const defaultTargets = { BTC: 40, ETH: 25, ADA: 10, ONDO: 9, HBAR: 8, LINK: 8 };
  const targets = portfolio?.targetAllocation && typeof portfolio.targetAllocation === 'object'
    ? { ...defaultTargets, ...portfolio.targetAllocation }
    : defaultTargets;
  const coinValuations = {};
  let totalSpotValuation = 0;
  for (const c of COINS_CONFIG) {
    const sym = c.symbol;
    const held = Math.max(0, Number(portfolio?.positions?.[sym]?.held || 0));
    const px = Number(prices?.[sym]?.price || c.fallbackPrice || 0);
    const val = held * (px > 0 ? px : 0);
    coinValuations[sym] = val;
    totalSpotValuation += val;
  }
  if (totalSpotValuation > 0) {
    const underweight = COINS_CONFIG.map((c) => {
      const sym = c.symbol;
      const pos = portfolio?.positions?.[sym] || {};
      const held = Math.max(0, Number(pos.held || 0));
      const targetQty = Number(pos.target);
      const isHardTargetFilled =
        Number.isFinite(targetQty) && targetQty > 0 && held >= targetQty * 0.999;
      const targetPct = Math.max(0, Number(targets[sym] ?? 0));
      const actualPct = (coinValuations[sym] / totalSpotValuation) * 100;
      return {
        symbol: sym,
        exchange: c.exchange,
        targetPct,
        actualPct,
        isHardTargetFilled,
        driftPct: Number((targetPct - actualPct).toFixed(1)),
      };
    })
      .filter((x) => !x.isHardTargetFilled && x.driftPct >= 4)
      .sort((a, b) => b.driftPct - a.driftPct);

    if (underweight.length > 0) {
      const topList = underweight.slice(0, 3);
      const topSyms = topList.map((x) => x.symbol).join(' / ');
      const topLeader = topList[0];
      actions.push({
        id: `allocation-drift-${todayKey}`,
        kind: 'allocation_drift',
        severity: 'low',
        title: `低配缺口提醒：${topSyms} 低於目標配置`,
        detail: privacyMode
          ? `${topSyms} 目前佔比低於目標 ≥4%，建議前往依各交易所缺口微調雙線定投權重（僅買不賣）`
          : `${topLeader.symbol}（${topLeader.exchange}）實際 ${topLeader.actualPct.toFixed(1)}% vs 目標 ${topLeader.targetPct.toFixed(0)}%（低配 ${topLeader.driftPct.toFixed(1)}%），建議前往依各交易所缺口微調定投權重`,
        actionLabel: '前往微調定投權重',
        tab: 'wealth',
        payload: { underweight },
      });
    }
  }

  // Bear-to-Bull cycle switch advisory (WWI bull phase × BTC above weekly 20W/21W BMSB)
  if (cycleRegime?.isBullTransitionConfirmed) {
    const upperLabel = Number.isFinite(Number(cycleRegime.bmsbUpper))
      ? `$${Math.round(Number(cycleRegime.bmsbUpper)).toLocaleString('en-US')}`
      : '週線支撐帶';
    const wwiStr = Number.isFinite(Number(cycleRegime.wwiValue))
      ? Number(cycleRegime.wwiValue).toFixed(3)
      : '—';
    actions.push({
      id: 'cycle-switch-bmsb-wwi',
      kind: 'cycle_switch_bull',
      severity: 'medium',
      title: '週期切換訊號：BTC 站上 20W/21W 牛熊支撐帶 × WWI 牛市段',
      detail: privacyMode
        ? 'BTC 已確認站上週線牛熊支撐帶且進入 WWI 牛市段，雙幣 BSM 保守係數已由 1.35 自動放寬至 1.10'
        : `BTC 已站上週線支撐帶上緣（${upperLabel}）且 WWI = ${wwiStr}（牛市段），雙幣 BSM 左尾係數已放寬 1.35 → 1.10`,
      actionLabel: '檢視週線支撐帶',
      tab: 'market',
      section: 'kline',
      payload: { cycleRegime },
    });
  }

  return actions;
}

/**
 * Computes today's 3-step 60-second daily wealth ritual progress:
 * (1) Daily DCA done or paused due to 100% full targets, (2) Alpha check-in done, (3) 16:00 Dual Invest handled.
 */
export function computeDailyRitualProgress({
  portfolio,
  dualState,
  alphaAccounts = [],
  prices = {},
  radarEvents = RADAR_EVENTS,
  nowMs = Date.now(),
} = {}) {
  const safeNow = resolveSafeNowMs(nowMs);
  const todayKey = getTaipeiDateKey(safeNow);
  const slot = getDailySettlementSlot(safeNow);

  const tradeHistory = Array.isArray(portfolio?.tradeHistory) ? portfolio.tradeHistory : [];
  const dcaDoneToday = tradeHistory.some((t) => {
    if (!t || t.type !== 'dca') return false;
    const dk = String(t.dateKey || '').replace(/\//g, '-');
    if (dk === todayKey) return true;
    const ts = Date.parse(t.timestamp || '');
    return Number.isFinite(ts) && getTaipeiDateKey(ts) === todayKey;
  });
  const openLockedUsd = getOpenDualInvestSummary(dualState?.records).openLockedUsd;
  const dcaPreview = buildDailyDcaPreview(portfolio, prices || {}, { openLockedUsd });
  const dcaDone = dcaDoneToday || (Boolean(portfolio?.gapAwareDca) && !dcaPreview.executable);

  const trackedAccounts = Array.isArray(alphaAccounts)
    ? alphaAccounts.filter((acc) => acc && acc.entries && Object.keys(acc.entries).length > 0)
    : [];
  const alphaDone =
    trackedAccounts.length === 0 || trackedAccounts.every((acc) => Boolean(acc.entries[todayKey]));

  const records = Array.isArray(dualState?.records) ? dualState.records : [];
  const openRecords = records.filter((r) => r && r.outcome === 'open');
  const hasOverdueDual = openRecords.some((r) => {
    const settleMs = parseSettlementTimeMs(r.settlementTime, r.dateKey);
    return Number.isFinite(settleMs) && settleMs <= safeNow;
  });
  const targetOpenExists = openRecords.some((r) => {
    const dk = String(r.dateKey || '').replace(/\//g, '-');
    return dk === slot.targetSettlementDateKey;
  });
  const todayOpenExists = openRecords.some((r) => {
    const dk = String(r.dateKey || '').replace(/\//g, '-');
    return dk === todayKey;
  });
  const macroLock = evaluateMacroLockWindow(radarEvents, slot, safeNow);
  const dualDone =
    !hasOverdueDual &&
    (targetOpenExists ||
      (slot.isBeforeToday16 && todayOpenExists) ||
      Boolean(macroLock?.currentRoundTier1));

  const items = [
    { id: 'dca', label: '今日定投', done: dcaDone, actionKind: 'dca_pending' },
    { id: 'alpha', label: 'Alpha 打卡', done: alphaDone, actionKind: 'alpha_checkin_pending' },
    { id: 'dual', label: '16:00 雙幣', done: dualDone, actionKind: 'dual_golden_window' },
  ];
  const completedCount = items.filter((it) => it.done).length;

  return {
    completedCount,
    totalCount: items.length,
    allDone: completedCount === items.length,
    todayKey,
    items,
  };
}

/**
 * Formats a concise human status string summarizing macro quote source readiness for diagnostics.
 */
export function countLivePriceCoins(prices) {
  let count = 0;
  for (const c of COINS_CONFIG) {
    if (isLivePriceSource(prices?.[c.symbol]?.source)) {
      count += 1;
    }
  }
  return count;
}
