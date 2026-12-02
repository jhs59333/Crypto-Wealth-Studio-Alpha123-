import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import { RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';
import {
  claimNotificationSlot,
  compute8hAutoDecision,
  createDefaultDualInvestState,
  getNext8hSettlementSlot,
  getNextMajorMacroEvent,
  isLivePriceSource,
  normalizeDualInvestState,
  resetSessionNotificationClaims,
} from '../src/utils/dualInvestEngine.js';

test('8H CST window identification & 5-min pre-rollover boundary', () => {
  const s1 = getNext8hSettlementSlot(Date.parse('2026-12-03T00:00:00+08:00'));
  assert.equal(s1.roundLabel, '00:00–08:00 CST');
  assert.equal(s1.nextNodeLabel, '08:00 CST');
  assert.equal(s1.slotId, '2026-12-03 00:00–08:00 CST');

  const sPre = getNext8hSettlementSlot(Date.parse('2026-12-03T07:55:00+08:00'));
  assert.equal(sPre.roundLabel, '00:00–08:00 CST');
  assert.equal(sPre.remainingMs, 5 * 60 * 1000);

  const s2 = getNext8hSettlementSlot(Date.parse('2026-12-03T08:00:00+08:00'));
  assert.equal(s2.roundLabel, '08:00–16:00 CST');
  assert.equal(s2.nextNodeLabel, '16:00 CST');

  const s3 = getNext8hSettlementSlot(Date.parse('2026-12-03T16:00:00+08:00'));
  assert.equal(s3.roundLabel, '16:00–24:00 CST');
  assert.equal(s3.nextNodeLabel, '00:00 CST');
});

test('Major macro filter excludes Alpha competition events and catches NFP/CPI/FOMC', () => {
  // At 2026-12-03T21:15:00+08:00, Alpha CT/Pieverse (21:00 next day) is 23.75h away,
  // while NFP (21:30 next day) is 24.25h away (> 24h). Must NOT trigger 24H macro alert.
  const nowMs = Date.parse('2026-12-03T21:15:00+08:00');
  const nextMacro = getNextMajorMacroEvent(RADAR_EVENTS, nowMs);
  assert.equal(nextMacro.id, 'us-nfp-nov');
  assert.equal(nextMacro.isWithin24h, false);
  assert.ok(nextMacro.hoursAway > 24);
});

test('State 1: High-volatility major macro event <= 24H enforces deepwater safety + 50% ratio', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-03T22:00:00+08:00'); // 23.5h before NFP
  const prices = {
    BTC: { price: 60600, change24h: 2.5, source: 'ws' },
    ETH: { price: 1685, change24h: 2.1, source: 'ws' },
  };

  const res = compute8hAutoDecision({ prices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(res.regimeId, 'event_alert');
  assert.equal(res.deployRatioPct, 50);
  assert.equal(res.coins.BTC.strikePrice, 52650);
  assert.equal(res.coins.ETH.strikePrice, 1558);
  assert.ok(res.coins.BTC.principalUsd > 0);
  assert.ok(res.coins.ETH.principalUsd > 0);
  assert.ok(res.remainingCashAfterUsd >= 600);

  // When BTC * 0.90 < 52650 and ETH < 1620
  const lowPrices = {
    BTC: { price: 55000, change24h: 1.0, source: 'ws' },
    ETH: { price: 1600, change24h: 1.0, source: 'ws' },
  };
  const resLow = compute8hAutoDecision({ prices: lowPrices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resLow.regimeId, 'event_alert');
  assert.equal(resLow.coins.BTC.strikePrice, 49500);
  assert.equal(resLow.coins.ETH.strikePrice, 1360);
});

test('State 2: Oversold dip (24H <= -2.5% or within 5% of deepwater) uses 100% gap & rolled ETH deepwater lines', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');

  // 2a: 24H drop <= -2.5%
  const dipPrices = {
    BTC: { price: 60600, change24h: -2.8, source: 'ws' },
    ETH: { price: 1685, change24h: 0.5, source: 'ws' },
  };
  const resDip = compute8hAutoDecision({ prices: dipPrices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resDip.regimeId, 'oversold_dip');
  assert.equal(resDip.deployRatioPct, 100);
  assert.equal(resDip.coins.BTC.strikePrice, 56964); // 60600 * 0.94
  assert.equal(resDip.coins.ETH.strikePrice, 1558);

  // 2b: Spot within 5% of $52,650 (e.g. $55,000 <= 55,282.5)
  const nearPrices = {
    BTC: { price: 55000, change24h: 0.2, source: 'ws' },
    ETH: { price: 1685, change24h: 0.2, source: 'ws' },
  };
  const resNear = compute8hAutoDecision({ prices: nearPrices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resNear.regimeId, 'oversold_dip');
  assert.equal(resNear.coins.BTC.strikePrice, 52650); // max(52650, 51700)

  // 2c: ETH first shot ($1,558) already filled -> cascade to $1,360 -> $1,160
  const filled1Portfolio = {
    ...portfolio,
    realFilledOrderIds: { 'eth-deep-1': { filledAt: '2026/12/02', price: 1558, qty: 0.2 } },
  };
  const resCascade1 = compute8hAutoDecision({
    prices: dipPrices,
    portfolio: filled1Portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
  });
  assert.equal(resCascade1.coins.ETH.strikePrice, 1360);

  const filled2Portfolio = {
    ...portfolio,
    realFilledOrderIds: {
      'eth-deep-1': { filledAt: '2026/12/02', price: 1558, qty: 0.2 },
      'eth-deep-2': { filledAt: '2026/12/02', price: 1360, qty: 0.15 },
    },
  };
  const resCascade2 = compute8hAutoDecision({
    prices: dipPrices,
    portfolio: filled2Portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
  });
  assert.equal(resCascade2.coins.ETH.strikePrice, 1160);
});

test('State 3: Range/rally regime matches exact floor rounding & ETH $1,558 one-click switch', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');
  const prices = {
    BTC: { price: 60600, change24h: 2.5, source: 'ws' },
    ETH: { price: 1686, change24h: 2.1, source: 'ws' },
  };

  const res = compute8hAutoDecision({ prices, portfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(res.regimeId, 'range_yield');
  assert.equal(res.deployRatioPct, 80);
  assert.equal(res.coins.BTC.strikePrice, 57800);
  assert.equal(res.coins.ETH.strikePrice, 1590);
  assert.equal(res.canSwitchEthToDeepWater, true);
  assert.equal(res.coins.BTC.gapQty, 0.00489);
  assert.equal(res.coins.ETH.gapQty, 0.4798);

  const resDeep = compute8hAutoDecision({
    prices,
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
    ethUseDeepWater: true,
  });
  assert.equal(resDeep.coins.ETH.strikePrice, 1558);
  assert.equal(resDeep.ethUseDeepWater, true);
});

test('Capital allocation strictly honors liveAvailableCash and reserves >= $600 for daily DCA', () => {
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');
  const prices = {
    BTC: { price: 60600, change24h: 2.5, source: 'ws' },
    ETH: { price: 1686, change24h: 2.1, source: 'ws' },
  };

  const tightPortfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 900 };
  const resTight = compute8hAutoDecision({ prices, portfolio: tightPortfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resTight.deployableCashCap, 300);
  assert.ok(resTight.totalAllocatedUsd <= 300);
  assert.ok(resTight.remainingCashAfterUsd >= 600);
  assert.equal(resTight.isCashCapped, true);

  const lowCashPortfolio = { ...createDefaultPortfolioState(), binanceAvailableUsdt: 550 };
  const resLowCash = compute8hAutoDecision({ prices, portfolio: lowCashPortfolio, radarEvents: RADAR_EVENTS, nowMs });
  assert.equal(resLowCash.deployableCashCap, 0);
  assert.equal(resLowCash.coins.BTC.principalUsd, 0);
  assert.equal(resLowCash.coins.ETH.principalUsd, 0);
  assert.equal(resLowCash.remainingCashAfterUsd, 550);
});

test('State normalization handles legacy v1 state and preserves autoDecision fields', () => {
  const v1 = { schemaVersion: 1, btc: { tier: 'balanced', aprPct: 24 }, eth: { tier: 'deepwater' }, records: [] };
  const norm = normalizeDualInvestState(v1);
  assert.equal(norm.schemaVersion, 2);
  assert.equal(norm.autoDecision.notifyEnabled, true);
  assert.equal(norm.autoDecision.lastEvaluatedWindow, '');

  const def = createDefaultDualInvestState();
  def.autoDecision.lastEvaluatedWindow = '2026-12-03 00:00–08:00 CST';
  def.autoDecision.notifyEnabled = false;
  const norm2 = normalizeDualInvestState(def);
  assert.equal(norm2.autoDecision.lastEvaluatedWindow, '2026-12-03 00:00–08:00 CST');
  assert.equal(norm2.autoDecision.notifyEnabled, false);
});

test('Live price source upgrade & session notification deduplication', () => {
  const portfolio = createDefaultPortfolioState();
  const nowMs = Date.parse('2026-12-02T18:00:00+08:00');

  assert.equal(isLivePriceSource('baseline'), false);
  assert.equal(isLivePriceSource('cached'), false);
  assert.equal(isLivePriceSource('ws'), true);
  assert.equal(isLivePriceSource('rest'), true);
  assert.equal(isLivePriceSource('okx-rest'), true);

  // Mixed BTC=ws, ETH=cached must NOT prematurely mark priceSource as live
  const mixed = compute8hAutoDecision({
    prices: {
      BTC: { price: 60600, change24h: 2.5, source: 'ws' },
      ETH: { price: 1686, change24h: 2.1, source: 'cached' },
    },
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
  });
  assert.equal(mixed.priceSource, 'cached');

  const bothLive = compute8hAutoDecision({
    prices: {
      BTC: { price: 60600, change24h: 2.5, source: 'ws' },
      ETH: { price: 1686, change24h: 2.1, source: 'ws' },
    },
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
  });
  assert.equal(bothLive.priceSource, 'ws');

  resetSessionNotificationClaims();
  assert.equal(claimNotificationSlot('rollover:2026-12-03 16:00–24:00 CST'), true);
  assert.equal(claimNotificationSlot('rollover:2026-12-03 16:00–24:00 CST'), false);
  assert.equal(claimNotificationSlot('pre:2026-12-03 16:00–24:00 CST'), true);
  assert.equal(claimNotificationSlot('pre:2026-12-03 16:00–24:00 CST'), false);
});

test('DualInvestmentPanel renders cleanly via Vite SSR in NFP<24H, Range, and Privacy Mode', async () => {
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
      BTC: { price: 60600, change24h: 2.5, source: 'ws' },
      ETH: { price: 1686, change24h: 2.1, source: 'ws' },
    };
    const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };

    // 1. Range market (privacy OFF)
    const rangeHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: false,
        currencyPrefs,
        radarEvents: [
          {
            id: 'us-nfp-far',
            title: '美國非農 (NFP)',
            targetIso: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
            level: '一級就業催化劑',
          },
        ],
      })
    );
    assert.ok(rangeHtml.includes('本輪 8H 自動決策看板'));
    assert.ok(rangeHtml.includes('震盪賺息模式'));
    assert.ok(rangeHtml.includes('$57,800'));
    assert.ok(rangeHtml.includes('$1,590.00'));
    assert.ok(rangeHtml.includes('一鍵套用並寫入本輪紀錄'));
    assert.ok(rangeHtml.includes('8H 換倉通知：'));

    // 2. NFP <= 24H alert (privacy OFF)
    const nfpHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: false,
        currencyPrefs,
        radarEvents: [
          {
            id: 'us-nfp-soon',
            title: '美國非農 (NFP)',
            targetIso: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
            level: '一級就業催化劑',
          },
        ],
      })
    );
    assert.ok(nfpHtml.includes('24H 數據警戒'));
    assert.ok(nfpHtml.includes('$52,650'));
    assert.ok(nfpHtml.includes('$1,558.00'));
    assert.ok(nfpHtml.includes('缺口動用比例 50%'));

    // 3. Privacy Mode ON masks all user cash, principal, and gap quantities
    const privacyHtml = renderToStaticMarkup(
      React.createElement(DualInvestmentPanel, {
        prices,
        portfolio,
        pendingOrdersSummary: {},
        excessAfterBinanceOrders: 1360,
        privacyMode: true,
        currencyPrefs,
        radarEvents: [
          {
            id: 'us-nfp-far',
            title: '美國非農 (NFP)',
            targetIso: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
            level: '一級就業催化劑',
          },
        ],
      })
    );
    assert.ok(privacyHtml.includes('•••••'));
    assert.equal(privacyHtml.includes('2,286'), false, 'must mask binanceAvailableUsdt');
    assert.equal(privacyHtml.includes('610.30'), false, 'must mask ETH suggested principal');
    assert.equal(privacyHtml.includes('226.11'), false, 'must mask BTC suggested principal');
    assert.equal(privacyHtml.includes('0.00489'), false, 'must mask BTC gapQty');
    assert.equal(privacyHtml.includes('0.4798'), false, 'must mask ETH gapQty');
    assert.equal(privacyHtml.includes('$600'), false, 'must mask DCA reserve threshold');
  } finally {
    await vite.close();
  }
});
