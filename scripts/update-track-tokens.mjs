import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  attachTrackRotationDiff,
  buildDynamicTrackTokens,
  buildWeeklyTrackTokensDigest,
  collectLiveTrackTokens,
  mergeTrackTokensPayloads,
} from '../src/utils/trackTokensEngine.js';
import { dispatchMultiChannelPush } from './watch-binance-alpha-airdrops.mjs';

const OUTPUT_PATH = path.resolve('public/data/track-recommended-tokens.json');

function readExistingSnapshot() {
  try {
    if (!fs.existsSync(OUTPUT_PATH)) return null;
    const raw = fs.readFileSync(OUTPUT_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function runUpdateTrackTokens({
  dryRun = false,
  testMode = false,
  notify = false,
  allowFallbackWrite = false,
  skipNetwork = false,
  fetchImpl = globalThis.fetch,
  env = process.env,
  existingOverride = undefined,
} = {}) {
  const existing = existingOverride !== undefined ? existingOverride : readExistingSnapshot();
  const geminiApiKey = env?.GEMINI_API_KEY || '';
  const privacyMode = String(env?.WEALTH_LOOP_PRIVACY || '').toLowerCase() === 'true';

  const fresh =
    skipNetwork || testMode
      ? attachTrackRotationDiff(
          existing || buildDynamicTrackTokens({ nowMs: Date.now() }),
          existing
        )
      : await collectLiveTrackTokens({
          fetchImpl,
          geminiApiKey,
          previousPayload: existing,
          marketTimeoutMs: 8000,
          geminiTimeoutMs: 25000,
        });

  if (!testMode && fresh.isFallback && existing && !existing.isFallback) {
    return {
      ok: true,
      skippedWrite: true,
      reason: 'live_api_unavailable_preserved_existing',
      winner: existing,
      digest: buildWeeklyTrackTokensDigest(existing, existing, { privacyMode, testMode }),
      deliveries: [],
    };
  }

  if (!testMode && fresh.isFallback && !allowFallbackWrite && existing) {
    return {
      ok: true,
      skippedWrite: true,
      reason: 'live_api_unavailable_kept_existing',
      winner: existing,
      digest: buildWeeklyTrackTokensDigest(existing, existing, { privacyMode, testMode }),
      deliveries: [],
    };
  }

  const merged = existing ? mergeTrackTokensPayloads(fresh, existing) : fresh;
  const winner =
    merged?.trackInsights && Object.keys(merged.trackInsights).length > 0
      ? merged
      : attachTrackRotationDiff(merged, existing);

  if (!dryRun && !testMode) {
    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(winner, null, 2)}\n`, 'utf8');
  }

  const digest = buildWeeklyTrackTokensDigest(winner, existing, { privacyMode, testMode });
  let deliveries = [];
  if (notify && !dryRun && !testMode) {
    deliveries = await dispatchMultiChannelPush(digest, { env, fetchImpl });
  }

  return {
    ok: true,
    skippedWrite: Boolean(dryRun || testMode),
    winner,
    digest,
    deliveries,
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const testMode = args.has('--test');
  const notify = args.has('--notify');
  const allowFallbackWrite = args.has('--allow-fallback');

  const res = await runUpdateTrackTokens({
    dryRun,
    testMode,
    notify,
    allowFallbackWrite,
    skipNetwork: testMode,
  });

  if (testMode) {
    console.log(
      JSON.stringify(
        {
          ok: res.ok,
          dryRun,
          testMode,
          aiEnriched: Boolean(res.winner?.aiEnriched),
          lineCount: res.digest.lineCount,
          title: res.digest.title,
          body: res.digest.body,
          deliveries: res.deliveries,
        },
        null,
        2
      )
    );
    return;
  }

  if (res.skippedWrite) {
    console.log(
      `[track-tokens] Skipped write (${res.reason || 'dry-run'}): source=${res.winner?.source}, updatedAt=${res.winner?.updatedAtLabel}`
    );
  } else {
    const trackCount = Object.keys(res.winner?.tracks || {}).length;
    const narCount = Object.keys(res.winner?.narrativeFallbacks || {}).length;
    console.log(
      `[track-tokens] Wrote snapshot: source=${res.winner?.source}, ai=${Boolean(res.winner?.aiEnriched)}, tracks=${trackCount}, narratives=${narCount}`
    );
  }

  if (notify && !dryRun) {
    const okCount = res.deliveries.filter((d) => d.ok).length;
    console.log(`[track-tokens] Weekly digest deliveries: ${okCount}/${res.deliveries.length} succeeded`);
  }
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  main().catch((err) => {
    console.error('[track-tokens] Failed:', err?.message || err);
    process.exit(1);
  });
}
