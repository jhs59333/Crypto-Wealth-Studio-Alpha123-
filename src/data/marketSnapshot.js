/**
 * Crypto Wealth Studio × Alpha123 (v17 精簡實戰版)
 * 核心策略參數、即時 API 備援快照與近戰事件節點
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-11-30 09:00 (UTC+8)',
  baselineDate: '2026/11/30',
  bearMarketDay: 420,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-11-30 09:00 (UTC+8)',
  statusNote:
    '今日 (2026-11-30) 未查獲 Binance 官方公告或公開索引的新幣上線／突發空投領取排程（確切台灣時間與積分門檻：Insufficient Data；alpha123.uk 受防護無法自動索引）。已核實最新活動節點：1) Binance Wallet 獎勵分發系統升級將於今日 2026-11-30 20:00 (UTC+8) 起逐步恢復 Alpha 競賽、Booster 與推薦獎勵領取，期間交易與積分累計正常；2) Concrete (CT) Alpha 交易競賽第一期（11/27 21:00–12/04 21:00 UTC+8，含 11/29 13:00–11/30 13:00 UTC+8 促銷窗口）持續進行；3) River (RIVER) 第一期至 12/01、KiiChain (KII) 第二期至 12/02 陸續結算（近期空投參考門檻約 250–253 分，領取扣 15 分）。',
  items: [],
};

export const COINS_CONFIG = [
  {
    symbol: 'BTC',
    pair: 'BTCUSDT',
    name: 'Bitcoin',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 59850.0,
    fallbackChange24h: -0.89,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1650.0,
    fallbackChange24h: -1.33,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.1445,
    fallbackChange24h: -0.6,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.276,
    fallbackChange24h: -4.39,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.0519,
    fallbackChange24h: 0.17,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 9.2,
    fallbackChange24h: 1.14,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'binance-wallet-upgrade-end',
    title: 'Binance Wallet 獎勵系統維護結束（恢復領獎）',
    targetIso: '2026-11-30T20:00:00+08:00',
    level: 'Alpha 獎勵恢復節點',
    note: '11/26 20:00 起進行獎勵分發升級，預計今日 11/30 20:00 (UTC+8) 逐步恢復 Alpha 競賽、Booster 與邀請獎勵領取；期間交易與積分累計正常。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: 'OPEC+ 11/29 將 2027 配額延至 2027/06/06 決議後布蘭特原油回測 ~$90.60，但 US 10Y 續高懸 4.94%–4.95%，NFP 將驗證勞動市場是否仍過熱。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: '市場高度定價 12/9 升息 25 bps（機率 95%–99%）且 DXY 站穩 104 關口，決議前後嚴禁追高市價單。',
  },
];

export const CORRIDOR_THRESHOLDS = {
  BTC: {
    low: 52650,
    high: 64500,
    lowLabel: '$52,650 深水接針',
    highLabel: '$64,500 右側止踏空',
  },
  ETH: {
    low: 1558,
    high: 1830,
    lowLabel: '$1,558 第一槍接針',
    highLabel: '$1,830 右側止踏空',
  },
};

export const PORTFOLIO_BASELINE = {
  asOf: '2026/11/25',
  binanceAvailableUsdt: 2286.0,
  binanceDailyDca: 6.07,
  okxDailyDca: 6.07,
  positions: {
    BTC: {
      held: 0.0147,
      avgPrice: 63000.0,
      target: 0.01959,
      progressPct: 75.04,
      note: '幣安主流底倉',
    },
    ETH: {
      held: 0.6305,
      avgPrice: 1804.99,
      target: 1.1103,
      progressPct: 56.79,
      note: '幣安主流底倉',
    },
    ADA: {
      held: 5674,
      avgPrice: 0.385,
      target: null,
      progressPct: null,
      note: '幣安長線底倉',
    },
  },
  deepWaterOrders: [
    {
      id: 'btc-deep-1',
      symbol: 'BTC',
      label: 'BTC 深水接針主單',
      limitPrice: 52650,
      qty: 0.00491,
      note: '補齊至 0.01961 顆目標區間',
    },
    {
      id: 'eth-deep-1',
      symbol: 'ETH',
      label: 'ETH 第 1 槍',
      limitPrice: 1558,
      qty: 0.2,
      note: '前波週線支撐上緣',
    },
    {
      id: 'eth-deep-2',
      symbol: 'ETH',
      label: 'ETH 第 2 槍',
      limitPrice: 1360,
      qty: 0.15,
      note: '恐慌插針中繼區',
    },
    {
      id: 'eth-deep-3',
      symbol: 'ETH',
      label: 'ETH 第 3 槍',
      limitPrice: 1160,
      qty: 0.131,
      note: '極端去槓桿底部針',
    },
  ],
};

export const FALLBACK_CROSS_MARKET_NEWS = [
  {
    id: 'news-1',
    category: 'tech',
    categoryLabel: '📈 美股科技',
    source: 'Investing.com / US Futures',
    publishedAt: '2026-11-30 08:15',
    tickers: ['$SPX', '$NDX', '$VIX'],
    sentiment: '中性偏多',
    title: '週一月底收官美股期指續揚：S&P 500 期指漲 +0.56% (~7,340)、Nasdaq 100 期指漲 +0.7%–0.8%，AI 與大型科技股領漲且 VIX 回落至 23.81–25.36',
    transmission: '美股月底機構再平衡前風險偏好維持韌性，但近月股幣表現明顯分歧，仍須觀察今晚美股開盤後對 BTC 的帶動或抽血效應。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'OPEC+ / TradingEconomics / KuCoin',
    publishedAt: '2026-11-30 07:30',
    tickers: ['$BRENT', '$OIL'],
    sentiment: '中性警戒',
    title: 'OPEC+ 11/29 部長會議將 2027 全面產量配額決議延後至 2027/06/06（伊拉克與哈薩克對產能評估存分歧），布蘭特原油期貨回落至 ~$90.60/桶 (-0.2%)',
    transmission: '油價自週末前 $95.44 高檔回吐有助暫緩二次能源通膨恐慌，惟 2027 供給過剩與產能談判不確定性仍將牽動波動。',
  },
  {
    id: 'news-3',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'TradingEconomics / Investing / CME FedWatch',
    publishedAt: '2026-11-30 08:00',
    tickers: ['$US10Y', '$DXY', '$GOLD'],
    sentiment: '偏空',
    title: 'US 10Y 殖利率續守 4.94%–4.95% 高檔、DXY 穩於 103.90–104.05，12/9 FOMC 升息 25 bps 機率定價 95%–99%；黃金期貨週漲逾 3% 走高至 ~$3,675–$3,704',
    transmission: '12/9 升息幾乎完全定價且 10 年期美債逼近 5%，高利率天花板持續壓抑無息加密資產估值，週一嚴禁追高市價單。',
  },
  {
    id: 'news-4',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue / BusinessKorea',
    publishedAt: '2026-11-30 08:30',
    tickers: ['$IBIT', '$ETHA', '$FBTC'],
    sentiment: '偏空',
    title: '11 月美國現貨 BTC ETF 累計淨流出突破 -$5.7B 創 2024 年上市來單月新紀錄（11/27 單日 -$389.0M、IBIT -$327.2M 連 8 流出）；ETH ETF 亦流出 -$69.4M',
    transmission: '機構月結贖回潮創歷史之最，須待今晚 (11/30) 美股開盤與 12 月初建倉買盤是否回流，接單續守 4 筆深水限價單。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'CoinMarketCap / DeFiLlama / Bitcoin.com',
    publishedAt: '2026-11-30 08:50',
    tickers: ['$BTC', '$ETH', '$USDT'],
    sentiment: '中性警戒',
    title: '週一亞洲早盤 BTC 震盪於 ~$59,300–$60,000 (-0.89%)、ETH 報 ~$1,650 (-1.33%)，恐懼指數連 17 日極度恐慌 (10–11) 且 USDT 供給縮至 ~$173.5B–$174.9B',
    transmission: '熊市第 420 天疊加穩定幣收縮與月底結算波動，維持雙帳戶每日 $6.07 定投與 $926.07 U 深水接針紀律，靜待 20:00 幣安錢包恢復領獎。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPY / SPX',
    value: '7,297.49',
    change: '期指 +0.56% (~7,340)',
    positive: true,
    note: '美股大盤風險偏好錨（即時由 /api/macro-live SPY 接管）',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'QQQ / NDX',
    value: '26,204.92',
    change: '期指 +0.7%–0.8%',
    positive: true,
    note: '科技成長股與高 Beta 資產風險錨（即時由 QQQ 接管）',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '4.94%',
    change: '4.94%–4.95% 高檔',
    positive: false,
    note: '無風險利率上限警戒線（即時由 ^TNX 接管）',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '103.99',
    change: '103.90–104.05',
    positive: false,
    note: '全球美元流動性寬緊錨（即時由 DX-Y.NYB 接管）',
  },
  {
    id: 'vix',
    name: 'VIX 恐慌指數',
    symbol: 'VIX',
    value: '24.65',
    change: '23.81–25.36',
    positive: false,
    note: '美股隱含波動率（即時由 ^VIX 接管）',
  },
  {
    id: 'gold',
    name: '黃金現貨/期貨',
    symbol: 'GOLD',
    value: '$3,675.00',
    change: '週線 +3% (~$3,675–$3,704)',
    positive: true,
    note: '抗通膨與避險資金流向（即時由 GC=F 接管）',
  },
];

export const ETF_AND_ONCHAIN = {
  fearGreedIndex: 11,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$173.5B',
  bearMarketDay: 420,
  bearCycleTotalAvgDays: 450,
};
