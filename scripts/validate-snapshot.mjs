import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'data', 'marketSnapshot.js');
const ARCHIVES_DIR = path.join(ROOT, 'public', 'archives');

const errors = [];

function assert(cond, msg) {
  if (!cond) errors.push(msg);
}

function validateArchiveEntry(key, entry, sourceLabel) {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(key), `${sourceLabel}: invalid date key "${key}"`);
  assert(entry && typeof entry === 'object', `${sourceLabel}[${key}]: must be object`);
  if (!entry || typeof entry !== 'object') return;
  assert(entry.date === key, `${sourceLabel}[${key}]: entry.date ("${entry.date}") !== key`);
  assert(typeof entry.headline === 'string' && entry.headline.trim().length > 0, `${sourceLabel}[${key}]: missing headline`);

  const a4 = entry.agent4;
  assert(a4 && typeof a4 === 'object', `${sourceLabel}[${key}]: missing agent4`);
  if (a4 && typeof a4 === 'object') {
    assert(typeof a4.conclusion === 'string' && a4.conclusion.trim().length > 0, `${sourceLabel}[${key}]: empty agent4.conclusion`);
    assert(typeof a4.finalConclusion === 'string' && a4.finalConclusion.trim().length > 0, `${sourceLabel}[${key}]: empty agent4.finalConclusion`);
    assert(Array.isArray(a4.macroDashboard) && a4.macroDashboard.length === 6, `${sourceLabel}[${key}]: agent4.macroDashboard must have 6 items`);
    assert(Array.isArray(a4.marketImpacts7) && a4.marketImpacts7.length === 7, `${sourceLabel}[${key}]: agent4.marketImpacts7 must have 7 items`);
    assert(Array.isArray(a4.scenarios) && a4.scenarios.length > 0, `${sourceLabel}[${key}]: agent4.scenarios must be non-empty`);
    if (Array.isArray(a4.scenarios)) {
      const probSum = a4.scenarios.reduce((s, sc) => s + Number(sc?.prob || 0), 0);
      assert(probSum === 100, `${sourceLabel}[${key}]: scenarios prob sum is ${probSum}, expected 100`);
    }
  }

  const ag = entry.agents;
  assert(ag && typeof ag === 'object', `${sourceLabel}[${key}]: missing agents`);
  if (ag && typeof ag === 'object') {
    for (const side of ['dove', 'hawk', 'neutral']) {
      const card = ag[side];
      assert(card && typeof card === 'object', `${sourceLabel}[${key}]: missing agents.${side}`);
      if (card) {
        for (const field of ['stance', 'confidence', 'coreView', 'invalidation']) {
          assert(typeof card[field] === 'string' && card[field].trim().length > 0, `${sourceLabel}[${key}]: agents.${side}.${field} empty`);
        }
      }
    }
  }
}

async function main() {
  const mod = await import(`${pathToFileURL(SNAPSHOT_PATH).href}?t=${Date.now()}`);

  const meta = mod.SNAPSHOT_META || {};
  assert(typeof meta.version === 'string' && meta.version.length > 0, 'SNAPSHOT_META.version missing');
  assert(typeof meta.updatedAt === 'string' && meta.updatedAt.length > 0, 'SNAPSHOT_META.updatedAt missing');
  assert(/^\d{4}\/\d{2}\/\d{2}$/.test(String(meta.baselineDate || '')), `SNAPSHOT_META.baselineDate invalid: "${meta.baselineDate}"`);
  assert(Number.isInteger(meta.bearMarketDay) && meta.bearMarketDay > 0, `SNAPSHOT_META.bearMarketDay invalid: ${meta.bearMarketDay}`);

  const coins = mod.COINS_CONFIG || [];
  const requiredSymbols = ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK'];
  assert(Array.isArray(coins) && coins.length === 6, `COINS_CONFIG length must be 6`);
  for (const sym of requiredSymbols) {
    const c = coins.find((x) => x.symbol === sym);
    assert(Boolean(c), `COINS_CONFIG missing ${sym}`);
    if (c) {
      assert(Number.isFinite(c.fallbackPrice) && c.fallbackPrice > 0, `COINS_CONFIG.${sym}.fallbackPrice invalid`);
      assert(Number.isFinite(c.fallbackChange24h), `COINS_CONFIG.${sym}.fallbackChange24h invalid`);
    }
  }

  const corr = mod.CORRIDOR_THRESHOLDS || {};
  for (const sym of ['BTC', 'ETH']) {
    assert(corr[sym] && Number(corr[sym].low) < Number(corr[sym].high), `CORRIDOR_THRESHOLDS.${sym} invalid`);
  }

  const etf = mod.ETF_AND_ONCHAIN || {};
  assert(Number.isFinite(etf.fearGreedIndex) && etf.fearGreedIndex >= 0 && etf.fearGreedIndex <= 100, 'ETF_AND_ONCHAIN.fearGreedIndex out of range');
  assert(etf.bearMarketDay === meta.bearMarketDay, `ETF_AND_ONCHAIN.bearMarketDay (${etf.bearMarketDay}) !== SNAPSHOT_META.bearMarketDay (${meta.bearMarketDay})`);
  assert(Boolean(etf.btcEtfMonthlyFlow ?? etf.btcEtfNovFlow), 'ETF_AND_ONCHAIN missing btc monthly flow');
  assert(Boolean(etf.ethEtfMonthlyFlow ?? etf.ethEtfNovFlow), 'ETF_AND_ONCHAIN missing eth monthly flow');

  const etfTable = mod.ETF_DAILY_FLOW_TABLE || {};
  for (const k of ['btc', 'eth']) {
    assert(Array.isArray(etfTable[k]) && etfTable[k].length > 0, `ETF_DAILY_FLOW_TABLE.${k} empty`);
    for (const row of etfTable[k] || []) {
      assert(typeof row.date === 'string' && row.date.length > 0, `ETF_DAILY_FLOW_TABLE.${k} row missing date`);
      assert(typeof row.status === 'string' && row.status.length > 0, `ETF_DAILY_FLOW_TABLE.${k} row missing status`);
    }
  }

  const news = mod.FALLBACK_CROSS_MARKET_NEWS || [];
  assert(Array.isArray(news) && news.length >= 3, 'FALLBACK_CROSS_MARKET_NEWS must have >= 3 items');
  for (const item of news) {
    for (const f of ['id', 'category', 'title', 'transmission']) {
      assert(typeof item?.[f] === 'string' && item[f].trim().length > 0, `FALLBACK_CROSS_MARKET_NEWS item missing ${f}`);
    }
  }

  const presets = mod.SCENARIO_SIMULATOR_PRESETS || {};
  for (const k of ['dovish', 'base', 'hawkish']) {
    const p = presets[k];
    assert(p && typeof p === 'object', `SCENARIO_SIMULATOR_PRESETS.${k} missing`);
    if (p) {
      const sum = Number(p.doveWeight || 0) + Number(p.neutralWeight || 0) + Number(p.hawkWeight || 0);
      assert(sum === 100, `SCENARIO_SIMULATOR_PRESETS.${k} weights sum is ${sum}, expected 100`);
    }
  }

  const checklist = mod.MACRO_CHECKLIST_10 || [];
  assert(Array.isArray(checklist) && checklist.length === 10, `MACRO_CHECKLIST_10 must have 10 items, got ${checklist.length}`);
  for (const row of checklist) {
    assert(row && row.id !== undefined && row.metric && row.status && row.value, 'MACRO_CHECKLIST_10 item missing field');
  }

  const inlineArchives = mod.FOUR_AGENT_ARCHIVES || {};
  const inlineKeys = Object.keys(inlineArchives);
  assert(inlineKeys.length > 0, 'FOUR_AGENT_ARCHIVES must have at least 1 inline entry');
  for (const k of inlineKeys) {
    validateArchiveEntry(k, inlineArchives[k], 'FOUR_AGENT_ARCHIVES');
  }

  const inlineSet = new Set(inlineKeys);
  const seenArchivedKeys = new Set();
  const diskMonths = [];
  let files = [];

  try {
    files = await fs.readdir(ARCHIVES_DIR);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      errors.push(`public/archives read failed: ${err?.message || String(err)}`);
    }
  }

  for (const file of files) {
    const monthMatch = file.match(/^(\d{4}-\d{2})\.json$/);
    if (!monthMatch) continue;
    const month = monthMatch[1];
    diskMonths.push(month);
    let parsed;
    try {
      const raw = await fs.readFile(path.join(ARCHIVES_DIR, file), 'utf-8');
      parsed = JSON.parse(raw);
    } catch (err) {
      errors.push(`public/archives/${file}: invalid JSON (${err?.message || String(err)})`);
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push(`public/archives/${file}: root value must be an object`);
      continue;
    }
    for (const k of Object.keys(parsed)) {
      if (!k.startsWith(`${month}-`)) {
        errors.push(`public/archives/${file}[${k}]: date key does not match month ${month}`);
      }
      if (inlineSet.has(k)) {
        errors.push(`public/archives/${file}[${k}]: duplicated in inline FOUR_AGENT_ARCHIVES`);
      }
      if (seenArchivedKeys.has(k)) {
        errors.push(`public/archives/${file}[${k}]: duplicated across archive files`);
      }
      seenArchivedKeys.add(k);
      validateArchiveEntry(k, parsed[k], `public/archives/${file}`);
    }
  }

  const archivedCount = seenArchivedKeys.size;
  if (diskMonths.length > 0) {
    try {
      const indexRaw = await fs.readFile(path.join(ARCHIVES_DIR, 'index.json'), 'utf-8');
      const indexJson = JSON.parse(indexRaw);
      const sortedDiskMonths = [...diskMonths].sort((a, b) => b.localeCompare(a));
      const sortedInlineDates = [...inlineKeys].sort((a, b) => b.localeCompare(a));
      const sortedArchivedDates = [...seenArchivedKeys].sort((a, b) => b.localeCompare(a));
      const indexMonths = Array.isArray(indexJson?.months)
        ? [...indexJson.months].sort((a, b) => b.localeCompare(a))
        : [];
      const indexInline = Array.isArray(indexJson?.inlineDates)
        ? [...indexJson.inlineDates].sort((a, b) => b.localeCompare(a))
        : [];
      const indexDates = Array.isArray(indexJson?.dates)
        ? indexJson.dates.map((d) => d?.date).filter(Boolean).sort((a, b) => b.localeCompare(a))
        : [];
      assert(
        JSON.stringify(indexMonths) === JSON.stringify(sortedDiskMonths),
        `public/archives/index.json months out of sync with disk files`
      );
      assert(
        JSON.stringify(indexInline) === JSON.stringify(sortedInlineDates),
        `public/archives/index.json inlineDates out of sync with FOUR_AGENT_ARCHIVES`
      );
      assert(
        JSON.stringify(indexDates) === JSON.stringify(sortedArchivedDates),
        `public/archives/index.json dates out of sync with archived month files`
      );
    } catch (err) {
      errors.push(`public/archives/index.json missing or invalid JSON (${err?.message || String(err)})`);
    }
  }

  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Snapshot validation passed: ${inlineKeys.length} inline + ${archivedCount} archived 4-Agent entries, ${news.length} news items, 10 checklist items.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
