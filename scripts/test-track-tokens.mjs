import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import {
  BUZZ_NARRATIVES,
  FIVE_YEAR_BREAKOUT_TRACKS,
  computeFiveYearTrackSignals,
} from '../src/utils/cryptoBuzzEngine.js';
import {
  TRACK_TOKEN_RISK_LEVELS,
  TRACK_TOKEN_TIERS,
  buildDynamicTrackTokens,
  collectLiveTrackTokens,
  ensureTrackRecommendedTokens,
  mergeTrackTokensPayloads,
  truncateShortNote,
} from '../src/utils/trackTokensEngine.js';
import trackTokensApiHandler from '../api/track-recommended-tokens.js';
import { notifyLocalDataChanged } from '../src/utils/gistSync.js';
import { saveAlertConfig } from '../src/utils/priceAlerts.js';

const VALID_TIERS = new Set(TRACK_TOKEN_TIERS);
const VALID_RISKS = new Set(TRACK_TOKEN_RISK_LEVELS);

test('1. 100% coverage: all 6 5Y tracks and all 10 BUZZ_NARRATIVES yield >= 3 tiered tokens with valid schema', () => {
  const staticPayload = buildDynamicTrackTokens({ nowMs: Date.UTC(2026, 11, 26, 7, 0) });
  assert.equal(staticPayload.isFallback, true);
  assert.match(staticPayload.updatedAtLabel, /^\d{2}\/\d{2} \d{2}:\d{2}$/);

  for (const track of FIVE_YEAR_BREAKOUT_TRACKS) {
    const tokens = ensureTrackRecommendedTokens(track, staticPayload);
    assert.ok(tokens.length >= 3, `track ${track.id} has < 3 tokens`);
    const tierSet = new Set(tokens.map((t) => t.tier));
    for (const reqTier of TRACK_TOKEN_TIERS) {
      assert.ok(tierSet.has(reqTier), `track ${track.id} missing tier ${reqTier}`);
    }
    for (const tok of tokens) {
      assert.ok(tok.symbol && tok.name && tok.allocationRole && tok.buyThesis && tok.catalyst5Y);
      assert.ok(VALID_TIERS.has(tok.tier), `invalid tier ${tok.tier}`);
      assert.ok(VALID_RISKS.has(tok.riskLevel), `invalid risk ${tok.riskLevel}`);
      assert.ok(Array.from(tok.shortNote).length <= 15, `shortNote > 15 chars for ${tok.symbol}: ${tok.shortNote}`);
    }
  }

  for (const nar of BUZZ_NARRATIVES) {
    const tokens = ensureTrackRecommendedTokens({ id: nar.id, primaryNarrativeId: nar.id }, staticPayload);
    assert.ok(tokens.length >= 3, `narrative ${nar.id} has < 3 fallback tokens`);
    const tierSet = new Set(tokens.map((t) => t.tier));
    for (const reqTier of TRACK_TOKEN_TIERS) {
      assert.ok(tierSet.has(reqTier), `narrative ${nar.id} missing tier ${reqTier}`);
    }
  }

  // Unknown custom track must still return >= 3 fallback tokens
  const unknownTokens = ensureTrackRecommendedTokens({ id: 'totally_new_custom_sector' }, staticPayload);
  assert.ok(unknownTokens.length >= 3);
  assert.equal(Array.from(truncateShortNote('這是一段超過十五個字的測試文字內容確認截斷')).length, 15);
});

test('2. Dynamic ranking updates metrics & mergeTrackTokensPayloads protects live data from fallback overwrite', () => {
  const livePayload = buildDynamicTrackTokens({
    cgMarkets: [
      {
        id: 'chainlink',
        symbol: 'link',
        name: 'Chainlink',
        current_price: 24.5,
        market_cap: 15_000_000_000,
        total_volume: 900_000_000,
        price_change_percentage_24h: 3.1,
        price_change_percentage_7d_in_currency: 12.4,
        price_change_percentage_30d_in_currency: 28.9,
      },
      {
        id: 'ondo-finance',
        symbol: 'ondo',
        name: 'Ondo',
        current_price: 1.4,
        market_cap: 4_200_000_000,
        total_volume: 300_000_000,
        price_change_percentage_7d_in_currency: 8.5,
        price_change_percentage_30d_in_currency: 18.2,
      },
      {
        id: 'syrup',
        symbol: 'syrup',
        name: 'Maple Finance',
        current_price: 0.9,
        market_cap: 500_000_000,
        total_volume: 180_000_000,
        price_change_percentage_7d_in_currency: 34.0,
        price_change_percentage_30d_in_currency: 62.0,
      },
    ],
    defiLlamaProtocols: [{ slug: 'maple', tvl: 850_000_000, change_7d: 14.5 }],
    nowMs: Date.UTC(2026, 11, 26, 8, 0),
  });

  assert.equal(livePayload.isFallback, false);
  const rwaTokens = livePayload.tracks.rwa_institutional_settlement;
  assert.equal(rwaTokens.length, 3);
  const link = rwaTokens.find((t) => t.symbol === 'LINK');
  assert.ok(link);
  assert.equal(link.metrics.marketCapTier, 'Large Cap');
  assert.equal(link.metrics.change7dPct, 12.4);
  const darkHorse = rwaTokens.find((t) => t.tier === '高潛力黑馬');
  assert.equal(darkHorse.symbol, 'SYRUP', 'strong live momentum + turnover should win dark horse slot');

  const fallbackNewer = buildDynamicTrackTokens({ nowMs: Date.UTC(2026, 11, 27, 8, 0) });
  assert.equal(fallbackNewer.isFallback, true);
  assert.equal(mergeTrackTokensPayloads(fallbackNewer, livePayload), livePayload);
  assert.equal(mergeTrackTokensPayloads(livePayload, fallbackNewer), livePayload);

  const liveNewer = buildDynamicTrackTokens({
    cgMarkets: [{ id: 'bitcoin', current_price: 90000, market_cap: 1.8e12 }],
    nowMs: Date.UTC(2026, 11, 28, 0, 0),
  });
  assert.equal(mergeTrackTokensPayloads(liveNewer, livePayload), liveNewer);
});

test('3. Weekly snapshot file exists and workflow uses Mon 00:00 Asia/Taipei cron (0 16 * * 0)', () => {
  const wfPath = path.resolve('.github/workflows/weekly-track-tokens.yml');
  assert.ok(fs.existsSync(wfPath), 'Missing weekly-track-tokens.yml workflow');
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes("0 16 * * 0"), 'Workflow must schedule UTC 16:00 Sun (Mon 00:00 CST)');
  assert.ok(wf.includes('workflow_dispatch'), 'Workflow should allow manual trigger');

  const snapPath = path.resolve('public/data/track-recommended-tokens.json');
  assert.ok(fs.existsSync(snapPath), 'Missing initial track-recommended-tokens.json');
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  assert.equal(Object.keys(snap.tracks || {}).length, 6);
  assert.equal(Object.keys(snap.narrativeFallbacks || {}).length, 10);
});

test('4. FiveYearTrackSection & SlideOverDrawer SSR render compact 3-row list, schedule label, refresh CTA, and disclaimer', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const [secMod, primMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/FiveYearTrackSection.jsx'),
      vite.ssrLoadModule('/src/components/ui/Primitives.jsx'),
    ]);

    const signals = computeFiveYearTrackSignals({ hotNarratives: [], discussions: [] });
    const samplePayload = buildDynamicTrackTokens({ nowMs: Date.UTC(2026, 11, 26, 7, 44) });

    const html = renderToStaticMarkup(
      React.createElement(secMod.default, {
        tracks: signals,
        selectedNarrativeId: 'all',
        onSelectNarrative: () => {},
        defaultExpanded: false,
        trackTokensData: samplePayload,
        onRefreshTrackTokens: () => {},
      })
    );

    assert.ok(html.includes('每週一 00:00 自動更新'));
    assert.ok(html.includes('立即更新推薦幣種'));
    assert.ok(html.includes('推薦買入代幣（5 年 3 層佈局）'));
    assert.ok(html.includes('查看推薦佈局詳情'));
    assert.ok(html.includes('核心龍頭'));
    assert.ok(html.includes('成長中堅'));
    assert.ok(html.includes('高潛力黑馬'));
    assert.equal(html.includes('NaN'), false);
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(html), false);

    const drawerHtml = renderToStaticMarkup(
      React.createElement(
        primMod.SlideOverDrawer,
        {
          isOpen: true,
          onClose: () => {},
          title: 'RWA 推薦佈局詳情',
          footer: React.createElement('p', null, '※ 以上代幣清單係依賽道結構與市場數據定期整理，僅供研究追蹤參考，不構成任何投資建議。'),
        },
        React.createElement('div', null, 'LINK / ONDO / PENDLE')
      )
    );
    assert.ok(drawerHtml.includes('role="dialog"'));
    assert.ok(drawerHtml.includes('aria-modal="true"'));
    assert.ok(drawerHtml.includes('僅供研究追蹤參考，不構成任何投資建議'));
  } finally {
    await vite.close();
  }
});

test('5. AI hallucination guard, Binance geo-block fallback, API headers & QuotaExceededError storage safety', async () => {
  // AI hallucinated symbol must be ignored and replaced by verified pool candidate
  const guarded = buildDynamicTrackTokens({
    cgMarkets: [{ id: 'chainlink', current_price: 20, market_cap: 12e9 }],
    aiOverrides: {
      tracks: {
        rwa_institutional_settlement: [
          {
            symbol: 'FAKECOIN999',
            tier: '核心龍頭',
            riskLevel: '低',
            allocationRole: '核心長抱',
            shortNote: '幻覺假幣',
            buyThesis: 'should never appear',
            catalyst5Y: 'should never appear',
          },
        ],
      },
    },
  });
  const rwaCore = guarded.tracks.rwa_institutional_settlement.find((t) => t.tier === '核心龍頭');
  assert.notEqual(rwaCore.symbol, 'FAKECOIN999');
  assert.equal(rwaCore.symbol, 'LINK');

  // Binance 451 geo-block falls back cleanly to data-api.binance.vision
  const calledUrls = [];
  const liveRes = await collectLiveTrackTokens({
    fetchImpl: async (url) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes('api.binance.com')) return { ok: false, status: 451 };
      if (u.includes('data-api.binance.vision')) {
        return {
          ok: true,
          status: 200,
          async json() {
            return [{ symbol: 'BTCUSDT', lastPrice: '85000', quoteVolume: '123456789', priceChangePercent: '2.5' }];
          },
        };
      }
      return { ok: false, status: 503 };
    },
  });
  assert.ok(calledUrls.some((u) => u.includes('data-api.binance.vision')));
  assert.equal(liveRes.isFallback, false);
  assert.ok(liveRes.dataSources.includes('Binance'));

  // API handler enforces nosniff, 405 on POST, and no-store on ?force=1
  const makeRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  });
  const rPost = makeRes();
  await trackTokensApiHandler({ method: 'POST', query: {} }, rPost);
  assert.equal(rPost.statusCode, 405);
  assert.equal(rPost.headers['x-content-type-options'], 'nosniff');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  try {
    const rForce = makeRes();
    await trackTokensApiHandler({ method: 'GET', query: { force: '1' } }, rForce);
    assert.equal(rForce.statusCode, 200);
    assert.equal(rForce.headers['x-content-type-options'], 'nosniff');
    assert.equal(rForce.headers['cache-control'], 'no-store');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Storage safety: QuotaExceededError must never crash notifyLocalDataChanged / saveAlertConfig
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  try {
    assert.doesNotThrow(() => notifyLocalDataChanged());
    assert.doesNotThrow(() => saveAlertConfig({ enabled: true }));
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});
