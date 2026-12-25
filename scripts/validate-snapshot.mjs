import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluateMacroCalendarStaleness } from '../src/utils/autopilotEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'data', 'marketSnapshot.js');
const ARCHIVES_DIR = path.join(ROOT, 'public', 'archives');

const errors = [];

function assert(cond, msg) {
  if (!cond) errors.push(msg);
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
  assert(Array.isArray(coins) && coins.length === 6, 'COINS_CONFIG length must be 6');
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

  const baseline = mod.PORTFOLIO_BASELINE || {};
  assert(Number.isFinite(baseline.binanceAvailableUsdt), 'PORTFOLIO_BASELINE.binanceAvailableUsdt invalid');
  assert(Array.isArray(baseline.deepWaterOrders) && baseline.deepWaterOrders.length > 0, 'PORTFOLIO_BASELINE.deepWaterOrders missing');

  const radar = mod.RADAR_EVENTS || [];
  assert(Array.isArray(radar) && radar.length > 0, 'RADAR_EVENTS must have at least 1 event');
  const radarIds = new Set();
  for (const ev of radar) {
    assert(typeof ev?.id === 'string' && typeof ev?.title === 'string' && typeof ev?.targetIso === 'string', 'RADAR_EVENTS item missing field');
    if (ev?.id) {
      assert(!radarIds.has(ev.id), `RADAR_EVENTS duplicate id: "${ev.id}"`);
      radarIds.add(ev.id);
    }
    assert(
      Number.isFinite(Date.parse(ev?.targetIso)),
      `RADAR_EVENTS item "${ev?.id || ev?.title || 'unknown'}" has invalid targetIso: "${ev?.targetIso}"`
    );
  }

  const anchors = mod.MACRO_ANCHORS || [];
  assert(Array.isArray(anchors) && anchors.length === 6, `MACRO_ANCHORS must have 6 items, got ${anchors.length}`);
  const anchorIds = new Set();
  for (const a of anchors) {
    if (a?.id) {
      assert(!anchorIds.has(a.id), `MACRO_ANCHORS duplicate id: "${a.id}"`);
      anchorIds.add(a.id);
    }
  }

  const etf = mod.ETF_AND_ONCHAIN || {};
  assert(Number.isFinite(etf.fearGreedIndex) && etf.fearGreedIndex >= 0 && etf.fearGreedIndex <= 100, 'ETF_AND_ONCHAIN.fearGreedIndex out of range');
  assert(etf.bearMarketDay === meta.bearMarketDay, `ETF_AND_ONCHAIN.bearMarketDay (${etf.bearMarketDay}) !== SNAPSHOT_META.bearMarketDay (${meta.bearMarketDay})`);

  const etfFlowTable = mod.ETF_DAILY_FLOW_TABLE;
  assert(etfFlowTable && typeof etfFlowTable === 'object', 'ETF_DAILY_FLOW_TABLE missing');
  if (etfFlowTable && typeof etfFlowTable === 'object') {
    for (const kind of ['btc', 'eth']) {
      const list = etfFlowTable[kind];
      assert(Array.isArray(list) && list.length > 0, `ETF_DAILY_FLOW_TABLE.${kind} must be a non-empty array`);
      if (Array.isArray(list)) {
        let prevDateKey = null;
        for (const item of list) {
          assert(
            typeof item?.date === 'string' && item.date.trim().length > 0,
            `ETF_DAILY_FLOW_TABLE.${kind} item missing non-empty date`
          );
          const datePrefix = String(item?.date || '').slice(0, 10);
          assert(
            /^\d{4}-\d{2}-\d{2}$/.test(datePrefix),
            `ETF_DAILY_FLOW_TABLE.${kind} item date must start with YYYY-MM-DD: "${item?.date}"`
          );
          if (prevDateKey !== null) {
            assert(
              datePrefix < prevDateKey,
              `ETF_DAILY_FLOW_TABLE.${kind} must be sorted strictly newest-first (${prevDateKey} -> ${datePrefix})`
            );
          }
          prevDateKey = datePrefix;
        }
      }
    }
  }

  const news = mod.FALLBACK_CROSS_MARKET_NEWS || [];
  assert(Array.isArray(news) && news.length >= 3, 'FALLBACK_CROSS_MARKET_NEWS must have >= 3 items');
  const newsIds = new Set();
  for (const item of news) {
    for (const f of ['id', 'category', 'title', 'transmission']) {
      assert(typeof item?.[f] === 'string' && item[f].trim().length > 0, `FALLBACK_CROSS_MARKET_NEWS item missing ${f}`);
    }
    if (item?.id) {
      assert(!newsIds.has(item.id), `FALLBACK_CROSS_MARKET_NEWS duplicate id: "${item.id}"`);
      newsIds.add(item.id);
    }
  }

  let archiveCount = 0;
  try {
    const files = await fs.readdir(ARCHIVES_DIR);
    for (const file of files) {
      if (!/\.json$/.test(file)) continue;
      try {
        const raw = await fs.readFile(path.join(ARCHIVES_DIR, file), 'utf-8');
        JSON.parse(raw);
        archiveCount += 1;
      } catch (err) {
        errors.push(`public/archives/${file}: invalid JSON (${err?.message || String(err)})`);
      }
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      errors.push(`public/archives read failed: ${err?.message || String(err)}`);
    }
  }

  const nowMs = Date.now();
  for (const ev of radar) {
    if (ev?.targetIso && !/(Z|[+-]\d{2}:\d{2})$/.test(String(ev.targetIso).trim())) {
      errors.push(`RADAR_EVENTS "${ev.id}" targetIso missing explicit timezone offset: "${ev.targetIso}"`);
    }
  }

  const macroStaleness = evaluateMacroCalendarStaleness(radar, nowMs, 14);
  const allFutureTier1 = evaluateMacroCalendarStaleness(radar, nowMs, 3650);
  if (allFutureTier1.upcomingTier1Count === 0) {
    errors.push('RADAR_EVENTS has 0 future Tier-1 macro events scheduled');
  } else if (macroStaleness.isStale) {
    console.warn(`[WARN] Tier-1 Macro Calendar Staleness (14d): ${macroStaleness.message}`);
  }

  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Snapshot validation passed: ${coins.length} coins, ${anchors.length} macro anchors, ${radar.length} radar events, ${news.length} fallback news items (${archiveCount} JSON files in public/archives).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
