/**
 * Crypto Wealth Studio × Alpha123 (v17 精簡實戰版)
 * 核心策略參數、即時 API 備援快照與近戰事件節點
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-12-02 09:00 (UTC+8)',
  baselineDate: '2026/12/02',
  bearMarketDay: 422,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-12-02 09:00 (UTC+8)',
  statusNote:
    '今日 (2026-12-02) 未查獲 Binance 官方公告或公開索引的新幣上線／突發空投領取排程（確切台灣時間與積分門檻：Insufficient Data；alpha123.uk 即時排程須於 App 內核對）。已核實進行中活動節點（UTC+8）：1) KiiChain (KII) Alpha 交易競賽第二期於今日 12/02 21:00 截止結算（1,250,000 KII 獎池，前 2,000 名均分 625 KII）；2) River (RIVER) 第二期於 12/01 21:00–12/08 21:00 進行（168,000 RIVER 獎池，前 2,000 名均分 84 RIVER，前兩日享 2.0x 早鳥加成）；3) Concrete (CT) 第一期至 12/04 21:00 持續進行（834,000 CT 獎池，前 2,000 名均分 417 CT）；4) Pieverse (PIEVERSE) 第二期於 11/27 21:00–12/04 21:00 進行（前 2,000 名均分 36,000 PIEVERSE）。近期 Alpha 空投參考門檻約 250–256 分，先到先得領取約扣 15 分。',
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
    fallbackPrice: 60600.0,
    fallbackChange24h: 2.5,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1685.0,
    fallbackChange24h: 2.1,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.151,
    fallbackChange24h: 3.7,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.285,
    fallbackChange24h: 3.5,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.052,
    fallbackChange24h: -2.2,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 9.15,
    fallbackChange24h: 0.2,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'alpha-ct-pieverse-end',
    title: 'Alpha Concrete (CT)／Pieverse 本期截止',
    targetIso: '2026-12-04T21:00:00+08:00',
    level: 'Alpha 競賽結算節點',
    note: '今日 (12/02) 21:00 KII 第二期率先結算；12/04 21:00 迎 Concrete 第一期 (834,000 CT) 與 Pieverse 第二期截止；RIVER 第二期續行至 12/08 21:00。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: '11 月 ISM 製造業報 55.4（新訂單 56.9、就業 54.2、價格降至 70.2），但荷姆茲海峽水雷推升布蘭特原油飆近 $95、US 10Y 破 5.05%，NFP 將成決議前關鍵驗證。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: 'US 10Y 升破 5.05%–5.07%、DXY 走強至 104.71 且布蘭特原油飆近 $95，市場高度定價 12/9 偏鷹升息，決議前後嚴禁追高市價單。',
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
    publishedAt: '2026-12-02 08:15',
    tickers: ['$SPX', '$NDX', '$VIX'],
    sentiment: '中性偏多',
    title: '美股連三紅：12/1 S&P 500 收 7,404.20 (+0.81%)、Nasdaq 100 收 27,523.77 (+1.69%)，AI 與半導體續領漲；VIX 大降逾 11.7% 跌破 20 至 19.22，亞盤期指平盤整理',
    transmission: 'AI 與晶片族群支撐風險胃納連三日修復，但美債殖利率突破 5% 與油價急漲恐限制後續估值擴張空間。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Strait of Hormuz / Brent / WTI',
    publishedAt: '2026-12-02 07:45',
    tickers: ['$BRENT', '$WTI', '$OIL'],
    sentiment: '偏空',
    title: '中東荷姆茲海峽突發三艘油輪觸雷爆炸，布蘭特原油單日暴漲近 5% 收報 ~$94.79/桶（WTI 跳漲 4.87% 至 $86.41），逆轉 11 月部分跌幅並重燃能源通膨憂慮',
    transmission: '航運咽喉衝突令油價與通膨預期再度抬頭，12/9 FOMC 前央行轉鴿難度升高，嚴禁追高風險資產。',
  },
  {
    id: 'news-3',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'ISM / TradingEconomics / Investing.com',
    publishedAt: '2026-12-02 08:00',
    tickers: ['$US10Y', '$DXY', '$GOLD'],
    sentiment: '偏空',
    title: '美國 11 月 ISM 製造業 PMI 報 55.4% 優於預期（新訂單 56.9%、就業 54.2%，價格降至 70.2%）；US 10Y 殖利率正式衝破 5% 至 5.05%–5.07%，DXY 升至 104.71、黃金回落至 ~$3,605.31',
    transmission: '強製造業數據疊加 10Y 破 5% 與 DXY 創高，美元緊縮實質壓頂持續，維持深水接針與 0 槓桿紀律。',
  },
  {
    id: 'news-4',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue / The Defiant',
    publishedAt: '2026-12-02 08:30',
    tickers: ['$IBIT', '$ETHA', '$GBTC'],
    sentiment: '中性警戒',
    title: '11/30 美國現貨 BTC ETF 續流出 -$423.5M（11 月累計約 -$6.2B 創紀錄）、ETH ETF 連 10 流出 -$130.7M；12/1 初步統計 BTC ETF 轉為小幅淨流入 +$63.0M（IBIT/FBTC 待公布：Insufficient Data）',
    transmission: 'Grayscale 買盤雖令 12/1 初現止血訊號，仍須核對 IBIT 與 FBTC 終值確認機構贖回是否真正反轉。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'DeFiLlama / CoinMarketCap / Binance',
    publishedAt: '2026-12-02 08:50',
    tickers: ['$BTC', '$ETH', '$USDT'],
    sentiment: '中性警戒',
    title: '週三早盤 BTC 回升至 ~$60,600 (+2.5%)、ETH 測試 ~$1,685–$1,700 (+2.1%)，恐懼指數仍處極度恐慌 (12) 且 USDT 供給報 ~$173.11B；今晚 21:00 KII Alpha 二期截單',
    transmission: '熊市進入第 422 天，維持雙帳戶每日 $6.07 定投與 $926.07 U 深水限價單紀律，並追蹤 KII/RIVER/CT/PIEVERSE 競賽節點。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPY / SPX',
    value: '7,404.20',
    change: '+0.81% (亞盤期指約 +0.1%~+0.2%)',
    positive: true,
    note: '美股大盤風險偏好錨（即時由 /api/macro-live SPY 接管）',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'QQQ / NDX',
    value: '27,523.77',
    change: '+1.69% (亞盤期指整理約 -0.2%)',
    positive: true,
    note: '科技成長股與高 Beta 資產風險錨（即時由 QQQ 接管）',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '5.05%',
    change: '突破 5% 大關 (5.05%–5.07%)',
    positive: false,
    note: '無風險利率上限警戒線（即時由 ^TNX 接管）',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '104.71',
    change: '+0.34% 續創波段高',
    positive: false,
    note: '全球美元流動性寬緊錨（即時由 DX-Y.NYB 接管）',
  },
  {
    id: 'vix',
    name: 'VIX 恐慌指數',
    symbol: 'VIX',
    value: '19.22',
    change: '-11.74%~-12.5% (跌破 20 關口)',
    positive: true,
    note: '美股隱含波動率（即時由 ^VIX 接管）',
  },
  {
    id: 'gold',
    name: '黃金現貨/期貨',
    symbol: 'GOLD',
    value: '$3,605.31',
    change: '-0.60% (美債破 5% 壓抑金價)',
    positive: false,
    note: '抗通膨與避險資金流向（即時由 GC=F 接管）',
  },
];

export const ETF_AND_ONCHAIN = {
  fearGreedIndex: 12,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$173.11B',
  bearMarketDay: 422,
  bearCycleTotalAvgDays: 450,
};
