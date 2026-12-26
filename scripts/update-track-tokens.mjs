import fs from 'node:fs';
import path from 'node:path';
import {
  collectLiveTrackTokens,
  mergeTrackTokensPayloads,
} from '../src/utils/trackTokensEngine.js';

const OUTPUT_PATH = path.resolve('public/data/track-recommended-tokens.json');
const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const allowFallbackWrite = args.has('--allow-fallback');

function readExistingSnapshot() {
  try {
    if (!fs.existsSync(OUTPUT_PATH)) return null;
    const raw = fs.readFileSync(OUTPUT_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function main() {
  const existing = readExistingSnapshot();
  const geminiApiKey = process.env.GEMINI_API_KEY || '';
  const fresh = await collectLiveTrackTokens({ geminiApiKey });

  if (fresh.isFallback && existing && !existing.isFallback) {
    console.warn(
      `[track-tokens] Live APIs unavailable; preserving existing non-fallback snapshot (${existing.updatedAtLabel}).`
    );
    return;
  }

  if (fresh.isFallback && !allowFallbackWrite && existing) {
    console.warn('[track-tokens] Live APIs unavailable; keeping existing snapshot untouched.');
    return;
  }

  const winner = existing ? mergeTrackTokensPayloads(fresh, existing) : fresh;
  const trackCount = Object.keys(winner.tracks || {}).length;
  const narCount = Object.keys(winner.narrativeFallbacks || {}).length;

  console.log(
    `[track-tokens] Built snapshot: source=${winner.source}, fallback=${winner.isFallback}, updatedAt=${winner.updatedAtLabel}, tracks=${trackCount}, narratives=${narCount}`
  );

  if (isDryRun) {
    console.log('[track-tokens] Dry run enabled; file not written.');
    return;
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(winner, null, 2)}\n`, 'utf8');
  console.log(`[track-tokens] Wrote ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('[track-tokens] Failed:', err?.message || err);
  process.exit(1);
});
