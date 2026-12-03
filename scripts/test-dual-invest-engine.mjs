import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import { RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';
import {
  DAYS_PER_YEAR,
  DEFAULT_REFERENCE_APR,
  MIN_ORDER_USD,
  PRE_ROLLOVER_NOTIFY_MS,
  applyDualSettlementToPortfolio,
  claimNotificationSlot,
  computeDailyDualDecision,
  createDefaultDualInvestState,
  floorToTick,
  getDailySettlementSlot,
  getNextMajorMacroEvent,
  isLivePriceSource,
  normalizeDualInvestState,
  resetSessionNotificationClaims,
  settleDualInvestRecord,
} from '../src/utils/dualInvestEngine.js';
import { applyCloudSyncData, collectLocalSyncPayload } from '../src/utils/gistSync.js';

test('Daily 16:00 CST settlement engine distinguishes subscribable 1D date vs active countdown & 15:50 reminder', () => {
  // Before 16:00 CST: 2026-12-03 12:15 CST
  const morning = getDailySettlementSlot(Date.parse('2026-12-03T12:15:00+08:00'));
  assert.equal(morning.isBeforeToday16, true);
  assert.equal(morning.cycleDateKey, '2026-12-03');
  assert.equal(morning.activeNodeLabel, '2026-12-03 16:00 CST');
  assert.equal(morning.activeRemainingMs, (3 * 3600 + 45 * 60) * 1000);
  assert.equal(morning.targetSettlementDateKey, '2026-12-04');
  assert.equal(morning.targetSettlementDisplay, '2026-12-04 16:00 CST · 1 天期');

  // 15:50:00 CST -> exact 10-min pre-rollover trigger
  const pre1550 = getDailySettlementSlot(Date.parse('2026-12-03T15:50:00+08:00'));
  assert.equal(pre1550.cycleDateKey, '2026-12-03');
  assert.equal(pre1550.activeRemainingMs, PRE_ROLLOVER_NOTIFY_MS);

  // Crossed 16:00:00 CST -> cycleDateKey flips to next day
  const after1600 = getDailySettlementSlot(Date.parse('2026-12-03T16:00:05+08:00'));
  assert.equal(after1600.isBeforeToday16, false);
  assert.equal(after1600.cycleDateKey, '2026-12-04');
  assert.equal(after1600.targetSettlementDateKey, '2026-12-04');

  // Year-end rollover boundary
  const yearEnd = getDailySettlementSlot(Date.parse('2026-12-31T18:00:00+08:00'));
  assert.equal(yearEnd.cycleDateKey, '2027-01-01');
  assert.equal(yearEnd.targetSettlementDateKey, '2027-01-01');
});

test('Case 1: 12/3 12:15 subscribing 12/4 16:00 vs 12/4 21:30 NFP keeps normal regime + shows next-round warning', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-03T12:15:00+08:00');
  const prices = {
    BTC: { price: 60600, change24h: 1.5, source: 'ws' },
    ETH: { price: 1686, change24h: 1.2, source: 'ws' },
  };

  const res = computeDailyDualDecision({ prices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(res.settlementLabel, '2026-12-04 16:00 CST');
  assert.equal(res.regimeId, 'range_yield');
  assert.equal(res.deployRatioPct, 80);
  assert.equal(res.isCurrentRoundMacroAlert, false);
  assert.ok(res.nextRoundMacroWarning, 'must emit next-round warning for 12/4 21:30 NFP');
  assert.ok(res.nextRoundMacroWarning.message.includes('下一輪（明日 16:00 起）將跨過'));
  assert.ok(res.nextRoundMacroWarning.message.includes('非農'));

  // Strikes aligned to $250 / $5 ticks and strictly < spot
  assert.equal(res.coins.BTC.strikePrice, floorToTick(60600 * 0.982, 250)); // 59500
  assert.equal(res.coins.BTC.strikePrice % 250, 0);
  assert.ok(res.coins.BTC.strikePrice < 60600);
  assert.equal(res.coins.ETH.strikePrice, floorToTick(1686 * 0.985, 5)); // 1660
  assert.equal(res.coins.ETH.strikePrice % 5, 0);
  assert.ok(res.coins.ETH.strikePrice < 1686);
  assert.equal(res.coins.BTC.suggestedAprPct, DEFAULT_REFERENCE_APR);
});

test('Case 2: 12/4 16:05 subscribing 12/5 16:00 vs 12/4 21:30 NFP triggers high-vol alert & 40%–50% deploy ratio', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-04T16:05:00+08:00');
  const prices = {
    BTC: { price: 60600, change24h: 1.5, source: 'ws' },
    ETH: { price: 1686, change24h: 1.2, source: 'ws' },
  };

  const res = computeDailyDualDecision({ prices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(res.settlementLabel, '2026-12-05 16:00 CST');
  assert.equal(res.regimeId, 'event_alert');
  assert.equal(res.isCurrentRoundMacroAlert, true);
  assert.equal(res.nextRoundMacroWarning, null);
  assert.ok(res.deployRatioPct >= 40 && res.deployRatioPct <= 50);

  // BTC: floorToTick(60600 * 0.965, 250) = 58250 (>= 52650, multiple of 250)
  assert.equal(res.coins.BTC.strikePrice, 58250);
  assert.equal(res.coins.BTC.strikePrice % 250, 0);
  // ETH: aligned to <= $1,558 on $5 tick -> $1,555
  assert.equal(res.coins.ETH.strikePrice, 1555);
  assert.equal(res.coins.ETH.strikePrice % 5, 0);
  assert.ok(res.coins.ETH.strikePrice <= 1558);
  assert.ok(res.remainingCashAfterUsd >= 600);

  // Exact +2H buffer boundary check: event at 12/5 18:00 triggers Scenario A; 12/5 18:01 triggers Scenario B
  const boundaryEvents = (iso) => [
    { id: 'us-cpi-test', title: '美國 CPI', targetIso: iso, level: '一級通膨催化劑' },
  ];
  const at1800 = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: boundaryEvents('2026-12-05T18:00:00+08:00'),
    nowMs,
  });
  assert.equal(at1800.regimeId, 'event_alert');

  const at1801 = computeDailyDualDecision({
    prices,
    portfolio,
    radarEvents: boundaryEvents('2026-12-05T18:01:00+08:00'),
    nowMs,
  });
  assert.equal(at1801.regimeId, 'range_yield');
  assert.ok(at1801.nextRoundMacroWarning);
});

test('Oversold dip & spot-below-deepwater guardrails always produce valid < spot ticks', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');

  // 24H <= -2.5% -> 100% deploy ratio, tight ticks
  const dipPrices = {
    BTC: { price: 59300, change24h: -3.1, source: 'ws' },
    ETH: { price: 1652, change24h: -2.6, source: 'ws' },
  };
  const resDip = computeDailyDualDecision({ prices: dipPrices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resDip.regimeId, 'oversold_dip');
  assert.equal(resDip.deployRatioPct, 100);
  assert.equal(resDip.coins.BTC.strikePrice, floorToTick(59300 * 0.99, 250)); // 58500
  assert.equal(resDip.coins.ETH.strikePrice, floorToTick(1652 * 0.988, 5)); // 1630
  assert.equal(resDip.coins.BTC.strikePrice % 250, 0);
  assert.equal(resDip.coins.ETH.strikePrice % 5, 0);

  // Spot already dropped below BTC $52,650 & ETH $1,558 during macro alert
  const crashPrices = {
    BTC: { price: 51200, change24h: -5.0, source: 'ws' },
    ETH: { price: 1480, change24h: -6.0, source: 'ws' },
  };
  const nfpNow = Date.parse('2026-12-04T16:05:00+08:00');
  const resCrash = computeDailyDualDecision({ prices: crashPrices, portfolio, radarEvents: RADAR_EVENTS, nowMs: nfpNow });
  assert.equal(resCrash.regimeId, 'event_alert');
  assert.ok(resCrash.coins.BTC.strikePrice < 51200, 'BTC strike must strictly be below spot');
  assert.equal(resCrash.coins.BTC.strikePrice % 250, 0);
  assert.ok(resCrash.coins.ETH.strikePrice < 1480, 'ETH strike must strictly be below spot');
  assert.ok(resCrash.coins.ETH.strikePrice <= 1360, 'ETH must cascade to <= $1,360');
  assert.equal(resCrash.coins.ETH.strikePrice % 5, 0);

  // Spot dropped below $1,160
  const deepCrash = {
    BTC: { price: 48000, change24h: -4.0, source: 'ws' },
    ETH: { price: 1120, change24h: -4.0, source: 'ws' },
  };
  const resDeepCrash = computeDailyDualDecision({ prices: deepCrash, portfolio, radarEvents: RADAR_EVENTS, nowMs: nfpNow });
  assert.ok(resDeepCrash.coins.ETH.strikePrice < 1120);
  assert.equal(resDeepCrash.coins.ETH.strikePrice % 5, 0);
});

test('Live available cash guardrail reserves >= $600 for DCA and skips sub-$10 allocations', () => {
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');
  const prices = {
    BTC: { price: 60600, change24h: 1.5, source: 'ws' },
    ETH: { price: 1686, change24h: 1.2, source: 'ws' },
  };

  // High cash (not hardcoded 2286)
  const richPortfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 5000 };
  const resRich = computeDailyDualDecision({ prices, portfolio: richPortfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resRich.liveAvailableCash, 5000);
  assert.equal(resRich.deployableCashCap, 4400);
  assert.equal(resRich.isCashCapped, false);

  // Tight cash: $615 -> cap $15 -> BTC gets ~$4.05 (< $10 min -> skipped), ETH gets ~$10.95 (>= $10)
  const tightMinPortfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 615 };
  const resTightMin = computeDailyDualDecision({ prices, portfolio: tightMinPortfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resTightMin.deployableCashCap, 15);
  assert.equal(resTightMin.coins.BTC.principalUsd, 0);
  assert.equal(resTightMin.coins.BTC.belowMinimum, true);
  assert.equal(resTightMin.coins.BTC.isSkipped, true);
  assert.ok(resTightMin.coins.BTC.skipReason.includes('現金保留給定投／本輪建議跳過'));
  assert.ok(resTightMin.coins.ETH.principalUsd >= MIN_ORDER_USD);
  assert.ok(resTightMin.remainingCashAfterUsd >= 600);

  // Below $600 reserve -> both skipped
  const lowCashPortfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 550 };
  const resLowCash = computeDailyDualDecision({ prices, portfolio: lowCashPortfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resLowCash.coins.BTC.principalUsd, 0);
  assert.equal(resLowCash.coins.ETH.principalUsd, 0);
  assert.equal(resLowCash.coins.BTC.isSkipped, true);
  assert.equal(resLowCash.coins.ETH.isSkipped, true);
  assert.equal(resLowCash.remainingCashAfterUsd, 550);
});

test('1-Day interest formula uses (APR / 100) * (1 / 365) with 150% default reference APR', () => {
  const portfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 5000 };
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');
  const prices = {
    BTC: { price: 60000, change24h: 0.5, source: 'ws' },
    ETH: { price: 1680, change24h: 0.5, source: 'ws' },
  };
  const res = computeDailyDualDecision({ prices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  const btc = res.coins.BTC;
  const expectedBtcInt = Math.round(btc.principalUsd * (150 / 100) * (1 / DAYS_PER_YEAR) * 100) / 100;
  assert.equal(btc.suggestedAprPct, 150);
  assert.equal(btc.estInterest1d, expectedBtcInt);
});

test('Case 3: Legacy 8H migration via normalizeDualInvestState and gistSync preserves historical interest & qty without NaN', () => {
  const legacy8hState = {
    schemaVersion: 2,
    btc: { tier: 'balanced', aprPct: 24, targetPrice: 57800 },
    eth: { tier: 'deepwater', aprPct: 6, targetPrice: 1558 },
    autoDecision: {
      notifyEnabled: true,
      lastEvaluatedWindow: '2026-12-02 08:00–16:00 CST',
      recommendation: {
        windowId: '2026-12-02 08:00–16:00 CST',
        regimeId: 'range_yield',
      },
    },
    records: [
      {
        id: 'legacy-1',
        symbol: 'BTC',
        windowSlot: '2026-12-01 08:00–16:00 CST',
        dateKey: '2026-12-01',
        outcome: 'interest',
        principalUsd: 500,
        targetPrice: 57500,
        aprPct: 35,
        earnedInterestUsd: 1.85,
        syncedToPortfolio: true,
      },
      {
        id: 'legacy-2',
        symbol: 'ETH',
        nodeLabel: '2026-12-02 00:00–08:00 CST',
        roundLabel: '00:00–08:00 CST',
        dateKey: '2026-12-02',
        outcome: 'exercised',
        principalUsd: 400,
        targetPrice: 1558,
        aprPct: 16,
        earnedInterestUsd: 0.058,
        acquiredQty: 0.25677664,
        effectiveEntryPrice: 1557.774,
      },
      {
        id: 'legacy-open-corrupt-interest',
        symbol: 'ETH',
        windowSlot: '2026-12-02 16:00–24:00 CST',
        dateKey: '2026-12-02',
        outcome: 'open',
        principalUsd: 300,
        targetPrice: 1600,
        aprPct: 45,
        earnedInterestUsd: 'NaN',
      },
    ],
  };

  const migrated = normalizeDualInvestState(legacy8hState);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.btc.aprPct, 150);
  assert.equal(migrated.eth.aprPct, 150);
  assert.equal(migrated.autoDecision.recommendation, null);
  assert.equal(migrated.autoDecision.lastEvaluatedSettlementDate, '');
  assert.equal(migrated.records.length, 3);

  const r1 = migrated.records[0];
  assert.equal(r1.migratedFrom8h, true);
  assert.equal(r1.earnedInterestUsd, 1.85);
  assert.ok(r1.settlementTime);
  assert.ok(Number.isFinite(r1.tenorDays) && r1.tenorDays > 0);

  const r2 = migrated.records[1];
  assert.equal(r2.migratedFrom8h, true);
  assert.equal(r2.acquiredQty, 0.25677664);

  const r3 = migrated.records[2];
  assert.ok(Number.isFinite(r3.earnedInterestUsd) && r3.earnedInterestUsd > 0, 'NaN interest must be repaired cleanly');

  // Verify gistSync applyCloudSyncData & collectLocalSyncPayload migrate legacy 8H state
  const memStore = new Map();
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };
  globalThis.window = { dispatchEvent: () => {} };
  try {
    applyCloudSyncData({
      updatedAt: '2026-12-03T10:00:00Z',
      data: {
        cws_v17_dual_invest: legacy8hState,
      },
    });
    const payload = collectLocalSyncPayload();
    assert.equal(payload.data.cws_v17_dual_invest.schemaVersion, 3);
    assert.equal(payload.data.cws_v17_dual_invest.records[0].earnedInterestUsd, 1.85);
    assert.equal(payload.data.cws_v17_dual_invest.records[1].acquiredQty, 0.25677664);
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWindow;
  }
});

test('Case 4 & SSR Verification: DualInvestmentPanel renders Case 1, Case 2, Privacy Mode, and tick multiples via Vite SSR', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx');
    const DualInvestmentPanel = mod.default;
    const portfolio = createDefaultPortfolioState();
    const prices = {
      BTC: { price: 60600, change24h: 1.5, source: 'ws' },
      ETH: { price: 1686, change24h: 1.2, source: 'ws' },
    };
    const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };

    // Case 1 SSR: 12/3 12:15 -> normal mode + next-round NFP warning
    const case1Html = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: false,
        currencyPrefs,
        radarEvents: RADAR_EVENTS,
        nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
      })
    );
    assert.ok(case1Html.includes('每日 16:00 雙幣自動決策看板'));
    assert.ok(case1Html.includes('2026-12-04 16:00 CST · 1 天期'));
    assert.ok(case1Html.includes('震盪／反彈常態模式'));
    assert.ok(case1Html.includes('下一輪（明日 16:00 起）將跨過'));
    assert.ok(case1Html.includes('$59,500'));
    assert.ok(case1Html.includes('$1,660.00'));
    assert.ok(case1Html.includes('每日 15:50 CST 換倉提醒：'));
    assert.ok(case1Html.includes('一鍵套用並記錄本輪申購'));

    // Case 2 SSR: 12/4 16:05 -> high-vol alert + 45% deploy ratio
    const case2Html = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: false,
        currencyPrefs,
        radarEvents: RADAR_EVENTS,
        nowMsOverride: Date.parse('2026-12-04T16:05:00+08:00'),
      })
    );
    assert.ok(case2Html.includes('2026-12-05 16:00 CST · 1 天期'));
    assert.ok(case2Html.includes('本輪跨重大數據警戒'));
    assert.ok(case2Html.includes('$58,250'));
    assert.ok(case2Html.includes('$1,555.00'));
    assert.ok(case2Html.includes('缺口動用比例 45%'));

    // Privacy Mode ON masks all user balances, principals, and gap quantities
    const privacyHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: true,
        currencyPrefs,
        radarEvents: RADAR_EVENTS,
        nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
      })
    );
    assert.ok(privacyHtml.includes('•••••'));
    assert.equal(privacyHtml.includes('2,286'), false, 'must mask binanceAvailableUsdt');
    assert.equal(privacyHtml.includes('637.17'), false, 'must mask ETH suggested principal');
    assert.equal(privacyHtml.includes('232.76'), false, 'must mask BTC suggested principal');
    assert.equal(privacyHtml.includes('0.00489'), false, 'must mask BTC gapQty');
    assert.equal(privacyHtml.includes('0.4798'), false, 'must mask ETH gapQty');
    assert.equal(privacyHtml.includes('$600'), false, 'must mask DCA reserve threshold');

    // Inject legacy 8H localStorage state and render DualInvestmentPanel + OverviewTab + App
    const memStore = new Map();
    memStore.set(
      'cws_v17_dual_invest',
      JSON.stringify({
        schemaVersion: 2,
        btc: { tier: 'balanced', aprPct: 24, targetPrice: 57800 },
        eth: { tier: 'deepwater', aprPct: 6, targetPrice: 1558 },
        records: [
          {
            id: 'legacy-ssr-1',
            symbol: 'BTC',
            windowSlot: '2026-12-01 08:00–16:00 CST',
            dateKey: '2026-12-01',
            outcome: 'interest',
            principalUsd: 500,
            targetPrice: 57500,
            aprPct: 35,
            earnedInterestUsd: 12.34,
          },
          {
            id: 'legacy-ssr-2',
            symbol: 'ETH',
            windowSlot: '2026-12-02 00:00–08:00 CST',
            dateKey: '2026-12-02',
            outcome: 'exercised',
            principalUsd: 400,
            targetPrice: 1558,
            aprPct: 16,
            earnedInterestUsd: 0.058,
            acquiredQty: 0.2568,
            effectiveEntryPrice: 1557.77,
          },
        ],
        autoDecision: {
          lastEvaluatedWindow: '2026-12-02 08:00–16:00 CST',
          recommendation: { windowId: '2026-12-02 08:00–16:00 CST' },
        },
      })
    );
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };
    try {
      const migratedHtml = renderToStaticMarkup(
        React.createElement(DualInvestmentPanel, {
          prices,
          portfolio,
          pendingOrdersSummary: {},
          excessAfterBinanceOrders: 1360,
          privacyMode: false,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
          nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
        })
      );
      assert.equal(migratedHtml.includes('NaN'), false, 'must never render NaN after 8H migration');
      assert.ok(migratedHtml.includes('12.34'), 'must preserve historical earnedInterestUsd');
      assert.ok(migratedHtml.includes('0.2568'), 'must preserve historical acquiredQty');
      assert.ok(migratedHtml.includes('8H 遷移'), 'must label migrated 8H records');

      const migratedPrivacyHtml = renderToStaticMarkup(
        React.createElement(DualInvestmentPanel, {
          prices,
          portfolio,
          pendingOrdersSummary: {},
          excessAfterBinanceOrders: 1360,
          privacyMode: true,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
          nowMsOverride: Date.parse('2026-12-03T12:15:00+08:00'),
        })
      );
      assert.equal(migratedPrivacyHtml.includes('12.34'), false, 'privacy mode must mask migrated interest');
      assert.equal(migratedPrivacyHtml.includes('0.2568'), false, 'privacy mode must mask migrated qty');

      const overviewMod = await vite.ssrLoadModule('/src/components/OverviewTab.jsx');
      const overviewHtml = renderToStaticMarkup(
        React.createElement(overviewMod.default, {
          prices,
          privacyMode: false,
          currencyPrefs,
          radarEvents: RADAR_EVENTS,
        })
      );
      assert.ok(overviewHtml.includes('16:00 雙幣低買 (BTC/ETH)'));

      const appMod = await vite.ssrLoadModule('/src/App.jsx');
      const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
      assert.ok(appHtml.includes('Crypto Wealth Studio'));
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});

test('Live price source & notification slot helpers remain intact', () => {
  assert.equal(isLivePriceSource('baseline'), false);
  assert.equal(isLivePriceSource('cached'), false);
  assert.equal(isLivePriceSource('ws'), true);
  assert.equal(isLivePriceSource('rest'), true);
  assert.equal(isLivePriceSource('okx-rest'), true);

  const nextMacro = getNextMajorMacroEvent(RADAR_EVENTS, Date.parse('2026-12-03T12:15:00+08:00'));
  assert.equal(nextMacro.id, 'us-nfp-nov');

  resetSessionNotificationClaims();
  assert.equal(claimNotificationSlot('rollover:2026-12-03'), true);
  assert.equal(claimNotificationSlot('rollover:2026-12-03'), false);
  assert.equal(claimNotificationSlot('pre:2026-12-03'), true);
  assert.equal(claimNotificationSlot('pre:2026-12-03'), false);
});

test('Legacy schema record missing windowSlot, settlementTime, and tenorDays still migrates as 8H without NaN', () => {
  const strippedLegacy = {
    schemaVersion: 2,
    records: [
      {
        id: 'legacy-stripped-1',
        symbol: 'BTC',
        dateKey: '2026/12/01',
        outcome: 'interest',
        principalUsd: 400,
        targetPrice: 57500,
        aprPct: 24,
        earnedInterestUsd: 2.15,
      },
      {
        id: 'legacy-stripped-open',
        symbol: 'ETH',
        dateKey: '2026-12-02',
        outcome: 'open',
        principalUsd: 300,
        targetPrice: 1555,
        aprPct: 30,
      },
    ],
  };

  const migrated = normalizeDualInvestState(strippedLegacy);
  assert.equal(migrated.records.length, 2);
  assert.equal(migrated.records[0].migratedFrom8h, true);
  assert.equal(migrated.records[0].dateKey, '2026-12-01');
  assert.equal(migrated.records[0].tenorDays, 8 / 24);
  assert.equal(migrated.records[0].earnedInterestUsd, 2.15);
  assert.ok(migrated.records[0].settlementTime);

  assert.equal(migrated.records[1].migratedFrom8h, true);
  assert.equal(migrated.records[1].tenorDays, 8 / 24);
  const expected8hInterest = Number((300 * (30 / 100) * (8 / 24 / DAYS_PER_YEAR)).toFixed(6));
  assert.equal(migrated.records[1].earnedInterestUsd, expected8hInterest);
});

test('Settlement & idempotent portfolio sync updates cash on interest and cash+holdings+avgPrice on exercised', () => {
  const basePortfolio = createDefaultPortfolioState();
  const initialCash = basePortfolio.binanceAvailableUsdt; // 2286
  const initialBtcHeld = basePortfolio.positions.BTC.held; // 0.0147
  const initialBtcAvg = basePortfolio.positions.BTC.avgPrice; // 63000

  const openInterestRec = {
    id: 'di-eth-test-int',
    symbol: 'ETH',
    nodeLabel: '2026-12-04 16:00 CST',
    roundLabel: '1 天期 (16:00 CST 結算)',
    settlementTime: '2026-12-04 16:00 CST',
    tenorDays: 1,
    dateKey: '2026-12-04',
    outcome: 'open',
    principalUsd: 600,
    targetPrice: 1660,
    aprPct: 150,
    earnedInterestUsd: Number((600 * 1.5 * (1 / 365)).toFixed(6)), // 2.465753
  };
  const settledInt = settleDualInvestRecord(openInterestRec, 'interest', '2026-12-04T08:00:00Z');
  assert.equal(settledInt.outcome, 'interest');
  assert.equal(settledInt.acquiredQty, 0);

  const afterInt = applyDualSettlementToPortfolio(basePortfolio, settledInt, '2026-12-04');
  assert.equal(afterInt.binanceAvailableUsdt, Number((initialCash + 2.47).toFixed(2)));
  assert.equal(afterInt.tradeHistory[0].dualInvestRecordId, settledInt.id);

  // Idempotent second call does nothing
  const afterIntDup = applyDualSettlementToPortfolio(afterInt, settledInt, '2026-12-04');
  assert.equal(afterIntDup, afterInt);

  const openExRec = {
    id: 'di-btc-test-ex',
    symbol: 'BTC',
    nodeLabel: '2026-12-04 16:00 CST',
    roundLabel: '1 天期 (16:00 CST 結算)',
    settlementTime: '2026-12-04 16:00 CST',
    tenorDays: 1,
    dateKey: '2026-12-04',
    outcome: 'open',
    principalUsd: 250,
    targetPrice: 59500,
    aprPct: 150,
    earnedInterestUsd: Number((250 * 1.5 * (1 / 365)).toFixed(6)),
  };
  const settledEx = settleDualInvestRecord(openExRec, 'exercised', '2026-12-04T08:00:00Z');
  assert.equal(settledEx.outcome, 'exercised');
  assert.ok(settledEx.acquiredQty > 0);
  assert.ok(settledEx.effectiveEntryPrice > 0 && settledEx.effectiveEntryPrice < 59500);

  const afterEx = applyDualSettlementToPortfolio(afterInt, settledEx, '2026-12-04');
  assert.equal(afterEx.binanceAvailableUsdt, Number((afterInt.binanceAvailableUsdt - 250).toFixed(2)));
  assert.equal(afterEx.positions.BTC.held, Number((initialBtcHeld + settledEx.acquiredQty).toFixed(8)));
  const expectedNewAvg = Number(
    ((initialBtcHeld * initialBtcAvg + 250) / (initialBtcHeld + settledEx.acquiredQty)).toFixed(4)
  );
  assert.equal(afterEx.positions.BTC.avgPrice, expectedNewAvg);

  // Idempotent second call does nothing
  const afterExDup = applyDualSettlementToPortfolio(afterEx, settledEx, '2026-12-04');
  assert.equal(afterExDup, afterEx);
});

test('Live spot drift within same regime never renders stale strike >= live spot & daily 15:50/16:00/00:00 timeline transitions cleanly', () => {
  // Timeline: 15:49:59 -> 15:50:00 -> 16:00:00 -> 00:00:05
  const t1549 = getDailySettlementSlot(Date.parse('2026-12-03T15:49:59+08:00'));
  assert.equal(t1549.cycleDateKey, '2026-12-03');
  assert.ok(t1549.activeRemainingMs > PRE_ROLLOVER_NOTIFY_MS);

  const t1550 = getDailySettlementSlot(Date.parse('2026-12-03T15:50:00+08:00'));
  assert.equal(t1550.cycleDateKey, '2026-12-03');
  assert.equal(t1550.activeRemainingMs, PRE_ROLLOVER_NOTIFY_MS);

  const t1600 = getDailySettlementSlot(Date.parse('2026-12-03T16:00:00+08:00'));
  assert.equal(t1600.cycleDateKey, '2026-12-04');
  assert.equal(t1600.targetSettlementDateKey, '2026-12-04');
  assert.equal(t1600.activeElapsedMs, 0);

  const t0000 = getDailySettlementSlot(Date.parse('2026-12-04T00:00:05+08:00'));
  assert.equal(t0000.cycleDateKey, '2026-12-04');
  assert.equal(t0000.targetSettlementDateKey, '2026-12-05');

  // Spot drift in same regime: 60600 -> 59200 (strike must re-align < 59200, never stay at 59500)
  const portfolio = createDefaultPortfolioState();
  const droppedPrices = {
    BTC: { price: 59200, change24h: -2.3, source: 'ws' },
    ETH: { price: 1660, change24h: -1.5, source: 'ws' },
  };
  const decision = computeDailyDualDecision({
    prices: droppedPrices,
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs: Date.parse('2026-12-03T12:15:00+08:00'),
  });
  assert.equal(decision.regimeId, 'range_yield');
  assert.ok(decision.coins.BTC.strikePrice < 59200);
  assert.equal(decision.coins.BTC.strikePrice, floorToTick(59200 * 0.982, 250)); // 58000
  assert.ok(decision.coins.ETH.strikePrice < 1660);
});
