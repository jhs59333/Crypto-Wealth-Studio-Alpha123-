import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildTodayAlphaForecast,
  detectNewAlphaAnnouncements,
  fetchBinanceAlphaAnnouncements,
  formatAlphaAirdropNotification,
  formatAlphaDailyBriefNotification,
} from '../src/utils/alphaAnnouncementCore.js';
import { validateAllowedWebhookUrl } from '../api/send-alert.js';
import { evaluateAlphaAccountsForAirdrop } from '../src/utils/alphaStore.js';
import { fetchOptionalGistLedger } from './notify-wealth-loop.mjs';
import { saveGistAlphaWatchState } from './lib/gistLedger.mjs';

function parseCliArgs(argv) {
  const args = {
    watch: false,
    dailyBrief: false,
    slot: 'auto',
    intervalSec: 180,
    statePath: '.alpha-airdrop-state.json',
    onlyAirdrop: false,
    dryRun: false,
    test: false,
    winNotify: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--watch') args.watch = true;
    else if (a === '--once') args.watch = false;
    else if (a === '--daily-brief') args.dailyBrief = true;
    else if (a === '--slot' && argv[i + 1]) {
      args.slot = String(argv[i + 1]).trim();
      i += 1;
    } else if (a.startsWith('--slot=')) {
      args.slot = a.slice('--slot='.length).trim();
    } else if (a === '--only-airdrop') args.onlyAirdrop = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--test') args.test = true;
    else if (a === '--win-notify') args.winNotify = true;
    else if (a === '--interval' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n >= 15) args.intervalSec = Math.round(n);
      i += 1;
    } else if (a.startsWith('--interval=')) {
      const n = Number(a.slice('--interval='.length).trim());
      if (Number.isFinite(n) && n >= 15) args.intervalSec = Math.round(n);
    } else if (a === '--state' && argv[i + 1]) {
      args.statePath = argv[i + 1];
      i += 1;
    } else if (a.startsWith('--state=')) {
      const val = a.slice('--state='.length).trim();
      if (val) args.statePath = val;
    }
  }
  return args;
}

export async function readWatcherState(stateFile) {
  try {
    const raw = await fs.readFile(stateFile, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        initialized: Boolean(parsed.initialized || (Array.isArray(parsed.seenIds) && parsed.seenIds.length > 0)),
        seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds.filter(Boolean) : [],
        lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : '',
        lastNotifiedAt: typeof parsed.lastNotifiedAt === 'string' ? parsed.lastNotifiedAt : '',
      };
    }
  } catch {
    // missing or malformed state -> fresh first run
  }
  return {
    initialized: false,
    seenIds: [],
    lastCheckedAt: '',
    lastNotifiedAt: '',
  };
}

export async function writeWatcherState(stateFile, nextState) {
  await fs.mkdir(path.dirname(path.resolve(stateFile)), { recursive: true });
  await fs.writeFile(stateFile, `${JSON.stringify(nextState, null, 2)}\n`, 'utf-8');
}

function buildWebhookBody(hostname, title, body, url) {
  if (hostname === 'api.telegram.org') {
    return { text: `${title}\n${body}`.slice(0, 4096), disable_web_page_preview: false };
  }
  if (hostname === 'api.day.app') {
    return { title, body, ...(url ? { url } : {}), group: 'BinanceAlpha' };
  }
  return {
    content: `**${title}**\n${body}`.slice(0, 2000),
    text: `${title} - ${body}`.slice(0, 2000),
  };
}

function fireWindowsToast(title, body) {
  if (process.platform !== 'win32') return;
  try {
    const safeTitle = String(title || '').replace(/'/g, "''").slice(0, 120);
    const safeBody = String(body || '').replace(/'/g, "''").slice(0, 220);
    const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.BalloonTipTitle = '${safeTitle}'
$n.BalloonTipText = '${safeBody}'
$n.Visible = $true
$n.ShowBalloonTip(8000)
Start-Sleep -Seconds 4
$n.Dispose()
`;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    // ignore OS notification unavailability
  }
}

async function postJsonWithRetry(
  fetchImpl,
  url,
  init,
  { maxAttempts = 3, retryDelayMs = 600 } = {}
) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(6000),
      });
      const status = Number(res?.status || 0);
      const shouldRetry = !res?.ok && (status === 429 || status >= 500);
      if (!shouldRetry || attempt === maxAttempts) {
        return res;
      }
      lastErr = new Error(`HTTP ${status}`);
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts) {
        throw err;
      }
    }
    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    }
  }
  throw lastErr || new Error('request failed');
}

export async function dispatchMultiChannelPush(
  { title, body, url = '' },
  {
    env = process.env,
    fetchImpl = fetch,
    dryRun = false,
    winNotify = false,
    retryDelayMs = 600,
  } = {}
) {
  const deliveries = [];

  if (winNotify && !dryRun) {
    fireWindowsToast(title, body);
    deliveries.push({ channel: 'windows-toast', ok: true });
  }

  let sentWebhookUrl = '';
  let sentTelegramToken = '';
  const webhookUrl = String(env.ALPHA_WEBHOOK_URL || '').trim();
  if (webhookUrl) {
    const check = validateAllowedWebhookUrl(webhookUrl);
    if (!check.ok) {
      deliveries.push({ channel: 'webhook', ok: false, error: check.error });
    } else {
      sentWebhookUrl = check.url;
      if (check.hostname === 'api.telegram.org') {
        const m = check.url.match(/\/bot([^/]+)/i);
        if (m) sentTelegramToken = m[1];
      }
      if (dryRun) {
        deliveries.push({ channel: `webhook(${check.hostname})`, ok: true, dryRun: true });
      } else {
        try {
          const res = await postJsonWithRetry(
            fetchImpl,
            check.url,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(buildWebhookBody(check.hostname, title, body, url)),
            },
            { retryDelayMs }
          );
          deliveries.push({
            channel: `webhook(${check.hostname})`,
            ok: res.ok,
            status: res.status,
          });
        } catch (err) {
          deliveries.push({
            channel: `webhook(${check.hostname})`,
            ok: false,
            error: err?.message || 'request failed',
          });
        }
      }
    }
  }

  const rawTgToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgToken = rawTgToken.replace(/^bot(?=\d+:)/i, '');
  const tgChatId = String(env.TELEGRAM_CHAT_ID || '').trim();
  if (tgToken && !tgChatId) {
    deliveries.push({ channel: 'telegram', ok: false, error: 'Missing TELEGRAM_CHAT_ID' });
  } else if (!tgToken && tgChatId) {
    deliveries.push({ channel: 'telegram', ok: false, error: 'Missing TELEGRAM_BOT_TOKEN' });
  } else if (tgToken && tgChatId && tgToken !== sentTelegramToken) {
    if (dryRun) {
      deliveries.push({ channel: 'telegram', ok: true, dryRun: true });
    } else {
      try {
        const res = await postJsonWithRetry(
          fetchImpl,
          `https://api.telegram.org/bot${tgToken}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: tgChatId,
              text: `${title}\n${body}`.slice(0, 4096),
              disable_web_page_preview: false,
            }),
          },
          { retryDelayMs }
        );
        deliveries.push({ channel: 'telegram', ok: res.ok, status: res.status });
      } catch (err) {
        deliveries.push({ channel: 'telegram', ok: false, error: err?.message || 'request failed' });
      }
    }
  }

  const barkUrl = String(env.BARK_URL || '').trim();
  if (barkUrl) {
    const check = validateAllowedWebhookUrl(barkUrl);
    if (!check.ok || check.hostname !== 'api.day.app') {
      deliveries.push({ channel: 'bark', ok: false, error: check.error || 'Must use https://api.day.app/<key>' });
    } else if (check.url === sentWebhookUrl) {
      // Avoid duplicate Bark push when ALPHA_WEBHOOK_URL targets the exact same Bark URL
    } else if (dryRun) {
      deliveries.push({ channel: 'bark', ok: true, dryRun: true });
    } else {
      try {
        const res = await postJsonWithRetry(
          fetchImpl,
          check.url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, body, ...(url ? { url } : {}), group: 'BinanceAlpha' }),
          },
          { retryDelayMs }
        );
        deliveries.push({ channel: 'bark', ok: res.ok, status: res.status });
      } catch (err) {
        deliveries.push({ channel: 'bark', ok: false, error: err?.message || 'request failed' });
      }
    }
  }

  return deliveries;
}

export async function runWatchPass({
  statePath = '.alpha-airdrop-state.json',
  onlyAirdrop = false,
  dryRun = false,
  testMode = false,
  winNotify = false,
  fetchImpl = fetch,
  env = process.env,
} = {}) {
  if (testMode) {
    const payload = {
      title: '🪂 [測試] 幣安 Alpha 空投公告 24/7 背景監控測試',
      body: '偵測管道正常運作！當幣安官方發布 Alpha 空投 / Alpha Box / 獨家 TGE 公告時，系統將第一時間推送此通知。',
      url: 'https://www.binance.com/en/support/announcement',
    };
    const deliveries = await dispatchMultiChannelPush(payload, { env, fetchImpl, dryRun, winNotify });
    return {
      ok: true,
      testMode: true,
      isFirstRun: false,
      newItems: [],
      scannedCount: 0,
      matchedCount: 0,
      sources: [],
      deliveries,
      payload,
    };
  }

  let prev = await readWatcherState(statePath);
  if (
    !prev.initialized &&
    String(env.CWS_GIST_TOKEN || '').trim() &&
    String(env.CWS_GIST_ID || '').trim()
  ) {
    const gist = await fetchOptionalGistLedger({ env, fetchImpl, timeoutMs: 4000 });
    if (gist.alphaWatchState && gist.alphaWatchState.initialized) {
      prev = {
        initialized: true,
        seenIds: Array.isArray(gist.alphaWatchState.seenIds)
          ? gist.alphaWatchState.seenIds
          : prev.seenIds,
        consecutiveFailures: Number(gist.alphaWatchState.consecutiveFailures || 0),
        lastCheckedAt: gist.alphaWatchState.lastCheckedAt || prev.lastCheckedAt,
        lastNotifiedAt: gist.alphaWatchState.lastNotifiedAt || prev.lastNotifiedAt,
      };
    }
  }
  const fetched = await fetchBinanceAlphaAnnouncements({
    fetchImpl,
    includeListings: !onlyAirdrop,
    timeoutMs: 6500,
  });

  if (!fetched.ok) {
    const nextFailures = Number(prev.consecutiveFailures || 0) + 1;
    const nowIso = new Date().toISOString();
    let outageDeliveries = [];
    if (nextFailures === 3) {
      const outagePayload = {
        title: '⚠️ Alpha 空投監控連續 3 次全來源異常',
        body: '所有 Binance CMS / News / RSS 來源連續無法連線，請手動確認 Binance App「Alpha Events」或 alpha123.uk。',
        url: 'https://www.binance.com/en/alpha',
      };
      outageDeliveries = await dispatchMultiChannelPush(outagePayload, { env, fetchImpl, dryRun, winNotify });
    }
    const nextState = {
      ...prev,
      consecutiveFailures: nextFailures,
      lastCheckedAt: nowIso,
    };
    await writeWatcherState(statePath, nextState);
    if (
      !dryRun &&
      String(env.CWS_GIST_TOKEN || '').trim() &&
      String(env.CWS_GIST_ID || '').trim()
    ) {
      await saveGistAlphaWatchState({ env, fetchImpl, watchState: nextState });
    }
    return {
      ok: false,
      isFirstRun: !prev.initialized,
      consecutiveFailures: nextFailures,
      newItems: [],
      scannedCount: 0,
      matchedCount: 0,
      sources: [],
      deliveries: outageDeliveries,
    };
  }

  const isFirstRun = !prev.initialized;
  const { newItems, nextSeenIds } = detectNewAlphaAnnouncements(
    fetched.items,
    prev.seenIds,
    {
      isFirstRun,
      onlyConfirmedAirdrops: onlyAirdrop,
    }
  );

  // Separate trading competitions from actual airdrop/TGE pushes
  const alertNewItems = newItems.filter((it) => it.category !== 'trading_competition');

  let deliveries = [];
  let payload = null;
  let accountReadiness = null;
  if (alertNewItems.length > 0) {
    payload = formatAlphaAirdropNotification(alertNewItems);
    const gist = await fetchOptionalGistLedger({ env, fetchImpl, timeoutMs: 4000 });
    if (gist.alphaAccounts?.length > 0) {
      const detectedThreshold =
        alertNewItems.map((it) => Number(it.pointsThreshold)).find((n) => Number.isFinite(n) && n > 0) ||
        200;
      const anchorCst = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      accountReadiness = evaluateAlphaAccountsForAirdrop({
        accounts: gist.alphaAccounts,
        pointsThreshold: detectedThreshold,
        anchorDate: anchorCst,
        autoBalanceUnlogged: gist.autoBalanceUnlogged,
        privacyMode: String(env.WEALTH_LOOP_PRIVACY || '').toLowerCase() === 'true',
      });
      if (accountReadiness.summaryLine) {
        payload = {
          ...payload,
          body: `${payload.body}\n${accountReadiness.summaryLine}`,
        };
      }
    }
    deliveries = await dispatchMultiChannelPush(payload, { env, fetchImpl, dryRun, winNotify });
  }

  const allRealDeliveriesFailed =
    !dryRun &&
    alertNewItems.length > 0 &&
    deliveries.length > 0 &&
    deliveries.every((d) => d.ok === false);

  const alertIds = new Set(alertNewItems.map((it) => it.id).filter(Boolean));
  const prevSeenSet = new Set(prev.seenIds);
  const persistedSeenIds = allRealDeliveriesFailed
    ? nextSeenIds.filter((id) => !alertIds.has(id) || prevSeenSet.has(id))
    : nextSeenIds;

  const nowIso = new Date().toISOString();
  const nextState = {
    initialized: true,
    seenIds: persistedSeenIds,
    consecutiveFailures: 0,
    lastCheckedAt: nowIso,
    lastNotifiedAt:
      alertNewItems.length > 0 && !allRealDeliveriesFailed ? nowIso : prev.lastNotifiedAt,
  };
  await writeWatcherState(statePath, nextState);
  if (
    !dryRun &&
    String(env.CWS_GIST_TOKEN || '').trim() &&
    String(env.CWS_GIST_ID || '').trim() &&
    (JSON.stringify(persistedSeenIds) !== JSON.stringify(prev.seenIds) ||
      Number(prev.consecutiveFailures || 0) > 0)
  ) {
    await saveGistAlphaWatchState({ env, fetchImpl, watchState: nextState });
  }

  return {
    ok: true,
    isFirstRun,
    newItems: alertNewItems,
    scannedCount: fetched.totalScanned,
    matchedCount: fetched.items.length,
    officialAvailable: fetched.officialAvailable,
    sources: fetched.sources,
    forecast: fetched.forecast,
    accountReadiness,
    deliveries,
    payload,
  };
}

export function resolveDailyBriefSlotLabel(slot, nowMs = Date.now()) {
  const norm = String(slot || 'auto').toLowerCase();
  if (norm === 'morning') return '早盤 09:30 空投預報';
  if (norm === 'afternoon') return '午盤 15:00 空投預報';
  if (norm === 'manual') return '即時空投預報';
  const rawNum = nowMs === null || nowMs === undefined || nowMs === '' ? NaN : Number(nowMs);
  const safeNow = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : Date.now();
  const cstHour = new Date(safeNow + 8 * 3600_000).getUTCHours();
  if (cstHour < 12) return '早盤 09:30 空投預報';
  if (cstHour >= 13 && cstHour < 18) return '午盤 15:00 空投預報';
  return '今日空投預報';
}

export async function runDailyAlphaBrief({
  slot = 'auto',
  dryRun = false,
  testMode = false,
  winNotify = false,
  fetchImpl = fetch,
  env = process.env,
  nowMs = Date.now(),
} = {}) {
  const fetched = testMode
    ? {
        ok: true,
        items: [],
        sources: ['offline-test-fixture'],
        officialAvailable: true,
        totalScanned: 0,
        forecast: buildTodayAlphaForecast([], nowMs),
      }
    : await fetchBinanceAlphaAnnouncements({
        fetchImpl,
        includeListings: true,
        timeoutMs: 6500,
        nowMs,
      });

  const forecast = fetched.forecast || buildTodayAlphaForecast(fetched.items || [], nowMs);
  const slotLabel = resolveDailyBriefSlotLabel(slot, nowMs);
  const payload = fetched.ok
    ? formatAlphaDailyBriefNotification(forecast, {
        slotLabel,
        sources: fetched.sources || [],
        officialAvailable: Boolean(fetched.officialAvailable),
      })
    : {
        title: `⚠️ Alpha ${slotLabel} (${forecast.todayDateCst})｜來源連線異常（無法確認空投）`,
        body: [
          '• 警告：本次巡檢所有 Binance CMS / Binance News / Alpha 官方清單與 RSS 來源皆無法連線（0 個來源可用）。',
          '• 請勿誤判今日無空投，請手動開啟 Binance App「Alpha Events」或 alpha123.uk 確認當日空投排程。',
          '• 自動盯盤：GitHub Actions 每 5 分鐘將持續重試巡檢。',
        ].join('\n'),
        url: 'https://www.binance.com/en/alpha',
      };
  let accountReadiness = null;
  if (fetched.ok && forecast?.hasAirdropTodayOrUpcoming && payload) {
    const gist = await fetchOptionalGistLedger({ env, fetchImpl, timeoutMs: 4000 });
    if (gist.alphaAccounts?.length > 0) {
      const activeItems = [...(forecast.todayItems || []), ...(forecast.upcomingItems || [])];
      const detectedThreshold =
        activeItems.map((it) => Number(it.pointsThreshold)).find((n) => Number.isFinite(n) && n > 0) ||
        200;
      const anchorCst = forecast.todayDateCst || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      accountReadiness = evaluateAlphaAccountsForAirdrop({
        accounts: gist.alphaAccounts,
        pointsThreshold: detectedThreshold,
        anchorDate: anchorCst,
        autoBalanceUnlogged: gist.autoBalanceUnlogged,
        privacyMode: String(env.WEALTH_LOOP_PRIVACY || '').toLowerCase() === 'true',
      });
      if (accountReadiness.summaryLine) {
        payload.body = `${payload.body}\n${accountReadiness.summaryLine}`;
      }
    }
  }
  const deliveries = await dispatchMultiChannelPush(payload, { env, fetchImpl, dryRun, winNotify });

  return {
    ok: Boolean(fetched.ok),
    dailyBrief: true,
    slot,
    slotLabel,
    officialAvailable: Boolean(fetched.officialAvailable),
    sources: fetched.sources || [],
    scannedCount: fetched.totalScanned || 0,
    matchedCount: (fetched.items || []).length,
    forecast,
    payload,
    deliveries,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.dailyBrief) {
    const res = await runDailyAlphaBrief({
      slot: args.slot,
      dryRun: args.dryRun,
      testMode: args.test,
      winNotify: args.winNotify,
    });
    const isActionsEnv = process.env.GITHUB_ACTIONS === 'true';
    console.log(
      JSON.stringify({
        checkedAt: new Date().toISOString(),
        ok: res.ok,
        dailyBrief: true,
        slot: res.slot,
        slotLabel: res.slotLabel,
        officialAvailable: res.officialAvailable,
        sources: res.sources,
        scannedCount: res.scannedCount,
        matchedCount: res.matchedCount,
        statusCode: res.forecast?.statusCode,
        hasAirdropTodayOrUpcoming: Boolean(res.forecast?.hasAirdropTodayOrUpcoming),
        upcomingCount: res.forecast?.upcomingItems?.length || 0,
        todayCount: res.forecast?.todayItems?.length || 0,
        title: res.payload?.title,
        ...(isActionsEnv ? { bodyRedacted: true } : { body: res.payload?.body }),
        deliveries: res.deliveries,
      })
    );
    if (!args.dryRun && Array.isArray(res.deliveries)) {
      const failed = res.deliveries.filter((d) => d.ok === false);
      if (failed.length > 0) {
        console.error('[alpha-daily-brief] delivery failure:', JSON.stringify(failed));
        process.exit(1);
      }
    }
    return;
  }

  const execPass = async () => {
    const res = await runWatchPass({
      statePath: args.statePath,
      onlyAirdrop: args.onlyAirdrop,
      dryRun: args.dryRun,
      testMode: args.test,
      winNotify: args.winNotify,
    });
    console.log(
      JSON.stringify({
        checkedAt: new Date().toISOString(),
        ok: res.ok,
        isFirstRun: res.isFirstRun,
        officialAvailable: Boolean(res.officialAvailable),
        sources: res.sources,
        scannedCount: res.scannedCount,
        matchedCount: res.matchedCount,
        newCount: res.newItems.length,
        deliveries: res.deliveries,
        ...(res.newItems.length > 0
          ? {
              newTitles: res.newItems.map((i) => ({
                category: i.categoryLabel,
                token: i.tokenHint || null,
                title: i.title,
                url: i.url,
              })),
            }
          : {}),
      })
    );
    return res;
  };

  const firstRes = await execPass();
  if (!args.watch && !args.dryRun && Array.isArray(firstRes?.deliveries)) {
    const failed = firstRes.deliveries.filter((d) => d.ok === false);
    if (failed.length > 0) {
      console.error('[alpha-watch] delivery failure:', JSON.stringify(failed));
      process.exit(1);
    }
  }
  if (args.watch) {
    let inFlight = false;
    console.log(`[alpha-watch] Polling every ${args.intervalSec}s (state: ${args.statePath})...`);
    setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      execPass()
        .catch((err) => console.error('[alpha-watch] pass error:', err?.message || err))
        .finally(() => {
          inFlight = false;
        });
    }, args.intervalSec * 1000);
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[alpha-watch] fatal:', err?.message || err);
    process.exit(1);
  });
}
