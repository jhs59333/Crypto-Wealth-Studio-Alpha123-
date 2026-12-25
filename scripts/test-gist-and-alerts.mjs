import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GIST_FILENAME,
  mergeSyncPayloads,
  safeAutoPushToGist,
} from '../src/utils/gistSync.js';
import {
  evaluatePriceAlerts,
  readAlertHistory,
  resetAlertCooldowns,
} from '../src/utils/priceAlerts.js';
import {
  buildDualInvestDigestMessage,
} from './notify-dual-invest-digest.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runDailyAlphaBrief,
  runWatchPass,
} from './watch-binance-alpha-airdrops.mjs';
import {
  ALPHA_WATCH_GIST_FILENAME,
  fetchSharedGistLedger,
  formatGistDegradeNotice,
  saveGistAlphaWatchState,
} from './lib/gistLedger.mjs';
import { getDailySettlementSlot } from '../src/utils/dualInvestEngine.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('1. gistSync mergeSyncPayloads merges deepWaterOrders by ID & safeAutoPushToGist merges before PATCH', async () => {
  const merged = mergeSyncPayloads(
    {
      updatedAt: '2026-12-20T10:00:00Z',
      data: {
        cws_v17_portfolio_state: {
          binanceAvailableUsdt: 1200,
          deepWaterOrders: [{ id: 'ord-a', symbol: 'ETH', limitPrice: 1360, qty: 0.05 }],
        },
      },
    },
    {
      updatedAt: '2026-12-20T12:00:00Z',
      data: {
        cws_v17_portfolio_state: {
          binanceAvailableUsdt: 1200,
          deepWaterOrders: [
            { id: 'ord-a', symbol: 'ETH', limitPrice: 1350, qty: 0.05 },
            { id: 'ord-b', symbol: 'BTC', limitPrice: 40000, qty: 0.005 },
          ],
        },
      },
    }
  );
  const ids = merged.data.cws_v17_portfolio_state.deepWaterOrders.map((o) => o.id).sort();
  assert.deepEqual(ids, ['ord-a', 'ord-b']);

  const origFetch = globalThis.fetch;
  const origStorage = globalThis.localStorage;
  const origWindow = globalThis.window;
  const mem = createMemStorage();
  mem.setItem(
    'cws_v17_alpha_accounts',
    JSON.stringify([{ id: 'acc-1', name: '主帳號', entries: { '2026-12-20': { actualVolume: 16384 } } }])
  );
  globalThis.localStorage = mem;
  globalThis.window = { dispatchEvent: () => {} };

  let patchedContent = null;
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === 'PATCH') {
      const body = JSON.parse(opts.body);
      patchedContent = JSON.parse(body.files[GIST_FILENAME].content);
      return new Response(JSON.stringify({ id: 'gist-1' }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify({
              updatedAt: '2026-12-21T00:00:00Z',
              data: {
                cws_v17_alpha_accounts: [
                  {
                    id: 'acc-1',
                    name: '主帳號',
                    entries: { '2026-12-21': { actualVolume: 32768 } },
                  },
                ],
              },
            }),
          },
        },
      }),
      { status: 200 }
    );
  };
  try {
    await safeAutoPushToGist('tok', 'gist-1');
    assert.ok(patchedContent, 'expected safeAutoPushToGist to PATCH merged payload');
    const entries = patchedContent.data.cws_v17_alpha_accounts[0].entries;
    assert.ok(entries['2026-12-20'], 'local entry preserved');
    assert.ok(entries['2026-12-21'], 'newer cloud entry preserved instead of overwritten');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.localStorage = origStorage;
    globalThis.window = origWindow;
  }
});

test('2. priceAlerts persists cooldowns across reloads, skips executed TP & records webhook failure', async () => {
  const origStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  const mem = createMemStorage();
  mem.setItem(
    'cws_v17_portfolio_state',
    JSON.stringify({
      positions: { LINK: { held: 10, avgPrice: 10 } },
      takeProfitPlans: {
        LINK: [
          { id: 'tp-done', label: '已完成', targetPrice: 11, sellPct: 20, status: 'executed' },
        ],
      },
      corridorThresholds: { BTC: { low: 10000, high: 70000 }, ETH: { low: 1000, high: 2200 } },
    })
  );
  globalThis.localStorage = mem;
  globalThis.fetch = async () => new Response('boom', { status: 500 });

  try {
    resetAlertCooldowns();
    const cfg = {
      enabled: true,
      cooldownMinutes: 60,
      soundEnabled: false,
      browserNotify: false,
      webhookUrl: 'https://discord.com/api/webhooks/1/a',
      useProxy: true,
      customRules: [{ id: 'r1', symbol: 'BTC', condition: 'below', target: 46000, enabled: true }],
    };
    const prices = {
      BTC: { price: 45000, source: 'ws' },
      LINK: { price: 12, source: 'ws' },
    };
    const first = evaluatePriceAlerts(prices, cfg);
    assert.ok(first.length >= 1);
    assert.equal(
      first.some((item) => String(item.key || '').includes('tp-done')),
      false,
      'executed take-profit tranche must be skipped'
    );
    assert.ok(
      first.some((item) => String(item.key || '').includes('r1')),
      'custom BTC alert rule should trigger'
    );
    assert.ok(mem.getItem('cws_v17_alert_cooldowns'), 'cooldowns should persist to localStorage');

    // Second call with same persisted storage stays suppressed
    const second = evaluatePriceAlerts(prices, cfg);
    assert.equal(second.length, 0);

    // Wait briefly for webhook promise to flush failure history
    await new Promise((r) => setTimeout(r, 25));
    const hist = readAlertHistory();
    assert.ok(Array.isArray(hist) && hist.length >= 1);
  } finally {
    globalThis.localStorage = origStorage;
    globalThis.fetch = origFetch;
  }
});

test('3. Dual digest supports privacyMode & Gist degradation notice; Alpha daily brief runs offline in testMode', async () => {
  const slot = getDailySettlementSlot(Date.parse('2026-12-10T22:30:00+08:00'));
  const msg = buildDualInvestDigestMessage({
    decision: {
      deployRatioPct: 25,
      settlementLabel: slot.targetSettlementLabel,
      coins: {
        BTC: {
          spot: 45000,
          change24h: 0.5,
          principalUsd: 250,
          isSkipped: false,
          strikePrice: 43000,
          referenceStrikes: { near: { strikePrice: 43500 }, far: { strikePrice: 42000 } },
        },
        ETH: {
          spot: 1500,
          change24h: -0.5,
          principalUsd: 120,
          isSkipped: false,
          strikePrice: 1420,
          referenceStrikes: { near: { strikePrice: 1440 }, far: { strikePrice: 1380 } },
        },
      },
    },
    slot,
    windowMode: '2230',
    privacyMode: true,
    gistError: 'HTTP 401',
  });
  assert.ok(msg.body.includes('•••••'));
  assert.equal(msg.body.includes('$250.00 U'), false);
  assert.equal(msg.body.includes('$120.00 U'), false);
  assert.ok(msg.body.includes('HTTP 401'));
  assert.ok(formatGistDegradeNotice('HTTP 401').includes('HTTP 401'));

  let networkCalls = 0;
  const offlineBrief = await runDailyAlphaBrief({
    dryRun: true,
    testMode: true,
    fetchImpl: async () => {
      networkCalls += 1;
      throw new Error('should not hit network in testMode');
    },
  });
  assert.equal(networkCalls, 0);
  assert.equal(offlineBrief.ok, true);
});

test('4. Alpha watch state uses isolated Gist file & persists consecutiveFailures on outage', async () => {
  const patches = [];
  const env = { CWS_GIST_TOKEN: 'tok', CWS_GIST_ID: 'gist-99' };
  const fakeWatchState = {
    initialized: true,
    seenIds: ['id-1'],
    consecutiveFailures: 2,
    lastCheckedAt: '2026-12-25T00:00:00Z',
    lastNotifiedAt: '',
  };

  const saved = await saveGistAlphaWatchState({
    env,
    watchState: fakeWatchState,
    fetchImpl: async (url, opts = {}) => {
      patches.push({ url: String(url), method: opts.method, body: JSON.parse(opts.body) });
      return new Response(JSON.stringify({ id: 'gist-99' }), { status: 200 });
    },
  });
  assert.equal(saved.ok, true);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].method, 'PATCH');
  assert.deepEqual(Object.keys(patches[0].body.files), [ALPHA_WATCH_GIST_FILENAME]);
  assert.equal(patches[0].body.files[GIST_FILENAME], undefined);

  const ledger = await fetchSharedGistLedger({
    env,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          files: {
            [ALPHA_WATCH_GIST_FILENAME]: { content: JSON.stringify(fakeWatchState) },
            [GIST_FILENAME]: { content: JSON.stringify({ data: {} }) },
          },
        }),
        { status: 200 }
      ),
  });
  assert.deepEqual(ledger.alphaWatchState.seenIds, ['id-1']);
  assert.equal(ledger.alphaWatchState.consecutiveFailures, 2);

  // Verify runWatchPass persists consecutiveFailures to isolated Gist file when all sources fail
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cws-alpha-outage-'));
  const statePath = path.join(tmpDir, 'state.json');
  const outagePatches = [];
  try {
    const res = await runWatchPass({
      statePath,
      env,
      dryRun: false,
      fetchImpl: async (url, opts = {}) => {
        if (opts.method === 'PATCH' && String(url).includes('/gists/')) {
          outagePatches.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'gist-99' }), { status: 200 });
        }
        if (String(url).includes('/gists/')) {
          return new Response(
            JSON.stringify({
              files: {
                [ALPHA_WATCH_GIST_FILENAME]: {
                  content: JSON.stringify({ initialized: true, seenIds: ['x'], consecutiveFailures: 1 }),
                },
                [GIST_FILENAME]: { content: JSON.stringify({ data: {} }) },
              },
            }),
            { status: 200 }
          );
        }
        throw new Error('upstream down');
      },
    });
    assert.equal(res.ok, false);
    assert.equal(res.consecutiveFailures, 2);
    assert.equal(outagePatches.length, 1);
    const patchedState = JSON.parse(outagePatches[0].files[ALPHA_WATCH_GIST_FILENAME].content);
    assert.equal(patchedState.consecutiveFailures, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. priceAlerts cross-tab cooldown merge uses Math.max (newer localStorage wins)', () => {
  const origStorage = globalThis.localStorage;
  const mem = createMemStorage();
  mem.setItem(
    'cws_v17_portfolio_state',
    JSON.stringify({
      positions: {},
      takeProfitPlans: {},
      corridorThresholds: { BTC: { low: 10000, high: 70000 }, ETH: { low: 1000, high: 2200 } },
    })
  );
  globalThis.localStorage = mem;
  try {
    resetAlertCooldowns();
    const cfg = {
      enabled: true,
      cooldownMinutes: 60,
      soundEnabled: false,
      browserNotify: false,
      webhookUrl: '',
      customRules: [{ id: 'tab-rule', symbol: 'BTC', condition: 'below', target: 46000, enabled: true }],
    };
    const prices = { BTC: { price: 45000, source: 'ws' } };
    // First call records cooldown at t0; simulate cooldown expiration in memory using Date.now override
    const origNow = Date.now;
    const baseNow = origNow();
    try {
      Date.now = () => baseNow;
      const first = evaluatePriceAlerts(prices, cfg);
      assert.equal(first.length, 1);

      // Advance time past 60m cooldown so in-memory ts (baseNow) is expired
      const laterNow = baseNow + 61 * 60 * 1000;
      Date.now = () => laterNow;

      // Another tab refreshed the cooldown in localStorage just 1 minute ago
      const otherTabTs = laterNow - 60 * 1000;
      mem.setItem('cws_v17_alert_cooldowns', JSON.stringify({ 'custom-tab-rule': otherTabTs }));

      const second = evaluatePriceAlerts(prices, cfg);
      assert.equal(second.length, 0, 'newer localStorage cooldown from another tab must suppress re-trigger');
      const saved = JSON.parse(mem.getItem('cws_v17_alert_cooldowns'));
      assert.equal(saved['custom-tab-rule'], otherTabTs);
    } finally {
      Date.now = origNow;
    }
  } finally {
    globalThis.localStorage = origStorage;
  }
});
