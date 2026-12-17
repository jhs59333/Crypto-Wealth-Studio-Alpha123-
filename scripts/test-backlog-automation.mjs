import test from 'node:test';
import assert from 'node:assert/strict';

import { COINS_CONFIG, PORTFOLIO_BASELINE } from '../src/data/marketSnapshot.js';
import {
  buildDailyAutopilotActions,
  evaluateMacroCalendarStaleness,
} from '../src/utils/autopilotEngine.js';
import { createDefaultDualInvestState } from '../src/utils/dualInvestEngine.js';
import { createDefaultPortfolioState } from '../src/utils/portfolioStore.js';
import {
  buildDualInvestDigestMessage,
  fetchDigestGistLedger,
  parseCliArgs,
  resolveDigestWindow,
  runDualDigest,
} from './notify-dual-invest-digest.mjs';

function makePrices(overrides = {}) {
  return {
    BTC: { price: 50177, change24h: 1.2, source: 'binance_rest', ...overrides.BTC },
    ETH: { price: 1505, change24h: 1.5, source: 'binance_rest', ...overrides.ETH },
    ADA: { price: 0.1305, change24h: 0.5, source: 'ws', ...overrides.ADA },
    ONDO: { price: 0.232, change24h: 0.4, source: 'ws', ...overrides.ONDO },
    HBAR: { price: 0.0489, change24h: 0.3, source: 'ws', ...overrides.HBAR },
    LINK: { price: 7.35, change24h: 0.2, source: 'ws', ...overrides.LINK },
  };
}

test('1. evaluateMacroCalendarStaleness handles Tier-1 inside 14d, empty, past/beyond-14d, and Tier-2-only', () => {
  const nowMs = Date.parse('2026-12-10T10:00:00+08:00');

  const emptyRes = evaluateMacroCalendarStaleness([], nowMs, 14);
  assert.equal(emptyRes.isStale, true);
  assert.equal(emptyRes.upcomingTier1Count, 0);
  assert.equal(emptyRes.nearestTier1, null);
  assert.equal(emptyRes.daysUntilNext, null);

  // Tier-2 only (ISM / Claims) + Alpha event + past Tier-1 + Tier-1 > 14d away => still stale
  const nonQualifying = [
    {
      id: 'past-fomc',
      title: 'FOMC 利率決議',
      targetIso: '2026-12-10T03:00:00+08:00',
      level: '最高級央行事件',
    },
    {
      id: 'us-ism-svc',
      title: '美國 ISM 服務業 PMI & 初領失業金 Claims',
      targetIso: '2026-12-15T21:30:00+08:00',
      level: '一級就業與服務業數據',
    },
    {
      id: 'alpha-xdp-end',
      title: 'Alpha XDP 競賽',
      targetIso: '2026-12-16T21:00:00+08:00',
      level: 'Alpha 競賽結算節點',
    },
    {
      id: 'far-cpi',
      title: '美國 CPI 消費者物價指數',
      targetIso: '2026-12-28T21:30:00+08:00',
      level: '一級通膨催化劑',
    },
  ];
  const tier2OnlyRes = evaluateMacroCalendarStaleness(nonQualifying, nowMs, 14);
  assert.equal(tier2OnlyRes.isStale, true);
  assert.equal(tier2OnlyRes.upcomingTier1Count, 0);

  // Add a Tier-1 CPI inside 14d boundary (exact +14d boundary is inclusive)
  const withTier1 = [
    ...nonQualifying,
    {
      id: 'us-cpi-nov',
      title: '美國 11 月 CPI 消費者物價指數',
      targetIso: '2026-12-12T21:30:00+08:00',
      level: '一級通膨催化劑',
    },
    {
      id: 'us-pce-dec',
      title: '美國核心 PCE 物價指數',
      targetIso: '2026-12-24T10:00:00+08:00',
      level: '一級通膨催化劑',
    },
  ];
  const freshRes = evaluateMacroCalendarStaleness(withTier1, nowMs, 14);
  assert.equal(freshRes.isStale, false);
  assert.equal(freshRes.upcomingTier1Count, 2);
  assert.equal(freshRes.nearestTier1.id, 'us-cpi-nov');
  assert.ok(freshRes.daysUntilNext > 2 && freshRes.daysUntilNext < 3);
});

test('2. buildDailyAutopilotActions emits macro_calendar_stale only when 14-day Tier-1 guard is stale', () => {
  const portfolio = createDefaultPortfolioState();
  const dualState = createDefaultDualInvestState();
  const nowMs = Date.parse('2026-12-10T10:00:00+08:00');
  const prices = makePrices();

  const staleActions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices,
    radarEvents: [
      {
        id: 'us-adp',
        title: '美國 ADP 就業人數',
        targetIso: '2026-12-12T21:15:00+08:00',
        level: '就業前瞻數據',
      },
    ],
    nowMs,
  });

  const staleItem = staleActions.find((a) => a.kind === 'macro_calendar_stale');
  assert.ok(staleItem, 'should push macro_calendar_stale when only Tier-2 exists');
  assert.equal(staleItem.id, 'macro-calendar-stale-14d');
  assert.equal(staleItem.severity, 'medium');
  assert.equal(staleItem.tab, 'overview');
  assert.equal(staleItem.section, 'radar');
  assert.deepEqual(staleItem.payload, { horizonDays: 14, upcomingTier1Count: 0 });

  const freshActions = buildDailyAutopilotActions({
    portfolio,
    dualState,
    prices,
    radarEvents: [
      {
        id: 'us-ppi-nov',
        title: '美國 PPI 生產者物價指數',
        targetIso: '2026-12-15T21:30:00+08:00',
        level: '一級通膨催化劑',
      },
    ],
    nowMs,
  });
  assert.equal(
    freshActions.some((a) => a.kind === 'macro_calendar_stale'),
    false,
    'must not emit macro_calendar_stale when Tier-1 event is within 14 days'
  );
});

test('3. CLI arg parsing, auto window resolution, and Dual Invest strike/macro invariants in runDualDigest', async () => {
  assert.deepEqual(parseCliArgs(['--window=1605', '--dry-run', '--test']), {
    window: '1605',
    dryRun: true,
    test: true,
  });
  assert.equal(resolveDigestWindow('auto', Date.parse('2026-12-10T16:05:00+08:00')), '1605');
  assert.equal(resolveDigestWindow('auto', Date.parse('2026-12-10T22:30:00+08:00')), '2230');

  // Case A: Tier-1 macro inside current round lock window => 0% NO-TRADE
  const lockNow = Date.parse('2026-12-10T22:30:00+08:00');
  const lockRes = await runDualDigest({
    window: 'auto',
    dryRun: true,
    nowMs: lockNow,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [
      {
        id: 'us-cpi-nov',
        title: '美國 11 月 CPI 消費者物價指數',
        targetIso: '2026-12-10T21:30:00+08:00',
        level: '一級通膨催化劑',
      },
    ],
  });

  assert.equal(lockRes.windowMode, '2230');
  assert.equal(lockRes.windowLabel, '22:30 CST 黃金下單窗');
  assert.equal(lockRes.decision.deployRatioPct, 0);
  assert.ok(lockRes.message.body.includes('0% NO-TRADE'));
  assert.ok(lockRes.message.body.includes('16:00 CST'));
  assert.ok(lockRes.message.body.includes('30m TWAP'));
  assert.ok(lockRes.message.body.includes('總經行事曆過期預警'), 'no future Tier-1 after lockNow should warn stale');

  for (const sym of ['BTC', 'ETH']) {
    const s = lockRes.message.strikes[sym];
    const tick = sym === 'BTC' ? 250 : 5;
    assert.ok(s.nearStrike > 0 && s.nearStrike < s.spot, `${sym} nearStrike must be < spot`);
    assert.ok(s.deepStrike > 0 && s.deepStrike < s.spot, `${sym} deepStrike must be < spot`);
    assert.equal(s.nearStrike % tick, 0, `${sym} nearStrike must align to $${tick}`);
    assert.equal(s.deepStrike % tick, 0, `${sym} deepStrike must align to $${tick}`);
  }

  // Case B: Normal precision (25%) with future Tier-1 inside 14d (not in lock window) => non-stale
  const reviewNow = Date.parse('2026-12-10T16:05:00+08:00');
  const normalRes = await runDualDigest({
    window: '1605',
    dryRun: true,
    nowMs: reviewNow,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [
      {
        id: 'us-nfp-next',
        title: '美國 NFP 非農就業報告',
        targetIso: '2026-12-18T21:30:00+08:00',
        level: '一級就業催化劑',
      },
    ],
  });

  assert.equal(normalRes.windowMode, '1605');
  assert.equal(normalRes.windowLabel, '16:05 CST 結算覆盤');
  assert.equal(normalRes.decision.deployRatioPct, 25);
  assert.equal(normalRes.staleness.isStale, false);
  assert.ok(normalRes.message.body.includes('25%'));
  assert.equal(normalRes.message.body.includes('總經行事曆過期預警'), false);

  // Case C: Tier-2 inside current round => 15% caution
  const cautionRes = await runDualDigest({
    window: '2230',
    dryRun: true,
    nowMs: Date.parse('2026-12-10T22:30:00+08:00'),
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: [
      {
        id: 'us-ism-pmi',
        title: '美國 ISM 製造業 PMI',
        targetIso: '2026-12-11T10:00:00+08:00',
        level: '二級數據',
      },
    ],
  });
  assert.equal(cautionRes.decision.deployRatioPct, 15);
  assert.ok(cautionRes.message.body.includes('15%'));
});

test('4. Binance REST mock fetch vs unreachable network graceful fallback to COINS_CONFIG', async () => {
  const btcFallback = COINS_CONFIG.find((c) => c.symbol === 'BTC').fallbackPrice;
  const ethFallback = COINS_CONFIG.find((c) => c.symbol === 'ETH').fallbackPrice;

  // Unreachable network falls back cleanly to COINS_CONFIG without throwing
  const offlineRes = await runDualDigest({
    window: '2230',
    dryRun: true,
    skipNetwork: false,
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
    radarEvents: [],
  });
  assert.equal(offlineRes.ok, true);
  assert.equal(offlineRes.priceSource, 'baseline');
  assert.equal(offlineRes.decision.coins.BTC.spot, btcFallback);
  assert.equal(offlineRes.decision.coins.ETH.spot, ethFallback);

  // Live mocked Binance REST ticker + 1h/4h klines
  const makeKlines = (basePrice, count) =>
    Array.from({ length: count }, (_, idx) => [
      1796800000000 + idx * 3600_000,
      String(basePrice),
      String(basePrice * 1.01),
      String(basePrice * 0.99),
      String(basePrice * 1.002),
      '100',
    ]);

  const liveRes = await runDualDigest({
    window: '2230',
    dryRun: true,
    skipNetwork: false,
    fetchImpl: async (url) => {
      const u = String(url);
      const isBtc = u.includes('BTCUSDT');
      const price = isBtc ? 54000 : 1650;
      if (u.includes('/ticker/24hr')) {
        return {
          ok: true,
          json: async () => ({
            lastPrice: String(price),
            priceChangePercent: '2.15',
            highPrice: String(price * 1.02),
            lowPrice: String(price * 0.98),
          }),
        };
      }
      if (u.includes('/klines')) {
        return {
          ok: true,
          json: async () => makeKlines(price, 30),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    radarEvents: [],
  });

  assert.equal(liveRes.priceSource, 'binance_rest');
  assert.equal(liveRes.decision.coins.BTC.spot, 54000);
  assert.equal(liveRes.decision.coins.ETH.spot, 1650);
  assert.ok(liveRes.message.strikes.BTC.nearStrike < 54000);
  assert.equal(liveRes.message.strikes.BTC.nearStrike % 250, 0);
  assert.ok(liveRes.message.strikes.ETH.nearStrike < 1650);
  assert.equal(liveRes.message.strikes.ETH.nearStrike % 5, 0);

  // Pure buildDualInvestDigestMessage testMode prefix check
  const testMsg = buildDualInvestDigestMessage({
    decision: liveRes.decision,
    slot: { targetSettlementLabel: '2026-12-11 16:00 CST' },
    staleness: liveRes.staleness,
    windowMode: '1605',
    priceSource: 'binance_rest',
    testMode: true,
  });
  assert.ok(testMsg.title.startsWith('[測試]'));
  assert.ok(testMsg.title.includes('16:05 CST 結算覆盤'));
});

test('5. fetchDigestGistLedger rejects null binanceAvailableUsdt and normalizes partial Gist portfolio safely', async () => {
  const nullCashRes = await fetchDigestGistLedger({
    env: { CWS_GIST_TOKEN: 't', CWS_GIST_ID: 'g1' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        files: {
          'cws_v17_cloud_sync.json': {
            content: JSON.stringify({
              data: { cws_v17_portfolio_state: { binanceAvailableUsdt: null } },
            }),
          },
        },
      }),
    }),
  });
  assert.equal(nullCashRes.portfolio.binanceAvailableUsdt, PORTFOLIO_BASELINE.binanceAvailableUsdt);

  const partialRes = await fetchDigestGistLedger({
    env: { CWS_GIST_TOKEN: 't', CWS_GIST_ID: 'g2' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        files: {
          'cws_v17_cloud_sync.json': {
            content: JSON.stringify({
              data: {
                cws_v17_portfolio_state: {
                  binanceAvailableUsdt: 2100,
                  positions: { ETH: { held: 0.8, avgPrice: 1500 } },
                },
              },
            }),
          },
        },
      }),
    }),
  });
  assert.equal(partialRes.ledgerSource, 'gist');
  assert.equal(partialRes.portfolio.binanceAvailableUsdt, 2100);
  assert.equal(partialRes.portfolio.positions.ETH.held, 0.8);
  assert.ok(partialRes.portfolio.positions.BTC, 'normalizePortfolioState preserves all 6 coin entries');
});
