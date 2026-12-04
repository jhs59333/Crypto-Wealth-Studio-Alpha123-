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
  classifyAlphaAirdropAnnouncement,
  detectNewAlphaAnnouncements,
  fetchBinanceAlphaAnnouncements,
  formatAlphaAirdropNotification,
  normalizeAndFilterAnnouncements,
} from '../src/utils/alphaAnnouncementCore.js';
import { runWatchPass } from './watch-binance-alpha-airdrops.mjs';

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
      assert.ok(alphaHtml.includes('模擬測試提醒'));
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
