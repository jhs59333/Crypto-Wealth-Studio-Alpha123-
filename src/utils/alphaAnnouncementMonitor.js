import {
  buildTodayAlphaForecast,
  detectNewAlphaAnnouncements,
  formatAlphaAirdropNotification,
  normalizeAndFilterAnnouncements,
} from './alphaAnnouncementCore';
import { appendAlertHistory, readAlertConfig, sendAlertNotification } from './priceAlerts';

export const ALPHA_ANN_STORAGE_KEY = 'cws_v17_alpha_announcements';
export const ALPHA_ANN_UPDATED_EVENT = 'cws-alpha-announcements-updated';

export function createDefaultAlphaAnnState() {
  return {
    initialized: false,
    seenIds: [],
    unreadIds: [],
    items: [],
    sources: [],
    officialAvailable: false,
    lastCheckedAt: '',
    forecast: null,
  };
}

export function normalizeAlphaAnnState(raw) {
  const def = createDefaultAlphaAnnState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const seenIds = Array.isArray(raw.seenIds)
    ? [...new Set(raw.seenIds.filter((x) => typeof x === 'string' && x))].slice(-300)
    : [];
  const unreadIds = Array.isArray(raw.unreadIds)
    ? [...new Set(raw.unreadIds.filter((x) => typeof x === 'string' && x))].slice(-50)
    : [];
  const items = Array.isArray(raw.items)
    ? raw.items.filter((it) => it && typeof it === 'object' && it.id && it.title).slice(0, 40)
    : [];
  const sources = Array.isArray(raw.sources)
    ? raw.sources.filter((s) => typeof s === 'string' && s)
    : [];
  return {
    initialized: Boolean(raw.initialized || seenIds.length > 0),
    seenIds,
    unreadIds,
    items,
    sources,
    officialAvailable: Boolean(raw.officialAvailable),
    lastCheckedAt: typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : '',
    forecast: raw.forecast && typeof raw.forecast === 'object' ? raw.forecast : null,
  };
}

export function readAlphaAnnState() {
  try {
    if (typeof localStorage === 'undefined') return createDefaultAlphaAnnState();
    const raw = localStorage.getItem(ALPHA_ANN_STORAGE_KEY);
    if (!raw) return createDefaultAlphaAnnState();
    return normalizeAlphaAnnState(JSON.parse(raw));
  } catch {
    return createDefaultAlphaAnnState();
  }
}

export function saveAlphaAnnState(nextState) {
  const normalized = normalizeAlphaAnnState(nextState);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ALPHA_ANN_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ALPHA_ANN_UPDATED_EVENT, { detail: normalized })
      );
    }
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function markAlphaAnnouncementsRead(ids = null) {
  const prev = readAlphaAnnState();
  if (!Array.isArray(prev.unreadIds) || prev.unreadIds.length === 0) return prev;
  const nextUnread =
    ids === null
      ? []
      : prev.unreadIds.filter((id) => !ids.includes(id));
  return saveAlphaAnnState({
    ...prev,
    unreadIds: nextUnread,
  });
}

async function fetchDirectBrowserRssFallback(includeListings = true) {
  const rssUrls = [
    {
      name: '動區動趨 BlockTempo',
      url: 'https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Fwww.blocktempo.com%2Ffeed%2F',
    },
    {
      name: '鏈新聞 ABMedia',
      url: 'https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Fabmedia.io%2Ffeed',
    },
  ];
  const collected = [];
  const sources = [];
  const results = await Promise.allSettled(
    rssUrls.map(async (src) => {
      const res = await fetch(src.url, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const raw = Array.isArray(json?.items) ? json.items : [];
      sources.push(`${src.name}(RSS)`);
      for (const it of raw) {
        collected.push({
          source: src.name,
          sourceTier: 'news',
          title: it.title || '',
          summary: String(it.description || '').replace(/<[^>]+>/g, ' ').slice(0, 240),
          url: it.link || '',
          publishedTs: it.pubDate ? Date.parse(it.pubDate) || Date.now() : Date.now(),
        });
      }
    })
  );
  void results;
  return {
    ok: sources.length > 0,
    sources,
    officialAvailable: false,
    items: normalizeAndFilterAnnouncements(collected, { includeListings }),
  };
}

let pollInFlightPromise = null;

/**
 * Polls Binance Alpha airdrop announcements, detects unseen entries, dispatches multi-channel alerts,
 * and persists state. Safe to invoke concurrently (dedupes in-flight polls).
 */
export async function pollAlphaAnnouncements({ force = false, alertConfig = null } = {}) {
  if (pollInFlightPromise) return pollInFlightPromise;

  pollInFlightPromise = (async () => {
    const prev = readAlphaAnnState();
    const cfg = alertConfig || readAlertConfig();
    const includeListings = !cfg?.alphaOnlyConfirmedAirdrops;

    let fetched = null;
    try {
      const res = await fetch(
        `/api/alpha-announcements${force ? '?force=1' : ''}`,
        { signal: AbortSignal.timeout(7500) }
      );
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (json && Array.isArray(json.items)) {
          fetched = json;
        }
      }
    } catch {
      // fall through to browser RSS fallback (e.g., local Vite dev without serverless)
    }

    if (!fetched || !fetched.ok) {
      const fb = await fetchDirectBrowserRssFallback(includeListings);
      if (fb.ok) fetched = fb;
    }

    const nowIso = new Date().toISOString();
    if (!fetched || !fetched.ok) {
      const saved = saveAlphaAnnState({
        ...prev,
        lastCheckedAt: nowIso,
      });
      return { state: saved, newItems: [], alertPayload: null, ok: false };
    }

    const { newItems, nextSeenIds } = detectNewAlphaAnnouncements(
      fetched.items,
      prev.seenIds,
      {
        isFirstRun: !prev.initialized,
        onlyConfirmedAirdrops: Boolean(cfg?.alphaOnlyConfirmedAirdrops),
      }
    );

    const nowMs = Date.now();
    const cutoff24h = nowMs - 24 * 3600 * 1000;
    const isFreshAlertItem = (it) =>
      Boolean(it?.id) &&
      it.category !== 'trading_competition' &&
      ((it.scheduledTimeMs && it.scheduledTimeMs > nowMs) || (it.publishedTs || 0) >= cutoff24h);

    const alertItems = newItems.filter(isFreshAlertItem);
    const itemsMap = new Map((fetched.items || []).map((it) => [it.id, it]));

    let alertPayload = null;
    if (alertItems.length > 0 && cfg?.alphaAirdropEnabled !== false) {
      alertPayload = formatAlphaAirdropNotification(alertItems);
      appendAlertHistory([
        {
          key: `alpha-${alertItems[0].id}`,
          title: alertPayload.title,
          body: alertPayload.body,
        },
      ]);
      try {
        await sendAlertNotification({
          title: alertPayload.title,
          body: alertPayload.body,
          config: { ...cfg, enabled: true },
        });
      } catch {
        // Non-blocking: always persist seenIds so a webhook failure does not re-trigger alert storms
      }
    }

    const mergedUnread = [
      ...alertItems.map((i) => i.id),
      ...(Array.isArray(prev.unreadIds) ? prev.unreadIds : []),
    ].filter((id) => {
      const it = itemsMap.get(id);
      return it ? isFreshAlertItem(it) : false;
    });

    const latestItems = (fetched.items || []).slice(0, 40);
    const forecast = fetched.forecast || buildTodayAlphaForecast(latestItems, nowMs);

    const saved = saveAlphaAnnState({
      initialized: true,
      seenIds: nextSeenIds,
      unreadIds: mergedUnread,
      items: latestItems,
      sources: fetched.sources || [],
      officialAvailable: Boolean(fetched.officialAvailable),
      lastCheckedAt: nowIso,
      forecast,
    });

    return {
      state: saved,
      newItems: alertItems,
      alertPayload,
      ok: true,
    };
  })().finally(() => {
    pollInFlightPromise = null;
  });

  return pollInFlightPromise;
}

/**
 * Triggers a realistic test Binance Alpha airdrop notification across Audio, Browser & Webhook.
 */
export async function triggerTestAlphaAnnouncementAlert(alertConfig = null) {
  const cfg = alertConfig || readAlertConfig();
  const title = '🪂 [測試] 幣安 Alpha 空投公告即時提醒';
  const body =
    '示範格式：幣安 Alpha 將開放空投領取（積分門檻參考 240+）｜偵測到官方公告後會立刻響鈴＋桌面彈窗＋Webhook 推播！';

  appendAlertHistory([
    {
      key: `alpha-test-${Date.now()}`,
      title,
      body,
    },
  ]);

  const notifyRes = await sendAlertNotification({
    title,
    body,
    config: { ...cfg, enabled: true },
  });

  return {
    title,
    body,
    notifyRes,
  };
}
