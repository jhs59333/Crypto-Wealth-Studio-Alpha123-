import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import { Coins } from 'lucide-react';
import {
  buildTodayAlphaForecast,
  classifyAlphaAirdropAnnouncement,
  detectNewAlphaAnnouncements,
  extractAlphaEventDetails,
  fetchBinanceAlphaAnnouncements,
  formatAlphaAirdropNotification,
  normalizeAndFilterAnnouncements,
} from '../src/utils/alphaAnnouncementCore.js';
import {
  computeAccountRolling15,
  evaluateAlphaAccountsForAirdrop,
} from '../src/utils/alphaStore.js';
import alphaHandler from '../api/alpha-announcements.js';
import { runDailyAlphaBrief, runWatchPass } from './watch-binance-alpha-airdrops.mjs';

test('1. Classifier accurately identifies Alpha Airdrop / Box / TGE / Listing and rejects noise', () => {
  const airdrop = classifyAlphaAirdropAnnouncement({
    title: 'Binance Alpha to List Concrete (CT) and Launch Airdrop for Eligible Alpha Points Users',
  });
  assert.ok(airdrop);
  assert.equal(airdrop.category, 'airdrop');
  assert.equal(airdrop.isAirdropConfirmed, true);
  assert.equal(airdrop.tokenHint, 'CT');

  const box = classifyAlphaAirdropAnnouncement({
    title: '幣安 Alpha Box 空投活動開啟：達 245 Alpha 積分先到先得領取 (XDP) 空投',
  });
  assert.ok(box);
  assert.equal(box.category, 'alpha_box');
  assert.equal(box.isAirdropConfirmed, true);
  assert.equal(box.tokenHint, 'XDP');

  const tge = classifyAlphaAirdropAnnouncement({
    title: 'Notice on Exclusive TGE on Binance Alpha with River (RIVER)',
  });
  assert.ok(tge);
  assert.equal(tge.category, 'tge');
  assert.equal(tge.isAirdropConfirmed, true);
  assert.equal(tge.tokenHint, 'RIVER');

  const listingOnly = classifyAlphaAirdropAnnouncement({
    title: 'Binance Alpha Will Feature FooBar (FOO)',
  });
  assert.ok(listingOnly);
  assert.equal(listingOnly.category, 'alpha_listing');
  assert.equal(listingOnly.isAirdropConfirmed, false);
  assert.equal(listingOnly.tokenHint, 'FOO');

  // Non-Alpha noise or tick-size updates must be rejected
  assert.equal(
    classifyAlphaAirdropAnnouncement({
      title: 'Binance Futures Will Adjust Tick Size and Leverage Tiers for ETHUSDT',
    }),
    null
  );
  assert.equal(
    classifyAlphaAirdropAnnouncement({
      title: 'Notice of Removal of Spot Trading Pairs - 2026-12-04 Binance Alpha Test',
    }),
    null
  );
});

test('2. Deduplication prefers Official Binance CMS over secondary RSS and supports first-run seeding', () => {
  const ts = Date.parse('2026-12-04T10:00:00Z');
  const normalized = normalizeAndFilterAnnouncements([
    {
      source: '動區動趨 BlockTempo',
      sourceTier: 'news',
      title: '幣安 Alpha 將上線 Concrete (CT) 並發放空投',
      url: 'https://www.blocktempo.com/ct-alpha/',
      publishedTs: ts + 60000,
    },
    {
      source: 'Binance 官方 (Crypto Airdrop)',
      sourceTier: 'official',
      catalogId: 128,
      code: 'abc123ct',
      title: 'Binance Alpha to List Concrete (CT) with Alpha Points Airdrop',
      publishedTs: ts,
    },
    {
      source: 'Binance 官方 (New Listings)',
      sourceTier: 'official',
      catalogId: 48,
      code: 'listing999',
      title: 'Binance Alpha Will Feature Nova (NOVA)',
      publishedTs: ts - 100000,
    },
  ]);

  // Official CMS wins dedup on CT + NOVA listing kept
  assert.equal(normalized.length, 2);
  const ct = normalized.find((i) => i.tokenHint === 'CT');
  assert.ok(ct);
  assert.equal(ct.id, 'binance-cms-abc123ct');
  assert.equal(ct.sourceTier, 'official');

  // First run must seed without triggering notification storm
  const firstRun = detectNewAlphaAnnouncements(normalized, [], { isFirstRun: true });
  assert.equal(firstRun.newItems.length, 0);
  assert.equal(firstRun.nextSeenIds.length, 2);

  // Subsequent check detects newly added announcement
  const nextPool = [
    {
      id: 'binance-cms-newbox',
      title: 'Binance Alpha Box Airdrop for Omega (OMG)',
      category: 'alpha_box',
      categoryLabel: '🎁 Alpha Box 空投',
      isAirdropConfirmed: true,
      tokenHint: 'OMG',
      publishedAt: '12/04 18:10',
      publishedTs: ts + 120000,
      source: 'Binance 官方',
      url: 'https://www.binance.com/en/support/announcement/detail/newbox',
    },
    ...normalized,
  ];

  const secondRun = detectNewAlphaAnnouncements(nextPool, firstRun.nextSeenIds, {
    isFirstRun: false,
    onlyConfirmedAirdrops: true,
  });
  assert.equal(secondRun.newItems.length, 1);
  assert.equal(secondRun.newItems[0].id, 'binance-cms-newbox');

  const notif = formatAlphaAirdropNotification(secondRun.newItems);
  assert.ok(notif.title.includes('[OMG]'));
  assert.ok(notif.body.includes('https://www.binance.com/en/support/announcement/detail/newbox'));
});

test('3. Mocked multi-source fetch handles Binance HTTP 451 geo-block gracefully via RSS fallback', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('binance.com')) {
      return { ok: false, status: 451, json: async () => ({}) };
    }
    if (u.includes('news.google.com') && u.includes('Binance')) {
      return {
        ok: true,
        status: 200,
        text: async () => `<?xml version="1.0"?><rss><channel>
          <item>
            <title>Binance Alpha Launches Alpha Box Airdrop for Alpha Points Holders (ZETA)</title>
            <link>https://news.google.com/articles/zeta1</link>
            <pubDate>Fri, 04 Dec 2026 09:00:00 GMT</pubDate>
            <description>Claim ZETA via Binance Alpha Points</description>
          </item>
        </channel></rss>`,
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '<?xml version="1.0"?><rss><channel></channel></rss>',
    };
  };

  const res = await fetchBinanceAlphaAnnouncements({ fetchImpl: mockFetch, timeoutMs: 2000 });
  assert.equal(res.ok, true);
  assert.equal(res.officialAvailable, false);
  assert.ok(res.items.length >= 1);
  assert.equal(res.items[0].tokenHint, 'ZETA');
  assert.equal(res.items[0].category, 'alpha_box');
});

test('4. CLI watcher runWatchPass persists seen state on 1st run and alerts only on new entry', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'alpha-watch-'));
  const statePath = path.join(tmpDir, 'state.json');

  let phase = 1;
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('catalogId=128')) {
      const articles = [
        {
          code: 'seed128a',
          title: 'Binance Alpha Airdrop Round 1 (AAA)',
          releaseDate: Date.parse('2026-12-04T08:00:00Z'),
        },
      ];
      if (phase === 2) {
        articles.unshift({
          code: 'fresh128b',
          title: 'Binance Alpha Exclusive Airdrop Open for Claim (BBB)',
          releaseDate: Date.parse('2026-12-04T10:15:00Z'),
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
    const run1 = await runWatchPass({
      statePath,
      dryRun: true,
      fetchImpl: mockFetch,
      env: { ALPHA_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/abc' },
    });
    assert.equal(run1.ok, true);
    assert.equal(run1.isFirstRun, true);
    assert.equal(run1.newItems.length, 0);

    phase = 2;
    const run2 = await runWatchPass({
      statePath,
      dryRun: true,
      fetchImpl: mockFetch,
      env: { ALPHA_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/abc' },
    });
    assert.equal(run2.ok, true);
    assert.equal(run2.isFirstRun, false);
    assert.equal(run2.newItems.length, 1);
    assert.equal(run2.newItems[0].tokenHint, 'BBB');
    assert.equal(run2.deliveries[0].channel, 'webhook(discord.com)');
    assert.equal(run2.deliveries[0].ok, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('5. Vite SSR verification of AlphaLedgerTab announcement radar, HeaderAndRadar & App', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const alphaMod = await vite.ssrLoadModule('/src/components/AlphaLedgerTab.jsx');
    const headerMod = await vite.ssrLoadModule('/src/components/HeaderAndRadar.jsx');
    const appMod = await vite.ssrLoadModule('/src/App.jsx');

    const memStore = new Map();
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };

    try {
      const currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: false };
      const alertConfig = {
        enabled: false,
        browserNotify: true,
        soundEnabled: true,
        alphaAirdropEnabled: true,
        alphaOnlyConfirmedAirdrops: false,
        alphaPollMinutes: 3,
      };

      const alphaHtml = renderToStaticMarkup(
        React.createElement(alphaMod.default, {
          privacyMode: false,
          syncState: { status: 'unconfigured', label: '雲端同步' },
          currencyPrefs,
          alertConfig,
        })
      );
      assert.ok(alphaHtml.includes('幣安 Alpha 官方空投公告即時監控'));
      assert.ok(alphaHtml.includes('立即掃描'));
      assert.equal(alphaHtml.includes('NaN'), false);

      const alphaPrivacyHtml = renderToStaticMarkup(
        React.createElement(alphaMod.default, {
          privacyMode: true,
          syncState: { status: 'unconfigured', label: '雲端同步' },
          currencyPrefs,
          alertConfig,
        })
      );
      assert.ok(alphaPrivacyHtml.includes('•••••'));
      assert.ok(alphaPrivacyHtml.includes('幣安 Alpha 官方空投公告即時監控'));

      const headerHtml = renderToStaticMarkup(
        React.createElement(headerMod.default, {
          theme: 'cyber',
          privacyMode: false,
          prices: { BTC: { price: 51043, change24h: -2 }, ETH: { price: 1550.4, change24h: -1 } },
          priceFlashes: {},
          streamStatus: { mode: 'ws', label: 'WS' },
          isPaused: false,
          activeTab: 'alpha',
          tabs: [{ id: 'alpha', label: 'Alpha 記帳', icon: Coins }],
          syncState: { status: 'unconfigured', label: '雲端同步' },
          alertConfig,
          currencyPrefs,
        })
      );
      assert.ok(headerHtml.includes('Alpha 記帳'));
      assert.equal(headerHtml.includes('NaN'), false);

      const appHtml = renderToStaticMarkup(React.createElement(appMod.default));
      assert.ok(appHtml.includes('Crypto Wealth Studio'));
      assert.equal(appHtml.includes('NaN'), false);
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});

test('6. Binance News v4 + Alpha Token Schedule upcoming preview, competition separation, and TG daily brief', async () => {
  // Dec 14, 2026 09:30:00 CST = 01:30:00Z
  const nowMs = Date.parse('2026-12-14T01:30:00Z');
  const futureListingMs = Date.parse('2026-12-14T10:00:00Z'); // 18:00 CST today!
  const staleCompMs = Date.parse('2026-12-10T11:00:00Z');

  // Trading competition without airdrop wording must be separated
  const compCls = classifyAlphaAirdropAnnouncement({
    title: 'Binance Alpha Trading Competition: Trade Saturn (STRN) and Share Rewards',
  });
  assert.ok(compCls);
  assert.equal(compCls.category, 'trading_competition');
  assert.equal(compCls.isAirdropConfirmed, false);

  // Extract points threshold & early preview cues
  const det = extractAlphaEventDetails(
    'Binance Alpha will feature Nebula (NEB) and launch airdrop with 245 Alpha Points threshold',
    { publishedTs: nowMs, scheduledTimeMs: futureListingMs, nowMs }
  );
  assert.equal(det.pointsThreshold, 245);
  assert.equal(det.isEarlyPreview, true);
  assert.equal(det.isTodayCst, true);
  assert.equal(det.timingStage, 'upcoming_early');

  const tgPosts = [];
  const mockFetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('https://api.telegram.org/')) {
      tgPosts.push({ url: u, body: JSON.parse(opts.body) });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('pgc/feed/news/list')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: '000000',
          data: {
            vos: [
              {
                id: '998877',
                date: Math.floor(nowMs / 1000) - 60,
                title: 'Binance Alpha Will Launch Nebula (NEB) Airdrop With 245-Point Threshold at 18:00 CST',
                subTitle: 'Eligible users with 245 Alpha Points can claim Nebula (NEB) airdrop.',
                webLink: 'https://www.binance.com/en/square/post/998877',
              },
              {
                id: '112233',
                date: Math.floor(staleCompMs / 1000),
                title: 'Binance Alpha Trading Competition: Trade Saturn (STRN)',
                subTitle: 'Trade STRN on Binance Alpha',
                webLink: 'https://www.binance.com/en/square/post/112233',
              },
            ],
          },
        }),
      };
    }
    if (u.includes('alpha/all/token/list')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: '000000',
          data: [
            {
              alphaId: 'ALPHA_999',
              symbol: 'ORBIT',
              name: 'Orbit Protocol',
              chainName: 'BSC',
              listingTime: futureListingMs + 3600 * 1000,
              onlineAirdrop: true,
              onlineTge: false,
              mulPoint: 4,
              fullyDelisted: false,
            },
          ],
        }),
      };
    }
    if (u.includes('binance.com')) {
      return { ok: true, status: 200, json: async () => ({ code: '000000', data: { catalogs: [] } }) };
    }
    return { ok: true, status: 200, text: async () => '<rss><channel></channel></rss>' };
  };

  const fetched = await fetchBinanceAlphaAnnouncements({
    fetchImpl: mockFetch,
    timeoutMs: 2500,
    nowMs,
  });
  assert.equal(fetched.ok, true);
  assert.equal(fetched.officialAvailable, true);
  assert.ok(fetched.sources.includes('BinanceNews快訊(EN)'));
  assert.ok(fetched.sources.includes('Alpha官方代幣清單'));
  assert.equal(fetched.forecast.statusCode, 'UPCOMING_CONFIRMED');
  assert.equal(fetched.forecast.hasAirdropTodayOrUpcoming, true);
  assert.ok(fetched.forecast.upcomingItems.some((it) => it.tokenHint === 'NEB' && it.pointsThreshold === 245));
  assert.ok(fetched.forecast.upcomingItems.some((it) => it.tokenHint === 'ORBIT'));
  // Trading competition must NOT appear inside today's airdrop forecast
  assert.equal(
    fetched.forecast.upcomingItems.some((it) => it.category === 'trading_competition'),
    false
  );

  // Trigger live mocked TG daily morning brief
  const briefRes = await runDailyAlphaBrief({
    slot: 'morning',
    dryRun: false,
    fetchImpl: mockFetch,
    env: { TELEGRAM_BOT_TOKEN: '12345:TESTTOKEN', TELEGRAM_CHAT_ID: '5031703667' },
    nowMs,
  });
  assert.equal(briefRes.ok, true);
  assert.equal(briefRes.deliveries.length, 1);
  assert.equal(briefRes.deliveries[0].channel, 'telegram');
  assert.equal(briefRes.deliveries[0].ok, true);
  assert.equal(tgPosts.length, 1);
  assert.ok(tgPosts[0].body.text.includes('早盤 09:30 空投預報'));
  assert.ok(tgPosts[0].body.text.includes('[NEB]'));
  assert.ok(tgPosts[0].body.text.includes('245 分'));
  assert.ok(tgPosts[0].body.text.includes('[ORBIT]'));

  // Empty forecast still produces explicit NO_AIRDROP_TODAY status ignoring competitions
  const compOnlyForecast = buildTodayAlphaForecast(
    normalizeAndFilterAnnouncements(
      [
        {
          source: 'Binance 官方',
          sourceTier: 'official',
          code: 'comp1',
          title: 'Binance Alpha Trading Competition: Trade Saturn (STRN)',
          publishedTs: nowMs - 1000,
        },
      ],
      { nowMs }
    ),
    nowMs
  );
  assert.equal(compOnlyForecast.statusCode, 'NO_AIRDROP_TODAY');
  assert.equal(compOnlyForecast.hasAirdropTodayOrUpcoming, false);
});

test('7. Alpha core sanitizes URLs, preserves dedup metadata, handles invalid timeoutMs, and API enforces headers', async () => {
  const ts = Date.parse('2026-12-14T10:00:00Z');
  const deduped = normalizeAndFilterAnnouncements(
    [
      {
        source: 'Binance 官方 (128)',
        sourceTier: 'official',
        code: 'c1',
        title: 'Binance Alpha Airdrop for Nova (NOVA) with 240 Alpha Points',
        url: 'javascript:alert(1)',
        publishedTs: ts,
      },
      {
        source: 'Binance 官方 (48)',
        sourceTier: 'official',
        code: 'c2',
        title: 'Binance Alpha Airdrop for Nova (NOVA) Update',
        url: 'https://user:pass@evil.com/phish',
        publishedTs: ts + 60000,
      },
    ],
    { nowMs: ts + 120000 }
  );
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].pointsThreshold, 240);
  assert.equal(deduped[0].url, 'https://www.binance.com/en/support/announcement/detail/c2');

  const res = await fetchBinanceAlphaAnnouncements({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' }),
    timeoutMs: 'invalid',
    nowMs: ts,
  });
  assert.equal(res.ok, false);

  const headers = {};
  let statusCode = 200;
  const mockRes = {
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { statusCode = c; return this; },
    json() { return this; },
    end() { return this; },
  };
  await alphaHandler({ method: 'POST', query: {} }, mockRes);
  assert.equal(statusCode, 405);
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['access-control-allow-origin'], '*');
});

test('8. P0-2 Gist points-aware Alpha airdrop watch queries Gist ONLY on new airdrop alerts and masks money', async () => {
  const nowCstMs = Date.now() + 8 * 3600_000;
  const todayCst = new Date(nowCstMs).toISOString().slice(0, 10);
  const yesterdayCst = new Date(nowCstMs - 86400_000).toISOString().slice(0, 10);
  const entriesQual = {};
  for (let i = 0; i < 15; i += 1) {
    const key = new Date(nowCstMs - i * 86400_000).toISOString().slice(0, 10);
    entriesQual[key] = { actualVolume: 16384, multiplier: 1, balancePts: 2, wearCost: 3.5 };
  }
  const acc1 = { id: 'acc-1', name: 'Main $5000 Secret', defaultBalancePts: 2, entries: entriesQual }; // 15*(14+2)=240 pts
  const acc2 = {
    id: 'acc-2',
    name: 'Sub Secret',
    defaultBalancePts: 2,
    entries: {
      [todayCst]: { actualVolume: 4096, multiplier: 1, balancePts: 2 },
      [yesterdayCst]: { actualVolume: 4096, multiplier: 1, balancePts: 2 },
    },
  };
  const r15 = computeAccountRolling15(acc1, todayCst, true);
  assert.equal(r15.netPts, 240);

  const evalRes = evaluateAlphaAccountsForAirdrop({
    accounts: [acc1, acc2],
    pointsThreshold: 235,
    anchorDate: todayCst,
    autoBalanceUnlogged: true,
    privacyMode: true,
  });
  assert.equal(evalRes.qualifiedCount, 1);
  assert.equal(evalRes.totalAccounts, 2);
  assert.equal(evalRes.tomorrowRiskCount, 1); // 240 - 15 - 16 = 209 < 235
  assert.ok(evalRes.summaryLine.includes('1/2'));
  assert.ok(evalRes.summaryLine.includes('續航風險'));
  assert.equal(evalRes.summaryLine.includes('$5000'), false);
  assert.equal(evalRes.summaryLine.includes('Main'), false);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cws-alpha-gist-'));
  const statePath = path.join(tmpDir, 'state.json');
  await fs.writeFile(
    statePath,
    JSON.stringify({ initialized: true, seenIds: ['binance-cms-existing-1'], lastCheckedAt: new Date(Date.now() - 60_000).toISOString() }),
    'utf8'
  );

  let gistFetchCount = 0;
  const makeMockFetch = (withNewAirdrop) => async (url) => {
    const u = String(url);
    if (u.includes('api.github.com/gists/')) {
      gistFetchCount += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          files: {
            'cws_v17_cloud_sync.json': {
              content: JSON.stringify({
                data: {
                  cws_v17_alpha_accounts: [acc1, acc2],
                  cws_v17_alpha_auto_balance: true,
                },
              }),
            },
          },
        }),
      };
    }
    if (u.includes('catalogId=128')) {
      const articles = [
        {
          id: 1,
          code: 'existing-1',
          title: 'Binance Alpha Launches Beta (BETA) Airdrop',
          releaseDate: Date.now() - 3600_000,
        },
      ];
      if (withNewAirdrop) {
        articles.unshift({
          id: 2,
          code: 'new-zeta-1',
          title: 'Binance Alpha to Launch Zeta (ZETA) Airdrop threshold of 235 Alpha Points',
          releaseDate: Date.now(),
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
    // 1) Idle poll with no new airdrop -> MUST NOT call Gist API
    const idlePass = await runWatchPass({
      statePath,
      dryRun: true,
      fetchImpl: makeMockFetch(false),
      env: { CWS_GIST_TOKEN: 'tok', CWS_GIST_ID: 'gid', WEALTH_LOOP_PRIVACY: 'true' },
    });
    assert.equal(idlePass.ok, true);
    assert.equal(idlePass.newItems.length, 0);
    assert.equal(gistFetchCount, 0, 'Gist API must NOT be polled when there are no new alerts');

    // 2) New airdrop detected -> reads Gist on-demand & attaches account readiness
    const newPass = await runWatchPass({
      statePath,
      dryRun: true,
      fetchImpl: makeMockFetch(true),
      env: { CWS_GIST_TOKEN: 'tok', CWS_GIST_ID: 'gid', WEALTH_LOOP_PRIVACY: 'true' },
    });
    assert.equal(newPass.ok, true);
    assert.equal(newPass.newItems.length, 1);
    assert.equal(gistFetchCount, 1);
    assert.ok(newPass.payload.body.includes('1/2 達標'));
    assert.equal(newPass.payload.body.includes('$5000'), false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
