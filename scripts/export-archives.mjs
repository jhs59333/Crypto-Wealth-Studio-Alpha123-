import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'data', 'marketSnapshot.js');
const ARCHIVES_DIR = path.join(ROOT, 'public', 'archives');
const KEEP_INLINE_COUNT = 3;

function parseConfidencePct(str) {
  const m = String(str || '').match(/(\d+(?:\.\d+)?)\s*%/);
  return m ? Math.round(Number(m[1])) : null;
}

function countMacroBiases(macroDashboard) {
  let hawkDims = 0;
  let doveDims = 0;
  let neutralDims = 0;
  const rows = Array.isArray(macroDashboard) ? macroDashboard : [];
  for (const row of rows) {
    const bias = String(row?.bias || '').toLowerCase();
    const status = String(row?.status || '');
    if (bias.includes('hawk') || /鷹|偏鷹/.test(status)) {
      hawkDims += 1;
    } else if (bias.includes('dove') || /鴿|偏鴿/.test(status)) {
      doveDims += 1;
    } else {
      neutralDims += 1;
    }
  }
  return { hawkDims, doveDims, neutralDims };
}

async function readExistingArchives() {
  const merged = {};
  let files = [];
  try {
    files = await fs.readdir(ARCHIVES_DIR);
  } catch (err) {
    if (err?.code === 'ENOENT') return merged;
    throw err;
  }

  for (const file of files) {
    if (!/^\d{4}-\d{2}\.json$/.test(file)) continue;
    const raw = await fs.readFile(path.join(ARCHIVES_DIR, file), 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid archive structure in ${file}`);
    }
    Object.assign(merged, parsed);
  }
  return merged;
}

async function pruneStaleMonthFiles(activeMonths) {
  const activeSet = new Set(activeMonths);
  const files = await fs.readdir(ARCHIVES_DIR);
  for (const file of files) {
    const m = file.match(/^(\d{4}-\d{2})\.json$/);
    if (m && !activeSet.has(m[1])) {
      await fs.unlink(path.join(ARCHIVES_DIR, file));
    }
  }
}

async function trimInlineSnapshotIfNeeded(inlineSet, allArchives) {
  const inlineKeysCount = Object.keys(allArchives).length;
  if (inlineKeysCount === 0) return false;
  const source = await fs.readFile(SNAPSHOT_PATH, 'utf-8');
  const marker = 'export const FOUR_AGENT_ARCHIVES =';
  const markerIdx = source.indexOf(marker);
  if (markerIdx < 0) {
    throw new Error('Could not locate FOUR_AGENT_ARCHIVES in src/data/marketSnapshot.js');
  }
  if (source.indexOf('\nexport ', markerIdx + marker.length) !== -1) {
    throw new Error('FOUR_AGENT_ARCHIVES is not the final export in src/data/marketSnapshot.js');
  }

  const trimmedObj = {};
  for (const dt of [...inlineSet].sort((a, b) => b.localeCompare(a))) {
    trimmedObj[dt] = allArchives[dt];
  }
  const head = source.slice(0, markerIdx);
  const nextSource = `${head}${marker} ${JSON.stringify(trimmedObj, null, 2)};\n`;
  await fs.writeFile(SNAPSHOT_PATH, nextSource, 'utf-8');
  return true;
}

async function main() {
  const mod = await import(`${pathToFileURL(SNAPSHOT_PATH).href}?t=${Date.now()}`);
  const rawInlineArchives = mod.FOUR_AGENT_ARCHIVES;
  if (
    !rawInlineArchives ||
    typeof rawInlineArchives !== 'object' ||
    Array.isArray(rawInlineArchives) ||
    Object.keys(rawInlineArchives).length === 0
  ) {
    console.log(
      'No inline FOUR_AGENT_ARCHIVES found in src/data/marketSnapshot.js; skipping archive export (no-op).'
    );
    return;
  }
  const inlineArchives = rawInlineArchives;
  const existingArchives = await readExistingArchives();

  // Inline entries take precedence for the same date key
  const allArchives = { ...existingArchives, ...inlineArchives };
  const allDates = Object.keys(allArchives).sort((a, b) => b.localeCompare(a));
  const inlineSet = new Set(allDates.slice(0, KEEP_INLINE_COUNT));
  const archivedDates = allDates.filter((d) => !inlineSet.has(d));

  await fs.mkdir(ARCHIVES_DIR, { recursive: true });

  const byMonth = {};
  for (const dt of archivedDates) {
    const month = dt.slice(0, 7);
    if (!byMonth[month]) byMonth[month] = {};
    byMonth[month][dt] = allArchives[dt];
  }

  const months = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
  for (const month of months) {
    const sortedMonthObj = {};
    const keys = Object.keys(byMonth[month]).sort((a, b) => b.localeCompare(a));
    for (const k of keys) {
      sortedMonthObj[k] = byMonth[month][k];
    }
    await fs.writeFile(
      path.join(ARCHIVES_DIR, `${month}.json`),
      `${JSON.stringify(sortedMonthObj, null, 2)}\n`,
      'utf-8'
    );
  }

  await pruneStaleMonthFiles(months);

  const inlineKeys = Object.keys(inlineArchives);
  const inlineNeedsSync =
    inlineKeys.length !== inlineSet.size || [...inlineSet].some((dt) => !(dt in inlineArchives));
  const inlineWasTrimmed = inlineNeedsSync
    ? await trimInlineSnapshotIfNeeded(inlineSet, allArchives)
    : false;

  const timeline = [...allDates]
    .reverse()
    .map((dt) => {
      const entry = allArchives[dt] || {};
      const agents = entry.agents || {};
      const counts = countMacroBiases(entry.agent4?.macroDashboard);
      return {
        date: dt,
        month: dt.slice(0, 7),
        headline: entry.headline || '',
        doveConf: parseConfidencePct(agents?.dove?.confidence),
        hawkConf: parseConfidencePct(agents?.hawk?.confidence),
        neutralConf: parseConfidencePct(agents?.neutral?.confidence),
        ...counts,
      };
    });

  const indexPayload = {
    updatedAt: new Date().toISOString(),
    inlineDates: [...inlineSet].sort((a, b) => b.localeCompare(a)),
    months,
    dates: archivedDates.map((dt) => ({
      date: dt,
      month: dt.slice(0, 7),
      headline: allArchives[dt]?.headline || '',
    })),
    timeline,
  };

  await fs.writeFile(
    path.join(ARCHIVES_DIR, 'index.json'),
    `${JSON.stringify(indexPayload, null, 2)}\n`,
    'utf-8'
  );

  console.log(
    `Exported ${archivedDates.length} archived dates across ${months.length} month file(s); kept ${inlineSet.size} inline${inlineWasTrimmed ? ' (trimmed marketSnapshot.js)' : ''}.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
