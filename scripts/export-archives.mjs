import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'data', 'marketSnapshot.js');
const ARCHIVES_DIR = path.join(ROOT, 'public', 'archives');
const KEEP_INLINE_COUNT = 3;

async function readExistingArchives() {
  const merged = {};
  try {
    const files = await fs.readdir(ARCHIVES_DIR);
    for (const file of files) {
      if (!/^\d{4}-\d{2}\.json$/.test(file)) continue;
      try {
        const raw = await fs.readFile(path.join(ARCHIVES_DIR, file), 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(merged, parsed);
        }
      } catch {
        // ignore malformed archive file
      }
    }
  } catch {
    // archives directory does not exist yet
  }
  return merged;
}

async function main() {
  const mod = await import(`${pathToFileURL(SNAPSHOT_PATH).href}?t=${Date.now()}`);
  const inlineArchives = mod.FOUR_AGENT_ARCHIVES || {};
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

  const indexPayload = {
    updatedAt: new Date().toISOString(),
    inlineDates: [...inlineSet].sort((a, b) => b.localeCompare(a)),
    months,
    dates: archivedDates.map((dt) => ({
      date: dt,
      month: dt.slice(0, 7),
      headline: allArchives[dt]?.headline || '',
    })),
  };

  await fs.writeFile(
    path.join(ARCHIVES_DIR, 'index.json'),
    `${JSON.stringify(indexPayload, null, 2)}\n`,
    'utf-8'
  );

  console.log(
    `Exported ${archivedDates.length} archived dates across ${months.length} month file(s); kept ${inlineSet.size} inline.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
