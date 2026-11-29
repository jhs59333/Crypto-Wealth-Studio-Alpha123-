import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://cws/studio.html';

function parseArgValue(flag) {
  const prefix = `${flag}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  if (match) return match.slice(prefix.length);
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return '';
}

const DATA_DIR =
  parseArgValue('--data-dir') ||
  path.join(PLUGIN_ROOT, '.data');

const WORKSPACE_ROOT =
  process.env.CWS_WORKSPACE_ROOT || 'd:/Gemini Crypto';

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const FALLBACK_WATCHLIST = [
  {
    id: 'watch-binance-alpha2-proxy',
    label: 'Binance: Alpha 2.0 Proxy (即時活躍)',
    address: '0x73D8bD54F7Cf5FAb43fE4Ef40A62D390644946Db',
    note: 'BscScan / Arkham 標記之 Binance: Alpha 2.0 Router Proxy',
  },
  {
    id: 'watch-binance-alpha-router',
    label: 'Binance Alpha 2.0 Router (BSC)',
    address: '0x6aba0315493b7e6989041C91181337b662fB1b90',
    note: 'BscScan 標記之 Binance Alpha 2.0 路由合約',
  },
  {
    id: 'watch-binance-alpha-hot',
    label: 'Alpha 舊分發錢包 (11/09 ETH 已遷移)',
    address: '0x93dEb693b170d56BdDe1B0a5222B14c0F885d976',
    note: 'ETH 端已於 11/09 將 TANSSI/PFVS/OBOL 轉往 0xC739',
  },
  {
    id: 'watch-binance-alpha-proxy',
    label: 'ETH 遷移目標合約 (ERC1967Proxy)',
    address: '0xC739Cb39e1Da7208b40A1761478E9fCB2C865912',
    note: '11/09 接收 0x93dE 轉入多筆 Alpha 代幣的代理合約',
  },
];

const CHAIN_META = {
  eth: {
    id: 'eth',
    label: 'Ethereum (ETH)',
    shortLabel: 'ETH (免Key即時)',
    explorerBase: 'https://etherscan.io',
    dexSlug: 'ethereum',
    chainId: 1,
    moralisChain: 'eth',
  },
  bsc: {
    id: 'bsc',
    label: 'BNB Smart Chain (BSC)',
    shortLabel: 'BSC',
    explorerBase: 'https://bscscan.com',
    dexSlug: 'bsc',
    chainId: 56,
    moralisChain: 'bsc',
  },
  base: {
    id: 'base',
    label: 'Base',
    shortLabel: 'Base',
    explorerBase: 'https://basescan.org',
    dexSlug: 'base',
    chainId: 8453,
    moralisChain: 'base',
  },
};

const snapshotModuleCache = { mtimeMs: -1, mod: null };
const onchainModuleCache = { mtimeMs: -1, mod: null };
const archivesCache = { signature: '', entries: {} };

async function loadWorkspaceSnapshot({ includeArchives = true } = {}) {
  const snapshotPath = path.join(WORKSPACE_ROOT, 'src', 'data', 'marketSnapshot.js');
  const snapStat = await fs.stat(snapshotPath);
  const snapMtime = Math.trunc(snapStat.mtimeMs);
  if (!snapshotModuleCache.mod || snapshotModuleCache.mtimeMs !== snapMtime) {
    const url = `${pathToFileURL(snapshotPath).href}?m=${snapMtime}`;
    snapshotModuleCache.mod = await import(url);
    snapshotModuleCache.mtimeMs = snapMtime;
  }
  const mod = snapshotModuleCache.mod;

  let defaultWatchlist = FALLBACK_WATCHLIST;
  try {
    const onchainPath = path.join(WORKSPACE_ROOT, 'src', 'utils', 'onchainAlpha.js');
    const onchainStat = await fs.stat(onchainPath);
    const onchainMtime = Math.trunc(onchainStat.mtimeMs);
    if (!onchainModuleCache.mod || onchainModuleCache.mtimeMs !== onchainMtime) {
      onchainModuleCache.mod = await import(`${pathToFileURL(onchainPath).href}?m=${onchainMtime}`);
      onchainModuleCache.mtimeMs = onchainMtime;
    }
    const onchainMod = onchainModuleCache.mod;
    if (Array.isArray(onchainMod.DEFAULT_ALPHA_WATCHLIST)) {
      defaultWatchlist = onchainMod.DEFAULT_ALPHA_WATCHLIST;
    }
  } catch {
    // fallback silently
  }

  let archivedEntries = {};
  if (includeArchives) {
    try {
      const archivesDir = path.join(WORKSPACE_ROOT, 'public', 'archives');
      const files = (await fs.readdir(archivesDir))
        .filter((f) => /^\d{4}-\d{2}\.json$/.test(f))
        .sort();
      const stats = await Promise.all(
        files.map(async (f) => {
          const st = await fs.stat(path.join(archivesDir, f));
          return `${f}:${Math.trunc(st.mtimeMs)}`;
        })
      );
      const signature = stats.join('|');
      if (signature !== archivesCache.signature) {
        let nextEntries = {};
        for (const file of files) {
          const raw = await fs.readFile(path.join(archivesDir, file), 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            nextEntries = { ...nextEntries, ...parsed };
          }
        }
        archivesCache.entries = nextEntries;
        archivesCache.signature = signature;
      }
      archivedEntries = archivesCache.entries;
    } catch {
      // ignore if archives directory is absent
    }
  }

  return {
    snapshotPath,
    SNAPSHOT_META: mod.SNAPSHOT_META || {},
    BINANCE_ALPHA_UPCOMING: mod.BINANCE_ALPHA_UPCOMING || { checkedAt: '', statusNote: '', items: [] },
    COINS_CONFIG: mod.COINS_CONFIG || [],
    RADAR_EVENTS: mod.RADAR_EVENTS || [],
    CORRIDOR_THRESHOLDS: mod.CORRIDOR_THRESHOLDS || {},
    PORTFOLIO_BASELINE: mod.PORTFOLIO_BASELINE || {},
    ETF_AND_ONCHAIN: mod.ETF_AND_ONCHAIN || {},
    FALLBACK_CROSS_MARKET_NEWS: mod.FALLBACK_CROSS_MARKET_NEWS || [],
    FOUR_AGENT_ARCHIVES: includeArchives
      ? { ...archivedEntries, ...(mod.FOUR_AGENT_ARCHIVES || {}) }
      : mod.FOUR_AGENT_ARCHIVES || {},
    MACRO_CHECKLIST_10: mod.MACRO_CHECKLIST_10 || [],
    defaultWatchlist,
  };
}

let newsCache = { fetchedAtMs: 0, liveItems: [], liveMode: 'snapshot-only' };

function decodeRssText(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rdquo;/g, '”')
    .replace(/&ldquo;/g, '“')
    .replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function parseRssFeedItems(xml, sourceName) {
  const items = [];
  const matches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (let i = 0; i < matches.length && items.length < 4; i += 1) {
    const block = matches[i];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
    const title = titleMatch ? decodeRssText(titleMatch[1]) : '';
    if (!title) continue;
    const ts = dateMatch ? Date.parse(decodeRssText(dateMatch[1])) : Date.now();
    items.push({
      id: `rss-${sourceName.toLowerCase()}-${i}-${ts || i}`,
      source: sourceName,
      publishedTs: Number.isFinite(ts) ? ts : Date.now(),
      publishedAt: new Date(Number.isFinite(ts) ? ts : Date.now()).toISOString(),
      title,
      categories: 'Crypto',
      url: linkMatch ? sanitizeHttpUrl(decodeRssText(linkMatch[1])) : '',
    });
  }
  return items;
}

async function translateTitleZhTw(text) {
  const raw = String(text || '').trim();
  if (!raw || /[\u4e00-\u9fff]/.test(raw)) return raw;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(raw)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return raw;
    const json = await res.json();
    const parts = Array.isArray(json?.[0]) ? json[0].map((s) => s?.[0] || '').join('') : '';
    return parts.trim() || raw;
  } catch {
    return raw;
  }
}

async function fetchHourlyLiveNews(fallbackNews, force = false) {
  const TTL_MS = 60 * 60 * 1000;
  const nowMs = Date.now();
  if (!force && newsCache.fetchedAtMs > 0 && nowMs - newsCache.fetchedAtMs < TTL_MS) {
    return {
      fetchedAt: new Date(newsCache.fetchedAtMs).toISOString(),
      liveMode: newsCache.liveMode,
      liveItems: newsCache.liveItems,
      curatedItems: fallbackNews,
    };
  }

  const gQuery = encodeURIComponent('比特幣 OR 以太幣 OR 聯準會 OR 美股');
  const tasks = await Promise.allSettled([
    fetch('https://www.blocktempo.com/feed/', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)' },
      signal: AbortSignal.timeout(5500),
    }).then((r) => (r.ok ? r.text() : '')).then((xml) => parseRssFeedItems(xml, '動區動趨')),
    fetch('https://abmedia.io/feed', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)' },
      signal: AbortSignal.timeout(5500),
    }).then((r) => (r.ok ? r.text() : '')).then((xml) => parseRssFeedItems(xml, '鏈新聞')),
    fetch(`https://news.google.com/rss/search?q=${gQuery}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)' },
      signal: AbortSignal.timeout(5500),
    }).then((r) => (r.ok ? r.text() : '')).then((xml) => parseRssFeedItems(xml, 'Google財經')),
    fetch('https://www.coindesk.com/arc/outboundfeeds/rss/', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CryptoWealthStudio/17.0)' },
      signal: AbortSignal.timeout(5500),
    }).then((r) => (r.ok ? r.text() : '')).then((xml) => parseRssFeedItems(xml, 'CoinDesk(譯)')),
  ]);

  const rawItems = [];
  const sources = [];
  const names = ['動區動趨', '鏈新聞', 'Google財經', 'CoinDesk'];
  tasks.forEach((t, idx) => {
    if (t.status === 'fulfilled' && t.value.length > 0) {
      rawItems.push(...t.value);
      sources.push(names[idx]);
    }
  });

  rawItems.sort((a, b) => (b.publishedTs || 0) - (a.publishedTs || 0));
  const trimmed = await Promise.all(
    rawItems.slice(0, 8).map(async (item) => ({
      ...item,
      title: await translateTitleZhTw(item.title),
    }))
  );
  const liveMode = trimmed.length > 0 ? sources.join('+') : 'snapshot-only';

  if (trimmed.length > 0) {
    newsCache = {
      fetchedAtMs: nowMs,
      liveItems: trimmed,
      liveMode,
    };
  } else {
    newsCache = {
      fetchedAtMs: 0,
      liveItems: [],
      liveMode: 'snapshot-only',
    };
  }

  return {
    fetchedAt: new Date(nowMs).toISOString(),
    liveMode,
    liveItems: trimmed,
    curatedItems: fallbackNews,
  };
}

async function readSettings() {
  try {
    const raw = await fs.readFile(SETTINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      moralisKey: typeof parsed.moralisKey === 'string' ? parsed.moralisKey : '',
      blockscoutKey: typeof parsed.blockscoutKey === 'string' ? parsed.blockscoutKey : '',
      gistToken: typeof parsed.gistToken === 'string' ? parsed.gistToken : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId : '',
      customWatchlist: Array.isArray(parsed.customWatchlist) ? parsed.customWatchlist : [],
    };
  } catch {
    return { moralisKey: '', blockscoutKey: '', gistToken: '', gistId: '', customWatchlist: [] };
  }
}

async function writeSettings(next) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf-8');
}

function calcAlphaTradePts(effVol) {
  if (!effVol || effVol < 2) return 0;
  return Math.floor(Math.log2(effVol));
}

function computeGistAlphaAccountSummary(acc, autoBalanceUnlogged) {
  const entries = acc?.entries || {};
  const hasAny = Object.keys(entries).length > 0;
  const now = new Date();
  const utcToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const fmtUtcKey = (d) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
  const todayKey = fmtUtcKey(utcToday);
  const todayEntry = entries[todayKey];
  const todayDone = Boolean(todayEntry && Number(todayEntry.actualVolume || 0) > 0);

  let netPts = 0;
  let expiringTomorrow = 0;
  for (let offset = 0; offset < 15; offset += 1) {
    const d = new Date(utcToday);
    d.setUTCDate(utcToday.getUTCDate() - offset);
    const key = fmtUtcKey(d);
    const e = entries[key];
    let dayNet = 0;
    if (e) {
      const eff = Number(e.actualVolume || 0) * (Number(e.multiplier) || 1);
      const tPts = calcAlphaTradePts(eff);
      const bPts = Number(e.balancePts ?? acc.defaultBalancePts ?? 0);
      const gross = eff > 0 ? tPts + bPts : bPts;
      dayNet = gross - Number(e.claimDeductPts || 0);
    } else if (autoBalanceUnlogged && hasAny) {
      dayNet = Number(acc.defaultBalancePts ?? 0);
    }
    netPts += dayNet;
    if (offset === 14) expiringTomorrow = dayNet;
  }

  return {
    name: acc?.name || '帳號',
    rolling15Net: netPts,
    todayDone,
    expiringTomorrow,
  };
}

let gistSummaryCache = { key: '', fetchedAtMs: 0, rawPayload: null };

async function fetchReadOnlyGistSummary(settings, quotesBySymbol, { force = false } = {}) {
  const token = (settings.gistToken || process.env.CWS_GIST_TOKEN || '').trim();
  const gistId = (settings.gistId || process.env.CWS_GIST_ID || '').trim();
  if (!token || !gistId) {
    return { configured: false, ok: false, error: '' };
  }

  const cacheKey = `${gistId}:${token.slice(-6)}`;
  const nowMs = Date.now();
  let cloudPayload = null;

  if (!force && gistSummaryCache.rawPayload && gistSummaryCache.key === cacheKey && nowMs - gistSummaryCache.fetchedAtMs < 60_000) {
    cloudPayload = gistSummaryCache.rawPayload;
  } else {
    try {
      const res = await fetch(`https://api.github.com/gists/${gistId}`, {
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return { configured: true, ok: false, error: `GitHub Gist HTTP ${res.status}` };
      }
      const gistObj = await res.json();
      const file = gistObj?.files?.['cws_v17_cloud_sync.json'];
      if (!file) {
        return { configured: true, ok: false, error: 'Gist 中找不到 cws_v17_cloud_sync.json' };
      }
      let rawText = file.content;
      if (file.truncated && file.raw_url) {
        const rawRes = await fetch(file.raw_url, { signal: AbortSignal.timeout(5000) });
        if (!rawRes.ok) {
          return { configured: true, ok: false, error: '讀取完整 Gist 內容失敗' };
        }
        rawText = await rawRes.text();
      }
      cloudPayload = JSON.parse(rawText);
      gistSummaryCache = { key: cacheKey, fetchedAtMs: nowMs, rawPayload: cloudPayload };
    } catch (err) {
      return { configured: true, ok: false, error: err?.message || 'Gist 連線失敗' };
    }
  }

  const d = cloudPayload?.data || {};
  const portfolio = d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object' ? d.cws_v17_portfolio_state : null;
  const binanceCashUsd = Number(portfolio?.binanceAvailableUsdt || 0);
  const okxCashUsd = Number(portfolio?.okxAvailableUsdt || 0);
  const positions = portfolio?.positions || {};
  const positionsSummary = [];
  let spotTotalUsd = 0;

  for (const sym of ['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']) {
    const p = positions[sym];
    const held = Number(p?.held || 0);
    const avgPrice = Number(p?.avgPrice || 0);
    const live = Number(quotesBySymbol?.[sym]?.price || 0);
    const spotValueUsd = held * live;
    const pnlUsd = spotValueUsd - held * avgPrice;
    spotTotalUsd += spotValueUsd;
    if (held > 0) {
      positionsSummary.push({
        symbol: sym,
        held,
        avgPrice,
        spotValueUsd: Number(spotValueUsd.toFixed(2)),
        pnlUsd: Number(pnlUsd.toFixed(2)),
      });
    }
  }

  const rawOrders = Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  const customOrders = rawOrders.map((o) => {
    const spot = Number(quotesBySymbol?.[o.symbol]?.price || 0);
    const distancePct = spot > 0 ? ((Number(o.limitPrice) - spot) / spot) * 100 : null;
    return {
      ...o,
      spotPrice: spot || null,
      distancePct,
      costUsd: Number(o.limitPrice || 0) * Number(o.qty || 0),
    };
  });

  const autoBal = Boolean(d.cws_v17_alpha_auto_balance);
  const rawAccounts = Array.isArray(d.cws_v17_alpha_accounts) ? d.cws_v17_alpha_accounts : [];
  const alphaAccounts = rawAccounts.map((acc) => computeGistAlphaAccountSummary(acc, autoBal));

  return {
    configured: true,
    ok: true,
    error: '',
    updatedAt: cloudPayload?.updatedAt || '',
    dualAccountTotalUsd: Number((spotTotalUsd + binanceCashUsd + okxCashUsd).toFixed(2)),
    binanceCashUsd: Number(binanceCashUsd.toFixed(2)),
    okxCashUsd: Number(okxCashUsd.toFixed(2)),
    positionsSummary,
    customOrders,
    alphaAccounts,
  };
}

function getMergedWatchlist(defaultWatchlist, customWatchlist) {
  const seen = new Set(defaultWatchlist.map((w) => w.address.toLowerCase()));
  const extras = (customWatchlist || []).filter(
    (w) => w?.address && /^0x[a-fA-F0-9]{40}$/.test(w.address) && !seen.has(w.address.toLowerCase())
  );
  return [...defaultWatchlist, ...extras];
}

async function fetchLiveQuotes(coinsConfig) {
  const quotes = {};
  for (const c of coinsConfig) {
    quotes[c.symbol] = {
      symbol: c.symbol,
      pair: c.pair,
      name: c.name,
      exchange: c.exchange,
      group: c.group,
      decimals: c.decimals,
      price: c.fallbackPrice,
      change24h: c.fallbackChange24h,
      source: 'snapshot-fallback',
    };
  }

  let liveMode = 'snapshot-fallback';
  try {
    const symbolsParam = encodeURIComponent(JSON.stringify(coinsConfig.map((c) => c.pair)));
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        for (const item of rows) {
          const coin = coinsConfig.find((c) => c.pair === item.symbol);
          if (!coin) continue;
          const p = Number.parseFloat(item.lastPrice);
          const chg = Number.parseFloat(item.priceChangePercent);
          if (Number.isFinite(p) && p > 0) {
            quotes[coin.symbol] = {
              ...quotes[coin.symbol],
              price: p,
              change24h: Number.isFinite(chg) ? chg : quotes[coin.symbol].change24h,
              source: 'binance-rest',
            };
          }
        }
        liveMode = 'binance-rest';
      }
    }
  } catch {
    // fall through to OKX REST fallback
  }

  if (liveMode !== 'binance-rest') {
    try {
      const okxRes = await fetch('https://www.okx.com/api/v5/market/tickers?instType=SPOT', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (okxRes.ok) {
        const okxJson = await okxRes.json();
        const rows = Array.isArray(okxJson?.data) ? okxJson.data : [];
        let hits = 0;
        for (const coin of coinsConfig) {
          const instId = `${coin.symbol}-USDT`;
          const hit = rows.find((r) => r.instId === instId);
          if (hit) {
            const last = Number.parseFloat(hit.last);
            const open = Number.parseFloat(hit.open24h);
            if (Number.isFinite(last) && last > 0) {
              const chg =
                Number.isFinite(open) && open > 0 ? ((last - open) / open) * 100 : quotes[coin.symbol].change24h;
              quotes[coin.symbol] = {
                ...quotes[coin.symbol],
                price: last,
                change24h: chg,
                source: 'okx-rest',
              };
              hits += 1;
            }
          }
        }
        if (hits > 0) liveMode = 'okx-rest';
      }
    } catch {
      // keep snapshot fallback
    }
  }

  return {
    fetchedAt: new Date().toISOString(),
    liveMode,
    coins: coinsConfig.map((c) => quotes[c.symbol]),
    bySymbol: quotes,
  };
}

function parseDecimals(val) {
  if (val === null || val === undefined || String(val).trim() === '') return 18;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.trunc(n), 24) : 18;
}

function formatUnits(rawStr, decimals) {
  const dec = parseDecimals(decimals);
  const raw = Number(rawStr || 0);
  if (!Number.isFinite(raw)) return 0;
  return raw / 10 ** dec;
}

function isLikelySpam(item) {
  const sym = String(item.symbol || '');
  const name = String(item.name || '');
  if (/https?:\/\/|\.com|\.io|\.xyz|\.org|claim|airdrop|visit|reward/i.test(`${sym} ${name}`)) {
    return true;
  }
  if (item.usdValue !== null && item.usdValue < 1 && item.amount > 0) {
    return true;
  }
  return false;
}

async function fetchDexPrices(dexSlug, tokenAddresses) {
  const unique = [...new Set(tokenAddresses.filter(Boolean))].slice(0, 25);
  if (unique.length === 0) return {};
  try {
    const res = await fetch(`https://api.dexscreener.com/tokens/v1/${dexSlug}/${unique.join(',')}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return {};
    const pairs = await res.json();
    if (!Array.isArray(pairs)) return {};
    const byToken = {};
    for (const p of pairs) {
      const addr = p?.baseToken?.address?.toLowerCase();
      if (!addr) continue;
      const liq = Number(p?.liquidity?.usd || 0);
      const prev = byToken[addr];
      if (!prev || liq > prev.liquidityUsd) {
        byToken[addr] = {
          priceUsd: p.priceUsd ? Number(p.priceUsd) : null,
          liquidityUsd: liq,
          fdv: p.fdv ? Number(p.fdv) : null,
          pairUrl: p.url || null,
        };
      }
    }
    return byToken;
  } catch {
    return {};
  }
}

async function scanAlphaOnchain(chainInput, addressInput, settings) {
  const chain = String(chainInput || 'eth').toLowerCase();
  const meta = CHAIN_META[chain];
  if (!meta) {
    return { ok: false, needsKey: false, error: `不支援的鏈：${chain}` };
  }
  const address = String(addressInput || '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return { ok: false, needsKey: false, error: '無效的 EVM 0x 地址格式' };
  }

  const moralisKey = (settings.moralisKey || process.env.MORALIS_API_KEY || '').trim();
  const blockscoutKey = (settings.blockscoutKey || process.env.BLOCKSCOUT_API_KEY || '').trim();

  try {
    let items = [];
    let provider = '';

    if (moralisKey) {
      provider = 'Moralis Web3 API';
      const url = `https://deep-index.moralis.io/api/v2.2/${address}/erc20/transfers?chain=${meta.moralisChain}&limit=25&order=DESC`;
      const r = await fetch(url, {
        headers: { Accept: 'application/json', 'X-API-Key': moralisKey },
        signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) {
        const msg = await r.text();
        return {
          ok: false,
          needsKey: r.status === 401 || r.status === 403,
          error: `Moralis API (${r.status}): ${msg.slice(0, 140)}`,
        };
      }
      const json = await r.json();
      const rows = Array.isArray(json?.result) ? json.result : [];
      items = rows.map((tx) => ({
        hash: tx.transaction_hash,
        timestamp: tx.block_timestamp,
        blockNumber: Number(tx.block_number || 0),
        from: tx.from_address,
        to: tx.to_address,
        direction: String(tx.to_address || '').toLowerCase() === address.toLowerCase() ? 'IN' : 'OUT',
        tokenAddress: tx.address,
        symbol: tx.token_symbol || 'UNKNOWN',
        name: tx.token_name || 'Unknown Token',
        decimals: parseDecimals(tx.token_decimals),
        amount: tx.value_decimal ? Number(tx.value_decimal) : formatUnits(tx.value, tx.token_decimals),
      }));
    } else if (blockscoutKey) {
      provider = 'Blockscout Multichain API';
      const url = `https://api.blockscout.com/v2/api?chain_id=${meta.chainId}&module=account&action=tokentx&address=${address}&sort=desc&page=1&offset=25&apikey=${encodeURIComponent(blockscoutKey)}`;
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) {
        return { ok: false, needsKey: false, error: `Blockscout API (${r.status})` };
      }
      const json = await r.json();
      const rows = Array.isArray(json?.result) ? json.result : [];
      items = rows.map((tx) => ({
        hash: tx.hash,
        timestamp: tx.timeStamp ? new Date(Number(tx.timeStamp) * 1000).toISOString() : '',
        blockNumber: Number(tx.blockNumber || 0),
        from: tx.from,
        to: tx.to,
        direction: String(tx.to || '').toLowerCase() === address.toLowerCase() ? 'IN' : 'OUT',
        tokenAddress: tx.contractAddress,
        symbol: tx.tokenSymbol || 'UNKNOWN',
        name: tx.tokenName || 'Unknown Token',
        decimals: parseDecimals(tx.tokenDecimal),
        amount: formatUnits(tx.value, tx.tokenDecimal),
      }));
    } else if (chain === 'eth') {
      provider = 'Ethereum Blockscout (免Key公開節點)';
      const url = `https://eth.blockscout.com/api/v2/addresses/${address}/token-transfers`;
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) {
        return { ok: false, needsKey: false, error: `ETH Blockscout 請求失敗 (${r.status})` };
      }
      const json = await r.json();
      const rows = Array.isArray(json?.items) ? json.items.slice(0, 25) : [];
      items = rows.map((tx) => ({
        hash: tx.transaction_hash,
        timestamp: tx.timestamp,
        blockNumber: Number(tx.block_number || 0),
        from: tx.from?.hash || '',
        to: tx.to?.hash || '',
        direction: String(tx.to?.hash || '').toLowerCase() === address.toLowerCase() ? 'IN' : 'OUT',
        tokenAddress: tx.token?.address_hash || tx.token?.address || '',
        symbol: tx.token?.symbol || 'UNKNOWN',
        name: tx.token?.name || 'Unknown Token',
        decimals: parseDecimals(tx.total?.decimals ?? tx.token?.decimals),
        amount: formatUnits(tx.total?.value, tx.total?.decimals ?? tx.token?.decimals),
      }));
    } else {
      return {
        ok: false,
        needsKey: true,
        chain,
        chainLabel: meta.label,
        explorerBase: meta.explorerBase,
        address,
        error: `${meta.label} 需要填入免費 Moralis 或 Blockscout API Key 才能直接讀取轉帳紀錄（可點設定儲存，或切換 ETH 免 Key 即時查詢）。`,
      };
    }

    const dexInfo = await fetchDexPrices(
      meta.dexSlug,
      items.map((i) => i.tokenAddress)
    );

    const enriched = items.map((it) => {
      const m = dexInfo[String(it.tokenAddress || '').toLowerCase()] || {};
      const priceUsd = m.priceUsd ?? null;
      const usdValue = priceUsd !== null ? it.amount * priceUsd : null;
      const row = {
        ...it,
        chain,
        priceUsd,
        usdValue,
        liquidityUsd: m.liquidityUsd ?? null,
        fdv: m.fdv ?? null,
        pairUrl: m.pairUrl ?? null,
      };
      return {
        ...row,
        isSpam: isLikelySpam(row),
      };
    });

    return {
      ok: true,
      needsKey: false,
      chain,
      chainLabel: meta.label,
      explorerBase: meta.explorerBase,
      address,
      provider,
      fetchedAt: new Date().toISOString(),
      items: enriched,
    };
  } catch (err) {
    return {
      ok: false,
      needsKey: false,
      chain,
      chainLabel: meta.label,
      explorerBase: meta.explorerBase,
      address,
      error: err?.message || '鏈上請求逾時或發生錯誤',
    };
  }
}

function buildAgentPayload(archives, requestedDate) {
  const dates = Object.keys(archives || {}).sort((a, b) => b.localeCompare(a));
  const selectedDate = requestedDate && archives[requestedDate] ? requestedDate : dates[0] || '';
  const archive = archives[selectedDate] || null;
  if (!archive) {
    return { dates, selectedDate: '', archive: null, markdownBrief: '無 4-Agent 存檔資料' };
  }
  const { headline, agent4, agents } = archive;
  const lines = [
    `# 4-Agent 總經戰情簡報 (${selectedDate})`,
    `> ${headline}`,
    '',
    `## 今日結論`,
    agent4?.conclusion || '',
    '',
    `## 三方觀點`,
    `- 🕊️ Dove (${agents?.dove?.confidence || ''})：${agent4?.oneLiners?.dove || ''}`,
    `- 🦅 Hawk (${agents?.hawk?.confidence || ''})：${agent4?.oneLiners?.hawk || ''}`,
    `- ⚖️ Neutral (${agents?.neutral?.confidence || ''})：${agent4?.oneLiners?.neutral || ''}`,
    '',
    `## 情境權重`,
    ...(agent4?.scenarios || []).map((s) => `- **${s.name} (${s.prob}%)**：${s.trigger}`),
    '',
    `## Final Conclusion`,
    agent4?.finalConclusion || '',
  ];
  return {
    dates,
    selectedDate,
    archive,
    markdownBrief: lines.join('\n'),
  };
}

function buildOrdersWithDistance(portfolioBaseline, bySymbol) {
  const orders = Array.isArray(portfolioBaseline?.deepWaterOrders)
    ? portfolioBaseline.deepWaterOrders
    : [];
  return orders.map((o) => {
    const spot = bySymbol[o.symbol]?.price ?? null;
    const distancePct = spot && spot > 0 ? ((o.limitPrice - spot) / spot) * 100 : null;
    const costUsd = o.limitPrice * o.qty;
    return {
      ...o,
      spotPrice: spot,
      distancePct,
      costUsd,
    };
  });
}

function formatTextSummary(payload) {
  const meta = payload.meta || {};
  const coinsText = (payload.quotes?.coins || [])
    .map((c) => {
      const sign = c.change24h >= 0 ? '+' : '';
      return `${c.symbol}: $${c.price} (${sign}${c.change24h.toFixed(2)}%)`;
    })
    .join(' | ');
  const agentHead = payload.agentReport?.archive?.headline || 'N/A';
  const radarCount = payload.radar?.scan?.items?.filter((x) => !x.isSpam).length ?? 0;
  return [
    `Crypto Wealth Studio × Alpha123 (${meta.version || ''})`,
    `戰情基準 ${meta.baselineDate || '-'} ｜ 數據同步 ${meta.updatedAt || '-'} ｜ 熊市第 ${meta.bearMarketDay ?? '-'} 天`,
    `報價 (${payload.quotes?.liveMode || 'fallback'}): ${coinsText}`,
    `鏈上雷達 (${payload.radar?.scan?.chain?.toUpperCase() || 'ETH'} / ${payload.radar?.scan?.address?.slice(0, 8) || '-'}): ${radarCount} 筆有效轉帳`,
    `最新 4-Agent (${payload.agentReport?.selectedDate || '-'}): ${agentHead}`,
  ].join('\n');
}

const server = new McpServer({
  name: 'crypto-wealth-studio',
  version: '1.0.0',
});

registerAppResource(
  server,
  'Crypto Wealth Studio Side Pane',
  APP_URI,
  {
    description: 'Interactive side-pane HUD for Crypto Wealth Studio × Alpha123',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const htmlPath = process.env.CWS_APP_HTML || path.join(PLUGIN_ROOT, 'dist', 'index.html');
    const html = await fs.readFile(htmlPath, 'utf-8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  }
);

registerAppTool(
  server,
  'open_studio_pane',
  {
    title: 'Crypto Studio',
    description:
      'Open or refresh the Crypto Wealth Studio × Alpha123 interactive side-pane dashboard (6-coin live quotes, on-chain Alpha airdrop radar, 4-Agent macro brief, and one-click sync to chat).',
    inputSchema: {
      tab: z.enum(['quotes', 'radar', 'agents', 'news']).optional().describe('Initial active tab'),
      date: z.string().optional().describe('4-Agent archive date YYYY-MM-DD'),
      chain: z.enum(['eth', 'bsc', 'base']).optional().describe('On-chain radar network'),
      address: z.string().optional().describe('0x EVM address to inspect'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['model', 'app'],
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Crypto Studio' },
          { type: 'global', title: 'Crypto Studio' },
        ],
      },
    },
  },
  async (args = {}) => {
    const [snap, settings] = await Promise.all([loadWorkspaceSnapshot(), readSettings()]);
    const watchlist = getMergedWatchlist(snap.defaultWatchlist, settings.customWatchlist);
    const activeChain = args.chain || 'eth';
    const activeAddress = args.address || watchlist[0]?.address || FALLBACK_WATCHLIST[0].address;

    const [quotes, scan, news] = await Promise.all([
      fetchLiveQuotes(snap.COINS_CONFIG),
      scanAlphaOnchain(activeChain, activeAddress, settings),
      fetchHourlyLiveNews(snap.FALLBACK_CROSS_MARKET_NEWS, false),
    ]);

    const cloudSync = await fetchReadOnlyGistSummary(settings, quotes.bySymbol);
    const orders = buildOrdersWithDistance(snap.PORTFOLIO_BASELINE, quotes.bySymbol);
    const agentReport = buildAgentPayload(snap.FOUR_AGENT_ARCHIVES, args.date);

    const structuredContent = {
      initialTab: args.tab || 'quotes',
      snapshotPath: snap.snapshotPath,
      meta: snap.SNAPSHOT_META,
      quotes,
      corridorThresholds: snap.CORRIDOR_THRESHOLDS,
      portfolioBaseline: {
        asOf: snap.PORTFOLIO_BASELINE?.asOf,
        binanceAvailableUsdt: snap.PORTFOLIO_BASELINE?.binanceAvailableUsdt,
        binanceDailyDca: snap.PORTFOLIO_BASELINE?.binanceDailyDca,
        okxDailyDca: snap.PORTFOLIO_BASELINE?.okxDailyDca,
        deepWaterOrders: orders,
      },
      cloudSync,
      radarEvents: snap.RADAR_EVENTS,
      etfAndOnchain: snap.ETF_AND_ONCHAIN,
      radar: {
        upcoming: snap.BINANCE_ALPHA_UPCOMING,
        chains: Object.values(CHAIN_META),
        watchlist,
        scan,
      },
      agentReport,
      news,
      macroChecklist10: snap.MACRO_CHECKLIST_10,
      savedConfig: {
        hasMoralisKey: Boolean(settings.moralisKey || process.env.MORALIS_API_KEY),
        hasBlockscoutKey: Boolean(settings.blockscoutKey || process.env.BLOCKSCOUT_API_KEY),
        hasGistSync: Boolean(
          (settings.gistToken || process.env.CWS_GIST_TOKEN) &&
            (settings.gistId || process.env.CWS_GIST_ID)
        ),
      },
    };

    return {
      content: [{ type: 'text', text: formatTextSummary(structuredContent) }],
      structuredContent,
    };
  }
);

server.registerTool(
  'refresh_quotes',
  {
    title: 'Refresh 6-Coin Quotes',
    description: 'Fetch real-time 6-coin quotes (BTC, ETH, ADA, ONDO, HBAR, LINK) and deep-water order distances.',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app', 'model'],
      },
    },
  },
  async () => {
    const [snap, settings] = await Promise.all([
      loadWorkspaceSnapshot({ includeArchives: false }),
      readSettings(),
    ]);
    const quotes = await fetchLiveQuotes(snap.COINS_CONFIG);
    const cloudSync = await fetchReadOnlyGistSummary(settings, quotes.bySymbol);
    const orders = buildOrdersWithDistance(snap.PORTFOLIO_BASELINE, quotes.bySymbol);
    const structuredContent = {
      meta: snap.SNAPSHOT_META,
      quotes,
      corridorThresholds: snap.CORRIDOR_THRESHOLDS,
      deepWaterOrders: orders,
      cloudSync,
    };
    const summary = quotes.coins
      .map((c) => `${c.symbol}: $${c.price} (${c.change24h >= 0 ? '+' : ''}${c.change24h.toFixed(2)}%)`)
      .join(' | ');
    return {
      content: [{ type: 'text', text: `即時報價 (${quotes.liveMode}): ${summary}` }],
      structuredContent,
    };
  }
);

server.registerTool(
  'scan_alpha_radar',
  {
    title: 'Scan On-Chain Alpha Radar',
    description: 'Scan ERC-20 / BEP-20 token transfers for Binance Alpha radar addresses on ETH, BSC, or Base.',
    inputSchema: {
      chain: z.enum(['eth', 'bsc', 'base']).optional().describe('Network: eth, bsc, or base'),
      address: z.string().optional().describe('0x EVM address to scan'),
    },
    _meta: {
      ui: {
        visibility: ['app', 'model'],
      },
    },
  },
  async (args = {}) => {
    const [snap, settings] = await Promise.all([loadWorkspaceSnapshot(), readSettings()]);
    const watchlist = getMergedWatchlist(snap.defaultWatchlist, settings.customWatchlist);
    const chain = args.chain || 'eth';
    const address = args.address || watchlist[0]?.address || FALLBACK_WATCHLIST[0].address;
    const scan = await scanAlphaOnchain(chain, address, settings);
    const validItems = (scan.items || []).filter((x) => !x.isSpam);
    const textSummary = scan.ok
      ? `鏈上雷達 (${chain.toUpperCase()} / ${address}): 共 ${scan.items.length} 筆（非垃圾幣 ${validItems.length} 筆），來源：${scan.provider}`
      : `鏈上雷達掃描失敗：${scan.error}`;
    return {
      content: [{ type: 'text', text: textSummary }],
      structuredContent: {
        upcoming: snap.BINANCE_ALPHA_UPCOMING,
        watchlist,
        scan,
      },
    };
  }
);

server.registerTool(
  'get_agent_report',
  {
    title: 'Get 4-Agent Macro Report',
    description: 'Read the 4-Agent macro brief archive for a given date (or latest available).',
    inputSchema: {
      date: z.string().optional().describe('Archive date in YYYY-MM-DD format'),
    },
    _meta: {
      ui: {
        visibility: ['app', 'model'],
      },
    },
  },
  async (args = {}) => {
    const snap = await loadWorkspaceSnapshot();
    const agentReport = buildAgentPayload(snap.FOUR_AGENT_ARCHIVES, args.date);
    return {
      content: [{ type: 'text', text: agentReport.markdownBrief }],
      structuredContent: agentReport,
    };
  }
);

server.registerTool(
  'save_radar_settings',
  {
    title: 'Save Radar Keys & Watchlist',
    description: 'Persist Moralis/Blockscout API keys or custom watchlist addresses in plugin data.',
    inputSchema: {
      moralisKey: z.string().optional(),
      blockscoutKey: z.string().optional(),
      gistToken: z.string().optional(),
      gistId: z.string().optional(),
      addAddress: z
        .object({
          label: z.string().optional(),
          address: z.string(),
        })
        .optional(),
      removeAddress: z.string().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    const [snap, settings] = await Promise.all([loadWorkspaceSnapshot(), readSettings()]);
    const next = {
      moralisKey: typeof args.moralisKey === 'string' ? args.moralisKey.trim() : settings.moralisKey,
      blockscoutKey:
        typeof args.blockscoutKey === 'string' ? args.blockscoutKey.trim() : settings.blockscoutKey,
      gistToken: typeof args.gistToken === 'string' ? args.gistToken.trim() : settings.gistToken,
      gistId: typeof args.gistId === 'string' ? args.gistId.trim() : settings.gistId,
      customWatchlist: [...(settings.customWatchlist || [])],
    };
    if (typeof args.gistToken === 'string' || typeof args.gistId === 'string') {
      gistSummaryCache = { key: '', fetchedAtMs: 0, rawPayload: null };
    }

    if (args.addAddress?.address) {
      const addr = args.addAddress.address.trim();
      if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
        return {
          isError: true,
          content: [{ type: 'text', text: '無效的 0x 地址格式' }],
        };
      }
      const existing = new Set(
        getMergedWatchlist(snap.defaultWatchlist, next.customWatchlist).map((w) => w.address.toLowerCase())
      );
      if (!existing.has(addr.toLowerCase())) {
        next.customWatchlist.push({
          id: `custom-${Date.now()}`,
          label: (args.addAddress.label || '').trim() || `自訂監控 (${addr.slice(0, 6)}...${addr.slice(-4)})`,
          address: addr,
          note: '側邊欄自訂監控地址',
          isCustom: true,
        });
      }
    }

    if (args.removeAddress) {
      const target = args.removeAddress.trim().toLowerCase();
      next.customWatchlist = next.customWatchlist.filter((w) => w.address.toLowerCase() !== target);
    }

    await writeSettings(next);
    const watchlist = getMergedWatchlist(snap.defaultWatchlist, next.customWatchlist);
    let cloudSync = null;
    if (typeof args.gistToken === 'string' || typeof args.gistId === 'string') {
      const quotes = await fetchLiveQuotes(snap.COINS_CONFIG);
      cloudSync = await fetchReadOnlyGistSummary(next, quotes.bySymbol, { force: true });
    }
    return {
      content: [{ type: 'text', text: '已儲存設定' }],
      structuredContent: {
        watchlist,
        cloudSync,
        savedConfig: {
          hasMoralisKey: Boolean(next.moralisKey || process.env.MORALIS_API_KEY),
          hasBlockscoutKey: Boolean(next.blockscoutKey || process.env.BLOCKSCOUT_API_KEY),
          hasGistSync: Boolean(
            (next.gistToken || process.env.CWS_GIST_TOKEN) &&
              (next.gistId || process.env.CWS_GIST_ID)
          ),
        },
      },
    };
  }
);

server.registerTool(
  'fetch_live_news',
  {
    title: 'Fetch Hourly Live Crypto News',
    description: 'Fetch latest hourly keyless crypto news headlines combined with curated cross-market news from marketSnapshot.js.',
    inputSchema: {
      force: z.boolean().optional().describe('Force bypass 60-minute cache'),
    },
    _meta: {
      ui: {
        visibility: ['app', 'model'],
      },
    },
  },
  async (args = {}) => {
    const snap = await loadWorkspaceSnapshot();
    const news = await fetchHourlyLiveNews(snap.FALLBACK_CROSS_MARKET_NEWS, Boolean(args.force));
    const headLines = news.liveItems
      .slice(0, 5)
      .map((n, i) => `${i + 1}. [${n.source}] ${n.title}`)
      .join('\n');
    return {
      content: [
        {
          type: 'text',
          text: `即時快訊 (${news.liveMode}, ${news.fetchedAt}):\n${headLines || '無即時快訊頭條，使用中文精選備援'}`,
        },
      ],
      structuredContent: news,
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
