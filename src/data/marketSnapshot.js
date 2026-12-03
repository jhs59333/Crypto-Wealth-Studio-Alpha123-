/**
 * Crypto Wealth Studio × Alpha123 (v17 精簡實戰版)
 * 核心策略參數、即時 API 備援快照與近戰事件節點
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-12-03 09:00 (UTC+8)',
  baselineDate: '2026/12/03',
  bearMarketDay: 423,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-12-03 09:00 (UTC+8)',
  statusNote:
    '今日 (2026-12-03) 未查獲 Binance 官方公告或公開索引的新幣上線／突發積分空投領取排程（確切台灣時間與積分門檻：Insufficient Data；alpha123.uk 即時排程須於 App 內核對）。已核實最新活動節點（UTC+8）：1) 新開賽：Doppler Finance (XDP) Alpha 交易競賽第一期於 12/02 21:00–12/09 21:00 進行（總獎池等值 $200,000，每期前 2,000 名均分 7,694,000 XDP 即每人 3,847 XDP；今 12/03 尚處前兩日 Early Bird 2.0x 加成＋Rising Trader 1.2x 加成，第二期 12/09 21:00–12/16 21:00）；2) Concrete (CT) 第一期至 12/04 21:00 截止（834,000 CT 獎池，第二期 12/04 21:00–12/11 21:00）；3) Pieverse (PIEVERSE) 第二期至 12/04 21:00 截止（預計 12/18 開放領取）；4) River (RIVER) 第二期續行至 12/08 21:00；5) 主板現貨：Monad (MON) 已於 12/02 18:00 上線現貨（Seed Tag）。近期 Alpha 先到先得空投參考門檻約 250 分（領取扣 15 分），回溯空投曾採 200 分基準。',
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
    fallbackPrice: 59300.0,
    fallbackChange24h: -2.2,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1652.0,
    fallbackChange24h: -2.0,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.146,
    fallbackChange24h: -2.0,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.28,
    fallbackChange24h: -2.1,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.05,
    fallbackChange24h: -3.3,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 8.94,
    fallbackChange24h: -2.3,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'us-claims-ism-svc',
    title: '美國初領失業金／11 月 ISM 服務業 PMI',
    targetIso: '2026-12-03T21:30:00+08:00',
    level: '一級就業與服務業數據',
    note: '昨晚 11 月 ADP 僅增 7.6 萬人微低於預期 (~8 萬)；今晚 21:30 公布初領失業金、23:00 迎 ISM 服務業 PMI，檢驗 US 10Y 是否續守 5.07% 上方。',
  },
  {
    id: 'alpha-ct-pieverse-end',
    title: 'Alpha Concrete (CT)／Pieverse 本期截止',
    targetIso: '2026-12-04T21:00:00+08:00',
    level: 'Alpha 競賽結算節點',
    note: '新開賽 XDP 第一期今日 (12/03) 最後一日享 2.0x 早鳥加成；12/04 21:00 迎 CT 第一期 (834,000 CT) 與 Pieverse 二期截止；RIVER 二期續行至 12/08 21:00。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: 'ADP 僅 +7.6 萬人但荷姆茲海峽水雷推升布蘭特原油站上 $95、US 10Y 守 5.07%–5.08% 且 DXY 處 104.73，NFP 將成 12/9 FOMC 前最終定價驗證。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: 'US 10Y 穩站 5.07%–5.08%、DXY 近 20 個月高位 104.73 且原油突破 $95，市場高度警戒偏鷹政策路徑，決議前後嚴禁追高市價單。',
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
    publishedAt: '2026-12-03 08:15',
    tickers: ['$SPX', '$NDX', '$CRM'],
    sentiment: '偏空',
    title: '科技回吐與盤後震盪：12/2 S&P 500 微跌 0.04% 收 7,401.26、Nasdaq 100 跌 0.57% 至 27,369.97（道瓊連七紅漲 0.63%）；NVDA 跌 3% 至 $151.72，Salesforce (CRM) Q4 財測疲弱盤後重挫逾 10% 拖累亞盤納指期指走低 ~0.5%–0.7%',
    transmission: 'AI 晶片監管雜音與軟體財測下修壓抑納指期指，風險胃納轉弱下切勿於加密反彈時追價。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'ADP / Strait of Hormuz / Brent',
    publishedAt: '2026-12-03 07:45',
    tickers: ['$BRENT', '$WTI', '$ADP'],
    sentiment: '偏空',
    title: '11 月 ADP 私營就業僅增 7.6 萬人（低於預期 ~8 萬，10 月下修至 6.7 萬），但荷姆茲海峽水雷衝突持續推升布蘭特原油站上 $95 關口（WTI 漲 0.7% 收 $86.99），通膨預期難退',
    transmission: '就業溫和降溫被能源地緣溢價抵銷，今晚 (12/03) 初領失業金與 ISM 服務業 PMI 將左右 12/9 FOMC 前預期。',
  },
  {
    id: 'news-3',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Investing.com / TradingEconomics',
    publishedAt: '2026-12-03 08:00',
    tickers: ['$US10Y', '$DXY', '$GOLD'],
    sentiment: '偏空',
    title: 'US 10Y 殖利率續守 5% 上方報 5.07%–5.08%，DXY 美元指數高檔盤堅於 104.73（近 20 個月高位），VIX 回落至 18.27；黃金盤中 V 型反彈回升至 $3,608–$3,645 區間',
    transmission: '長端美債殖利率與強美元實質壓頂風險資產，維持 $926.07 U 分層深水限價單與 0 槓桿紀律。',
  },
  {
    id: 'news-4',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue / CryptoTicker',
    publishedAt: '2026-12-03 08:30',
    tickers: ['$IBIT', '$ETHA', '$FBTC'],
    sentiment: '偏空',
    title: '12/1 美國現貨 BTC ETF 終值逆轉為淨流出 -$314.4M（連 10 日失血，IBIT 單日大舉流出 -$398.4M 抵銷 GBTC +$41.9M 與 FBTC +$21.0M）、ETH ETF 連 12 流出 -$498.7K；12/2 ETF 終值待公布 (Insufficient Data)',
    transmission: 'IBIT 龐大贖回再度壓垮 BTC 止血預期，機構未出現連續淨回流前嚴守深水接針防線。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'DeFiLlama / CoinGlass / Binance',
    publishedAt: '2026-12-03 08:50',
    tickers: ['$BTC', '$ETH', '$USDT'],
    sentiment: '中性警戒',
    title: '週四早盤 BTC 跌破 $60k 回測 ~$58,950–$59,750、ETH 回落 ~$1,645–$1,665，恐懼指數處 10–12（極度恐慌），USDT 供給報 ~$173.16B；幣安 Alpha 新開 XDP 交易賽（今 12/03 尚享 2.0x 早鳥加成）',
    transmission: '熊市進入第 423 天，維持雙帳戶每日 $6.07 定投與 4 筆深水限價單不動，並留意 XDP/CT/Pieverse/RIVER 競賽時程。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPY / SPX',
    value: '7,401.26',
    change: '-0.04% (亞盤期指約 -0.2%~-0.5%)',
    positive: false,
    note: '美股大盤風險偏好錨（即時由 /api/macro-live SPY 接管）',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'QQQ / NDX',
    value: '27,369.97',
    change: '-0.57% (亞盤期指約 -0.5%~-0.7%)',
    positive: false,
    note: '科技成長股與高 Beta 資產風險錨（即時由 QQQ 接管）',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '5.07%',
    change: '續守 5% 上方 (5.07%–5.08%)',
    positive: false,
    note: '無風險利率上限警戒線（即時由 ^TNX 接管）',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '104.73',
    change: '近 20 個月高位高檔盤堅',
    positive: false,
    note: '全球美元流動性寬緊錨（即時由 DX-Y.NYB 接管）',
  },
  {
    id: 'vix',
    name: 'VIX 恐慌指數',
    symbol: 'VIX',
    value: '18.27',
    change: '-5.1% (自 19.26 回落至 18.27)',
    positive: true,
    note: '美股隱含波動率（即時由 ^VIX 接管）',
  },
  {
    id: 'gold',
    name: '黃金現貨/期貨',
    symbol: 'GOLD',
    value: '$3,645.00',
    change: 'V 型回升 (盤中區間 $3,608–$3,645)',
    positive: true,
    note: '抗通膨與避險資金流向（即時由 GC=F 接管）',
  },
];

export const ETF_AND_ONCHAIN = {
  fearGreedIndex: 11,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$173.16B',
  bearMarketDay: 423,
  bearCycleTotalAvgDays: 450,
};
