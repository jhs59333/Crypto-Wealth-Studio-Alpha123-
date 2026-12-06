import { COINS_CONFIG, RADAR_EVENTS } from '../data/marketSnapshot.js';
import {
  CST_OFFSET_MS,
  computeDailyDualDecision,
  getDailySettlementSlot,
  isLivePriceSource,
} from './dualInvestEngine.js';
import { buildDailyDcaPreview } from './portfolioStore.js';

function getTaipeiDateKey(nowMs = Date.now()) {
  const safe = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  return new Date(safe + CST_OFFSET_MS).toISOString().slice(0, 10);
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
  nowMs = Date.now(),
  privacyMode = false,
} = {}) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const todayKey = getTaipeiDateKey(safeNow);
  const slot = getDailySettlementSlot(safeNow);
  const actions = [];

  const records = Array.isArray(dualState?.records) ? dualState.records : [];
  const openRecords = records.filter((r) => r && r.outcome === 'open');
  const overdueDual = openRecords.filter((r) => {
    const settleMs = Date.parse(r.settlementTime || '');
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
    if (livePrice <= Number(order.limitPrice || 0)) {
      const limitCost = Number(order.limitPrice) * Number(order.qty);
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
      if (!tranche || !(Number(tranche.targetPrice) > 0) || !(Number(tranche.sellPct) > 0)) continue;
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
      openRecords,
      allRecords: records,
    });
    const activeCoins = ['BTC', 'ETH'].filter((sym) => {
      const c = autoDecision?.coins?.[sym];
      return c && !c.isSkipped && Number(c.orderUsd || 0) >= 10;
    });
    if (activeCoins.length > 0) {
      const inGolden = slot.entryWindow?.id === 'golden' || slot.entryWindow?.id === 'cutoff_soon';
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
          ? `${activeCoins.join('/')} 系統已計算好安全折扣刻度與 40/60 分層金額`
          : `系統建議：${strikeSummary}（點擊一鍵帶入）`,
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

  return actions;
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
