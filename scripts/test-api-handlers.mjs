import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import sendAlertHandler, { validateRequestOrigin } from '../api/send-alert.js';
import klinesHandler from '../api/klines-live.js';
import liveNewsHandler from '../api/live-news.js';
import alphaAnnHandler from '../api/alpha-announcements.js';
import wolfyHandler from '../api/wolfy-wave-live.js';

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = String(v);
    },
    status(code) {
      statusCode = code;
      return {
        json(data) {
          body = data;
          return data;
        },
        end(data) {
          body = data ?? null;
          return body;
        },
      };
    },
  };
}

test('1. api/send-alert.js enforces method 405, SSRF allowlist & same-origin guard', async () => {
  assert.equal(validateRequestOrigin({ headers: { host: 'app.vercel.app' } }).ok, true);
  assert.equal(
    validateRequestOrigin({ headers: { host: 'app.vercel.app', origin: 'https://app.vercel.app' } }).ok,
    true
  );
  assert.equal(
    validateRequestOrigin({ headers: { host: 'app.vercel.app', origin: 'http://localhost:5173' } }).ok,
    true
  );
  assert.equal(
    validateRequestOrigin({ headers: { host: 'app.vercel.app', origin: 'https://evil.example.com' } }).ok,
    false
  );
  assert.equal(
    validateRequestOrigin({ headers: { host: 'app.vercel.app', origin: 'https://evil-attacker.vercel.app' } }).ok,
    false
  );

  // Third-party *.vercel.app cross-origin POST -> 403
  const resVercel403 = createMockRes();
  await sendAlertHandler(
    {
      method: 'POST',
      headers: { host: 'app.vercel.app', origin: 'https://evil-attacker.vercel.app' },
      body: { webhookUrl: 'https://discord.com/api/webhooks/1/a', title: 't', body: 'b' },
    },
    resVercel403
  );
  assert.equal(resVercel403.statusCode, 403);

  // Cross-origin POST -> 403
  const res403 = createMockRes();
  await sendAlertHandler(
    {
      method: 'POST',
      headers: { host: 'app.vercel.app', origin: 'https://evil.example.com' },
      body: { webhookUrl: 'https://discord.com/api/webhooks/1/a', title: 't', body: 'b' },
    },
    res403
  );
  assert.equal(res403.statusCode, 403);

  // Disallowed host -> 400
  const res400 = createMockRes();
  await sendAlertHandler(
    {
      method: 'POST',
      headers: { host: 'app.vercel.app' },
      body: { webhookUrl: 'https://internal.local/secret', title: 't', body: 'b' },
    },
    res400
  );
  assert.equal(res400.statusCode, 400);

  // Non-POST -> 405
  const res405 = createMockRes();
  await sendAlertHandler({ method: 'GET', headers: {} }, res405);
  assert.equal(res405.statusCode, 405);
});

test('2. api/klines-live.js ?mode=twap computes 15:30-16:00 CST 30m TWAP accurately', async () => {
  const origFetch = globalThis.fetch;
  const startMs = Date.parse('2026-12-10T15:30:00+08:00');
  const mockCandles = Array.from({ length: 30 }, (_, i) => [
    startMs + i * 60_000,
    '1500',
    '1510',
    '1490',
    String(1500 + i), // avg close = 1514.5
    '100',
  ]);
  globalThis.fetch = async (url) => {
    if (String(url).includes('binance')) {
      return new Response(JSON.stringify(mockCandles), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  try {
    const res = createMockRes();
    await klinesHandler(
      { method: 'GET', query: { mode: 'twap', symbol: 'ETH', settlementDate: '2026-12-10' } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.body.ok, true);
    assert.equal(res.body.candleCount, 30);
    assert.equal(Number(res.body.twapPrice.toFixed(1)), 1514.5);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('3. api/live-news.js, alpha-announcements.js & wolfy-wave-live.js set nosniff & wolfy caches 300s', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('mempool.space/api/blocks') || u.includes('blockstream.info/api/blocks')) {
      return new Response(JSON.stringify([{ height: 975000, timestamp: 1797000000 }]), { status: 200 });
    }
    if (u.includes('bitstamp.net')) {
      const startSec = 1356998400;
      const ohlc = Array.from({ length: 220 }, (_, i) => ({
        timestamp: String(startSec + i * 86400),
        open: '44000',
        high: '45000',
        low: '43500',
        close: '44800',
      }));
      return new Response(
        JSON.stringify({
          data: { ohlc },
        }),
        { status: 200 }
      );
    }
    if (u.includes('rss') || u.includes('feed')) {
      return new Response('<rss><channel></channel></rss>', { status: 200 });
    }
    return new Response(JSON.stringify({ data: { catalogs: [], articles: [] } }), { status: 200 });
  };
  try {
    const rWolfy = createMockRes();
    await wolfyHandler({ method: 'GET', query: {} }, rWolfy);
    assert.equal(rWolfy.statusCode, 200);
    assert.equal(rWolfy.headers['x-content-type-options'], 'nosniff');
    assert.ok((rWolfy.headers['cache-control'] || '').includes('s-maxage=300'));

    const rNews = createMockRes();
    await liveNewsHandler({ method: 'GET', query: {} }, rNews);
    assert.equal(rNews.headers['x-content-type-options'], 'nosniff');

    const rAlpha = createMockRes();
    await alphaAnnHandler({ method: 'GET', query: {} }, rAlpha);
    assert.equal(rAlpha.headers['x-content-type-options'], 'nosniff');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Strictly enforce Vercel Hobby API cap (<= 12, currently 9)
  const apiFiles = fs.readdirSync(path.resolve('api')).filter((f) => f.endsWith('.js'));
  assert.equal(apiFiles.length, 9);
  assert.ok(apiFiles.length <= 12);
});
