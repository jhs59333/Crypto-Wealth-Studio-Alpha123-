const CHAIN_META = {
  eth: { chainId: 1, dexSlug: 'ethereum', moralisChain: 'eth' },
  bsc: { chainId: 56, dexSlug: 'bsc', moralisChain: 'bsc' },
  base: { chainId: 8453, dexSlug: 'base', moralisChain: 'base' },
};

async function fetchDexPrices(dexSlug, tokenAddresses) {
  const unique = [...new Set(tokenAddresses.filter(Boolean))].slice(0, 25);
  if (unique.length === 0) return {};
  try {
    const res = await fetch(
      `https://api.dexscreener.com/tokens/v1/${dexSlug}/${unique.join(',')}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) }
    );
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

export function parseDecimals(val) {
  if (val === null || val === undefined || String(val).trim() === '') return 18;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.trunc(n), 24) : 18;
}

export function formatUnits(rawStr, decimals) {
  const dec = parseDecimals(decimals);
  const raw = Number(rawStr || 0);
  if (!Number.isFinite(raw)) return 0;
  return raw / 10 ** dec;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const chain = String(req.query.chain || 'eth').toLowerCase();
  const address = String(req.query.address || '').trim();
  const meta = CHAIN_META[chain];

  if (!meta) {
    return res.status(400).json({ error: `Unsupported chain: ${chain}` });
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return res.status(400).json({ error: 'Invalid EVM address format' });
  }

  const moralisKey = String(req.headers['x-moralis-key'] || process.env.MORALIS_API_KEY || '').trim();
  const blockscoutKey = String(req.headers['x-blockscout-key'] || process.env.BLOCKSCOUT_API_KEY || '').trim();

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
        return res.status(r.status).json({ error: `Moralis API error (${r.status}): ${msg.slice(0, 180)}` });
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
        return res.status(r.status).json({ error: `Blockscout API error (${r.status})` });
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
      provider = 'Ethereum Blockscout (免金鑰公開節點)';
      const url = `https://eth.blockscout.com/api/v2/addresses/${address}/token-transfers`;
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) {
        return res.status(r.status).json({ error: `ETH Blockscout 請求失敗 (${r.status})` });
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
      return res.status(400).json({
        needsKey: true,
        error: `${chain.toUpperCase()} 鏈因公開節點限制全網掃描，請先於右上角「鏈上 API 設定」填入免費 Moralis 或 Blockscout Key（免信用卡）。`,
      });
    }

    const dexInfo = await fetchDexPrices(
      meta.dexSlug,
      items.map((i) => i.tokenAddress)
    );

    const enriched = items.map((it) => {
      const m = dexInfo[String(it.tokenAddress || '').toLowerCase()] || {};
      const priceUsd = m.priceUsd ?? null;
      const usdValue = priceUsd !== null ? it.amount * priceUsd : null;
      return {
        ...it,
        chain,
        priceUsd,
        usdValue,
        liquidityUsd: m.liquidityUsd ?? null,
        fdv: m.fdv ?? null,
        pairUrl: m.pairUrl ?? null,
      };
    });

    return res.status(200).json({
      chain,
      address,
      provider,
      fetchedAt: new Date().toISOString(),
      items: enriched,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Unknown error' });
  }
}
