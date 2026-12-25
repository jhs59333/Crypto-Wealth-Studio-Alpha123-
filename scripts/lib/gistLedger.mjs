import { PORTFOLIO_BASELINE } from '../../src/data/marketSnapshot.js';
import { normalizePortfolioState } from '../../src/utils/portfolioStore.js';
import { normalizeDualInvestState } from '../../src/utils/dualInvestEngine.js';
import { GIST_FILENAME } from '../../src/utils/gistSync.js';

export { GIST_FILENAME };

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
        alphaAccounts: [],
        autoBalanceUnlogged: true,
        alphaWatchState: null,
        ledgerSource: 'snapshot',
        gistError: `HTTP ${res.status}`,
        rawGistPayload: null,
      };
    }

    const gistObj = await res.json();
    const targetFile = gistObj?.files?.[GIST_FILENAME];
    let rawContent = targetFile?.content || '';
    if (targetFile?.truncated && targetFile?.raw_url) {
      const rawRes = await fetchImpl(targetFile.raw_url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (rawRes.ok) rawContent = await rawRes.text();
    }
    if (!rawContent) {
      return {
        portfolio: PORTFOLIO_BASELINE,
        dualRecords: [],
        openRecords: [],
        allRecords: [],
        alphaAccounts: [],
        autoBalanceUnlogged: true,
        alphaWatchState: null,
        ledgerSource: 'snapshot',
        gistError: 'Gist 內容為空',
        rawGistPayload: null,
      };
    }

    const parsed = JSON.parse(rawContent);
    const portData = parsed?.data?.cws_v17_portfolio_state;
    const rawDual = parsed?.data?.cws_v17_dual_invest;
    const rawAlphaAccounts = parsed?.data?.cws_v17_alpha_accounts;
    const rawWatchState = parsed?.data?.cws_v17_alpha_watch_state || null;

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
      alphaAccounts,
      autoBalanceUnlogged,
      alphaWatchState:
        rawWatchState && typeof rawWatchState === 'object' ? rawWatchState : null,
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
  rawGistPayload = null,
  timeoutMs = 5000,
} = {}) {
  const token = String(env.CWS_GIST_TOKEN || '').trim();
  const gistId = String(env.CWS_GIST_ID || '').trim();
  if (!token || !gistId || !watchState || typeof watchState !== 'object') {
    return { ok: false, skipped: true };
  }
  try {
    let basePayload = rawGistPayload;
    if (!basePayload || typeof basePayload !== 'object' || !basePayload.data) {
      const latest = await fetchSharedGistLedger({ env, fetchImpl, timeoutMs });
      basePayload = latest.rawGistPayload;
    }
    if (!basePayload || typeof basePayload !== 'object' || !basePayload.data) {
      return { ok: false, skipped: true };
    }
    const nextPayload = {
      ...basePayload,
      data: {
        ...basePayload.data,
        cws_v17_alpha_watch_state: watchState,
      },
    };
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
          [GIST_FILENAME]: {
            content: JSON.stringify(nextPayload, null, 2),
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
