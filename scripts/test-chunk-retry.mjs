import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_STORAGE_KEY,
  canAutoReloadForChunkError,
  isChunkLoadError,
  retryDynamicImport,
} from '../src/utils/chunkRetry.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('isChunkLoadError recognizes Safari, Chrome, Firefox chunk errors and ignores normal errors', () => {
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true);
  assert.equal(
    isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://example.com/assets/foo.js')),
    true
  );
  assert.equal(isChunkLoadError(new Error('error loading dynamically imported module')), true);
  assert.equal(isChunkLoadError(new Error('Loading chunk 42 failed')), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/style.css')), true);
  const named = new Error('custom');
  named.name = 'ChunkLoadError';
  assert.equal(isChunkLoadError(named), true);

  assert.equal(isChunkLoadError(new Error('Cannot read properties of undefined')), false);
  assert.equal(isChunkLoadError(null), false);
});

test('retryDynamicImport recovers on transient 2nd attempt without triggering reload', async () => {
  let calls = 0;
  let reloaded = false;
  const fakeModule = { default: () => 'ok' };
  const result = await retryDynamicImport(
    async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Importing a module script failed.');
      return fakeModule;
    },
    {
      retryDelayMs: 5,
      storage: createMemStorage(),
      clearCachesFn: async () => {},
      reloadFn: () => {
        reloaded = true;
      },
    }
  );
  assert.equal(calls, 2);
  assert.equal(reloaded, false);
  assert.equal(result, fakeModule);
});

test('retryDynamicImport triggers single reload on persistent chunk error and respects 30s cooldown', async () => {
  const storage = createMemStorage();
  let reloadCount = 0;
  let clearedCaches = 0;
  const t0 = 1_797_385_753_000;

  // 1st persistent failure -> triggers reload & records timestamp
  await assert.rejects(
    retryDynamicImport(
      async () => {
        throw new TypeError('Importing a module script failed.');
      },
      {
        retryDelayMs: 5,
        nowMs: t0,
        storage,
        clearCachesFn: async () => {
          clearedCaches += 1;
        },
        reloadFn: () => {
          reloadCount += 1;
        },
        rethrowAfterReload: true,
      }
    ),
    /Importing a module script failed/
  );
  assert.equal(reloadCount, 1);
  assert.equal(clearedCaches, 1);
  assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), String(t0));
  assert.equal(canAutoReloadForChunkError(t0 + 5000, storage), false);

  // 2nd failure within 30s cooldown -> must NOT loop-reload
  await assert.rejects(
    retryDynamicImport(
      async () => {
        throw new TypeError('Importing a module script failed.');
      },
      {
        retryDelayMs: 5,
        nowMs: t0 + 5000,
        storage,
        clearCachesFn: async () => {
          clearedCaches += 1;
        },
        reloadFn: () => {
          reloadCount += 1;
        },
        rethrowAfterReload: true,
      }
    ),
    /Importing a module script failed/
  );
  assert.equal(reloadCount, 1);

  // After 30s cooldown -> allowed again
  assert.equal(canAutoReloadForChunkError(t0 + CHUNK_RELOAD_COOLDOWN_MS + 1, storage), true);
});

test('public/sw.js bumps shell cache to v3, bypasses /assets/, and avoids stale HTML on navigate', async () => {
  const swPath = path.resolve(process.cwd(), 'public', 'sw.js');
  const swText = await fs.readFile(swPath, 'utf-8');
  assert.ok(swText.includes("cws-v17-shell-v3"), 'Expected SW cache bumped to cws-v17-shell-v3');
  assert.ok(swText.includes("url.pathname.startsWith('/assets/')"), 'Expected SW to bypass /assets/');
  assert.ok(swText.includes("url.pathname.startsWith('/data/')"), 'Expected SW to serve /data/ network-first');
  assert.ok(swText.includes("cache: 'no-cache'"), 'Expected navigate fetch to bypass HTTP cache for fresh HTML');
});
