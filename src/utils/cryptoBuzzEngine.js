/**
 * Pure Trend, Narrative Heat & Community Discussion Engine for 「B圈熱點 × 熱門賽道」.
 * Zero browser-only dependencies so both Vercel Serverless (api/crypto-buzz.js)
 * and the React UI (src/components/CryptoBuzzTab.jsx) share the exact same logic.
 */

export const BUZZ_CACHE_KEY = 'cws_v17_crypto_buzz_cache';
export const BUZZ_CACHE_TTL_MS = 3 * 60 * 1000;

export const BUZZ_NARRATIVES = [
  {
    id: 'ai_agents',
    name: 'AI × Agents 算力',
    shortName: 'AI Agents',
    description: '去中心化算力、AI Agent 框架與鏈上自主經濟',
    keywords: [
      'ai agent', 'agents', 'artificial intelligence', 'virtuals', 'tao', 'bittensor',
      'render', 'fet', 'asi', 'near', 'icp', 'wld', 'vvv', 'venice', 'ai compute',
      'ai代理', '算力', '去中心化ai', 'ai幣',
    ],
    cgMatchers: ['artificial intelligence', 'ai agent'],
    binanceLeaders: ['TAOUSDT', 'NEARUSDT', 'FETUSDT', 'RENDERUSDT', 'WLDUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'rwa',
    name: 'RWA 實體資產代幣化',
    shortName: 'RWA',
    description: '美債代幣化、機構結算網路與跨鏈預言機（對齊 OKX 鐵三角）',
    keywords: [
      'rwa', 'real world asset', 'ondo', 'blackrock', 'buidl', 'treasury', 'tokenization',
      'tokenized', 'chainlink', 'link', 'hbar', 'hedera', 'om', 'mantra', '實體資產', '代幣化', '國債上鏈', '貝萊德',
    ],
    cgMatchers: ['real world assets', 'rwa'],
    binanceLeaders: ['ONDOUSDT', 'LINKUSDT', 'HBARUSDT'],
    linkedPortfolio: ['ONDO', 'HBAR', 'LINK'],
  },
  {
    id: 'meme',
    name: 'Meme 迷因文化',
    shortName: 'Meme',
    description: '高週轉社群共識、Pump/Launchpad 熱潮與迷因龍頭輪動',
    keywords: [
      'meme', 'memecoin', 'doge', 'dogecoin', 'pepe', 'shib', 'wif', 'bonk', 'floki',
      'pump.fun', 'launchpad', 'pengu', 'popcat', 'fartcoin', '迷因', '土狗', '迷因幣',
    ],
    cgMatchers: ['meme'],
    binanceLeaders: ['DOGEUSDT', 'PEPEUSDT', 'WIFUSDT', 'BONKUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'btc_etf',
    name: 'BTC 生態 × 現貨 ETF',
    shortName: 'BTC × ETF',
    description: '比特幣機構 ETF 資金流、主權儲備、BTCFi 與微策略加倉動態',
    keywords: [
      'bitcoin', 'btc', 'etf', 'ibit', 'fbtc', 'saylor', 'microstrategy', 'strategy', 'strc',
      'btcfi', 'runes', 'ordinals', 'babylon', 'halving', 'binance alpha', 'alpha spotlight',
      '比特幣', '減半', '現貨etf', '微策略', 'reserve',
    ],
    cgMatchers: ['bitcoin ecosystem', 'brc-20', 'bitcoin layer'],
    binanceLeaders: ['BTCUSDT', 'STXUSDT'],
    linkedPortfolio: ['BTC'],
  },
  {
    id: 'l1_infra',
    name: 'Layer 1 公鏈之爭',
    shortName: 'Layer 1',
    description: 'ETH、SOL、SUI、ADA 與新世代高性能單片／模組化公鏈對決',
    keywords: [
      'ethereum', 'eth', 'solana', 'sol', 'sui', 'cardano', 'ada', 'avax', 'ton', 'apt', 'sei',
      'monad', 'berachain', 'layer 1', 'layer-1', 'l1', '以太坊', '以太幣', '公鏈',
    ],
    cgMatchers: ['layer 1', 'smart contract platform'],
    binanceLeaders: ['ETHUSDT', 'SOLUSDT', 'SUIUSDT', 'ADAUSDT', 'AVAXUSDT'],
    linkedPortfolio: ['ETH', 'ADA'],
  },
  {
    id: 'defi_perp',
    name: 'DeFi × 永續 DEX',
    shortName: 'DeFi / Perp',
    description: '鏈上永續合約 DEX、收益協議、Restaking 與回購飛輪',
    keywords: [
      'defi', 'dex', 'perp', 'perpetual', 'aave', 'uniswap', 'uni', 'ena', 'ethena',
      'pendle', 'eigen', 'lido', 'hyperliquid', 'hype', 'lighter', 'lit', 'aster', 'gmx',
      'yield', 'tvl', 'restaking', '去中心化金融', '永續合約', '再質押', '鎖倉',
    ],
    cgMatchers: ['decentralized finance', 'defi', 'derivatives', 'restaking'],
    binanceLeaders: ['AAVEUSDT', 'UNIUSDT', 'ENAUSDT', 'PENDLEUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'stablecoin_payfi',
    name: '穩定幣 × PayFi',
    shortName: 'Stable / PayFi',
    description: 'USDT/USDC/FRAX 擴張、合規穩定幣立法、RWA 支付與跨境結算',
    keywords: [
      'stablecoin', 'usdt', 'usdc', 'usde', 'frax', 'fxs', 'pyusd', 'rlusd', 'circle', 'tether',
      'payfi', 'payment', 'xrp', 'ripple', 'xlm', 'circle ipo', '穩定幣', '跨境支付', '法幣',
    ],
    cgMatchers: ['stablecoins', 'payments'],
    binanceLeaders: ['XRPUSDT', 'XLMUSDT', 'ENAUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'l2_zk',
    name: 'Layer 2 × ZK Rollup',
    shortName: 'Layer 2 / ZK',
    description: 'OP Stack、Arbitrum、Base、Starknet 與零知識證明擴容',
    keywords: [
      'layer 2', 'layer-2', 'l2', 'rollup', 'arbitrum', 'arb', 'optimism', 'op', 'base',
      'zksync', 'zk', 'starknet', 'strk', 'megaeth', '二層', '擴容', '零知識',
    ],
    cgMatchers: ['layer 2', 'zero knowledge', 'rollup'],
    binanceLeaders: ['ARBUSDT', 'OPUSDT', 'STRKUSDT', 'ZKUSDT'],
    linkedPortfolio: [],
  },
  {
    id: 'depin',
    name: 'DePIN 實體基建',
    shortName: 'DePIN',
    description: '去中心化網路、無線熱點、儲存與硬體感測激勵網路',
    keywords: [
      'depin', 'helium', 'hnt', 'filecoin', 'fil', 'arweave', 'ar', 'iotx', 'grass',
      '實體基礎設施', '去中心化儲存', '節點挖礦',
    ],
    cgMatchers: ['depin', 'storage', 'iot'],
    binanceLeaders: ['FILUSDT', 'ARUSDT', 'RENDERUSDT', 'HBARUSDT'],
    linkedPortfolio: ['HBAR'],
  },
  {
    id: 'macro_policy',
    name: '監管 × 總經敘事',
    shortName: 'Macro / Policy',
    description: 'Fed 利率、SEC/CFTC 監管法案、主權基金與全球流動性轉向',
    keywords: [
      'fed', 'fomc', 'cpi', 'pce', 'sec', 'cftc', 'rate cut', 'boj', 'liquidity', 'monetary',
      'regulation', 'genius act', 'crypto bill', 'clarity act', 'strategic reserve',
      '降息', '升息', '聯準會', '監管', '法案', '流動性', '日本央行', '美債殖利率',
    ],
    cgMatchers: ['made in usa', 'governance'],
    binanceLeaders: ['BTCUSDT', 'ETHUSDT', 'XRPUSDT'],
    linkedPortfolio: ['BTC', 'ETH'],
  },
];

export const BUZZ_BINANCE_LEADERS = Array.from(
  new Set(BUZZ_NARRATIVES.flatMap((n) => n.binanceLeaders))
);

const CRYPTO_RELEVANCE_RE =
  /\b(btc|bitcoin|eth|ethereum|sol|solana|xrp|ada|doge|pepe|ondo|hbar|link|bnb|sui|avax|arb|op|strk|zk|tao|aave|ena|hype|frax|vvv|crypto|cryptocurrency|blockchain|web3|defi|nft|rwa|depin|etf|stablecoin|usdt|usdc|altcoin|memecoin|binance|coinbase|okx|bybit|bitget|kraken|polymarket|hyperliquid|microstrategy|saylor|tether|circle|blackrock|sec|cftc|fed|fomc|cpi|token|airdrop|staking|restaking|rollup|layer\s?[12]|wallet|onchain|on-chain|dex|cex|halving|perp|perpetual|elliptic|quantum|satoshi|upbit|bithumb|delist|liquidat|whale|arkham|bitgo|trump\s+meme|longbtc)\b|比特幣|以太幣|以太坊|加密貨幣|加密|幣圈|區塊鏈|虛擬貨幣|穩定幣|代幣|空投|交易所|幣安|歐易|鏈上|永續合約|合約|減半|挖礦|算力|質押|迷因幣|實體資產|現貨etf|微策略|聯準會|美債|量子|破解|中本聰|巨鯨|爆倉|清算|下架|上新|聰明錢|託管|做空|做多|止損/i;

const KEYWORD_ALIASES = {
  BITCOIN: '$BTC',
  BTC: '$BTC',
  ETHEREUM: '$ETH',
  ETH: '$ETH',
  SOLANA: '$SOL',
  SOL: '$SOL',
  CARDANO: '$ADA',
  ADA: '$ADA',
  CHAINLINK: '$LINK',
  LINK: '$LINK',
  HEDERA: '$HBAR',
  HBAR: '$HBAR',
  ONDO: '$ONDO',
  RIPPLE: '$XRP',
  XRP: '$XRP',
  BINANCE: '$BNB',
  BNB: '$BNB',
  DOGECOIN: '$DOGE',
  DOGE: '$DOGE',
  PEPE: '$PEPE',
  BITTENSOR: '$TAO',
  TAO: '$TAO',
  HYPERLIQUID: '$HYPE',
  HYPE: '$HYPE',
  ARBITRUM: '$ARB',
  ARB: '$ARB',
  STARKNET: '$STRK',
  STRK: '$STRK',
  ZKSYNC: '$ZK',
  ZK: '$ZK',
  ETHENA: '$ENA',
  ENA: '$ENA',
  AAVE: '$AAVE',
  SUI: '$SUI',
  NEAR: '$NEAR',
  FRAX: '$FRAX',
  FXS: '$FRAX',
  VVV: '$VVV',
  LIT: '$LIT',
  STRATEGY: 'Strategy(MSTR)',
  STRC: 'Strategy(MSTR)',
  MICROSTRATEGY: 'Strategy(MSTR)',
  STABLECOIN: '穩定幣',
  STABLECOINS: '穩定幣',
  ETF: '現貨ETF',
  RWA: 'RWA',
  DEFI: 'DeFi',
  DEPIN: 'DePIN',
  MEME: 'Meme',
  MEMECOIN: 'Meme',
  PERP: '永續合約',
  PERPETUAL: '永續合約',
  ROLLUP: 'Layer 2',
  AIRDROP: '空投',
};

const KNOWN_TICKER_PATTERNS = [
  { regex: /\bBTC\b|比特幣|bitcoin/i, ticker: 'BTC' },
  { regex: /\bETH\b|以太幣|以太坊|ethereum/i, ticker: 'ETH' },
  { regex: /\bSOL\b|solana/i, ticker: 'SOL' },
  { regex: /\bONDO\b/i, ticker: 'ONDO' },
  { regex: /\bHBAR\b|hedera/i, ticker: 'HBAR' },
  { regex: /\bLINK\b|[Cc][Hh][Aa][Ii][Nn][Ll][Ii][Nn][Kk]/, ticker: 'LINK' },
  { regex: /\bADA\b|cardano/i, ticker: 'ADA' },
  { regex: /\bXRP\b|ripple/i, ticker: 'XRP' },
  { regex: /\bBNB\b|binance alpha|幣安/i, ticker: 'BNB' },
  { regex: /\bSUI\b/i, ticker: 'SUI' },
  { regex: /\bDOGE\b|dogecoin/i, ticker: 'DOGE' },
  { regex: /\bPEPE\b/i, ticker: 'PEPE' },
  { regex: /\bTAO\b|bittensor/i, ticker: 'TAO' },
  { regex: /\bAAVE\b/i, ticker: 'AAVE' },
  { regex: /\bENA\b|ethena/i, ticker: 'ENA' },
  { regex: /\bARB\b|arbitrum/i, ticker: 'ARB' },
  { regex: /\bHYPE\b|hyperliquid/i, ticker: 'HYPE' },
  { regex: /\bFRAX\b|\bFXS\b/i, ticker: 'FRAX' },
  { regex: /\bVVV\b|venice/i, ticker: 'VVV' },
  { regex: /\bSTRK\b|starknet/i, ticker: 'STRK' },
  { regex: /\bNEAR\b/i, ticker: 'NEAR' },
];

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeyword(haystackLower, kw) {
  const k = String(kw || '').toLowerCase();
  if (!k) return false;
  if (/^[a-z0-9.+-]{1,4}$/.test(k)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(k)}([^a-z0-9]|$)`, 'i');
    return re.test(haystackLower);
  }
  return haystackLower.includes(k);
}

const COMMUNITY_NATIVE_SOURCES = new Set([
  'TG · 吳說區塊鏈',
  'TG · Unfolded',
  'TG · 方程式新聞',
  'TG · Lookonchain',
  'TG · Ai姨鏈上',
  'PTT 數位貨幣板',
  'V2EX 幣圈',
  'EthResearch',
  'Ethereum Magicians',
  'Aave 治理',
]);
const MASS_CROWD_SOURCES = new Set([
  'TG · WatcherGuru',
  'TG · 吳說區塊鏈',
  'TG · Unfolded',
  'TG · 方程式新聞',
  'TG · 律動社群',
  'TG · Lookonchain',
  'TG · Ai姨鏈上',
  'PTT 數位貨幣板',
  'V2EX 幣圈',
]);
const NICHE_DEV_SOURCES = new Set([
  'EthResearch',
  'Ethereum Magicians',
  'Aave 治理',
  'Hacker News Web3',
]);
const COMMUNITY_NOISE_RE = /(招募|招聘|職缺|求職|徵才|內推|\[公告\])/;

/**
 * Filter out non-crypto Web2 tech / gaming / pure politics headlines from general RSS feeds.
 */
export function isCryptoRelevant(text, sourceType = 'global_media', source = '') {
  const raw = String(text || '').trim();
  if (!raw) return false;
  if (sourceType === 'community' && COMMUNITY_NATIVE_SOURCES.has(source)) {
    if (COMMUNITY_NOISE_RE.test(raw)) return false;
    return true;
  }
  if (CRYPTO_RELEVANCE_RE.test(raw)) return true;
  // Pure crypto native media already targets Web3, unless clearly off-topic; zh_media covers Web2 AI too so require match.
  if (sourceType === 'zh_media' || sourceType === 'community') return false;
  return false;
}

/**
 * Classify a discussion or news title into matched narratives, sentiment, and tickers.
 * Unmatched items intentionally return narrativeIds: [] so macro_policy is not polluted.
 */
export function classifyBuzzText(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  const narrativeIds = [];
  for (const n of BUZZ_NARRATIVES) {
    if (n.keywords.some((kw) => matchKeyword(lower, kw))) {
      narrativeIds.push(n.id);
    }
  }

  let sentiment = '觀點交鋒';
  const bullishRe =
    /surge|rally|soar|breakout|inflow|approve|adoption|bull|ath|pump|gain|launch|partnership|飆|大漲|突破|流入|利多|看漲|回暖|反彈|通過|創新高|採用|上線/i;
  const bearishRe =
    /crash|plunge|hack|exploit|drain|outflow|liquidat|fear|drop|dump|ban|lawsuit|collapse|慘賠|暴跌|重挫|駭客|流出|清算|恐慌|下跌|警告|風險|崩/i;
  const isBull = bullishRe.test(raw);
  const isBear = bearishRe.test(raw);
  if (isBull && !isBear) sentiment = '熱議偏多';
  else if (isBear && !isBull) sentiment = '警覺偏空';

  const tickers = [];
  for (const rule of KNOWN_TICKER_PATTERNS) {
    if (rule.regex.test(raw) && !tickers.includes(rule.ticker)) {
      tickers.push(rule.ticker);
    }
    if (tickers.length >= 4) break;
  }

  return {
    narrativeIds: narrativeIds.slice(0, 3),
    sentiment,
    tickers: tickers.length > 0 ? tickers : ['CRYPTO'],
  };
}

const PORTFOLIO_SIX_COINS = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);

/**
 * Extract up to 4 deduplicated high-signal quantitative metrics (USD amounts, coin sizes, leverage, %).
 */
export function extractBuzzMetrics(text) {
  const raw = String(text || '');
  if (!raw) return [];
  const patterns = [
    /\$[0-9,]+(?:\.[0-9]+)?\s*(?:[BMKT]\b|萬|億|兆)?/gi,
    /[0-9,]+(?:\.[0-9]+)?\s*(?:萬美元|億美元|兆美元|百萬美元|億台幣|萬元)/g,
    /[0-9,]+(?:\.[0-9]+)?\s*(?:[萬億MKB])?\s*(?:枚|顆)?\s*\$?(?:BTC|ETH|SOL|USDT|USDC|TRUMP|XRP|ADA|ONDO|HBAR|LINK|BNB|TAO)\b/gi,
    /[+-]?[0-9]+(?:\.[0-9]+)?%/g,
    /\b[0-9]{1,3}x\b/gi,
  ];
  const seen = new Set();
  const out = [];
  for (const re of patterns) {
    const matches = raw.match(re) || [];
    for (const m of matches) {
      const clean = m.replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      const dedupeKey = clean.toLowerCase().replace(/[\s,$]/g, '');
      if (!dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push(clean);
      if (out.length >= 4) return out;
    }
  }
  return out;
}

function normCompareText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

/**
 * Produce structured, non-predictive key takeaways & 6-coin portfolio context for direct in-card reading.
 */
export function analyzeBuzzDiscussion(item = {}) {
  const title = String(item.title || item.originalTitle || '').trim();
  const originalTitle = String(item.originalTitle || '').trim();
  const rawExcerpt = String(item.excerpt || '').replace(/\s+/g, ' ').trim();
  const topReplies = Array.isArray(item.topReplies)
    ? item.topReplies.map((r) => String(r || '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const source = String(item.source || '').trim();
  const sentiment = String(item.sentiment || '觀點交鋒').trim();
  const tickers = Array.isArray(item.tickers) ? item.tickers : [];
  const combinedForClassification = `${title} ${originalTitle} ${rawExcerpt}`;

  // Classify event type ordered by specificity
  let eventType = 'narrative_focus';
  let eventLabel = '賽道焦點';
  if (/巨鯨|大戶|whale|liquidat|爆倉|清算|dumping|存入|轉入|充值|falconx|bitgo|hyperliquid|做空|做多|多头|空头|多頭|空頭|爆虧|浮盈|浮虧|割肉/i.test(combinedForClassification)) {
    eventType = 'whale_flow';
    eventLabel = '巨鯨／籌碼異動';
  } else if (/\betf\b|netflow|淨流出|淨流入|净流出|净流入|inflow|outflow|blackrock|ibit/i.test(combinedForClassification)) {
    eventType = 'etf_flow';
    eventLabel = 'ETF 資金流';
  } else if (/upbit|bithumb|listing|delist|上新|下架|新幣|launchpool|alpha/i.test(combinedForClassification)) {
    eventType = 'exchange_event';
    eventLabel = '交易所上下幣';
  } else if (/hack|exploit|quantum|elliptic|量子|破解|漏洞|被盜|被駭|攻擊|攻击/i.test(combinedForClassification)) {
    eventType = 'security_risk';
    eventLabel = '安全／技術風險';
  } else if (/\bsec\b|\bcftc\b|\bfed\b|\bfomc\b|\bcpi\b|tax|charter|bank|牌照|牌照|監管|监管|稅|税|法案|聯準會|央行/i.test(combinedForClassification)) {
    eventType = 'policy_macro';
    eventLabel = '監管／總經政策';
  } else if (
    source === 'PTT 數位貨幣板' ||
    source === 'V2EX 幣圈' ||
    /求助|怎麼看|接刀|避雷|定投|如何买|怎么办/i.test(combinedForClassification)
  ) {
    eventType = 'retail_chat';
    eventLabel = '散戶真實體感';
  } else if (
    source === 'EthResearch' ||
    source === 'Ethereum Magicians' ||
    source === 'Aave 治理' ||
    /\bupgrade\b|\beip\b|\brollup\b|\bstaking\b|升級|治理提案/i.test(combinedForClassification)
  ) {
    eventType = 'protocol_dev';
    eventLabel = '協議研發／治理';
  }

  // Strip duplicate title prefix from excerpt
  let remainingExcerpt = rawExcerpt;
  const titleNorm = normCompareText(title);
  if (remainingExcerpt && titleNorm.length >= 12) {
    const leadSlice = remainingExcerpt.slice(0, Math.min(remainingExcerpt.length, title.length + 18));
    if (normCompareText(leadSlice).startsWith(titleNorm.slice(0, Math.min(24, titleNorm.length)))) {
      const idx = remainingExcerpt.indexOf('。');
      const idxPipe = remainingExcerpt.indexOf('|');
      const idxDot = remainingExcerpt.indexOf('. ');
      const cutCandidates = [idx, idxPipe, idxDot].filter((n) => n > 8 && n <= title.length + 28);
      if (cutCandidates.length > 0) {
        remainingExcerpt = remainingExcerpt.slice(Math.min(...cutCandidates) + 1).trim();
      } else if (remainingExcerpt.length > title.length + 8) {
        remainingExcerpt = remainingExcerpt.slice(title.length).trim();
      } else {
        remainingExcerpt = '';
      }
    }
  }
  remainingExcerpt = remainingExcerpt.replace(/^[\s|•·\-—:.。]+|[\s|•·\-—]+$/g, '').trim();

  const rawSentences = remainingExcerpt
    .split(/(?<=[。！？!?])\s+|\s*\|\s*|\n+/)
    .map((s) => s.replace(/^[\s•·\-—|]+|[\s|]+$/g, '').trim())
    .filter((s) => normCompareText(s).length >= 6 && s.length >= 8);

  const uniqueSentences = [];
  const seenSent = new Set();
  for (const s of rawSentences) {
    const n = normCompareText(s);
    if (!n || n === titleNorm || titleNorm.includes(n) || seenSent.has(n)) continue;
    seenSent.add(n);
    uniqueSentences.push(s);
  }

  const metrics = extractBuzzMetrics(combinedForClassification);
  const linkedPortfolio = tickers.filter((tk) => PORTFOLIO_SIX_COINS.has(tk));

  let summary = '';
  if (uniqueSentences.length > 0) {
    summary = uniqueSentences[0].slice(0, 150);
  } else if (normCompareText(remainingExcerpt).length >= 10 && normCompareText(remainingExcerpt) !== titleNorm) {
    summary = remainingExcerpt.slice(0, 150);
  } else {
    const tickerLabel = tickers.filter((t) => t !== 'CRYPTO').slice(0, 3).map((t) => `$${t}`).join(' / ') || '加密市場';
    const metricHint = metrics.length > 0 ? `，關鍵數據涵蓋 ${metrics.slice(0, 2).join('、')}` : '';
    summary = `來源（${source || '社群匯整'}）聚焦 ${tickerLabel} 之「${eventLabel}」討論（目前傾向：${sentiment}）${metricHint}。`;
  }

  const keyPoints = uniqueSentences
    .slice(uniqueSentences[0] === summary ? 1 : 0, 4)
    .map((s) => (s.length > 85 ? `${s.slice(0, 84)}…` : s));

  const heldTag = linkedPortfolio.length > 0 ? `直接涉及底倉 ${linkedPortfolio.join(' / ')}：` : '';
  let impactNote = '';
  if (eventType === 'whale_flow') {
    impactNote = `${heldTag}大戶轉帳／爆倉易引發短線插針波動；不追單，依 16:00 雙幣接飛刀熔斷與深水限價單紀律執行。`;
  } else if (eventType === 'etf_flow') {
    impactNote = `${heldTag}機構 ETF 淨流量牽動中期籌碼節奏；維持 6 幣固定定投與預留深水掛單，不隨單日流出入改倉。`;
  } else if (eventType === 'exchange_event') {
    impactNote = linkedPortfolio.length > 0
      ? `${heldTag}交易所上下幣影響流動性與短線波動，觀察現貨深度即可，不碰合約槓桿。`
      : '僅作為場內風險偏好與 Alpha 上新熱度參考，嚴守 6 幣零槓桿範圍不追買雜幣。';
  } else if (eventType === 'security_risk') {
    impactNote = `${heldTag}安全／技術風險消息易放大恐慌插針；確認現貨資產存放安全，嚴禁恐慌割肉或高槓桿抄底。`;
  } else if (eventType === 'policy_macro') {
    impactNote = `${heldTag}監管與總經政策若與本輪行事曆重疊，留意 16:00 雙幣 Tier-1／Tier-2 鎖倉警戒狀態。`;
  } else if (eventType === 'retail_chat') {
    impactNote = `${heldTag}反映華語／台港散戶真實情緒溫度與痛點，作為逆向恐慌觀察指標而不依情緒下單。`;
  } else if (eventType === 'protocol_dev') {
    impactNote = `${heldTag}偏中長期底層升級與治理共識，對當日 16:00 結算無直接衝擊。`;
  } else {
    impactNote = linkedPortfolio.length > 0
      ? `${heldTag}持續追蹤賽道資金延續性，並對照雙帳戶配置缺口評估定投分配。`
      : '屬跨賽道輿情觀察訊號，維持 6 幣零槓桿與雙線定投紀律即可。';
  }

  return {
    eventLabel,
    summary,
    keyPoints,
    metrics,
    topReplies,
    linkedPortfolio,
    impactNote,
    hasFullExcerpt: Boolean(remainingExcerpt),
  };
}

/**
 * Compute fallback sector stats (24h avg change & quote volume) from Binance 24hr tickers
 * so sector heat & momentum remain accurate even if CoinGecko rate-limits (HTTP 429).
 */
export function computeFallbackSectorStatsFromBinanceTickers(tickers) {
  const map = new Map();
  if (Array.isArray(tickers)) {
    for (const t of tickers) {
      if (t?.symbol) {
        map.set(String(t.symbol).toUpperCase(), {
          changePct: Number(t.priceChangePercent),
          quoteVolume: Number(t.quoteVolume),
        });
      }
    }
  }

  const result = {};
  for (const n of BUZZ_NARRATIVES) {
    const valid = n.binanceLeaders
      .map((sym) => map.get(sym))
      .filter((x) => x && Number.isFinite(x.changePct));
    if (valid.length === 0) {
      result[n.id] = { avgChange24h: null, totalQuoteVolUsd: 0, source: 'none' };
    } else {
      const avgChange24h = valid.reduce((s, x) => s + x.changePct, 0) / valid.length;
      const totalQuoteVolUsd = valid.reduce(
        (s, x) => s + (Number.isFinite(x.quoteVolume) ? x.quoteVolume : 0),
        0
      );
      result[n.id] = {
        avgChange24h: Number(avgChange24h.toFixed(2)),
        totalQuoteVolUsd: Number(totalQuoteVolUsd.toFixed(0)),
        source: 'binance_leaders',
      };
    }
  }
  return result;
}

/**
 * Map CoinGecko categories & trending categories onto curated CWS narratives
 * using market-cap weighted 24h returns (avoiding dust sub-category skew).
 */
export function mapCoinGeckoCategoriesToNarratives(cgCategories = [], cgTrendingCategories = []) {
  const list = Array.isArray(cgCategories) ? cgCategories : [];
  const trendingNames = new Set(
    (Array.isArray(cgTrendingCategories) ? cgTrendingCategories : []).map((c) =>
      String(c?.name || c?.slug || '').toLowerCase()
    )
  );

  const out = {};
  for (const n of BUZZ_NARRATIVES) {
    const allMatched = list.filter((cat) => {
      const nameLower = String(cat?.name || cat?.id || '').toLowerCase();
      return n.cgMatchers.some((m) => nameLower.includes(m));
    });
    const sizableMatched = allMatched.filter((c) => Number(c?.market_cap || 0) >= 50_000_000);
    const matched = sizableMatched.length > 0 ? sizableMatched : allMatched;

    const isCgTrending = n.cgMatchers.some((m) =>
      Array.from(trendingNames).some((tn) => tn.includes(m))
    );

    if (matched.length > 0) {
      let weightedSum = 0;
      let weightTotal = 0;
      let fallbackSum = 0;
      let fallbackCount = 0;
      for (const c of matched) {
        const chg = Number(c.market_cap_change_24h);
        const cap = Number(c.market_cap);
        if (!Number.isFinite(chg)) continue;
        fallbackSum += chg;
        fallbackCount += 1;
        if (Number.isFinite(cap) && cap > 0) {
          weightedSum += chg * cap;
          weightTotal += cap;
        }
      }
      const avgChange24h =
        weightTotal > 0
          ? weightedSum / weightTotal
          : fallbackCount > 0
          ? fallbackSum / fallbackCount
          : null;
      const marketCapUsd = matched.reduce(
        (s, c) => s + (Number.isFinite(Number(c.market_cap)) ? Number(c.market_cap) : 0),
        0
      );
      const volume24hUsd = matched.reduce(
        (s, c) => s + (Number.isFinite(Number(c.volume_24h)) ? Number(c.volume_24h) : 0),
        0
      );
      out[n.id] = {
        avgChange24h: avgChange24h !== null ? Number(avgChange24h.toFixed(2)) : null,
        marketCapUsd,
        volume24hUsd,
        isCgTrending,
        source: 'coingecko',
      };
    } else {
      out[n.id] = {
        avgChange24h: null,
        marketCapUsd: 0,
        volume24hUsd: 0,
        isCgTrending,
        source: 'none',
      };
    }
  }
  return out;
}

function normalizeBreakoutCategories(cgTrendingCategories = []) {
  if (!Array.isArray(cgTrendingCategories)) return [];
  return cgTrendingCategories
    .slice(0, 6)
    .map((c, idx) => {
      const name = String(c?.name || '').trim();
      if (!name) return null;
      const chg1h = Number(c?.market_cap_1h_change);
      const chg24h = Number(c?.data?.market_cap_change_percentage_24h?.usd);
      const cls = classifyBuzzText(name);
      return {
        id: String(c?.slug || c?.id || `cg-cat-${idx}`),
        name,
        change1hPct: Number.isFinite(chg1h) ? Number(chg1h.toFixed(2)) : null,
        change24hPct: Number.isFinite(chg24h) ? Number(chg24h.toFixed(2)) : null,
        matchedNarrativeId: cls.narrativeIds[0] || null,
      };
    })
    .filter(Boolean);
}

function canonicalizeKeyword(rawWord) {
  const cleaned = String(rawWord || '').trim().replace(/^\$+/, '');
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  if (KEYWORD_ALIASES[upper]) return KEYWORD_ALIASES[upper];
  if (/[\u4e00-\u9fff]/.test(cleaned)) return cleaned;
  return null;
}

function extractHotKeywords(discussions = [], trendingCoins = []) {
  const counts = new Map();
  const bump = (canonical, weight = 1) => {
    if (!canonical) return;
    counts.set(canonical, (counts.get(canonical) || 0) + weight);
  };

  for (const c of trendingCoins) {
    if (c?.symbol) {
      bump(canonicalizeKeyword(c.symbol) || `$${String(c.symbol).toUpperCase()}`, 3);
    }
  }

  for (const d of discussions) {
    for (const tk of d.tickers || []) {
      if (tk && tk !== 'CRYPTO') {
        bump(canonicalizeKeyword(tk) || `$${tk}`, 2);
      }
    }
    const text = `${d.originalTitle || ''} ${d.title || ''}`;
    const enTokens = text.match(/\b[A-Za-z][A-Za-z0-9.-]{1,15}\b/g) || [];
    const seenPerDoc = new Set();
    for (const tok of enTokens) {
      const canonical = canonicalizeKeyword(tok);
      if (canonical && !seenPerDoc.has(canonical)) {
        seenPerDoc.add(canonical);
        bump(canonical, 1.5);
      }
    }
    for (const n of BUZZ_NARRATIVES) {
      for (const kw of n.keywords) {
        if (/[\u4e00-\u9fff]/.test(kw) && text.includes(kw) && !seenPerDoc.has(kw)) {
          seenPerDoc.add(kw);
          bump(kw, 1.5);
        }
      }
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([keyword, score]) => ({ keyword, score: Math.round(score) }));
}

/**
 * Normalize & rank all Crypto Buzz signals into structured narratives, breakout sub-sectors,
 * trending coins, clean hot keywords, and deduplicated crypto-relevant discussions.
 */
export function rankCryptoBuzz({
  discussions = [],
  cgTrendingCoins = [],
  cgCategories = [],
  cgTrendingCategories = [],
  binanceTickers = [],
  nowMs = Date.now(),
} = {}) {
  // Normalize Trending Coins from CoinGecko first so discussions can boost resonant coins
  const normalizedCoins = (Array.isArray(cgTrendingCoins) ? cgTrendingCoins : [])
    .slice(0, 12)
    .map((entry, idx) => {
      const item = entry?.item || entry || {};
      const symbol = String(item.symbol || '').toUpperCase();
      const name = String(item.name || symbol).trim();
      const change24h = Number(
        item?.data?.price_change_percentage_24h?.usd ?? item?.priceChange24h ?? NaN
      );
      const cls = classifyBuzzText(`${symbol} ${name}`);
      return {
        id: String(item.id || symbol || `coin-${idx}`),
        rank: Number(item.score ?? idx) + 1,
        symbol,
        name,
        marketCapRank: Number.isFinite(Number(item.market_cap_rank)) ? Number(item.market_cap_rank) : null,
        priceUsd: Number.isFinite(Number(item?.data?.price)) ? Number(item.data.price) : null,
        change24h: Number.isFinite(change24h) ? Number(change24h.toFixed(2)) : null,
        thumb: String(item.small || item.thumb || ''),
        narrativeIds: cls.narrativeIds,
      };
    })
    .filter((c) => c.symbol);

  const trendingSymbolSet = new Set(normalizedCoins.map((c) => c.symbol));
  const seenUrls = new Set();
  const seenTitles = new Set();
  const cleanDiscussions = [];

  for (const raw of discussions) {
    if (!raw) continue;
    const title = String(raw.title || raw.originalTitle || '').trim();
    const originalTitle = String(raw.originalTitle || title).trim();
    if (!title) continue;
    if (!isCryptoRelevant(`${title} ${originalTitle}`, raw.sourceType || 'global_media', raw.source || '')) continue;

    const url = String(raw.url || '').trim();
    const titleKey = originalTitle.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '').slice(0, 48);
    if (url && seenUrls.has(url)) continue;
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (url) seenUrls.add(url);
    if (titleKey) seenTitles.add(titleKey);

    const excerpt = String(raw.excerpt || '').trim();
    const topReplies = Array.isArray(raw.topReplies)
      ? raw.topReplies.map((r) => String(r || '').trim()).filter(Boolean).slice(0, 3)
      : [];
    const cls = classifyBuzzText(`${title} ${originalTitle} ${excerpt.slice(0, 180)}`);
    const publishedTs = Number(raw.publishedTs);
    const ageHours = Number.isFinite(publishedTs)
      ? Math.max(0.1, (nowMs - publishedTs) / 3600_000)
      : 12;
    const score = Math.max(0, Number(raw.upvotes || raw.score || 0));
    const comments = Math.max(0, Number(raw.comments || 0));
    const views = Math.max(0, Number(raw.views || 0));
    const author = String(raw.author || '').trim();
    const pushBadge = String(raw.pushBadge || '').trim();
    const viewsBadge = String(raw.viewsBadge || '').trim();
    const reachLabel = String(raw.reachLabel || '').trim();
    const srcName = raw.source || 'Crypto Feed';
    const viewBoost = views > 0 ? Math.min(26, Math.log10(views + 10) * 6.5) : 0;
    let communityBoost = 5;
    if (raw.sourceType === 'community') {
      if (MASS_CROWD_SOURCES.has(srcName)) communityBoost = 20;
      else if (NICHE_DEV_SOURCES.has(srcName)) communityBoost = 10;
      else communityBoost = 14;
    } else if (raw.sourceType === 'zh_media') {
      communityBoost = 8;
    }
    const engagementBoost = NICHE_DEV_SOURCES.has(srcName)
      ? Math.min(18, Math.sqrt(score + comments * 2) * 2.4)
      : Math.min(40, Math.sqrt(score + comments * 2) * 3 + viewBoost);
    const recencyBoost = Math.max(0, 32 - ageHours * 1.4);
    const trendingCoinHit = cls.tickers.some((tk) => trendingSymbolSet.has(tk)) ? 12 : 0;
    const narrativeBoost = cls.narrativeIds.length > 0 ? 6 : 0;
    const hotScore = Math.round(
      communityBoost + engagementBoost + recencyBoost + trendingCoinHit + narrativeBoost
    );

    const analysis = analyzeBuzzDiscussion({
      title,
      originalTitle,
      excerpt,
      topReplies,
      source: srcName,
      sourceType: raw.sourceType || 'global_media',
      narrativeIds: cls.narrativeIds,
      sentiment: cls.sentiment,
      tickers: cls.tickers,
    });

    cleanDiscussions.push({
      id: raw.id || `buzz-${cleanDiscussions.length}`,
      source: srcName,
      sourceType: raw.sourceType || 'global_media',
      title,
      originalTitle,
      excerpt,
      topReplies,
      analysis,
      url,
      publishedTs: Number.isFinite(publishedTs) ? publishedTs : nowMs,
      publishedAt: raw.publishedAt || '',
      author,
      pushBadge,
      views,
      viewsBadge,
      reachLabel,
      upvotes: score,
      comments,
      hotScore,
      narrativeIds: cls.narrativeIds,
      sentiment: cls.sentiment,
      tickers: cls.tickers,
    });
  }

  cleanDiscussions.sort((a, b) => {
    if (b.hotScore !== a.hotScore) return b.hotScore - a.hotScore;
    return b.publishedTs - a.publishedTs;
  });

  const cgStats = mapCoinGeckoCategoriesToNarratives(cgCategories, cgTrendingCategories);
  const bnStats = computeFallbackSectorStatsFromBinanceTickers(binanceTickers);
  const breakoutCategories = normalizeBreakoutCategories(cgTrendingCategories);

  const hotNarratives = BUZZ_NARRATIVES.map((n) => {
    const matchedPosts = cleanDiscussions.filter((d) => d.narrativeIds.includes(n.id));
    const matchedCoins = normalizedCoins.filter((c) => c.narrativeIds.includes(n.id));
    const cg = cgStats[n.id];
    const bn = bnStats[n.id];

    const change24hPct =
      cg?.avgChange24h !== null && cg?.avgChange24h !== undefined
        ? cg.avgChange24h
        : bn?.avgChange24h ?? null;
    const changeSource =
      cg?.avgChange24h !== null && cg?.avgChange24h !== undefined
        ? 'CoinGecko 賽道'
        : bn?.avgChange24h !== null && bn?.avgChange24h !== undefined
        ? 'Binance 領頭幣'
        : '輿情熱度推算';

    const engagementSum = matchedPosts.reduce(
      (s, p) => s + Math.min(200, p.upvotes + p.comments * 2),
      0
    );
    const mentionScore = matchedPosts.length * 10 + Math.min(22, engagementSum * 0.12);
    const coinTrendScore = matchedCoins.length * 11 + (cg?.isCgTrending ? 14 : 0);
    const momentumScore =
      change24hPct !== null ? Math.max(-6, Math.min(22, change24hPct * 2.5 + 8)) : 5;
    const rawBuzz = Math.max(4, mentionScore + coinTrendScore + momentumScore);
    const buzzScore = Math.max(8, Math.min(99, Math.round(100 * (1 - Math.exp(-rawBuzz / 62)))));

    const bullCount = matchedPosts.filter((p) => p.sentiment === '熱議偏多').length;
    const bearCount = matchedPosts.filter((p) => p.sentiment === '警覺偏空').length;
    const sentiment =
      bullCount > bearCount ? '熱議偏多' : bearCount > bullCount ? '警覺偏空' : '觀點交鋒';

    const tickerCounts = new Map();
    for (const p of matchedPosts) {
      for (const tk of p.tickers || []) {
        if (tk && tk !== 'CRYPTO') tickerCounts.set(tk, (tickerCounts.get(tk) || 0) + 1);
      }
    }
    const fallbackLeaders = n.binanceLeaders.map((s) => s.replace(/USDT$/, ''));
    const topTokens = Array.from(
      new Set([
        ...Array.from(tickerCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([tk]) => tk),
        ...matchedCoins.map((c) => c.symbol),
        ...fallbackLeaders,
      ])
    ).slice(0, 5);

    return {
      id: n.id,
      name: n.name,
      shortName: n.shortName,
      description: n.description,
      buzzScore,
      change24hPct,
      changeSource,
      mentionsCount: matchedPosts.length,
      trendingHits: matchedCoins.length + (cg?.isCgTrending ? 1 : 0),
      sentiment,
      topTokens,
      linkedPortfolio: n.linkedPortfolio,
      volume24hUsd: cg?.volume24hUsd || bn?.totalQuoteVolUsd || 0,
    };
  }).sort((a, b) => {
    if (b.buzzScore !== a.buzzScore) return b.buzzScore - a.buzzScore;
    return (b.change24hPct ?? -999) - (a.change24hPct ?? -999);
  });

  const hotKeywords = extractHotKeywords(cleanDiscussions, normalizedCoins);

  return {
    hotNarratives,
    breakoutCategories,
    trendingCoins: normalizedCoins.slice(0, 10),
    hotKeywords,
    discussions: cleanDiscussions.slice(0, 40),
  };
}

export function readCryptoBuzzCache(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    if (!storage) return null;
    const raw = storage.getItem(BUZZ_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.hotNarratives)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCryptoBuzzCache(
  payload,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  try {
    if (!storage || !payload || typeof payload !== 'object') return;
    storage.setItem(BUZZ_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}
