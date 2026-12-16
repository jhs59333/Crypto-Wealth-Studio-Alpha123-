import React from 'react';

export const CHUNK_RELOAD_STORAGE_KEY = 'cws_v17_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 30 * 1000;

const CHUNK_LOAD_ERROR_RE =
  /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|loading chunk [\d\w-]+ failed|unable to preload css/i;

export function isChunkLoadError(error) {
  if (!error) return false;
  if (error?.name === 'ChunkLoadError') return true;
  const msg = String(error?.message || error || '');
  return CHUNK_LOAD_ERROR_RE.test(msg);
}

export function canAutoReloadForChunkError(
  nowMs = Date.now(),
  storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null
) {
  if (!storage) return true;
  try {
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (!raw) return true;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs) || lastMs <= 0) return true;
    return nowMs - lastMs >= CHUNK_RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

async function defaultClearShellCaches() {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('cws-v17-shell-'))
        .map((k) => caches.delete(k))
    );
  } catch {
    // ignore CacheStorage unavailability
  }
}

export async function triggerFreshReload({
  nowMs = Date.now(),
  bypassCooldown = false,
  storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  clearCachesFn = defaultClearShellCaches,
  reloadFn = typeof window !== 'undefined' ? () => window.location.reload() : null,
} = {}) {
  if (!bypassCooldown && !canAutoReloadForChunkError(nowMs, storage)) {
    return false;
  }
  if (storage) {
    try {
      storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
    } catch {
      // ignore storage quota / private mode errors
    }
  }
  try {
    await clearCachesFn();
  } catch {
    // never block reload if cache clearing throws
  }
  if (typeof reloadFn === 'function') {
    reloadFn();
    return true;
  }
  return false;
}

export async function retryDynamicImport(
  importer,
  {
    retryDelayMs = 350,
    nowMs = Date.now(),
    storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    clearCachesFn = defaultClearShellCaches,
    reloadFn = typeof window !== 'undefined' ? () => window.location.reload() : null,
    rethrowAfterReload = false,
  } = {}
) {
  try {
    return await importer();
  } catch (firstError) {
    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
    try {
      return await importer();
    } catch (retryError) {
      if (isChunkLoadError(retryError) && canAutoReloadForChunkError(nowMs, storage)) {
        const reloaded = await triggerFreshReload({
          nowMs,
          bypassCooldown: true,
          storage,
          clearCachesFn,
          reloadFn,
        });
        if (reloaded && !rethrowAfterReload) {
          // Suspend resolution while the browser navigates to the fresh HTML/chunks
          return new Promise(() => {});
        }
      }
      throw retryError;
    }
  }
}

export function lazyWithChunkRetry(importer) {
  return React.lazy(() => retryDynamicImport(importer));
}
