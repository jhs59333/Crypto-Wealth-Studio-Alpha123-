import test from 'node:test';
import assert from 'node:assert/strict';

import { PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import {
  buildWealthLoopMessage,
  evaluateZeroAudit,
  parseWealthLoopArgs,
  runWealthLoopPush,
} from './notify-wealth-loop.mjs';
import { dispatchMultiChannelPush } from './watch-binance-alpha-airdrops.mjs';

test('1. parseWealthLoopArgs & evaluateZeroAudit detect GREEN vs P0_ALERT cash breach (< $600)', () => {
  assert.deepEqual(parseWealthLoopArgs(['--dry-run', '--test', '--privacy']), {
    dryRun: true,
    test: true,
    privacy: true,
  });

  const okAudit = evaluateZeroAudit({
    portfolio: { ...PORTFOLIO_BASELINE, binanceAvailableUsdt: 1399.06 },
    decision: { isCurrentRoundMacroAlert: false, openCount: 0, regimeId: 'normal_precision' },
    staleness: { isStale: false },
  });
  assert.equal(okAudit.status, 'GREEN');
  assert.equal(okAudit.cashOk, true);

  const breachAudit = evaluateZeroAudit({
    portfolio: { ...PORTFOLIO_BASELINE, binanceAvailableUsdt: 450 },
    decision: { isCurrentRoundMacroAlert: false, openCount: 0, regimeId: 'normal_precision' },
    staleness: { isStale: false },
  });
  assert.equal(breachAudit.status, 'P0_ALERT');
  assert.equal(breachAudit.cashOk, false);
  assert.ok(breachAudit.reasons[0].includes('600'));
});

test('2. buildWealthLoopMessage stays <= 25 lines, preserves BTC/ETH ticks < spot, and detects deep-water hits', async () => {
  const nowMs = Date.parse('2026-12-13T16:00:00+08:00');
  const res = await runWealthLoopPush({
    dryRun: true,
    nowMs,
    portfolio: PORTFOLIO_BASELINE,
    radarEvents: RADAR_EVENTS,
    prices: {
      BTC: { price: 47728, change24h: 0.7, high24h: 48200, low24h: 47100, source: 'binance_rest' },
      ETH: { price: 1350, change24h: -2.1, high24h: 1470, low24h: 1340, source: 'binance_rest' }, // hits $1,360
    },
  });

  const { message } = res;
  assert.ok(message.lineCount <= 25, `Line count (${message.lineCount}) must stay <= 25`);
  assert.ok(message.title.includes('Wealth Loop'));
  assert.ok(message.body.includes('Observe'));
  assert.ok(message.body.includes('Zero Audit'));
  assert.ok(message.body.includes('Execute'));
  assert.ok(message.body.includes('Friction'));
  assert.ok(message.body.includes('Loop Refine'));
  assert.ok(message.body.includes('⚡'), 'spot $1,350 <= $1,360 should flag deep-water hit');

  for (const sym of ['BTC', 'ETH']) {
    const s = message.strikes[sym];
    const tick = sym === 'BTC' ? 250 : 5;
    assert.ok(s.nearStrike > 0 && s.nearStrike < s.spot, `${sym} nearStrike < spot`);
    assert.ok(s.deepStrike > 0 && s.deepStrike < s.spot, `${sym} deepStrike < spot`);
    assert.equal(s.nearStrike % tick, 0);
    assert.equal(s.deepStrike % tick, 0);
  }
});

test('3. privacyMode=true masks cash, order amounts, and DCA budget as •••••', async () => {
  const res = await runWealthLoopPush({
    dryRun: true,
    privacyMode: true,
    nowMs: Date.parse('2026-12-13T16:00:00+08:00'),
    portfolio: { ...PORTFOLIO_BASELINE, binanceAvailableUsdt: 1399.06 },
    radarEvents: RADAR_EVENTS,
    prices: {
      BTC: { price: 47728, change24h: 0.7, source: 'binance_rest' },
      ETH: { price: 1463.85, change24h: 0.5, source: 'binance_rest' },
    },
  });

  assert.ok(res.message.body.includes('•••••'));
  assert.equal(res.message.body.includes('1,399.06'), false);
  assert.equal(res.message.body.includes('$6.07'), false);
  assert.equal(res.message.body.includes('0.05'), false);
});

test('4. runWealthLoopPush dispatches formatted Wealth Loop digest to Telegram Bot API', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: JSON.parse(init?.body || '{}') });
    if (String(url).includes('api.telegram.org')) {
      return { ok: true, status: 200, async json() { return { ok: true }; } };
    }
    if (String(url).includes('/ticker/24hr')) {
      const isBtc = String(url).includes('BTCUSDT');
      return {
        ok: true,
        async json() {
          return {
            lastPrice: isBtc ? '47728' : '1463.85',
            priceChangePercent: '0.70',
            highPrice: isBtc ? '48300' : '1490',
            lowPrice: isBtc ? '47000' : '1430',
          };
        },
      };
    }
    if (String(url).includes('/klines')) {
      return { ok: true, async json() { return []; } };
    }
    return { ok: false, status: 404, async json() { return {}; } };
  };

  const res = await runWealthLoopPush({
    dryRun: false,
    skipNetwork: false,
    nowMs: Date.parse('2026-12-13T16:00:00+08:00'),
    fetchImpl: mockFetch,
    env: {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_CHAT_ID: '99887766',
    },
  });

  const tgDelivery = res.deliveries.find((d) => d.channel === 'telegram');
  assert.ok(tgDelivery && tgDelivery.ok === true && tgDelivery.status === 200);
  const tgCall = calls.find((c) => c.url.includes('api.telegram.org/bot123456:TEST_TOKEN/sendMessage'));
  assert.ok(tgCall);
  assert.equal(tgCall.body.chat_id, '99887766');
  assert.ok(tgCall.body.text.includes('🔄 Wealth Loop'));
  assert.ok(tgCall.body.text.includes('Zero Audit'));
});

test('5. runWealthLoopPush returns ok=false on delivery failure and normalizes Gist ledger safely', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('api.telegram.org')) {
      return { ok: false, status: 500, async json() { return { ok: false }; } };
    }
    if (u.includes('api.github.com/gists/gist-123')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            files: {
              'cws_v17_cloud_sync.json': {
                content: JSON.stringify({
                  data: {
                    cws_v17_portfolio_state: {
                      binanceAvailableUsdt: 1888.5,
                      positions: { BTC: { held: 0.02, avgPrice: 55000 } },
                    },
                  },
                }),
              },
            },
          };
        },
      };
    }
    return { ok: false, status: 503, async json() { return {}; } };
  };

  const res = await runWealthLoopPush({
    dryRun: false,
    skipNetwork: false,
    nowMs: Date.parse('2026-12-13T16:00:00+08:00'),
    fetchImpl: mockFetch,
    env: {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      TELEGRAM_CHAT_ID: '99887766',
      CWS_GIST_TOKEN: 'ghp_test',
      CWS_GIST_ID: 'gist-123',
    },
  });

  assert.equal(res.ok, false, 'runWealthLoopPush must return ok=false when Telegram push fails');
  assert.equal(res.ledgerSource, 'gist');
  assert.equal(res.zeroAudit.liveCash, 1888.5);
  assert.ok(res.message.body.includes('1,888.50 U'));
});

test('6. dispatchMultiChannelPush retries transient fetch failed and skips retry on HTTP 400', async () => {
  let transientCalls = 0;
  const retryRes = await dispatchMultiChannelPush(
    { title: 'Test', body: 'Retry check' },
    {
      env: { TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_CHAT_ID: '456' },
      retryDelayMs: 0,
      fetchImpl: async () => {
        transientCalls += 1;
        if (transientCalls === 1) throw new TypeError('fetch failed');
        return { ok: true, status: 200 };
      },
    }
  );
  assert.equal(transientCalls, 2);
  assert.equal(retryRes[0]?.ok, true);

  let badReqCalls = 0;
  const noRetryRes = await dispatchMultiChannelPush(
    { title: 'Test', body: 'No retry on 400' },
    {
      env: { TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_CHAT_ID: '456' },
      retryDelayMs: 0,
      fetchImpl: async () => {
        badReqCalls += 1;
        return { ok: false, status: 400 };
      },
    }
  );
  assert.equal(badReqCalls, 1);
  assert.equal(noRetryRes[0]?.ok, false);
  assert.equal(noRetryRes[0]?.status, 400);
});
