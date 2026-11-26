export const ONCHAIN_KEYS_STORAGE = 'cws_v17_onchain_api_keys';
export const ONCHAIN_WATCHLIST_STORAGE = 'cws_v17_onchain_watchlist';
const ONCHAIN_WATCHLIST_VER_KEY = 'cws_v17_onchain_watchlist_ver';
const WATCHLIST_SCHEMA_VERSION = '2026-11-27-v2';

export const DEFAULT_ALPHA_WATCHLIST = [
  {
    id: 'watch-binance-alpha2-proxy',
    label: 'Binance: Alpha 2.0 Proxy (即時活躍)',
    address: '0x73D8bD54F7Cf5FAb43fE4Ef40A62D390644946Db',
    note: 'BscScan / Arkham 標記之 Binance: Alpha 2.0 Router Proxy（實測 ETH/BSC 持續高頻活躍）',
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
    note: 'ETH 端已於 11/09 將 TANSSI/PFVS/OBOL 轉往 0xC739；僅留作 BSC 交叉比對',
  },
  {
    id: 'watch-binance-alpha-proxy',
    label: 'ETH 遷移目標合約 (ERC1967Proxy)',
    address: '0xC739Cb39e1Da7208b40A1761478E9fCB2C865912',
    note: '11/09 接收 0x93dE 轉入多筆 Alpha 代幣的代理合約',
  },
];

export const CHAIN_CONFIGS = {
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

export function readOnchainKeys() {
  try {
    const raw = localStorage.getItem(ONCHAIN_KEYS_STORAGE);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        moralisKey: p.moralisKey || '',
        blockscoutKey: p.blockscoutKey || '',
      };
    }
  } catch {
    // ignore
  }
  return { moralisKey: '', blockscoutKey: '' };
}

export function saveOnchainKeys(keys) {
  const next = {
    moralisKey: (keys.moralisKey || '').trim(),
    blockscoutKey: (keys.blockscoutKey || '').trim(),
  };
  localStorage.setItem(ONCHAIN_KEYS_STORAGE, JSON.stringify(next));
  return next;
}

export function readWatchlist() {
  try {
    const savedVer = localStorage.getItem(ONCHAIN_WATCHLIST_VER_KEY);
    const raw = localStorage.getItem(ONCHAIN_WATCHLIST_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (savedVer === WATCHLIST_SCHEMA_VERSION) {
          return parsed;
        }
        // Upgrade once to prepend the newer active Binance Alpha 2.0 Proxy while keeping user's custom addresses
        const defaultAddrs = new Set(DEFAULT_ALPHA_WATCHLIST.map((d) => d.address.toLowerCase()));
        const customOnly = parsed.filter((p) => p?.address && !defaultAddrs.has(p.address.toLowerCase()));
        const merged = [...DEFAULT_ALPHA_WATCHLIST, ...customOnly];
        localStorage.setItem(ONCHAIN_WATCHLIST_STORAGE, JSON.stringify(merged));
        localStorage.setItem(ONCHAIN_WATCHLIST_VER_KEY, WATCHLIST_SCHEMA_VERSION);
        return merged;
      }
    }
  } catch {
    // ignore
  }
  localStorage.setItem(ONCHAIN_WATCHLIST_VER_KEY, WATCHLIST_SCHEMA_VERSION);
  return DEFAULT_ALPHA_WATCHLIST;
}

export function resetWatchlistToDefaults() {
  localStorage.setItem(ONCHAIN_WATCHLIST_VER_KEY, WATCHLIST_SCHEMA_VERSION);
  localStorage.setItem(ONCHAIN_WATCHLIST_STORAGE, JSON.stringify(DEFAULT_ALPHA_WATCHLIST));
  return DEFAULT_ALPHA_WATCHLIST;
}

export function saveWatchlist(list) {
  localStorage.setItem(ONCHAIN_WATCHLIST_STORAGE, JSON.stringify(list));
}

export function isLikelySpamTransfer(item) {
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

function formatUnits(rawStr, decimals) {
  const dec = Number(decimals ?? 18);
  const raw = Number(rawStr || 0);
  if (!Number.isFinite(raw) || !Number.isFinite(dec)) return 0;
  return raw / 10 ** Math.min(dec, 24);
}

async function fetchDexPricesBrowser(dexSlug, tokenAddresses) {
  const unique = [...new Set(tokenAddresses.filter(Boolean))].slice(0, 25);
  if (unique.length === 0) return {};
  try {
    const res = await fetch(`https://api.dexscreener.com/tokens/v1/${dexSlug}/${unique.join(',')}`);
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

async function directBrowserFallback(chain, address, keys) {
  const cfg = CHAIN_CONFIGS[chain];
  if (!cfg) throw new Error(`不支援的鏈：${chain}`);

  let items = [];
  let provider = '';

  if (keys.moralisKey) {
    provider = 'Moralis Web3 API';
    const r = await fetch(
      `https://deep-index.moralis.io/api/v2.2/${address}/erc20/transfers?chain=${cfg.moralisChain}&limit=25&order=DESC`,
      { headers: { Accept: 'application/json', 'X-API-Key': keys.moralisKey } }
    );
    if (!r.ok) throw new Error(`Moralis API 錯誤 (${r.status})`);
    const json = await r.json();
    items = (json?.result || []).map((tx) => ({
      hash: tx.transaction_hash,
      timestamp: tx.block_timestamp,
      blockNumber: Number(tx.block_number || 0),
      from: tx.from_address,
      to: tx.to_address,
      direction: String(tx.to_address || '').toLowerCase() === address.toLowerCase() ? 'IN' : 'OUT',
      tokenAddress: tx.address,
      symbol: tx.token_symbol || 'UNKNOWN',
      name: tx.token_name || 'Unknown Token',
      decimals: Number(tx.token_decimals ?? 18),
      amount: tx.value_decimal ? Number(tx.value_decimal) : formatUnits(tx.value, tx.token_decimals),
    }));
  } else if (chain === 'eth') {
    provider = 'Ethereum Blockscout (免金鑰)';
    const r = await fetch(`https://eth.blockscout.com/api/v2/addresses/${address}/token-transfers`);
    if (!r.ok) throw new Error(`ETH Blockscout 請求失敗 (${r.status})`);
    const json = await r.json();
    items = (json?.items || []).slice(0, 25).map((tx) => ({
      hash: tx.transaction_hash,
      timestamp: tx.timestamp,
      blockNumber: Number(tx.block_number || 0),
      from: tx.from?.hash || '',
      to: tx.to?.hash || '',
      direction: String(tx.to?.hash || '').toLowerCase() === address.toLowerCase() ? 'IN' : 'OUT',
      tokenAddress: tx.token?.address_hash || tx.token?.address || '',
      symbol: tx.token?.symbol || 'UNKNOWN',
      name: tx.token?.name || 'Unknown Token',
      decimals: Number(tx.total?.decimals ?? tx.token?.decimals ?? 18),
      amount: formatUnits(tx.total?.value, tx.total?.decimals ?? tx.token?.decimals),
    }));
  } else {
    const err = new Error(
      `${cfg.label} 須填入免費 Moralis 或 Blockscout API Key 才能讀取完整轉帳紀錄（或先點右側 Explorer 連結在 BscScan 查看）。`
    );
    err.needsKey = true;
    throw err;
  }

  const dexInfo = await fetchDexPricesBrowser(
    cfg.dexSlug,
    items.map((i) => i.tokenAddress)
  );
  return {
    chain,
    address,
    provider,
    fetchedAt: new Date().toISOString(),
    items: items.map((it) => {
      const m = dexInfo[String(it.tokenAddress || '').toLowerCase()] || {};
      const priceUsd = m.priceUsd ?? null;
      return {
        ...it,
        chain,
        priceUsd,
        usdValue: priceUsd !== null ? it.amount * priceUsd : null,
        liquidityUsd: m.liquidityUsd ?? null,
        fdv: m.fdv ?? null,
        pairUrl: m.pairUrl ?? null,
      };
    }),
  };
}

export async function fetchOnchainAlphaTransfers(chain, address) {
  const keys = readOnchainKeys();
  const headers = {};
  if (keys.moralisKey) headers['x-moralis-key'] = keys.moralisKey;
  if (keys.blockscoutKey) headers['x-blockscout-key'] = keys.blockscoutKey;

  try {
    const res = await fetch(
      `/api/alpha-onchain?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}`,
      { headers, cache: 'no-store' }
    );
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) {
        const err = new Error(data?.error || `HTTP ${res.status}`);
        err.needsKey = Boolean(data?.needsKey);
        throw err;
      }
      return data;
    }
    // Likely local Vite dev server returning index.html for /api/*
    return await directBrowserFallback(chain, address, keys);
  } catch (err) {
    if (err?.needsKey) throw err;
    // Fallback to direct browser calls if serverless route is unavailable locally
    return await directBrowserFallback(chain, address, keys);
  }
}
