import test from 'node:test';
import assert from 'node:assert/strict';

import { PORTFOLIO_BASELINE, RADAR_EVENTS } from '../src/data/marketSnapshot.js';
import {
  buildWealthLoopMessage,
  evaluateZeroAudit,
  parseWealthLoopArgs,
  runWealthLoopPush,
} from './notify-wealth-loop.mjs';
import {
  computeRunwayMetrics,
  evaluateCrashLetterTrigger,
  evaluateZeroAudit as evaluateCoreZeroAudit,
  mergeFrictionLogs,
  normalizeWealthLoopPrefs,
} from '../src/utils/wealthLoopCore.js';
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

test('7. wealthLoopCore: computeRunwayMetrics, evaluateCrashLetterTrigger, normalizeWealthLoopPrefs & 4-check Zero Audit', () => {
  // Unconfigured runway
  const uncfg = computeRunwayMetrics({ outsideLiquidCashUsd: 10000, monthlyExpenseUsd: 0 });
  assert.equal(uncfg.configured, false);
  assert.equal(uncfg.runwayMonths, null);

  // Danger (< 6M) vs Caution (6..target) vs Safe (>= target)
  assert.equal(computeRunwayMetrics({ outsideLiquidCashUsd: 4000, monthlyExpenseUsd: 1000, enoughTargetMonths: 12 }).status, 'danger');
  assert.equal(computeRunwayMetrics({ outsideLiquidCashUsd: 8000, monthlyExpenseUsd: 1000, enoughTargetMonths: 12 }).status, 'caution');
  const safe = computeRunwayMetrics({ outsideLiquidCashUsd: 18000, monthlyExpenseUsd: 1500, enoughTargetMonths: 12 });
  assert.equal(safe.status, 'safe');
  assert.equal(safe.runwayMonths, 12);
  assert.equal(safe.progressPct, 100);

  // Crash Letter triggers
  const modCrash = evaluateCrashLetterTrigger({ prices: { BTC: { price: 80000 }, ETH: { price: 3600 } } });
  assert.equal(modCrash.active, true);
  assert.equal(modCrash.isModerateCrash, true);
  assert.equal(modCrash.severity, 'medium');

  const deepCrash = evaluateCrashLetterTrigger({ prices: { BTC: { price: 48000 }, ETH: { price: 1500 } } });
  assert.equal(deepCrash.active, true);
  assert.equal(deepCrash.isDeepCrash, true);
  assert.equal(deepCrash.severity, 'high');

  const calm = evaluateCrashLetterTrigger({ prices: { BTC: { price: 110000 }, ETH: { price: 4200 } } });
  assert.equal(calm.active, false);

  // Prefs normalize & friction log merge dedup
  const prefs = normalizeWealthLoopPrefs({
    outsideLiquidCashUsd: -50,
    monthlyExpenseUsd: 'abc',
    enoughTargetMonths: 999,
    frictionLogs: [
      { id: 'f1', dateKey: '2026-12-28', text: 'A', createdAt: '2026-12-28T08:00:00Z' },
      { id: 'f1', dateKey: '2026-12-28', text: 'DUP', createdAt: '2026-12-28T08:00:00Z' },
      { id: 'f2', dateKey: '2026-12-29', text: '   ', createdAt: '2026-12-29T08:00:00Z' },
    ],
  });
  assert.equal(prefs.outsideLiquidCashUsd, 0);
  assert.equal(prefs.monthlyExpenseUsd, 0);
  assert.equal(prefs.enoughTargetMonths, 120);
  assert.equal(prefs.frictionLogs.length, 1);

  const merged = mergeFrictionLogs(
    prefs.frictionLogs,
    [{ id: 'f3', dateKey: '2026-12-29', text: 'B', createdAt: '2026-12-29T08:00:00Z' }]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'f3');

  // Structured 4-check Zero Audit + runway < 3M warning
  const audit = evaluateCoreZeroAudit({
    portfolio: { binanceAvailableUsdt: 1200 },
    decision: { isCurrentRoundMacroAlert: false, openCount: 0, regimeId: 'normal_precision' },
    staleness: { isStale: false },
    runway: { configured: true, runwayMonths: 2, enoughTargetMonths: 12 },
  });
  assert.equal(audit.status, 'GREEN');
  assert.equal(audit.checks.length, 4);
  assert.ok(audit.warnings.some((w) => w.includes('2 個月')));
});

test('8. Vite SSR WealthLoopDrawer renders cleanly and masks sensitive values in privacyMode', async () => {
  const { createServer } = await import('vite');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/WealthLoopDrawer.jsx');
    const WealthLoopDrawer = mod.default;
    const baseProps = {
      open: true,
      onClose: () => {},
      zeroAudit: evaluateCoreZeroAudit({
        portfolio: { binanceAvailableUsdt: 1399.06 },
        decision: { isCurrentRoundMacroAlert: false, currentRoundTier2Warning: true, openCount: 0, regimeId: 'normal_precision' },
        staleness: { isStale: false },
        runway: computeRunwayMetrics({ outsideLiquidCashUsd: 24000, monthlyExpenseUsd: 2000, enoughTargetMonths: 12 }),
      }),
      runway: computeRunwayMetrics({ outsideLiquidCashUsd: 24000, monthlyExpenseUsd: 2000, enoughTargetMonths: 12 }),
      prefs: normalizeWealthLoopPrefs({
        outsideLiquidCashUsd: 24000,
        monthlyExpenseUsd: 2000,
        enoughTargetMonths: 12,
        frictionLogs: [
          {
            id: 'fric-secret',
            dateKey: '2026-12-29',
            text: '想偷動 $5,000 加碼 ETH',
            proposal: '鎖住 $5,000 乾粉',
            createdAt: '2026-12-29T08:00:00Z',
          },
        ],
      }),
      onUpdatePrefs: () => {},
      crashState: evaluateCrashLetterTrigger({ prices: { BTC: { price: 48600 }, ETH: { price: 1548 } } }),
      currencyPrefs: { currency: 'USD', usdTwdRate: 32.5, autoRate: true },
    };

    const normalHtml = renderToStaticMarkup(React.createElement(WealthLoopDrawer, { ...baseProps, privacyMode: false }));
    assert.ok(normalHtml.includes('1,399.06'));
    assert.ok(normalHtml.includes('12 個月'));
    assert.ok(normalHtml.includes('Crash Letter'));
    assert.ok(normalHtml.includes('雙幣處 15% 降載警戒模式'));
    assert.ok(normalHtml.includes('想偷動 $5,000 加碼 ETH'));

    const privHtml = renderToStaticMarkup(React.createElement(WealthLoopDrawer, { ...baseProps, privacyMode: true }));
    assert.ok(privHtml.includes('•••••'));
    assert.equal(privHtml.includes('1,399.06'), false);
    assert.equal(privHtml.includes('$5,000'), false, 'Friction log dollar amounts must be masked in privacyMode');
    assert.ok(privHtml.includes('雙幣處 15% 降載警戒模式'), 'Non-monetary risk warning must remain visible in privacyMode');
    assert.equal(privHtml.includes('24000'), true); // inside input value attribute, type="password" masks visually
    assert.ok(privHtml.includes('type="password"'), 'Sensitive runway inputs must switch to type="password" in privacyMode');
  } finally {
    await vite.close();
  }
});

test('9. RADAR_EVENTS includes full 2027 March-June Tier-1 macro schedule', async () => {
  const { classifyMacroEventTier } = await import('../src/utils/dualInvestEngine.js');
  const h1Events = RADAR_EVENTS.filter((ev) => /^2027-0[3-6]-/.test(String(ev.targetIso || '')));
  assert.ok(h1Events.length >= 15, `Expected >= 15 events in 2027-03..2027-06, got ${h1Events.length}`);
  const tier1Count = h1Events.filter((ev) => classifyMacroEventTier(ev) === 1).length;
  assert.ok(tier1Count >= 15, `Expected >= 15 Tier-1 events in 2027-03..2027-06, got ${tier1Count}`);
});

test('10. gistSync mergeSyncPayloads & smartSyncWithGist handle cws_v17_wealth_loop_prefs changes', async () => {
  const { mergeSyncPayloads, smartSyncWithGist, LOCAL_UPDATED_AT_KEY, GIST_FILENAME } = await import(
    '../src/utils/gistSync.js'
  );
  const localPayload = {
    schemaVersion: 'cws_v17_sync_1',
    updatedAt: '2026-12-30T06:00:00.000Z',
    data: {
      cws_v17_wealth_loop_prefs: {
        schemaVersion: 1,
        outsideLiquidCashUsd: 24000,
        monthlyExpenseUsd: 2000,
        enoughTargetMonths: 18,
        frictionLogs: [
          { id: 'f-local', dateKey: '2026-12-30', text: 'Local note', createdAt: '2026-12-30T06:00:00Z' },
        ],
      },
    },
  };
  const cloudPayload = {
    schemaVersion: 'cws_v17_sync_1',
    updatedAt: '2026-12-30T05:00:00.000Z',
    data: {
      cws_v17_wealth_loop_prefs: {
        schemaVersion: 1,
        outsideLiquidCashUsd: 18000,
        monthlyExpenseUsd: 2000,
        enoughTargetMonths: 12,
        frictionLogs: [
          { id: 'f-cloud', dateKey: '2026-12-29', text: 'Cloud note', createdAt: '2026-12-29T05:00:00Z' },
        ],
      },
    },
  };
  const merged = mergeSyncPayloads(localPayload, cloudPayload);
  assert.equal(merged.data.cws_v17_wealth_loop_prefs.outsideLiquidCashUsd, 24000);
  assert.equal(merged.data.cws_v17_wealth_loop_prefs.enoughTargetMonths, 18);
  assert.deepEqual(
    merged.data.cws_v17_wealth_loop_prefs.frictionLogs.map((l) => l.id),
    ['f-local', 'f-cloud']
  );

  // Mock localStorage + fetch to verify Runway-only edit triggers PATCH instead of skipping as up-to-date
  const store = new Map([
    [LOCAL_UPDATED_AT_KEY, '2026-12-30T06:00:00.000Z'],
    ['cws_v17_wealth_loop_prefs', JSON.stringify(localPayload.data.cws_v17_wealth_loop_prefs)],
    ['cws_v17_gist_config', JSON.stringify({ lastSyncedAt: '2026-12-30T05:30:00.000Z' })],
  ]);
  const origLS = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  let patched = false;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'PATCH') {
      patched = true;
      return { ok: true, status: 200, async json() { return {}; } };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          files: {
            [GIST_FILENAME]: { content: JSON.stringify(cloudPayload) },
          },
        };
      },
    };
  };
  try {
    const res = await smartSyncWithGist('ghp_mock', 'gist-1');
    assert.equal(res.action, 'pushed');
    assert.equal(patched, true, 'Wealth Loop prefs-only change must PATCH to Gist');
  } finally {
    globalThis.localStorage = origLS;
    globalThis.fetch = origFetch;
  }
});
