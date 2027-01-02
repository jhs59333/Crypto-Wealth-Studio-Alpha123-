import { PORTFOLIO_BASELINE } from '../../src/data/marketSnapshot.js';
import { normalizePortfolioState } from '../../src/utils/portfolioStore.js';
import { normalizeDualInvestState } from '../../src/utils/dualInvestEngine.js';
import { GIST_FILENAME } from '../../src/utils/gistSync.js';

export const ALPHA_WATCH_GIST_FILENAME = 'cws_v17_alpha_watch_state.json';

export { GIST_FILENAME };

async function readGistFileContent(fileObj, token, fetchImpl, timeoutMs) {
  let rawContent = fileObj?.content || '';
  if (fileObj?.truncated && fileObj?.raw_url) {
    const rawRes = await fetchImpl(fileObj.raw_url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (rawRes.ok) rawContent = await rawRes.text();
  }
  return rawContent;
}

export function formatGistDegradeNotice(gistError) {
  const err = String(gistError || '').trim();
  if (!err) return '';
  return `⚠️ Gist 讀取異常（${err}），已降級基準帳本`;
}

export async function fetchSharedGistLedger({
  env = process.env,
  fetchImpl = fetch,
  skipNetwork = false,
  timeoutMs = 5000,
} = {}) {
  const token = String(env.CWS_GIST_TOKEN || '').trim();
  const gistId = String(env.CWS_GIST_ID || '').trim();
  if (skipNetwork || !token || !gistId) {
    return {
      portfolio: PORTFOLIO_BASELINE,
      dualRecords: [],
      openRecords: [],
      allRecords: [],
      dualAutoDecision: null,
      alphaAccounts: [],
      autoBalanceUnlogged: true,
      alphaWatchState: null,
      ledgerSource: 'snapshot',
      gistError: '',
      rawGistPayload: null,
    };
  }

  try {
    const res = await fetchImpl(`https://api.github.com/gists/${gistId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        portfolio: PORTFOLIO_BASELINE,
        dualRecords: [],
        openRecords: [],
        allRecords: [],
        dualAutoDecision: null,
        alphaAccounts: [],
        autoBalanceUnlogged: true,
        alphaWatchState: null,
        ledgerSource: 'snapshot',
        gistError: `HTTP ${res.status}`,
        rawGistPayload: null,
      };
    }

    const gistObj = await res.json();

    // Read isolated alpha watcher state file first (immune to browser pushToGist overwrites)
    let isolatedWatchState = null;
    const watchFile = gistObj?.files?.[ALPHA_WATCH_GIST_FILENAME];
    if (watchFile) {
      try {
        const rawWatchContent = await readGistFileContent(watchFile, token, fetchImpl, timeoutMs);
        if (rawWatchContent) {
          const parsedWatch = JSON.parse(rawWatchContent);
          if (parsedWatch && typeof parsedWatch === 'object') {
            isolatedWatchState = parsedWatch;
          }
        }
      } catch {
        // fall back to legacy embedded field below
      }
    }

    const targetFile = gistObj?.files?.[GIST_FILENAME];
    const rawContent = await readGistFileContent(targetFile, token, fetchImpl, timeoutMs);
    if (!rawContent) {
      return {
        portfolio: PORTFOLIO_BASELINE,
        dualRecords: [],
        openRecords: [],
        allRecords: [],
        dualAutoDecision: null,
        alphaAccounts: [],
        autoBalanceUnlogged: true,
        alphaWatchState: isolatedWatchState,
        ledgerSource: 'snapshot',
        gistError: 'Gist 內容為空',
        rawGistPayload: null,
      };
    }

    const parsed = JSON.parse(rawContent);
    const portData = parsed?.data?.cws_v17_portfolio_state;
    const rawDual = parsed?.data?.cws_v17_dual_invest;
    const rawAlphaAccounts = parsed?.data?.cws_v17_alpha_accounts;
    const legacyWatchState = parsed?.data?.cws_v17_alpha_watch_state || null;
    const finalWatchState =
      isolatedWatchState || (legacyWatchState && typeof legacyWatchState === 'object' ? legacyWatchState : null);

    const normalizedDual = rawDual ? normalizeDualInvestState(rawDual) : null;
    const allRecords = Array.isArray(normalizedDual?.records) ? normalizedDual.records : [];
    const openRecords = allRecords.filter((r) => r && r.outcome === 'open');
    const alphaAccounts = Array.isArray(rawAlphaAccounts)
      ? rawAlphaAccounts.filter((a) => a && typeof a === 'object')
      : [];
    const autoBalanceUnlogged = parsed?.data?.cws_v17_alpha_auto_balance !== false;

    const hasPortfolio =
      portData &&
      typeof portData === 'object' &&
      portData.binanceAvailableUsdt !== null &&
      portData.binanceAvailableUsdt !== '' &&
      Number.isFinite(Number(portData.binanceAvailableUsdt));

    return {
      portfolio: hasPortfolio ? normalizePortfolioState(portData) : PORTFOLIO_BASELINE,
      dualRecords: allRecords,
      openRecords,
      allRecords,
      dualAutoDecision: normalizedDual?.autoDecision || null,
      alphaAccounts,
      autoBalanceUnlogged,
      alphaWatchState: finalWatchState,
      ledgerSource: hasPortfolio || normalizedDual || alphaAccounts.length > 0 ? 'gist' : 'snapshot',
      gistError: '',
      rawGistPayload: parsed,
    };
  } catch (err) {
    return {
      portfolio: PORTFOLIO_BASELINE,
      dualRecords: [],
      openRecords: [],
      allRecords: [],
      dualAutoDecision: null,
      alphaAccounts: [],
      autoBalanceUnlogged: true,
      alphaWatchState: null,
      ledgerSource: 'snapshot',
      gistError: err?.message || '網路或解析錯誤',
      rawGistPayload: null,
    };
  }
}

export async function saveGistAlphaWatchState({
  env = process.env,
  fetchImpl = fetch,
  watchState,
  timeoutMs = 5000,
} = {}) {
  const token = String(env.CWS_GIST_TOKEN || '').trim();
  const gistId = String(env.CWS_GIST_ID || '').trim();
  if (!token || !gistId || !watchState || typeof watchState !== 'object') {
    return { ok: false, skipped: true };
  }
  try {
    // Patch ONLY the isolated watcher file so user sync payload in GIST_FILENAME is never touched
    const res = await fetchImpl(`https://api.github.com/gists/${gistId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        files: {
          [ALPHA_WATCH_GIST_FILENAME]: {
            content: JSON.stringify(watchState, null, 2),
          },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gist PATCH failed' };
  }
}
