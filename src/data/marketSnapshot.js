/**
 * Crypto Wealth Studio × Alpha123 (v17 精簡實戰版)
 * 核心策略參數、即時 API 備援快照與近戰事件節點
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-12-01 09:00 (UTC+8)',
  baselineDate: '2026/12/01',
  bearMarketDay: 421,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-12-01 09:00 (UTC+8)',
  statusNote:
    '今日 (2026-12-01) 未查獲 Binance 官方公告或公開索引的新幣上線／突發空投領取排程（確切台灣時間與積分門檻：Insufficient Data；alpha123.uk 即時排程須於 App 內核對）。已核實最新活動節點（UTC+8）：1) River (RIVER) Alpha 交易競賽第一期於今日 12/01 21:00 截止結算，第二期隨即於 12/01 21:00–12/08 21:00 開跑（168,000 RIVER 獎池）；2) KiiChain (KII) 第二期至 12/02 21:00 截止（1,250,000 KII 獎池，前 2,000 名均分 625 KII）；3) Concrete (CT) 第一期至 12/04 21:00 持續進行（第二期 12/04 21:00–12/11 21:00）；4) 平台主線：Binance $2.4M 團隊/個人交易大賽於今日 08:00 開賽，bStocks 現貨交易對（騰訊、Minimax、Z.AI）於今日 13:00 上線（近期 Alpha 空投參考門檻約 200–253 分，先到先得領取約扣 15 分）。',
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
    fallbackPrice: 59968.0,
    fallbackChange24h: 1.52,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1663.0,
    fallbackChange24h: -0.45,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.146,
    fallbackChange24h: 1.04,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.279,
    fallbackChange24h: -2.15,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.051,
    fallbackChange24h: 0.12,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 9.2,
    fallbackChange24h: -0.65,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'us-ism-mfg-nov',
    title: '美國 11 月 ISM 製造業 PMI',
    targetIso: '2026-12-01T23:00:00+08:00',
    level: '一級製造業數據',
    note: '中國 11 月官方製造業 PMI 微升至 49.4 仍處收縮區間；今晚聚焦美國 11 月 ISM 製造業（前值 55.5）與價格分項是否續強。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: '布蘭特原油回落至 ~$90.44（11 月重挫約 18%–19%），但 US 10Y 續守 4.94%–4.97% 且 DXY 站上 104.44，NFP 將驗證勞動市場韌性。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: '市場高度定價 12/9 升息 25 bps 至 4.00%–4.25%（近完全定價）且 DXY 創波段高 104.44，決議前後嚴禁追高市價單。',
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
    source: 'US Market Close / Futures',
    publishedAt: '2026-12-01 08:15',
    tickers: ['$SPX', '$NDX', '$VIX'],
    sentiment: '中性偏多',
    title: '美股 11 月收官科技領彈：S&P 500 收 7,344.73 (+0.65%、月線 -3.1%)、Nasdaq 100 收 27,065.43 (+1.27%)；VIX 大降 7.8% 至 21.96，週二早盤期指小漲 +0.21%',
    transmission: 'AI 與半導體族群帶動美股連二日反彈，但 11 月整月仍寫下 3 月以來最差月線表現；風險偏好回暖能否外溢至加密仍待觀察。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'NBS / TradingEconomics / Oil',
    publishedAt: '2026-12-01 07:45',
    tickers: ['$BRENT', '$CNPMI', '$ISM'],
    sentiment: '中性警戒',
    title: '中國 11 月官方製造業 PMI 微升至 49.4（前值 49.3，仍連月低於榮枯線），布蘭特原油續壓於 ~$90.44 (-18%~19% 月跌)；今晚迎美國 11 月 ISM 製造業數據',
    transmission: '油價月線大幅修正緩和能源通膨風險，但亞洲需求偏弱使資金持續集中美元與高確定性資產，留意今晚 23:00 美國 ISM 數據波動。',
  },
  {
    id: 'news-3',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Investing.com / CME / Mining.com',
    publishedAt: '2026-12-01 08:00',
    tickers: ['$US10Y', '$DXY', '$GOLD'],
    sentiment: '偏空',
    title: 'DXY 強勢攀抵波段高 104.44、US 10Y 殖利率續守 4.94%–4.97% 高檔逼近 5%，市場幾乎完全定價 12/9 升息 25 bps 至 4.00%–4.25%；黃金回測整理 ~$3,629–$3,638',
    transmission: '強美元與近 5% 美債實質壓頂持續限制加密資產估值空間，12/4 NFP 與 12/9 FOMC 前嚴禁追高市價單。',
  },
  {
    id: 'news-4',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue / BigGo',
    publishedAt: '2026-12-01 08:30',
    tickers: ['$IBIT', '$ETHA', '$FBTC'],
    sentiment: '偏空',
    title: '11 月美國現貨 BTC ETF 累計淨流出約 -$5.78B 創歷史最差單月紀錄（IBIT 單月 -$4.83B 佔比逾 83%）；11/30 單日結算明細待公布 (Insufficient Data)',
    transmission: '機構月結去風險賣壓雖暫告一段落，仍須觀察 12 月初資金是否停止淨贖回並回流，4 筆深水接針掛單維持不動。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'DeFiLlama / CoinMarketCap / Binance',
    publishedAt: '2026-12-01 08:50',
    tickers: ['$BTC', '$ETH', '$USDT'],
    sentiment: '中性警戒',
    title: '週二早盤 BTC 震盪於 ~$59,968、ETH 報 ~$1,663，恐懼指數仍處極度恐慌 (9–12 / 11) 且 USDT 供給維持 ~$173.5B；RIVER Alpha 競賽第一期今晚 21:00 結算',
    transmission: '熊市進入第 421 天，維持雙帳戶每日 $6.07 定投與 $926.07 U 深水限價單紀律，並追蹤 RIVER 第二期與 KII/CT 競賽節點。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPY / SPX',
    value: '7,344.73',
    change: '+0.65% (期指 ~7,367 +0.21%)',
    positive: true,
    note: '美股大盤風險偏好錨（即時由 /api/macro-live SPY 接管）',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'QQQ / NDX',
    value: '27,065.43',
    change: '+1.27% (期指 ~27,125 +0.18%)',
    positive: true,
    note: '科技成長股與高 Beta 資產風險錨（即時由 QQQ 接管）',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '4.95%',
    change: '4.94%–4.97% 高檔逼近 5%',
    positive: false,
    note: '無風險利率上限警戒線（即時由 ^TNX 接管）',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '104.44',
    change: '多月波段高 (104.40–104.53)',
    positive: false,
    note: '全球美元流動性寬緊錨（即時由 DX-Y.NYB 接管）',
  },
  {
    id: 'vix',
    name: 'VIX 恐慌指數',
    symbol: 'VIX',
    value: '21.96',
    change: '-7.8% (回落至 21.40–21.96)',
    positive: true,
    note: '美股隱含波動率（即時由 ^VIX 接管）',
  },
  {
    id: 'gold',
    name: '黃金現貨/期貨',
    symbol: 'GOLD',
    value: '$3,637.70',
    change: '現貨 ~$3,629–$3,637 高檔整理',
    positive: false,
    note: '抗通膨與避險資金流向（即時由 GC=F 接管）',
  },
];

export const ETF_AND_ONCHAIN = {
  fearGreedIndex: 11,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$173.5B',
  bearMarketDay: 421,
  bearCycleTotalAvgDays: 450,
};
