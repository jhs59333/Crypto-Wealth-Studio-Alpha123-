import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import { RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import {
  classifyMacroEventTier,
  computeDailyDualDecision,
  evaluateMacroLockWindow,
  getDailySettlementSlot,
  getOpenDualInvestSummary,
  parseSettlementTimeMs,
} from '../src/utils/dualInvestEngine.js';
import { buildDailyAutopilotActions } from '../src/utils/autopilotEngine.js';
import { createDefaultPortfolioState, PORTFOLIO_STORAGE_KEY } from '../src/utils/portfolioStore.js';
import { ALPHA_STORAGE_KEY } from '../src/utils/alphaStore.js';
import { parseFarsideEtfHtml } from '../api/macro-live.js';
import {
  dispatchMultiChannelPush,
  resolveDailyBriefSlotLabel,
  runDailyAlphaBrief,
  runWatchPass,
} from './watch-binance-alpha-airdrops.mjs';

test('1. parseSettlementTimeMs parses CST as UTC+8 (not UTC-6) and triggers dual_settlement_due at 16:01 CST', () => {
  const expectedMs = Date.parse('2026-12-16T16:00:00+08:00');
  const wrongUtcMinus6Ms = Date.parse('2026-12-16T16:00:00-06:00');

  const parsed = parseSettlementTimeMs('2026-12-16 16:00 CST');
  assert.equal(parsed, expectedMs);
  assert.notEqual(parsed, wrongUtcMinus6Ms);
  assert.equal(parseSettlementTimeMs('2026/12/16 16:00 CST'), expectedMs);
  assert.equal(parseSettlementTimeMs('', '2026-12-16'), expectedMs);

  const portfolio = createDefaultPortfolioState();
  const dualState = {
    records: [
      {
        id: 'di-cst-utc8-check',
        symbol: 'BTC',
        side: 'buy_low',
        outcome: 'open',
        dateKey: '2026-12-16',
        settlementTime: '2026-12-16 16:00 CST',
        principalUsd: 100,
        targetPrice: 50000,
      },
    ],
  };
  const prices = {
    BTC: { price: 51000, source: 'ws' },
    ETH: { price: 1580, source: 'ws' },
  };

  // Before 16:00 CST (15:59+08:00): NOT due yet
  const beforeActions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices,
    nowMs: Date.parse('2026-12-16T15:59:00+08:00'),
  });
  assert.equal(
    beforeActions.some((a) => a.kind === 'dual_settlement_due'),
    false
  );

  // At 16:01+08:00: MUST trigger dual_settlement_due
  const afterActions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices,
    nowMs: Date.parse('2026-12-16T16:01:00+08:00'),
  });
  const dueAction = afterActions.find((a) => a.kind === 'dual_settlement_due');
  assert.ok(dueAction, 'Expected dual_settlement_due at 2026-12-16T16:01:00+08:00');
  assert.equal(dueAction.payload.count, 1);
});

test('2. boj-rate-dec18 is classified Tier-1 and triggers 0% NO-TRADE lock in evaluateMacroLockWindow & decision engine', () => {
  const bojEv = RADAR_EVENTS.find((ev) => ev.id === 'boj-rate-dec18');
  assert.ok(bojEv, 'boj-rate-dec18 must exist in RADAR_EVENTS');
  assert.equal(classifyMacroEventTier(bojEv), 1);

  const alphaEv = RADAR_EVENTS.find((ev) => ev.id === 'alpha-stable-p2-end');
  assert.ok(alphaEv, 'alpha-stable-p2-end must exist in RADAR_EVENTS');
  assert.equal(classifyMacroEventTier(alphaEv), 0);

  // 2026-12-18 00:00 CST -> 12/17 Claims/BoE/ECB already >2H past; 12/18 11:30 BoJ is in current round lock window
  const nowMs = Date.parse('2026-12-18T00:00:00+08:00');
  const slot = getDailySettlementSlot(nowMs);
  const lockStatus = evaluateMacroLockWindow(RADAR_EVENTS, slot, nowMs);

  assert.ok(lockStatus.currentRoundTier1, 'Expected currentRoundTier1 lock for BoJ rate decision');
  assert.equal(lockStatus.currentRoundTier1.id, 'boj-rate-dec18');
  assert.equal(lockStatus.currentRoundTier1.tier, 1);

  const portfolio = {
    ...createDefaultPortfolioState(),
    binanceAvailableUsdt: 4000,
    positions: {
      ...createDefaultPortfolioState().positions,
      BTC: { held: 0.1, avgPrice: 60000, target: 0.5 },
      ETH: { held: 1.0, avgPrice: 1800, target: 5.0 },
    },
  };
  const decision = computeDailyDualDecision({
    prices: {
      BTC: { price: 55000, change24h: 0.5, high24h: 55500, low24h: 54500, source: 'ws' },
      ETH: { price: 1650, change24h: 0.4, high24h: 1670, low24h: 1630, source: 'ws' },
    },
    portfolio,
    radarEvents: RADAR_EVENTS,
    nowMs,
  });

  assert.equal(decision.regimeId, 'tier1_macro_lock');
  assert.equal(decision.deployRatioPct, 0);
  assert.equal(decision.isCurrentRoundMacroAlert, true);
  assert.equal(decision.currentRoundMacroEvent?.id, 'boj-rate-dec18');
  assert.equal(decision.coins.BTC.principalUsd, 0);
  assert.equal(decision.coins.ETH.principalUsd, 0);
});

test('3. parseFarsideEtfHtml skips a leading empty <table></table> and parses the second valid ETF table', () => {
  const htmlWithLeadingEmptyTable = `
    <html>
      <body>
        <table></table>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>IBIT</th><th>FBTC</th><th>BITB</th><th>ARKB</th><th>GBTC</th><th>Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>14 Dec 2026</td><td>120.5</td><td>45.2</td><td>(10.0)</td><td>0.0</td><td>(25.7)</td><td>130.0</td>
            </tr>
            <tr>
              <td>15 Dec 2026</td><td>200.0</td><td>50.0</td><td>-</td><td>15.0</td><td>(15.0)</td><td>250.0</td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  `;

  const parsed = parseFarsideEtfHtml(htmlWithLeadingEmptyTable, 'btc');
  assert.ok(Array.isArray(parsed), 'Expected parsed ETF rows from second valid table');
  assert.equal(parsed.length, 2);
  // Sorted newest-first: 15 Dec 2026, then 14 Dec 2026
  assert.equal(parsed[0].date, '2026-12-15 (週二)');
  assert.equal(parsed[0].totalM, 250);
  assert.equal(parsed[0].ibitM, 200);
  assert.equal(parsed[1].date, '2026-12-14 (週一)');
  assert.equal(parsed[1].totalM, 130);
  assert.equal(parsed[1].ibitM, 120.5);
});

test('4. getOpenDualInvestSummary ignores sell_high / SELL_HIGH records for openLockedUsd and openPotentialQtyBySym', () => {
  const nowMs = Date.parse('2026-12-16T10:00:00+08:00');
  const summary = getOpenDualInvestSummary(
    [
      {
        id: 'open-buy-low-btc',
        symbol: 'BTC',
        side: 'buy_low',
        outcome: 'open',
        principalUsd: 500,
        earnedInterestUsd: 1.25,
        targetPrice: 50000,
        settlementTime: '2026-12-17 16:00 CST',
      },
      {
        id: 'open-sell-high-btc-lower',
        symbol: 'BTC',
        side: 'sell_high',
        outcome: 'open',
        principalUsd: 1200,
        earnedInterestUsd: 3.5,
        targetPrice: 65000,
        acquiredQty: 0.02,
        settlementTime: '2026-12-17 16:00 CST',
      },
      {
        id: 'open-sell-high-eth-upper',
        symbol: 'ETH',
        side: 'SELL_HIGH',
        outcome: 'open',
        principalUsd: 800,
        earnedInterestUsd: 2.0,
        targetPrice: 1850,
        acquiredQty: 0.5,
        settlementTime: '2026-12-17 16:00 CST',
      },
    ],
    nowMs
  );

  assert.equal(summary.openCount, 3);
  assert.equal(summary.openLockedUsd, 500);
  assert.equal(summary.openPotentialQtyBySym.BTC, Number(((500 + 1.25) / 50000).toFixed(8)));
  assert.equal(summary.openPotentialQtyBySym.ETH, 0);
});

test('5. runWatchPass preserves unseen IDs when Telegram delivery fails (ok: false)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'alpha-watch-fail-'));
  const statePath = path.join(tmpDir, 'state.json');

  let phase = 1;
  let telegramShouldFail = true;
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://api.telegram.org/')) {
      if (telegramShouldFail) {
        return {
          ok: false,
          status: 502,
          text: async () => 'Bad Gateway',
          json: async () => ({ ok: false }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('catalogId=128')) {
      const articles = [
        {
          code: 'seed-aaa',
          title: 'Binance Alpha Airdrop Seed (AAA)',
          releaseDate: Date.parse('2026-12-15T08:00:00Z'),
        },
      ];
      if (phase >= 2) {
        articles.unshift({
          code: 'new-bbb',
          title: 'Binance Alpha Exclusive Airdrop Open for Claim (BBB)',
          releaseDate: Date.parse('2026-12-16T08:00:00Z'),
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: '000000',
          data: { catalogs: [{ catalogId: 128, catalogName: 'Crypto Airdrop', articles }] },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ code: '000000', data: { catalogs: [] } }),
      text: async () => '<rss><channel></channel></rss>',
    };
  };

  try {
    const env = { TELEGRAM_BOT_TOKEN: '12345:TEST', TELEGRAM_CHAT_ID: '999999' };

    // Pass 1: seed initial seenIds
    const pass1 = await runWatchPass({ statePath, dryRun: false, fetchImpl: mockFetch, env });
    assert.equal(pass1.ok, true);
    assert.equal(pass1.isFirstRun, true);

    // Pass 2: new airdrop arrives, Telegram fails -> ID must NOT be persisted as seen
    phase = 2;
    telegramShouldFail = true;
    const pass2 = await runWatchPass({ statePath, dryRun: false, fetchImpl: mockFetch, env });
    assert.equal(pass2.ok, true);
    assert.equal(pass2.newItems.length, 1);
    assert.equal(pass2.newItems[0].id, 'binance-cms-new-bbb');
    assert.equal(pass2.deliveries.length, 1);
    assert.equal(pass2.deliveries[0].ok, false);

    const savedAfterFail = JSON.parse(await fs.readFile(statePath, 'utf8'));
    assert.equal(savedAfterFail.seenIds.includes('binance-cms-new-bbb'), false);
    assert.equal(savedAfterFail.lastNotifiedAt, '');

    // Pass 3: Telegram recovers -> same unseen ID is retried and then persisted
    telegramShouldFail = false;
    const pass3 = await runWatchPass({ statePath, dryRun: false, fetchImpl: mockFetch, env });
    assert.equal(pass3.ok, true);
    assert.equal(pass3.newItems.length, 1);
    assert.equal(pass3.newItems[0].id, 'binance-cms-new-bbb');
    assert.equal(pass3.deliveries[0].ok, true);

    const savedAfterSuccess = JSON.parse(await fs.readFile(statePath, 'utf8'));
    assert.equal(savedAfterSuccess.seenIds.includes('binance-cms-new-bbb'), true);
    assert.ok(savedAfterSuccess.lastNotifiedAt);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('6. Vite SSR WealthLedgerTab Privacy Mode masks alphaRunwayDays and DCA/trade notes as •••••', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const mem = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  try {
    const taipeiMonth = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).slice(0, 7);
    const dcaNoteSecret = 'SECRET-DCA-NOTE-ALPHA-917';
    const sellNoteSecret = 'SECRET-SELL-NOTE-OMEGA-402';

    const seededPortfolio = {
      ...createDefaultPortfolioState(),
      binanceAvailableUsdt: 1500,
      okxAvailableUsdt: 500,
      binanceDailyDca: 10,
      okxDailyDca: 10,
      tradeHistory: [
        {
          id: 'tx-dca-secret',
          type: 'dca',
          timestamp: `${taipeiMonth}-05T08:00:00+08:00`,
          dateKey: `${taipeiMonth}-05`,
          exchange: 'binance',
          totalCostUsd: 20,
          items: [{ symbol: 'BTC', qty: 0.0004, price: 50000, cost: 20 }],
          note: dcaNoteSecret,
        },
        {
          id: 'tx-sell-secret',
          type: 'sell',
          timestamp: `${taipeiMonth}-06T12:00:00+08:00`,
          dateKey: `${taipeiMonth}-06`,
          exchange: 'okx',
          totalProceedsUsd: 55,
          realizedPnlUsd: 12.34,
          items: [{ symbol: 'LINK', qty: 5, price: 11, cost: 42.66 }],
          note: sellNoteSecret,
        },
      ],
    };

    // 740 net profit / 20 daily DCA = 37.0 days (>= 30 -> subtitle '本月全額覆蓋雙線定投 ✓' when unmasked)
    const seededAlphaAccounts = [
      {
        id: 'acc-main',
        name: '主號',
        entries: {
          [`${taipeiMonth}-05`]: {
            wearCost: 10,
            airdropIncome: 750,
            airdropName: 'TESTDROP',
          },
        },
      },
    ];

    globalThis.localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(seededPortfolio));
    globalThis.localStorage.setItem(ALPHA_STORAGE_KEY, JSON.stringify(seededAlphaAccounts));

    const wealthMod = await vite.ssrLoadModule('/src/components/WealthLedgerTab.jsx');
    const prices = {
      BTC: { price: 50000, change24h: 0.5 },
      ETH: { price: 1550, change24h: 0.2 },
      ADA: { price: 0.12, change24h: -0.4 },
      ONDO: { price: 0.22, change24h: 0.1 },
      HBAR: { price: 0.048, change24h: 0.3 },
      LINK: { price: 7.5, change24h: 0.6 },
    };
    const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };

    const visibleHtml = renderToStaticMarkup(
      React.createElement(wealthMod.default, {
        prices,
        privacyMode: false,
        currencyPrefs,
      })
    );
    assert.ok(visibleHtml.includes('37.0 天'), 'Unmasked render should show exact alphaRunwayDays');
    assert.ok(visibleHtml.includes('本月全額覆蓋雙線定投 ✓'));
    assert.ok(visibleHtml.includes(dcaNoteSecret), 'Unmasked render should show seeded DCA note');
    assert.ok(visibleHtml.includes(sellNoteSecret), 'Unmasked render should show seeded trade note');
    assert.equal(visibleHtml.includes('NaN'), false);

    const maskedHtml = renderToStaticMarkup(
      React.createElement(wealthMod.default, {
        prices,
        privacyMode: true,
        currencyPrefs,
      })
    );
    assert.ok(maskedHtml.includes('•••••'), 'Privacy mode should render ••••• masks');
    assert.equal(maskedHtml.includes('37.0 天'), false, 'Privacy mode must mask alphaRunwayDays');
    assert.equal(
      maskedHtml.includes('本月全額覆蓋雙線定投 ✓'),
      false,
      'Privacy mode must mask >= 30 days runway badge'
    );
    assert.equal(maskedHtml.includes(dcaNoteSecret), false, 'Privacy mode must NOT leak DCA note');
    assert.equal(maskedHtml.includes(sellNoteSecret), false, 'Privacy mode must NOT leak trade note');
    assert.equal(maskedHtml.includes('NaN'), false);
  } finally {
    globalThis.localStorage = prevStorage;
    await vite.close();
  }
});

test('7. Alpha daily brief resolves CST slots accurately, avoids false negative on total outage, and dedups push channels', async () => {
  // 00:30 CST previously suffered from hour12:false returning "24"
  assert.equal(resolveDailyBriefSlotLabel('auto', Date.parse('2026-12-17T00:30:00+08:00')), '早盤 09:30 空投預報');
  // Delayed afternoon cron at 17:15 CST still maps to afternoon slot
  assert.equal(resolveDailyBriefSlotLabel('auto', Date.parse('2026-12-17T17:15:00+08:00')), '午盤 15:00 空投預報');

  // Total source failure must warn instead of falsely claiming no airdrop today
  const failRes = await runDailyAlphaBrief({
    slot: 'morning',
    dryRun: true,
    nowMs: Date.parse('2026-12-17T09:30:00+08:00'),
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => '', json: async () => ({}) }),
  });
  assert.equal(failRes.ok, false);
  assert.ok(failRes.payload.title.includes('來源連線異常'));
  assert.equal(failRes.payload.title.includes('今日暫無官方空投預告'), false);

  // Deduplicate identical Bark URL & strip accidental "bot" prefix on Telegram token
  const calledUrls = [];
  const deliveries = await dispatchMultiChannelPush(
    { title: 'Test Title', body: 'Test Body', url: 'https://www.binance.com/en/alpha' },
    {
      env: {
        ALPHA_WEBHOOK_URL: 'https://api.day.app/mykey123',
        BARK_URL: 'https://api.day.app/mykey123',
        TELEGRAM_BOT_TOKEN: 'bot123456:ABCDEF',
        TELEGRAM_CHAT_ID: '778899',
      },
      fetchImpl: async (url) => {
        calledUrls.push(String(url));
        return { ok: true, status: 200 };
      },
    }
  );
  assert.equal(calledUrls.filter((u) => u.includes('api.day.app/mykey123')).length, 1);
  assert.equal(calledUrls.filter((u) => u === 'https://api.telegram.org/bot123456:ABCDEF/sendMessage').length, 1);
  assert.equal(deliveries.length, 2);
});
