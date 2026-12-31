import { normalizeDualInvestState } from './dualInvestEngine.js';
import {
  WEALTH_LOOP_STORAGE_KEY,
  mergeFrictionLogs,
  normalizeWealthLoopPrefs,
} from './wealthLoopCore.js';

export const GIST_CONFIG_KEY = 'cws_v17_gist_config';
export const LOCAL_UPDATED_AT_KEY = 'cws_v17_local_updated_at';
export const GIST_FILENAME = 'cws_v17_cloud_sync.json';

export const CLOUD_APPLIED_EVENT = 'cws-cloud-sync-applied';
export const LOCAL_CHANGED_EVENT = 'cws-local-data-changed';
export const SYNC_STATUS_EVENT = 'cws-sync-status-changed';

let applyingRemoteCount = 0;

export function isApplyingRemote() {
  return applyingRemoteCount > 0;
}

function safeGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(key, val) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

function dispatchWindowEvent(eventName, detail) {
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(eventName, { detail }));
    }
  } catch {
    // ignore non-DOM environments
  }
}

export function readGistConfig() {
  try {
    const raw = safeGet(GIST_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        token: parsed.token || '',
        gistId: parsed.gistId || '',
        autoSync: parsed.autoSync !== false,
        lastSyncedAt: parsed.lastSyncedAt || '',
        lastSyncDirection: parsed.lastSyncDirection || '',
      };
    }
  } catch {
    // ignore malformed config
  }
  return {
    token: '',
    gistId: '',
    autoSync: true,
    lastSyncedAt: '',
    lastSyncDirection: '',
  };
}

export function saveGistConfig(patch) {
  const next = { ...readGistConfig(), ...patch };
  safeSet(GIST_CONFIG_KEY, JSON.stringify(next));
  dispatchWindowEvent(SYNC_STATUS_EVENT, next);
  return next;
}

export function getLocalUpdatedAt() {
  return safeGet(LOCAL_UPDATED_AT_KEY) || '';
}

export function notifyLocalDataChanged() {
  if (isApplyingRemote()) return;
  const nowIso = new Date().toISOString();
  safeSet(LOCAL_UPDATED_AT_KEY, nowIso);
  dispatchWindowEvent(LOCAL_CHANGED_EVENT, { updatedAt: nowIso });
}

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function parseTimestampMs(val) {
  if (!val) return 0;
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function collectLocalSyncPayload() {
  const accounts = safeParseJson(safeGet('cws_v17_alpha_accounts'), null);
  const activeAccount = safeGet('cws_v17_alpha_active_account') || 'acc-main';
  const alphaAutoBalance = safeGet('cws_v17_alpha_auto_balance') === 'true';
  const utcCutoffRaw = safeGet('cws_v17_alpha_utc_cutoff');
  const alphaUtcCutoff = utcCutoffRaw === null ? true : utcCutoffRaw === 'true';
  const portfolioState = safeParseJson(safeGet('cws_v17_portfolio_state'), null);
  const alertConfig = safeParseJson(safeGet('cws_v17_alert_config'), null);
  const rawTheme = safeGet('cws_v17_theme') || 'cyber';
  const theme = rawTheme === 'paper' ? 'paper' : 'cyber';
  const privacyMode = safeGet('cws_v17_privacy_mode') === 'true';
  const currencyPrefs = safeParseJson(safeGet('cws_v17_currency_prefs'), null);
  const rawDualInvest = safeParseJson(safeGet('cws_v17_dual_invest'), null);
  const dualInvest =
    rawDualInvest && typeof rawDualInvest === 'object' && !Array.isArray(rawDualInvest)
      ? normalizeDualInvestState(rawDualInvest)
      : null;
  const rawAlphaAnn = safeParseJson(safeGet('cws_v17_alpha_announcements'), null);
  const alphaAnnSync =
    rawAlphaAnn && typeof rawAlphaAnn === 'object' && !Array.isArray(rawAlphaAnn)
      ? {
          initialized: Boolean(rawAlphaAnn.initialized),
          seenIds: Array.isArray(rawAlphaAnn.seenIds)
            ? rawAlphaAnn.seenIds.filter((id) => typeof id === 'string' && id).slice(-300)
            : [],
          lastCheckedAt:
            typeof rawAlphaAnn.lastCheckedAt === 'string' ? rawAlphaAnn.lastCheckedAt : '',
        }
      : null;
  const rawWealthLoopPrefs = safeParseJson(safeGet(WEALTH_LOOP_STORAGE_KEY), null);
  const wealthLoopPrefs =
    rawWealthLoopPrefs && typeof rawWealthLoopPrefs === 'object' && !Array.isArray(rawWealthLoopPrefs)
      ? normalizeWealthLoopPrefs(rawWealthLoopPrefs)
      : null;

  const updatedAt = getLocalUpdatedAt() || new Date().toISOString();
  return {
    schemaVersion: 'cws_v17_sync_1',
    updatedAt,
    data: {
      cws_v17_alpha_accounts: accounts,
      cws_v17_alpha_active_account: activeAccount,
      cws_v17_alpha_auto_balance: alphaAutoBalance,
      cws_v17_alpha_utc_cutoff: alphaUtcCutoff,
      cws_v17_portfolio_state: portfolioState,
      cws_v17_alert_config: alertConfig,
      cws_v17_theme: theme,
      cws_v17_privacy_mode: privacyMode,
      cws_v17_currency_prefs: currencyPrefs,
      cws_v17_dual_invest: dualInvest,
      cws_v17_alpha_announcements: alphaAnnSync,
      cws_v17_wealth_loop_prefs: wealthLoopPrefs,
    },
  };
}

function countAlphaEntries(accounts) {
  if (!Array.isArray(accounts)) return 0;
  return accounts.reduce((sum, acc) => sum + Object.keys(acc?.entries || {}).length, 0);
}

export function applyCloudSyncData(cloudPayload) {
  if (!cloudPayload || typeof cloudPayload !== 'object' || !cloudPayload.data) {
    throw new Error('雲端資料格式無效');
  }
  const d = cloudPayload.data;
  let emittedDetail = d;
  applyingRemoteCount += 1;
  try {
    if (Array.isArray(d.cws_v17_alpha_accounts) && d.cws_v17_alpha_accounts.length > 0) {
      safeSet('cws_v17_alpha_accounts', JSON.stringify(d.cws_v17_alpha_accounts));
    }
    if (typeof d.cws_v17_alpha_active_account === 'string' && d.cws_v17_alpha_active_account) {
      safeSet('cws_v17_alpha_active_account', d.cws_v17_alpha_active_account);
    }
    if (typeof d.cws_v17_alpha_auto_balance === 'boolean') {
      safeSet('cws_v17_alpha_auto_balance', String(d.cws_v17_alpha_auto_balance));
    }
    if (typeof d.cws_v17_alpha_utc_cutoff === 'boolean') {
      safeSet('cws_v17_alpha_utc_cutoff', String(d.cws_v17_alpha_utc_cutoff));
    } else if (d.cws_v17_alpha_utc_cutoff === 'true' || d.cws_v17_alpha_utc_cutoff === 'false') {
      safeSet('cws_v17_alpha_utc_cutoff', d.cws_v17_alpha_utc_cutoff);
    }
    if (d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object' && !Array.isArray(d.cws_v17_portfolio_state)) {
      safeSet('cws_v17_portfolio_state', JSON.stringify(d.cws_v17_portfolio_state));
    }
    if (d.cws_v17_alert_config && typeof d.cws_v17_alert_config === 'object' && !Array.isArray(d.cws_v17_alert_config)) {
      safeSet('cws_v17_alert_config', JSON.stringify(d.cws_v17_alert_config));
    }
    if (typeof d.cws_v17_theme === 'string' && d.cws_v17_theme) {
      safeSet('cws_v17_theme', d.cws_v17_theme === 'paper' ? 'paper' : 'cyber');
    }
    if (typeof d.cws_v17_privacy_mode === 'boolean') {
      safeSet('cws_v17_privacy_mode', String(d.cws_v17_privacy_mode));
    }
    if (d.cws_v17_currency_prefs && typeof d.cws_v17_currency_prefs === 'object' && !Array.isArray(d.cws_v17_currency_prefs)) {
      safeSet('cws_v17_currency_prefs', JSON.stringify(d.cws_v17_currency_prefs));
    }
    if (d.cws_v17_dual_invest && typeof d.cws_v17_dual_invest === 'object' && !Array.isArray(d.cws_v17_dual_invest)) {
      const migratedDual = normalizeDualInvestState(d.cws_v17_dual_invest);
      safeSet('cws_v17_dual_invest', JSON.stringify(migratedDual));
      emittedDetail = { ...emittedDetail, cws_v17_dual_invest: migratedDual };
    }
    if (
      d.cws_v17_wealth_loop_prefs &&
      typeof d.cws_v17_wealth_loop_prefs === 'object' &&
      !Array.isArray(d.cws_v17_wealth_loop_prefs)
    ) {
      const existingPrefs = normalizeWealthLoopPrefs(
        safeParseJson(safeGet(WEALTH_LOOP_STORAGE_KEY), null)
      );
      const remotePrefs = normalizeWealthLoopPrefs(d.cws_v17_wealth_loop_prefs);
      const mergedPrefs = normalizeWealthLoopPrefs({
        ...remotePrefs,
        frictionLogs: mergeFrictionLogs(existingPrefs.frictionLogs, remotePrefs.frictionLogs),
      });
      safeSet(WEALTH_LOOP_STORAGE_KEY, JSON.stringify(mergedPrefs));
      emittedDetail = { ...emittedDetail, cws_v17_wealth_loop_prefs: mergedPrefs };
    }
    if (
      d.cws_v17_alpha_announcements &&
      typeof d.cws_v17_alpha_announcements === 'object' &&
      !Array.isArray(d.cws_v17_alpha_announcements)
    ) {
      const existingAnn = safeParseJson(safeGet('cws_v17_alpha_announcements'), {}) || {};
      const mergedSeen = [
        ...new Set([
          ...(Array.isArray(existingAnn.seenIds) ? existingAnn.seenIds : []),
          ...(Array.isArray(d.cws_v17_alpha_announcements.seenIds)
            ? d.cws_v17_alpha_announcements.seenIds
            : []),
        ].filter((id) => typeof id === 'string' && id)),
      ].slice(-300);
      safeSet(
        'cws_v17_alpha_announcements',
        JSON.stringify({
          ...existingAnn,
          initialized: Boolean(existingAnn.initialized || d.cws_v17_alpha_announcements.initialized),
          seenIds: mergedSeen,
          lastCheckedAt:
            existingAnn.lastCheckedAt || d.cws_v17_alpha_announcements.lastCheckedAt || '',
        })
      );
    }
    if (parseTimestampMs(cloudPayload.updatedAt) > 0) {
      safeSet(LOCAL_UPDATED_AT_KEY, cloudPayload.updatedAt);
    }
    dispatchWindowEvent(CLOUD_APPLIED_EVENT, emittedDetail);
  } finally {
    // Allow slow mobile re-renders/effects to complete before re-enabling local change events
    setTimeout(() => {
      applyingRemoteCount = Math.max(0, applyingRemoteCount - 1);
    }, 300);
  }
}

async function githubGistRequest(path, token, options = {}) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) throw new Error('請先輸入 GitHub Token');

  const res = await fetch(`https://api.github.com${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanToken}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let msg = `GitHub API 錯誤 (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.message) msg = `${msg}: ${errJson.message}`;
    } catch {
      // ignore
    }
    if (res.status === 401) throw new Error('Token 無效或已過期，請重新確認 gist 權限');
    if (res.status === 404) throw new Error('找不到該 Gist ID，或 Token 無權限存取');
    throw new Error(msg);
  }

  return res.json();
}

export async function findExistingSyncGist(token) {
  const list = await githubGistRequest('/gists?per_page=50', token);
  if (!Array.isArray(list)) return null;
  return list.find((g) => g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME)) || null;
}

export async function createPrivateGist(token) {
  const payload = collectLocalSyncPayload();
  const created = await githubGistRequest('/gists', token, {
    method: 'POST',
    body: JSON.stringify({
      description: 'Crypto Wealth Studio x Alpha123 Private Cloud Sync',
      public: false,
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(payload, null, 2),
        },
      },
    }),
  });
  const nowIso = new Date().toISOString();
  saveGistConfig({
    token: token.trim(),
    gistId: created.id,
    lastSyncedAt: nowIso,
    lastSyncDirection: 'upload',
  });
  return { gistId: created.id, updatedAt: payload.updatedAt };
}

async function readPayloadFromGistObject(gistObj) {
  const file = gistObj?.files?.[GIST_FILENAME];
  if (!file) {
    throw new Error(`此 Gist 內未找到 ${GIST_FILENAME}`);
  }
  let rawContent = file.content;
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url, { cache: 'no-store' });
    if (!rawRes.ok) throw new Error('無法讀取完整雲端檔案');
    rawContent = await rawRes.text();
  }
  return JSON.parse(rawContent);
}

export async function pullFromGist(token, gistId) {
  const cleanId = (gistId || '').trim();
  if (!cleanId) throw new Error('請先填入或自動偵測 Gist ID');
  const gistObj = await githubGistRequest(`/gists/${cleanId}`, token);
  const cloudPayload = await readPayloadFromGistObject(gistObj);
  applyCloudSyncData(cloudPayload);
  const nowIso = new Date().toISOString();
  saveGistConfig({
    token: token.trim(),
    gistId: cleanId,
    lastSyncedAt: nowIso,
    lastSyncDirection: 'download',
  });
  return cloudPayload;
}

export async function safeAutoPushToGist(token, gistId) {
  const cleanId = (gistId || '').trim();
  if (!cleanId) throw new Error('請先填入或建立 Gist ID');
  const localPayload = collectLocalSyncPayload();
  let finalPayload = localPayload;
  let merged = false;

  try {
    const inspected = await inspectSyncGist(token, cleanId);
    const cloudPayload = inspected?.cloudPayload;
    if (cloudPayload?.data && !areSyncDataEqual(localPayload.data, cloudPayload.data)) {
      finalPayload = mergeSyncPayloads(localPayload, cloudPayload);
      merged = true;
      if (!areSyncDataEqual(finalPayload.data, localPayload.data)) {
        applyCloudSyncData(finalPayload);
      }
    }
  } catch {
    // Proceed with local payload if inspect temporarily fails
  }

  await githubGistRequest(`/gists/${cleanId}`, token, {
    method: 'PATCH',
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(finalPayload, null, 2),
        },
      },
    }),
  });
  const nowIso = new Date().toISOString();
  saveGistConfig({
    token: token.trim(),
    gistId: cleanId,
    lastSyncedAt: nowIso,
    lastSyncDirection: 'upload',
  });
  return { payload: finalPayload, merged };
}

export async function pushToGist(token, gistId) {
  const cleanId = (gistId || '').trim();
  if (!cleanId) throw new Error('請先填入或建立 Gist ID');
  const payload = collectLocalSyncPayload();
  await githubGistRequest(`/gists/${cleanId}`, token, {
    method: 'PATCH',
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(payload, null, 2),
        },
      },
    }),
  });
  const nowIso = new Date().toISOString();
  saveGistConfig({
    token: token.trim(),
    gistId: cleanId,
    lastSyncedAt: nowIso,
    lastSyncDirection: 'upload',
  });
  return payload;
}

export function countLocalAlphaEntries() {
  const payload = collectLocalSyncPayload();
  return countAlphaEntries(payload?.data?.cws_v17_alpha_accounts);
}

export function summarizeSyncPayload(payload) {
  const d = payload?.data || {};
  const accounts = Array.isArray(d.cws_v17_alpha_accounts) ? d.cws_v17_alpha_accounts : [];
  const portfolio = d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object' ? d.cws_v17_portfolio_state : null;
  const alerts = d.cws_v17_alert_config && typeof d.cws_v17_alert_config === 'object' ? d.cws_v17_alert_config : null;

  return {
    updatedAt: typeof payload?.updatedAt === 'string' ? payload.updatedAt : '',
    alphaAccountCount: accounts.length,
    alphaEntryCount: countAlphaEntries(accounts),
    customOrderCount: Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders.length : 0,
    tradeHistoryCount: Array.isArray(portfolio?.tradeHistory) ? portfolio.tradeHistory.length : 0,
    alertRuleCount: Array.isArray(alerts?.customRules) ? alerts.customRules.length : 0,
    hasPortfolio: Boolean(portfolio),
  };
}

export function importFullLocalBackup(parsedJson) {
  if (!parsedJson || typeof parsedJson !== 'object' || !parsedJson.data || typeof parsedJson.data !== 'object') {
    throw new Error('全站備份檔格式不符：缺少 data 物件');
  }
  applyCloudSyncData(parsedJson);
  notifyLocalDataChanged();
  return summarizeSyncPayload(parsedJson);
}

export async function inspectSyncGist(token, gistId) {
  const cleanId = (gistId || '').trim();
  if (!cleanId) throw new Error('請先填入 Gist ID');
  const gistObj = await githubGistRequest(`/gists/${cleanId}`, token);
  const cloudPayload = await readPayloadFromGistObject(gistObj);
  return {
    cloudPayload,
    cloudCount: countAlphaEntries(cloudPayload?.data?.cws_v17_alpha_accounts),
  };
}

export function mergeSyncPayloads(localPayload, cloudPayload) {
  const localMs = parseTimestampMs(localPayload?.updatedAt);
  const cloudMs = parseTimestampMs(cloudPayload?.updatedAt);
  const preferLocal = localMs >= cloudMs;
  const primary = preferLocal ? (localPayload?.data || {}) : (cloudPayload?.data || {});
  const secondary = preferLocal ? (cloudPayload?.data || {}) : (localPayload?.data || {});

  const mergedData = { ...secondary };
  for (const [k, v] of Object.entries(primary)) {
    if (v !== null && v !== undefined) {
      mergedData[k] = v;
    }
  }

  // 1. Idempotent ID-based merge for Dual Invest records (normalize each side first so legacy schema <3 migrates cleanly)
  const rawLocalDi = localPayload?.data?.cws_v17_dual_invest;
  const rawCloudDi = cloudPayload?.data?.cws_v17_dual_invest;
  const localDi =
    rawLocalDi && typeof rawLocalDi === 'object' && !Array.isArray(rawLocalDi)
      ? normalizeDualInvestState(rawLocalDi)
      : null;
  const cloudDi =
    rawCloudDi && typeof rawCloudDi === 'object' && !Array.isArray(rawCloudDi)
      ? normalizeDualInvestState(rawCloudDi)
      : null;
  if (localDi || cloudDi) {
    const primaryDi = preferLocal ? (localDi || {}) : (cloudDi || {});
    const secondaryDi = preferLocal ? (cloudDi || {}) : (localDi || {});
    const recMap = new Map();
    const ingestDual = (records) => {
      for (const r of Array.isArray(records) ? records : []) {
        if (!r || !r.id) continue;
        const prev = recMap.get(r.id);
        if (!prev) {
          recMap.set(r.id, r);
          continue;
        }
        const prevSettled = prev.outcome && prev.outcome !== 'open';
        const currSettled = r.outcome && r.outcome !== 'open';
        const synced = Boolean(prev.syncedToPortfolio || r.syncedToPortfolio);
        if (currSettled && !prevSettled) {
          recMap.set(r.id, { ...r, syncedToPortfolio: synced });
        } else if (currSettled === prevSettled) {
          const prevTs = parseTimestampMs(prev.settledAt || prev.openedAt || prev.createdAt);
          const currTs = parseTimestampMs(r.settledAt || r.openedAt || r.createdAt);
          if (currTs >= prevTs) {
            recMap.set(r.id, { ...r, syncedToPortfolio: synced });
          } else if (synced && !prev.syncedToPortfolio) {
            recMap.set(r.id, { ...prev, syncedToPortfolio: true });
          }
        }
      }
    };
    ingestDual(secondaryDi.records);
    ingestDual(primaryDi.records);

    mergedData.cws_v17_dual_invest = normalizeDualInvestState({
      ...secondaryDi,
      ...primaryDi,
      records: Array.from(recMap.values()),
    });
  }

  // 2. Idempotent ID-based union for Portfolio tradeHistory (keeping primary balances & positions)
  const localPort = localPayload?.data?.cws_v17_portfolio_state;
  const cloudPort = cloudPayload?.data?.cws_v17_portfolio_state;
  if (localPort || cloudPort) {
    const primaryPort = preferLocal ? (localPort || {}) : (cloudPort || {});
    const secondaryPort = preferLocal ? (cloudPort || {}) : (localPort || {});
    const tradeMap = new Map();
    for (const t of Array.isArray(secondaryPort.tradeHistory) ? secondaryPort.tradeHistory : []) {
      if (t?.id) tradeMap.set(t.id, t);
    }
    for (const t of Array.isArray(primaryPort.tradeHistory) ? primaryPort.tradeHistory : []) {
      if (t?.id) tradeMap.set(t.id, t);
    }
    const mergedHistory = Array.from(tradeMap.values()).sort((a, b) => {
      const tb = parseTimestampMs(b?.timestamp || b?.dateKey);
      const ta = parseTimestampMs(a?.timestamp || a?.dateKey);
      return tb - ta;
    });
    const mergedOrdersMap = new Map();
    for (const o of Array.isArray(secondaryPort.deepWaterOrders) ? secondaryPort.deepWaterOrders : []) {
      if (o?.id) mergedOrdersMap.set(o.id, o);
    }
    for (const o of Array.isArray(primaryPort.deepWaterOrders) ? primaryPort.deepWaterOrders : []) {
      if (o?.id) mergedOrdersMap.set(o.id, o);
    }
    const mergedDeepOrders =
      mergedOrdersMap.size > 0
        ? Array.from(mergedOrdersMap.values())
        : primaryPort.deepWaterOrders ?? secondaryPort.deepWaterOrders;
    mergedData.cws_v17_portfolio_state = {
      ...secondaryPort,
      ...primaryPort,
      ...(mergedDeepOrders !== undefined ? { deepWaterOrders: mergedDeepOrders } : {}),
      realFilledOrderIds: {
        ...(secondaryPort.realFilledOrderIds || {}),
        ...(primaryPort.realFilledOrderIds || {}),
      },
      tradeHistory: mergedHistory,
    };
  }

  // 3. Per-account & per-dateKey union for Alpha accounts (preserve mobile + desktop daily check-ins)
  const localAlpha = Array.isArray(localPayload?.data?.cws_v17_alpha_accounts)
    ? localPayload.data.cws_v17_alpha_accounts
    : [];
  const cloudAlpha = Array.isArray(cloudPayload?.data?.cws_v17_alpha_accounts)
    ? cloudPayload.data.cws_v17_alpha_accounts
    : [];
  if (localAlpha.length > 0 || cloudAlpha.length > 0) {
    const priAlpha = preferLocal ? localAlpha : cloudAlpha;
    const secAlpha = preferLocal ? cloudAlpha : localAlpha;
    const accMap = new Map();
    for (const acc of secAlpha) {
      if (!acc?.id) continue;
      accMap.set(acc.id, { ...acc, entries: { ...(acc.entries || {}) } });
    }
    for (const acc of priAlpha) {
      if (!acc?.id) continue;
      const existing = accMap.get(acc.id);
      if (!existing) {
        accMap.set(acc.id, { ...acc, entries: { ...(acc.entries || {}) } });
      } else {
        accMap.set(acc.id, {
          ...existing,
          ...acc,
          entries: {
            ...(existing.entries || {}),
            ...(acc.entries || {}),
          },
        });
      }
    }
    mergedData.cws_v17_alpha_accounts = Array.from(accMap.values());
  }

  // 4. Union seenIds & initialized flag for Alpha announcements
  const localAnn = localPayload?.data?.cws_v17_alpha_announcements;
  const cloudAnn = cloudPayload?.data?.cws_v17_alpha_announcements;
  const hasLocalAnn = localAnn && typeof localAnn === 'object' && !Array.isArray(localAnn);
  const hasCloudAnn = cloudAnn && typeof cloudAnn === 'object' && !Array.isArray(cloudAnn);
  if (hasLocalAnn || hasCloudAnn) {
    const priAnn = preferLocal ? (hasLocalAnn ? localAnn : {}) : (hasCloudAnn ? cloudAnn : {});
    const secAnn = preferLocal ? (hasCloudAnn ? cloudAnn : {}) : (hasLocalAnn ? localAnn : {});
    mergedData.cws_v17_alpha_announcements = {
      initialized: Boolean(priAnn.initialized || secAnn.initialized),
      seenIds: [
        ...new Set([
          ...(Array.isArray(secAnn.seenIds) ? secAnn.seenIds : []),
          ...(Array.isArray(priAnn.seenIds) ? priAnn.seenIds : []),
        ].filter((id) => typeof id === 'string' && id)),
      ].slice(-300),
      lastCheckedAt: priAnn.lastCheckedAt || secAnn.lastCheckedAt || '',
    };
  }

  // 5. Merge Wealth Operating Loop prefs (union frictionLogs by id)
  const localLoop = localPayload?.data?.cws_v17_wealth_loop_prefs;
  const cloudLoop = cloudPayload?.data?.cws_v17_wealth_loop_prefs;
  const hasLocalLoop = localLoop && typeof localLoop === 'object' && !Array.isArray(localLoop);
  const hasCloudLoop = cloudLoop && typeof cloudLoop === 'object' && !Array.isArray(cloudLoop);
  if (hasLocalLoop || hasCloudLoop) {
    const normLocal = hasLocalLoop ? normalizeWealthLoopPrefs(localLoop) : null;
    const normCloud = hasCloudLoop ? normalizeWealthLoopPrefs(cloudLoop) : null;
    const priLoop = preferLocal ? (normLocal || normCloud) : (normCloud || normLocal);
    const secLoop = preferLocal ? (normCloud || normLocal) : (normLocal || normCloud);
    mergedData.cws_v17_wealth_loop_prefs = normalizeWealthLoopPrefs({
      ...priLoop,
      frictionLogs: mergeFrictionLogs(secLoop.frictionLogs, priLoop.frictionLogs),
    });
  }

  return {
    schemaVersion: primary?.schemaVersion || 'cws_v17_sync_1',
    updatedAt: new Date(Math.max(localMs, cloudMs, Date.now())).toISOString(),
    data: mergedData,
  };
}

function stableSortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stableSortKeys);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        out[key] = stableSortKeys(v);
      }
    }
    return out;
  }
  return value;
}

function normalizeSyncDataForCompare(data) {
  const d = data && typeof data === 'object' ? data : {};
  const accounts = Array.isArray(d.cws_v17_alpha_accounts)
    ? [...d.cws_v17_alpha_accounts]
        .filter((a) => a && a.id)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    : null;
  const dualRaw =
    d.cws_v17_dual_invest &&
    typeof d.cws_v17_dual_invest === 'object' &&
    !Array.isArray(d.cws_v17_dual_invest)
      ? normalizeDualInvestState(d.cws_v17_dual_invest)
      : null;
  const dualInvest = dualRaw
    ? {
        ...dualRaw,
        records: [...(dualRaw.records || [])].sort((a, b) =>
          String(a?.id || '').localeCompare(String(b?.id || ''))
        ),
      }
    : null;
  const portRaw =
    d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object'
      ? d.cws_v17_portfolio_state
      : null;
  const portfolioState = portRaw
    ? {
        ...portRaw,
        tradeHistory: Array.isArray(portRaw.tradeHistory)
          ? [...portRaw.tradeHistory].sort((a, b) =>
              String(a?.id || '').localeCompare(String(b?.id || ''))
            )
          : [],
      }
    : null;
  const annRaw =
    d.cws_v17_alpha_announcements &&
    typeof d.cws_v17_alpha_announcements === 'object' &&
    !Array.isArray(d.cws_v17_alpha_announcements)
      ? {
          initialized: Boolean(d.cws_v17_alpha_announcements.initialized),
          seenIds: Array.isArray(d.cws_v17_alpha_announcements.seenIds)
            ? [
                ...new Set(
                  d.cws_v17_alpha_announcements.seenIds.filter((id) => typeof id === 'string' && id)
                ),
              ].sort()
            : [],
        }
      : null;

  const loopRaw =
    d.cws_v17_wealth_loop_prefs &&
    typeof d.cws_v17_wealth_loop_prefs === 'object' &&
    !Array.isArray(d.cws_v17_wealth_loop_prefs)
      ? normalizeWealthLoopPrefs(d.cws_v17_wealth_loop_prefs)
      : null;
  const wealthLoopPrefs = loopRaw
    ? {
        ...loopRaw,
        frictionLogs: [...(loopRaw.frictionLogs || [])].sort((a, b) =>
          String(a?.id || '').localeCompare(String(b?.id || ''))
        ),
      }
    : null;

  return stableSortKeys({
    cws_v17_alpha_accounts: accounts,
    cws_v17_alpha_active_account: d.cws_v17_alpha_active_account || 'acc-main',
    cws_v17_alpha_auto_balance: Boolean(d.cws_v17_alpha_auto_balance),
    cws_v17_alpha_utc_cutoff:
      d.cws_v17_alpha_utc_cutoff === undefined || d.cws_v17_alpha_utc_cutoff === null
        ? true
        : d.cws_v17_alpha_utc_cutoff === true || d.cws_v17_alpha_utc_cutoff === 'true',
    cws_v17_portfolio_state: portfolioState,
    cws_v17_alert_config: d.cws_v17_alert_config || null,
    cws_v17_theme: d.cws_v17_theme === 'paper' ? 'paper' : 'cyber',
    cws_v17_privacy_mode: Boolean(d.cws_v17_privacy_mode),
    cws_v17_currency_prefs: d.cws_v17_currency_prefs || null,
    cws_v17_dual_invest: dualInvest,
    cws_v17_alpha_announcements: annRaw,
    cws_v17_wealth_loop_prefs: wealthLoopPrefs,
  });
}

function areSyncDataEqual(dataA, dataB) {
  return (
    JSON.stringify(normalizeSyncDataForCompare(dataA)) ===
    JSON.stringify(normalizeSyncDataForCompare(dataB))
  );
}

export async function smartSyncWithGist(token, gistId) {
  const cleanId = (gistId || '').trim();
  if (!cleanId) return { action: 'skipped' };

  const gistObj = await githubGistRequest(`/gists/${cleanId}`, token);
  const cloudPayload = await readPayloadFromGistObject(gistObj);
  const localPayload = collectLocalSyncPayload();

  const cloudMs = parseTimestampMs(cloudPayload?.updatedAt);
  const localRawTime = getLocalUpdatedAt();
  const localMs = parseTimestampMs(localRawTime);
  const lastSyncedMs = parseTimestampMs(readGistConfig().lastSyncedAt);

  const localCount = countAlphaEntries(localPayload.data.cws_v17_alpha_accounts);
  const cloudCount = countAlphaEntries(cloudPayload?.data?.cws_v17_alpha_accounts);
  const hasLocalNonAlphaEdits = Boolean(
    localMs > 0 &&
      (localPayload.data.cws_v17_portfolio_state ||
        localPayload.data.cws_v17_alert_config ||
        localPayload.data.cws_v17_currency_prefs ||
        localPayload.data.cws_v17_wealth_loop_prefs ||
        (localPayload.data.cws_v17_dual_invest?.records || []).length > 0)
  );

  // Preserve local non-Alpha edits (portfolio/dualInvest/alerts/prefs) whenever Alpha tab was never initialized locally
  if (localCount === 0 && cloudCount > 0 && hasLocalNonAlphaEdits) {
    const merged = mergeSyncPayloads(localPayload, cloudPayload);
    if (cloudPayload?.data?.cws_v17_alpha_active_account) {
      merged.data.cws_v17_alpha_active_account = cloudPayload.data.cws_v17_alpha_active_account;
    }
    if (typeof cloudPayload?.data?.cws_v17_alpha_auto_balance === 'boolean') {
      merged.data.cws_v17_alpha_auto_balance = cloudPayload.data.cws_v17_alpha_auto_balance;
    }
    if (cloudPayload?.data?.cws_v17_alpha_utc_cutoff !== undefined) {
      merged.data.cws_v17_alpha_utc_cutoff = cloudPayload.data.cws_v17_alpha_utc_cutoff;
    }
    const mergedEqualsCloud = areSyncDataEqual(merged.data, cloudPayload?.data);
    if (mergedEqualsCloud) {
      applyCloudSyncData({
        ...merged,
        updatedAt: cloudPayload?.updatedAt || merged.updatedAt,
      });
      saveGistConfig({
        lastSyncedAt: new Date().toISOString(),
        lastSyncDirection: 'download',
      });
      return { action: 'pulled', updatedAt: cloudPayload?.updatedAt || merged.updatedAt };
    }
    applyCloudSyncData(merged);
    await githubGistRequest(`/gists/${cleanId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(merged, null, 2),
          },
        },
      }),
    });
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'upload',
    });
    return { action: 'pushed', merged: true, updatedAt: merged.updatedAt };
  }

  // Never let an empty cloud snapshot overwrite existing local entries on a newly-bound device
  if (cloudCount === 0 && localCount > 0 && cloudMs <= localMs + 1000) {
    await pushToGist(token, cleanId);
    return { action: 'pushed', updatedAt: localPayload.updatedAt };
  }

  // First sync on a fresh device (only when no local non-Alpha edits need preservation)
  if ((localMs === 0 && cloudCount > 0) || (localCount === 0 && cloudCount > 0 && !hasLocalNonAlphaEdits)) {
    applyCloudSyncData(cloudPayload);
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'download',
    });
    return { action: 'pulled', updatedAt: cloudPayload.updatedAt };
  }

  // Normalized data already matches cloud (ignoring timestamps): avoid PATCH ping-pong
  if (areSyncDataEqual(localPayload.data, cloudPayload?.data)) {
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'up-to-date',
    });
    return { action: 'up-to-date', updatedAt: cloudPayload?.updatedAt || localPayload.updatedAt };
  }

  const localCleanSinceSync = lastSyncedMs > 0 && localMs > 0 && localMs <= lastSyncedMs + 1000;
  const cloudCleanSinceSync = lastSyncedMs > 0 && cloudMs > 0 && cloudMs <= lastSyncedMs + 1000;

  // Clean one-way pull when local has no unsynced edits since last sync
  if (cloudMs > localMs + 1000 && (localMs === 0 || localCleanSinceSync)) {
    applyCloudSyncData(cloudPayload);
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'download',
    });
    return { action: 'pulled', updatedAt: cloudPayload.updatedAt };
  }

  // Clean one-way push when cloud has not changed since last sync
  if (localMs > cloudMs + 1000 && cloudCleanSinceSync) {
    await pushToGist(token, cleanId);
    return { action: 'pushed', updatedAt: localPayload.updatedAt };
  }

  // Concurrent multi-device edits: idempotently merge and compare normalized data before PATCHing
  if (localMs > 0 && cloudMs > 0) {
    const merged = mergeSyncPayloads(localPayload, cloudPayload);
    const mergedEqualsCloud = areSyncDataEqual(merged.data, cloudPayload?.data);
    const mergedEqualsLocal = areSyncDataEqual(merged.data, localPayload.data);

    if (mergedEqualsCloud) {
      if (!mergedEqualsLocal) {
        applyCloudSyncData({
          ...merged,
          updatedAt: cloudPayload?.updatedAt || merged.updatedAt,
        });
        saveGistConfig({
          lastSyncedAt: new Date().toISOString(),
          lastSyncDirection: 'download',
        });
        return { action: 'pulled', updatedAt: cloudPayload?.updatedAt || merged.updatedAt };
      }
      saveGistConfig({
        lastSyncedAt: new Date().toISOString(),
        lastSyncDirection: 'up-to-date',
      });
      return { action: 'up-to-date', updatedAt: cloudPayload?.updatedAt || merged.updatedAt };
    }

    applyCloudSyncData(merged);
    await githubGistRequest(`/gists/${cleanId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(merged, null, 2),
          },
        },
      }),
    });
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'upload',
    });
    return { action: 'pushed', merged: !mergedEqualsLocal, updatedAt: merged.updatedAt };
  }

  if (cloudMs > localMs + 1000) {
    applyCloudSyncData(cloudPayload);
    saveGistConfig({
      lastSyncedAt: new Date().toISOString(),
      lastSyncDirection: 'download',
    });
    return { action: 'pulled', updatedAt: cloudPayload.updatedAt };
  }

  if (localMs > cloudMs + 1000) {
    await pushToGist(token, cleanId);
    return { action: 'pushed', updatedAt: localPayload.updatedAt };
  }

  saveGistConfig({
    lastSyncedAt: new Date().toISOString(),
    lastSyncDirection: 'up-to-date',
  });
  return { action: 'up-to-date', updatedAt: cloudPayload?.updatedAt };
}
