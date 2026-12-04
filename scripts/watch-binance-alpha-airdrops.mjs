import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  detectNewAlphaAnnouncements,
  fetchBinanceAlphaAnnouncements,
  formatAlphaAirdropNotification,
} from '../src/utils/alphaAnnouncementCore.js';
import { validateAllowedWebhookUrl } from '../api/send-alert.js';

function parseCliArgs(argv) {
  const args = {
    watch: false,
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
    else if (a === '--only-airdrop') args.onlyAirdrop = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--test') args.test = true;
    else if (a === '--win-notify') args.winNotify = true;
    else if (a === '--interval' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n >= 15) args.intervalSec = Math.round(n);
      i += 1;
    } else if (a === '--state' && argv[i + 1]) {
      args.statePath = argv[i + 1];
      i += 1;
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
    return { text: `${title}\n${body}`, disable_web_page_preview: false };
  }
  if (hostname === 'api.day.app') {
    return { title, body, ...(url ? { url } : {}), group: 'BinanceAlpha' };
  }
  return {
    content: `**${title}**\n${body}`,
    text: `${title} - ${body}`,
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

export async function dispatchMultiChannelPush(
  { title, body, url = '' },
  {
    env = process.env,
    fetchImpl = fetch,
    dryRun = false,
    winNotify = false,
  } = {}
) {
  const deliveries = [];

  if (winNotify && !dryRun) {
    fireWindowsToast(title, body);
    deliveries.push({ channel: 'windows-toast', ok: true });
  }

  const webhookUrl = String(env.ALPHA_WEBHOOK_URL || '').trim();
  if (webhookUrl) {
    const check = validateAllowedWebhookUrl(webhookUrl);
    if (!check.ok) {
      deliveries.push({ channel: 'webhook', ok: false, error: check.error });
    } else if (dryRun) {
      deliveries.push({ channel: `webhook(${check.hostname})`, ok: true, dryRun: true });
    } else {
      try {
        const res = await fetchImpl(check.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildWebhookBody(check.hostname, title, body, url)),
          signal: AbortSignal.timeout(6000),
        });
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

  const tgToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgChatId = String(env.TELEGRAM_CHAT_ID || '').trim();
  if (tgToken && tgChatId) {
    if (dryRun) {
      deliveries.push({ channel: 'telegram', ok: true, dryRun: true });
    } else {
      try {
        const res = await fetchImpl(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgChatId,
            text: `${title}\n${body}`,
            disable_web_page_preview: false,
          }),
          signal: AbortSignal.timeout(6000),
        });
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
    } else if (dryRun) {
      deliveries.push({ channel: 'bark', ok: true, dryRun: true });
    } else {
      try {
        const res = await fetchImpl(check.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, body, ...(url ? { url } : {}), group: 'BinanceAlpha' }),
          signal: AbortSignal.timeout(6000),
        });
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

  const prev = await readWatcherState(statePath);
  const fetched = await fetchBinanceAlphaAnnouncements({
    fetchImpl,
    includeListings: !onlyAirdrop,
    timeoutMs: 6500,
  });

  if (!fetched.ok) {
    return {
      ok: false,
      isFirstRun: !prev.initialized,
      newItems: [],
      scannedCount: 0,
      matchedCount: 0,
      sources: [],
      deliveries: [],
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

  let deliveries = [];
  let payload = null;
  if (newItems.length > 0) {
    payload = formatAlphaAirdropNotification(newItems);
    deliveries = await dispatchMultiChannelPush(payload, { env, fetchImpl, dryRun, winNotify });
  }

  const nowIso = new Date().toISOString();
  await writeWatcherState(statePath, {
    initialized: true,
    seenIds: nextSeenIds,
    lastCheckedAt: nowIso,
    lastNotifiedAt: newItems.length > 0 ? nowIso : prev.lastNotifiedAt,
  });

  return {
    ok: true,
    isFirstRun,
    newItems,
    scannedCount: fetched.totalScanned,
    matchedCount: fetched.items.length,
    officialAvailable: fetched.officialAvailable,
    sources: fetched.sources,
    deliveries,
    payload,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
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
  };

  await execPass();
  if (args.watch) {
    console.log(`[alpha-watch] Polling every ${args.intervalSec}s (state: ${args.statePath})...`);
    setInterval(() => {
      execPass().catch((err) => console.error('[alpha-watch] pass error:', err?.message || err));
    }, args.intervalSec * 1000);
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[alpha-watch] fatal:', err?.message || err);
    process.exit(0); // keep CI workflows resilient on transient upstream failures
  });
}
