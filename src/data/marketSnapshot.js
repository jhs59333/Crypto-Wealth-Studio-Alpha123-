/**
 * Crypto Wealth Studio × Alpha123 (v17 旗艦整合版)
 * 每日 09:00 自動更新唯一資料入口：src/data/marketSnapshot.js
 * 嚴格遵守 Evidence First 原則：無確鑿來源之即時欄位標記為 "Insufficient Data"
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-11-26 10:40 (UTC+8)',
  baselineDate: '2026/11/25',
  bearMarketDay: 416,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-11-26 18:40 (UTC+8)',
  statusNote:
    '已移除年份混雜的舊文章資料。目前官方尚未透過搜尋索引公開確切的未來幾點開搶排程，已全面啟用上方「鏈上地址空投雷達（0x93dE / 0xC739 / 0x6aba）」即時讀取真實轉帳與未開盤新幣異動。',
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
    fallbackPrice: 60750.0,
    fallbackChange24h: 2.3,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1700.0,
    fallbackChange24h: 2.25,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.148,
    fallbackChange24h: 3.0,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.282,
    fallbackChange24h: 2.7,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.053,
    fallbackChange24h: 6.0,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 9.2,
    fallbackChange24h: 3.05,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'us-thanksgiving-thin-liq',
    title: '美股感恩節全天休市（薄流動性警戒）',
    targetIso: '2026-11-26T22:30:00+08:00',
    level: '二級流動性警戒',
    note: '11/26 美股與現貨 ETF 全天休市、11/27 半日市，亞歐盤易出現插針掃止損行情，適合深水限價單伏擊。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: 'Core PCE 升至 3.3% 且初領失業金僅 18.9 萬人後，NFP 將驗證勞動市場是否仍過熱。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: 'CME FedWatch 對升息 25 bps 定價已達 ~96%–99%，決議前後嚴禁追高市價單。',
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

export const DEFAULT_DISCIPLINE_TASKS = [
  {
    id: 'task-orders',
    text: '解除當前委託 (0) 並依序掛上 4 筆深水限價單 ($926.07 U)',
    checked: false,
  },
  {
    id: 'task-bnb',
    text: '確認幣安現貨開啟 BNB 抵扣手續費（降低磨損與吃單成本）',
    checked: false,
  },
  {
    id: 'task-no-market',
    text: 'PCE / FOMC 數據當晚絕不追市價，只等掛單被動成交',
    checked: false,
  },
  {
    id: 'task-dca-split',
    text: '核對雙帳戶定投：幣安主流組 $6.07/天 + OKX RWA 鐵三角 $6.07/天',
    checked: false,
  },
];

export const FALLBACK_CROSS_MARKET_NEWS = [
  {
    id: 'news-1',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'BEA / CME FedWatch',
    publishedAt: '2026-11-26 09:30',
    tickers: ['$PCE', '$US10Y', '$DXY'],
    sentiment: '偏空',
    title: '10 月核心 PCE 升至 3.3% 且 Q3 GDP 上修至 4.3%，12/9 FOMC 升息 25 bps 機率飆至 96%–99%',
    transmission: '緊縮定價幾乎打滿並將 US 10Y 推升至 4.85% 高檔，風險資產上行空間受限，耐心等深水掛單接針。',
  },
  {
    id: 'news-2',
    category: 'tech',
    categoryLabel: '📈 美股科技',
    source: 'Market Close / Tech',
    publishedAt: '2026-11-26 06:15',
    tickers: ['$SPX', '$NDX', '$NVDA'],
    sentiment: '偏空',
    title: 'AI 資本支出回報疑慮拖累半導體股，Nasdaq 100 跌 0.64%、S&P 500 收 7,182.78 連日承壓',
    transmission: 'BTC 與 SPX 30 日相關係數高達 0.80–0.87，科技股走弱使加密市場同步面臨去槓桿風險。',
  },
  {
    id: 'news-3',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue',
    publishedAt: '2026-11-26 08:20',
    tickers: ['$IBIT', '$ETHA', '$BTC'],
    sentiment: '偏空',
    title: '現貨 BTC ETF 11 月淨流出突破 $4.71B 歷史紀錄（11/24 再失血 $231.56M），ETH ETF 連 8 日淨流出',
    transmission: '機構透過 ETF 持續撤資且 11/25 T+1 數據待公布，買盤承接薄弱期間絕不在右側盲目追多。',
  },
  {
    id: 'news-4',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Commodities / FX',
    publishedAt: '2026-11-26 07:10',
    tickers: ['$BRENT', '$XAU', '$OIL'],
    sentiment: '中性警戒',
    title: '布蘭特原油勁揚 3.5% 至 $94.61/桶推升二次通膨擔憂，現貨黃金急挫跌破 $3,500 關口',
    transmission: '高油價＋強美元 (DXY 103.78) 擠壓全球流動性，感恩節休市薄訂單簿放大加密下殺插針機率。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'CryptoQuant / Alternative.me',
    publishedAt: '2026-11-26 08:50',
    tickers: ['$USDT', '$ETH', '$ONDO'],
    sentiment: '偏空',
    title: 'USDT 近 60 日市值縮水 $8.83B 至 ~$175B，恐懼與貪婪指數陷 9–12 極度恐慌且熊市進入第 416 天',
    transmission: '穩定幣乾粉收縮代表僅能靠存量資金博弈，維持 $1,359.93 U 預備金延續 224 天定投最為關鍵。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPX',
    value: '7,182.78',
    change: '-0.25%',
    positive: false,
    note: '11/25 收跌 18.31 點；感恩節前科技與總經雙重承壓',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'NDX',
    value: '26,046.90',
    change: '-0.64%',
    positive: false,
    note: '11/25 收跌；AI 資本支出回報疑慮壓抑晶片類股',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '4.85%',
    change: '-6 bps',
    positive: true,
    note: '11/25 回落至 ~4.845%–4.85%，但仍處近高檔壓抑風險資產',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '103.78',
    change: '-0.10%',
    positive: true,
    note: '11/25 維持 ~103.71–103.86 近數月高檔區間整理',
  },
  {
    id: 'brent',
    name: '布蘭特原油',
    symbol: 'BRENT',
    value: '$94.61',
    change: '+3.50%',
    positive: false,
    note: '11/25 單日大漲 +$3.21，加重能源與 Headline 通膨隱憂',
  },
  {
    id: 'coupling',
    name: '股幣聯動狀態',
    symbol: 'CORR-30D',
    value: '高度正相關 (~0.84)',
    change: '同步承壓',
    positive: false,
    note: 'BTC 與 SPX 相關係數升至 0.80–0.87，加密展現更高 Beta 下跌彈性',
  },
];

export const US_STOCK_HEADLINES = [
  {
    time: '06:15',
    ticker: 'SPX / NDX / NVDA',
    headline: '美股感恩節前 11/25 收黑：S&P 500 報 7,182.78 (-0.25%)、Nasdaq 100 報 26,046.90 (-0.64%)，Nvidia、AMD、Micron 領跌半導體板塊。',
    impact: '股幣 30D 相關性飆至 0.80–0.87，AI 估值修正直接傳導至 BTC 與 ETH 風險偏好。',
  },
  {
    time: '04:30',
    ticker: 'PCE / GDP / FOMC',
    headline: '10 月核心 PCE 年增加速至 3.3%、Q3 GDP 修正值跳升至 4.3%，CME FedWatch 對 12/9 升息 25 bps 定價達 96%–99%。',
    impact: '利率預期明顯轉鷹，無風險殖利率維持 4.85% 附近壓抑加密長線買盤，利於深水掛單耐心等待。',
  },
  {
    time: '03:20',
    ticker: 'BRENT / XAU / ETF',
    headline: '布蘭特原油跳漲 3.5% 至 $94.61/桶，現貨黃金遭強勁 GDP 與升息預期砸破 $3,500 至 ~$3,450；11/26 美股感恩節休市。',
    impact: '黃金大跌顯示跨資產去槓桿與流動性緊縮，假日休市薄深度下須提防 BTC/ETH 急針波動。',
  },
];

export const TIMELINE_CATALYSTS = [
  {
    date: '11/26 (四)',
    window: '今日全天',
    title: '美國感恩節美股／美債休市（無現貨 ETF 交易）',
    alertLevel: '薄流動性警戒',
    isHighAlert: true,
    detail: '美股與現貨 ETF 全天休市，亞歐盤訂單簿深度薄弱，極易出現清算插針觸及接針掛單。',
  },
  {
    date: '11/27 (五)',
    window: '半日市 (美東 13:00 收盤)',
    title: '感恩節翌日美股提前收盤 ＋ 月底機構部位調整',
    alertLevel: '薄流動性警戒',
    isHighAlert: true,
    detail: '美股半日市成交量偏低，且面臨 11 月底最後交易日再平衡與 ETF T+1 補結算。',
  },
  {
    date: '12/01 & 12/03',
    window: '23:00 UTC+8',
    title: '美國 11 月 ISM 製造業 PMI (12/1) & 服務業 PMI (12/3)',
    alertLevel: '二級關注',
    isHighAlert: false,
    detail: '驗證美國 4.3% 高成長動能是否延續至 11 月底，以及價格分項通膨壓力。',
  },
  {
    date: '12/04 (五)',
    window: '21:30 UTC+8',
    title: '美國 11 月非農就業報告 (NFP) 與失業率',
    alertLevel: '一級警戒事件',
    isHighAlert: true,
    detail: '初領失業金僅 18.9 萬人創近數十年低檔後，NFP 將是 12/9 FOMC 前最後關鍵就業拼圖。',
  },
  {
    date: '12/09–10',
    window: '03:00 UTC+8',
    title: 'FOMC 利率決議 ＋ 經濟預測摘要 (SEP 點陣圖)',
    alertLevel: '一級警戒事件',
    isHighAlert: true,
    detail: '市場已高度定價升息 25 bps，焦點將轉向主席記者會與 2027 年利率路徑點陣圖指引。',
  },
];

export const ETF_AND_ONCHAIN = {
  btcEtfNovFlow: '<-$5.16B (破歷史單月紀錄)',
  btcEtfLatestDay: '-$453.0M (11/25；連 7 日淨流出)',
  ethEtfNovFlow: '<-$1.57B (本輪修正累計)',
  ethEtfLatestDay: '-$68.5M (11/25；連 9 日淨流出)',
  fearGreedIndex: 11,
  fearGreedLabel: '極度恐慌 (Extreme Fear, 區間 9–12)',
  usdtSupply: '$175.0B (60日 -$8.83B)',
  cexNetFlow7d: 'Insufficient Data (無精確7D統計)',
  bearMarketDay: 416,
  bearCycleTotalAvgDays: 450,
  btcDrawdownFromAth: '-51.8% (距 ~$126k ATH)',
  ethDrawdownFromAth: '-65.7% (距 ~$4,950 ATH)',
};

export const ETF_DAILY_FLOW_TABLE = {
  updatedAt: '2026-11-26 18:50 (UTC+8)',
  source: 'Farside Investors / KuCoin / TokenPost / CoinPerps',
  btc: [
    {
      date: '2026-11-26 (四)',
      totalM: null,
      ibitM: null,
      fbtcM: null,
      grayscaleM: null,
      status: '休市',
      note: '美國感恩節休市（無現貨 ETF 交易）',
    },
    {
      date: '2026-11-25 (三)',
      totalM: -453.0,
      ibitM: -329.7,
      fbtcM: -6.5,
      grayscaleM: -74.0,
      status: '交易日',
      note: 'BTC Mini -$60.1M / GBTC -$13.9M / BITB -$18.2M / ARKB -$14.9M / HODL -$9.7M',
    },
    {
      date: '2026-11-24 (二)',
      totalM: -231.5,
      ibitM: -175.3,
      fbtcM: -44.0,
      grayscaleM: 4.0,
      status: '交易日',
      note: 'ARKB -$15.8M / BITB -$10.3M / EZBC +$6.9M / MSBT +$3.1M',
    },
    {
      date: '2026-11-23 (一)',
      totalM: -569.7,
      ibitM: -509.3,
      fbtcM: 13.3,
      grayscaleM: -61.1,
      status: '交易日',
      note: 'BITB -$12.6M；FBTC 逆勢小幅淨流入',
    },
    {
      date: '2026-11-20 (五)',
      totalM: -669.2,
      ibitM: -544.7,
      fbtcM: -72.4,
      grayscaleM: null,
      status: '交易日',
      note: 'IBIT 單日大額贖回主導；其餘發行商細項合計 -$52.1M',
    },
  ],
  eth: [
    {
      date: '2026-11-26 (四)',
      totalM: null,
      ethaM: null,
      fethM: null,
      etheM: null,
      status: '休市',
      note: '美國感恩節休市（無現貨 ETF 交易）',
    },
    {
      date: '2026-11-25 (三)',
      totalM: -68.5,
      ethaM: -68.5,
      fethM: 0.0,
      etheM: 0.0,
      status: '交易日',
      note: '當日淨流出全數來自貝萊德 ETHA，其餘產品為 $0',
    },
    {
      date: '2026-11-24 (二)',
      totalM: -64.1,
      ethaM: -37.8,
      fethM: 3.3,
      etheM: -3.8,
      status: '交易日',
      note: 'FETH 小幅淨流入 +$3.3M，其餘淨變動合計 -$25.8M',
    },
    {
      date: '2026-11-23 (一)',
      totalM: -85.0,
      ethaM: -90.5,
      fethM: 5.6,
      etheM: 0.0,
      status: '交易日',
      note: 'ETHA 領跌贖回 -$90.54M，FETH 淨流入 +$5.58M',
    },
    {
      date: '2026-11-20 (五)',
      totalM: -97.3,
      ethaM: -60.8,
      fethM: -15.9,
      etheM: -4.5,
      status: '交易日',
      note: 'Grayscale Mini -$8.7M / Bitwise -$7.4M',
    },
  ],
};

export const MACRO_CHECKLIST_10 = [
  { id: 1, metric: 'CPI / PCE 通膨', status: 'Verified', value: '10月 Headline PCE 3.8%、Core PCE 3.3%（高於預期 3.1%–3.2%，黏性升溫）' },
  { id: 2, metric: 'GDP / PMI 景氣', status: 'Verified', value: 'Q3 GDP 修正值上調至 4.3%（大幅高於預期 3.5%）；11月 ISM PMI 12/1 公布' },
  { id: 3, metric: '就業數據 (NFP / 初領失業金)', status: 'Verified', value: '11/21 當週初領失業金降至 189,000（低於預期 200k）；11月 NFP 12/4 公布' },
  { id: 4, metric: '零售銷售 / 消費動能', status: 'Verified', value: '10月零售銷售月增 +0.2%（控制組 +0.6%），消費維持韌性支撐 GDP' },
  { id: 5, metric: '央行政策 (Fed / ECB / BOJ)', status: 'Verified', value: 'CME FedWatch 對 12/9 FOMC 升息 25 bps 機率定價達 96%–99%' },
  { id: 6, metric: '2Y / 10Y 美債殖利率', status: 'Verified', value: '11/25 US 10Y 收 ~4.85% (-6 bps)，US 2Y ~4.60%–4.63%' },
  { id: 7, metric: '殖利率曲線 (10Y-2Y)', status: 'Verified', value: '維持正斜率約 +22 至 +25 bps（高成長與緊縮預期並存）' },
  { id: 8, metric: '美元指數 (DXY)', status: 'Verified', value: '11/25 報 ~103.78 (-0.10%)，維持多月高檔整理區間' },
  { id: 9, metric: '黃金 (Gold / XAU)', status: 'Verified', value: '11/25 受高 GDP 與升息預期衝擊重挫 ~3%，跌破 $3,500 至 $3,445–$3,456/oz' },
  { id: 10, metric: '美股情緒 (SPX / NDX / VIX)', status: 'Verified', value: 'SPX 7,182.78 (-0.25%)、NDX 26,046.90 (-0.64%)；VIX 數值 Insufficient Data' },
];

export const SCENARIO_SIMULATOR_PRESETS = {
  dovish: {
    key: 'dovish',
    label: '🕊️ 鴿派驚喜 (12/4 NFP 降溫 / 12/9 記者會轉鴿)',
    doveWeight: 60,
    neutralWeight: 26,
    hawkWeight: 14,
    btcTargetZone: '$64,500 ~ $69,500',
    ethTargetZone: '$1,830 ~ $2,080',
    orderAction:
      '深水單成交機率下降；若 BTC 放量站上 $64,500 右側止踏空線，啟動「右側追回 30% 預算」紀律，並維持每日 $6.07 定投不中斷。',
    riskNote: '在 12/9 升息 25 bps 機率仍達 96%–99% 背景下，需防範利空出盡後的假突破回踩。',
  },
  base: {
    key: 'base',
    label: '⚖️ 符合預期 (12/9 升息 25 bps 已定價 / 震盪磨底)',
    doveWeight: 30,
    neutralWeight: 42,
    hawkWeight: 28,
    btcTargetZone: '$54,500 ~ $62,500',
    ethTargetZone: '$1,540 ~ $1,780',
    orderAction:
      '維持 4 筆深水掛單靜候（特別關注 ETH 第 1 槍 $1,558 與 BTC $52,650）；感恩節休市薄流動性期間有機會觸發第 1 層接針。',
    riskNote: 'ETF 11 月淨流出已破 $4.71B 且 USDT 60 日收縮 $8.83B，未見止血前不宜重倉追價。',
  },
  hawkish: {
    key: 'hawkish',
    label: '🦅 鷹派震撼 (NFP 過熱 / 12/9 點陣圖暗示續升息)',
    doveWeight: 12,
    neutralWeight: 26,
    hawkWeight: 62,
    btcTargetZone: '$48,500 ~ $53,500',
    ethTargetZone: '$1,150 ~ $1,420',
    orderAction:
      '極佳的深水伏擊環境！BTC $52,650 與 ETH $1,558 / $1,360 / $1,160 預計依序成交；4 筆總計 $926.07 U 打滿後，仍保有 $1,359.93 U 支撐 224 天定投。',
    riskNote: '股幣相關係數高達 ~0.84，美股若再殺 AI 估值將同步拖累加密插針，嚴禁市價砍底倉。',
  },
};

export const FOUR_AGENT_ARCHIVES = {
  '2026-11-26': {
    date: '2026-11-26',
    headline: 'Core PCE 升至 3.3% 推升 12/9 升息機率至 96%–99%，股幣高度聯動 (0.84) 下的感恩節深水防守',
    agent4: {
      conclusion:
        '今日實測總經環境顯著轉緊：10 月 Core PCE 升至 3.3%、Q3 GDP 上修至 4.3%，使 12/9 FOMC 升息 25 bps 機率已定價至 96%–99%。同時 USDT 近 60 日縮水 $8.83B、11 月 BTC ETF 流出突破 $4.71B 紀錄，且今日美股感恩節休市將放大薄流動性插針波動。戰術上以「守好 4 筆深水單＋保留 $1,359.93 U 支撐 224 天定投」為最高原則。',
      oneLiners: {
        dove: '升息 25 bps 預期已達 96%–99% 接近定價極限，恐懼指數 9–12 與 BTC -51.8% 回撤具備短線賣壓鈍化條件。',
        hawk: 'Core PCE 3.3% 疊加油價跳漲 3.5% 至 $94.61，疊加 USDT -$8.83B 收縮與 ETF 失血，流動性緊縮遠未結束。',
        neutral: 'BTC 與 SPX 相關係數升至 0.80–0.87，宏觀尚未轉鬆前不猜底部，嚴格執行 $52,650 與 $1,558/$1,360/$1,160 分層接針。',
      },
      biggestDivergence:
        '最大分歧在於「96%–99% 的 12/9 升息定價是否已充分反應於現價（Buy the Rumor, Sell the Fact 反向版）」：Dove 認為緊縮預期見頂且 BTC 416 天熊市接近極度恐慌尾聲；Hawk 認為高油價 ($94.61) 與穩定幣收縮 ($8.83B) 將迫使點陣圖比市場更鷹。',
      macroDashboard: [
        { dim: 'Growth 成長', status: 'Q3 GDP 上修 4.3% 強勁過熱', bias: 'hawk' },
        { dim: 'Inflation 通膨', status: 'Core PCE 3.3% / 布蘭特油 $94.61 升溫', bias: 'hawk' },
        { dim: 'Labor 就業', status: '初領失業金 18.9 萬（緊俏）', bias: 'hawk' },
        { dim: 'Central Bank 央行', status: '12/9 升息 25 bps 機率 96%–99%', bias: 'hawk' },
        { dim: 'Liquidity 流動性', status: 'USDT 60D -$8.83B、ETF 續流、假日休市', bias: 'hawk' },
        { dim: 'Risk Sentiment 情緒', status: '加密極度恐慌 (9–12)、黃金破 $3,500', bias: 'dove' },
      ],
      scenarios: [
        {
          name: '基準情境：升息定價消化＋假日區間磨底',
          prob: 42,
          trigger: '感恩節休市期間 BTC 在 $56,500–$62,000 震盪，12/4 NFP 符合預期、ETF 流出於 12 月初放緩。',
          invalidation: 'BTC 放量跌破 $52,000 且伴隨穩定幣加速銷毀。',
        },
        {
          name: '鷹派衝擊：薄流動性插針＋二次緊縮下殺',
          prob: 38,
          trigger: '油價站穩 $95 上方或 12/4 NFP 過熱，休市薄深度下擊穿支撐並依序觸發 $52,650 / $1,558 / $1,360。',
          invalidation: 'BTC ETF 單日轉為 >+$300M 淨流入且 US10Y 跌破 4.65%。',
        },
        {
          name: '鴿派反轉：利空出盡＋空頭擠壓反彈',
          prob: 20,
          trigger: '12/4 NFP 明顯降溫或市場提前交易升息落地，BTC 帶量收復 $64,500 右側確認線。',
          invalidation: '反彈無法站穩 $63,500 即遭 ETF 贖回壓回。',
        },
      ],
      marketImpacts7: [
        { asset: '美股 (SPX / NDX)', shortTerm: 'AI 估值修正與休市縮量', midTerm: '視 12/9 點陣圖對 2027 路徑定調' },
        { asset: '美債 (US2Y / US10Y)', shortTerm: 'US10Y ~4.85%、US2Y ~4.62% 高檔震盪', midTerm: '通膨未降前難見大幅回落' },
        { asset: '美元 (DXY)', shortTerm: '103.78 高檔偏強整理', midTerm: '高息差支撐美元抗跌' },
        { asset: '黃金 (Gold)', shortTerm: '急挫跌破 $3,500 (~$3,450)', midTerm: '實質利率走高壓制短線動能' },
        { asset: '比特幣 (BTC)', shortTerm: '反彈至 ~$60.7k，警戒 $52,650 接針', midTerm: '距 ATH 回撤 -51.8%，等 ETF 止血' },
        { asset: '以太幣 (ETH)', shortTerm: '回穩 ~$1,700，關注 $1,558 第一槍', midTerm: '距 ATH 回撤 -65.7%，分層拉低均價' },
        { asset: '山寨與 RWA (ADA/ONDO)', shortTerm: '高波動跟隨大盤測試支撐', midTerm: 'OKX RWA 鐵三角維持 $6.07/天紀律' },
      ],
      whatChanged:
        '相較 11/25 快照：實測確認 10 月 Core PCE 跳升至 3.3%、Q3 GDP 上修至 4.3%，12/9 FOMC 已從原本降息博弈反轉為定價升息 25 bps (96%–99%)；US10Y 升至 ~4.85%、布蘭特原油跳漲至 $94.61、黃金跌破 $3,500；USDT 近 60 日縮水 $8.83B 至 ~$175B，且股幣 30D 相關性由階段脫鉤轉為高度正相關 (~0.84)。',
      eventForks: [
        {
          event: '11/26–27 感恩節休市與半日市',
          dovishPath: 'BTC 穩守 $58k–$61k 之上整理，暫不觸發深水單。',
          hawkishPath: '低流動性清算插針，BTC 觸及 $52,650、ETH 觸發 $1,558 第一槍。',
        },
        {
          event: '12/04 NFP & 12/09 FOMC 決議',
          dovishPath: '升息 25 bps 落地但聲明偏鴿 ➔ 利空出盡開啟 416 天後築底反彈。',
          hawkishPath: '點陣圖暗示 2027 續緊縮 ➔ 觸發 ETH $1,360 / $1,160 極端接針。',
        },
      ],
      finalConclusion:
        '在 96%–99% 升息定價與 USDT -$8.83B 抽水環境下，切勿於 $60.7k 短線反彈追高；嚴格保留 $926.07 U 掛好 4 筆深水限價單，並以 $1,359.93 U 確保幣安 224 天定投續航。',
    },
    agents: {
      dove: {
        stance: '偏鴿築底派 (Dove)',
        confidence: '56% (Medium)',
        coreView: '12/9 升息 25 bps 機率已達 96%–99% 幾乎無再意外空間，極度恐慌 (9–12) 與超深回撤下短線具技術性反彈動能。',
        supportingEvidence: [
          'BTC 距 ~$126k ATH 已回撤 -51.8%，ETH 距 ~$4,950 ATH 回撤 -65.7%，熊市邁入第 416 天。',
          '恐懼與貪婪指數落於 9–12 極度恐慌區間，近 24h 六大監控幣種已現 +2.2% 至 +6.0% 止跌反彈。',
          '11/25 US 10Y 殖利率單日小幅回落 6 bps 至 ~4.85%，顯示債市短線已先消化部分緊縮利空。',
        ],
        counterEvidence: [
          '10 月 Core PCE 3.3% 與布蘭特原油 $94.61 確實讓通膨二次升溫風險無法忽略。',
          'Insufficient Data：11/25 單日現貨 ETF T+1 結算流量尚未公布，無法確認機構是否停止贖回。',
        ],
        centralBankImpact: '12/9 雖大機率升息 25 bps，但若聯準會於會後暗示觀察滯後效應，債殖利率與風險資產有望迎來喘息。',
        assetImpacts5: {
          equities: 'AI 權值股短線超賣後具支撐買盤',
          bonds: '4.85%–5.0% 區間具配置吸引力',
          usd: '103.8 上方再大漲空間受利多出盡限制',
          gold: '急跌破 $3,500 後接近技術支撐帶',
          crypto: 'BTC $58k–$60k 築底測試，$52.6k 深水區賠率極高',
        },
        invalidation: 'BTC 帶量跌破 $52,000 且 US 10Y 突破 5.05%。',
      },
      hawk: {
        stance: '偏鷹防禦派 (Hawk)',
        confidence: '80% (High)',
        coreView: '通膨、高成長、高油價與穩定幣抽水四重共振，現貨 ETF 連日失血下須嚴防休市與 12/9 前二段下殺。',
        supportingEvidence: [
          'Core PCE 加速至 3.3%、Q3 GDP 上修至 4.3%、初領失業金僅 18.9 萬，總經全面偏熱迫使 Fed 轉鷹。',
          'USDT 60 日市值縮水 $8.83B 至 ~$175B，且 11 月 BTC ETF 累計流出突破 $4.71B 歷史紀錄（11/24 再流出 $231.56M）。',
          '布蘭特原油勁揚 3.5% 至 $94.61/桶，連黃金都在強緊縮預期下重挫 ~3% 跌破 $3,500。',
        ],
        counterEvidence: [
          '過去 24 小時 BTC (+2.3%) 與 ETH (+2.25%) 呈現弱勢技術反彈。',
          'Insufficient Data：缺乏 7 日精確 CEX 淨流向與 11/25 ETF 終值數據。',
        ],
        centralBankImpact: 'Fed 12/9 升息 25 bps 幾成定局，且 SEP 點陣圖存在上修 2027 終端利率風險。',
        assetImpacts5: {
          equities: 'SPX/NDX 高估值與 AI 資本支出繼續面臨殺估值風險',
          bonds: '殖利率面臨再次上探 5.0% 壓力',
          usd: 'DXY 守穩 103.78 持續壓制風險資產',
          gold: '實質利率飆升下短線仍有回測風險',
          crypto: '休市薄深度下極易觸及 BTC $52,650 與 ETH $1,558–$1,360',
        },
        invalidation: '12/4 NFP 爆冷轉弱且 BTC ETF 連續 3 日轉為淨流入。',
      },
      neutral: {
        stance: '中立紀律派 (Neutral)',
        confidence: '82% (High)',
        coreView: '總經實證偏鷹而市場情緒極度恐慌，最佳策略是不押單邊、不追 $60.7k 反彈，用深水掛單與 224 天定投接住波動。',
        supportingEvidence: [
          'BTC 與 SPX 30D 相關性達 0.80–0.87，意味加密短線無法獨善其身，必須防範美股回檔連鎖反應。',
          '帳戶保留 $2,286.00 U：扣除 4 筆深水掛單 ($926.07 U) 後仍有 $1,359.93 U 支撐 224 天每日定投。',
          '11/26 感恩節休市與 11/27 半日市屬於典型薄流動性窗口，被動掛單成交性價比遠高於主動追價。',
        ],
        counterEvidence: [
          '若 12/9 出現超級鴿派意外並突破 $64,500，未成交之 $926.07 U 需改走右側追回 30% 預算流程。',
          'Insufficient Data：即時交易所合約清算熱圖與 11/25 ETF T+1 數據尚未全數更新。',
        ],
        centralBankImpact: '市場對升息 25 bps 已達共識，真正波動源將是 12/9 記者會前瞻指引與 12/4 NFP 落差。',
        assetImpacts5: {
          equities: '休市期間保持低曝險觀望',
          bonds: '高殖利率環境維持高現金比例',
          usd: '緊盯 DXY 是否突破 104.5',
          gold: '跌破 $3,500 後觀察是否止穩',
          crypto: '嚴守 $52,650 / $1,558 / $1,360 / $1,160 四道接針防線',
        },
        invalidation: '個人可支配現金流改變或出現交易所託管異常。',
      },
    },
  },
  '2026-11-25': {
    date: '2026-11-25',
    headline: '美股高檔脫鉤 vs. 加密 ETF 11 月失血 $4.71B，深水掛單嚴守 $52,650 / $1,558 防線',
    agent4: {
      conclusion:
        '目前呈現「總經溫和韌性、利率偏緊定價、加密結構性去槓桿」的剪刀差格局。美股受 AI 資本支出支撐尚未轉熊，但美國現貨 BTC ETF 11 月累計流出 -$4.71B 且恐懼指數降至 11，使加密資產進入熊市第 415 天的流動性壓力測試。戰術上以「保留現金＋分層深水限價單＋雙帳戶定投續航」為最優解。',
      oneLiners: {
        dove: '油價回落與就業溫和降溫正壓低未來通膨壓力，極度恐慌 (11) 與熊市第 415 天接近週期尾聲。',
        hawk: 'DXY 站穩 106.45 且 Core PCE 黏性未除，12/9 FOMC 仍存鷹派重定價風險，ETF 資金正加速撤離。',
        neutral: '股幣短線脫鉤代表加密回調為資金面與稅損結帳主導，不追市價、等待關鍵價位觸發才是紀律。',
      },
      biggestDivergence:
        '最大分歧在於「本輪 ETF 單月 -$4.71B 流出是否演變為跨年度流動性危機」：Dove 視其為年底機構結帳與洗盤尾聲；Hawk 認為高美債殖利率 (4.38%) 正在系統性抽離高貝塔投機資金。',
      macroDashboard: [
        { dim: 'Growth 成長', status: '溫和韌性 (Soft-Landing)', bias: 'neutral' },
        { dim: 'Inflation 通膨', status: '降溫放緩 / 服務業偏黏', bias: 'hawk' },
        { dim: 'Labor 就業', status: '緩步鬆動、未見衰退', bias: 'dove' },
        { dim: 'Central Bank 央行', status: '12/9 會議前偏謹慎觀望', bias: 'hawk' },
        { dim: 'Liquidity 流動性', status: 'DXY 106.45 抽水、假日薄深度', bias: 'hawk' },
        { dim: 'Risk Sentiment 情緒', status: '美股偏穩 / 加密極度恐慌 (11)', bias: 'dove' },
      ],
      scenarios: [
        {
          name: '基準情境：黏滯軟著陸＋加密築底震盪',
          prob: 45,
          trigger: '11/27 Core PCE 符合預期，US10Y 守於 4.25%~4.45% 區間，ETF 流出於 12 月初放緩。',
          invalidation: 'Core PCE 月增大幅跳升 >0.4% 或 BTC 跌破 $50,000 且無承接量。',
        },
        {
          name: '鷹派衝擊：通膨反彈＋流動性二段下殺',
          prob: 33,
          trigger: 'PCE 超預期＋DXY 衝破 107.5，感恩節薄流動性放大賣壓，觸及 $52,650 / $1,558 甚至 $1,360。',
          invalidation: 'Fed 官員釋出明顯護盤訊號或 ETF 單日轉為 >+$500M 淨流入。',
        },
        {
          name: '鴿派反轉：通膨降溫＋空頭回補急彈',
          prob: 22,
          trigger: 'PCE 低於預期且美債殖利率跌破 4.20%，BTC 帶量收復 $64,500 右側確認線。',
          invalidation: '反彈無量並在 $64,000 上方遭機構拋壓壓回。',
        },
      ],
      marketImpacts7: [
        { asset: '美股 (SPX / NDX)', shortTerm: '高檔狹幅震盪', midTerm: '視 12/9 點陣圖定奪' },
        { asset: '美債 (US2Y / US10Y)', shortTerm: '4.30%–4.45% 拉鋸', midTerm: '通膨降溫則緩步下行' },
        { asset: '美元 (DXY)', shortTerm: '106 關口偏強整理', midTerm: '聯準會轉鴿才見轉折' },
        { asset: '黃金 (Gold)', shortTerm: '避險買盤支撐高位', midTerm: '實質利率決定上檔空間' },
        { asset: '比特幣 (BTC)', shortTerm: '回測 $52,650–$58,000 支撐', midTerm: 'ETF 轉淨流入後重啟修復' },
        { asset: '以太幣 (ETH)', shortTerm: '測試 $1,558–$1,650 區間', midTerm: '補倉至 1.11 顆降低均價' },
        { asset: '山寨與 RWA (ADA/ONDO)', shortTerm: '高 Beta 跟跌抗彈分化', midTerm: 'OKX RWA 鐵三角定投吸籌' },
      ],
      whatChanged:
        '相較 11/24：11 月現貨 BTC ETF 累計流出由 -$4.40B 擴大至 -$4.71B；加密恐懼與貪婪指數自 14 進一步下探至 11；距離美國感恩節休市與 11/27 PCE 僅剩最後 48 小時，訂單簿深度顯著下降。',
      eventForks: [
        {
          event: '11/27 Core PCE 通膨',
          dovishPath: '低於預期 ➔ BTC 上試 $64,500，深水單維持待機不追高。',
          hawkishPath: '高於預期 ➔ BTC 下探 $52,650、ETH 觸發 $1,558 第一槍。',
        },
        {
          event: '12/09 FOMC 利率決議',
          dovishPath: '如期降息並給出寬鬆指引 ➔ 結束熊市第 415–430 天磨底。',
          hawkishPath: '暫停降息或上修終端利率 ➔ 觸發 ETH $1,360/$1,160 深水掃貨。',
        },
      ],
      finalConclusion:
        '維持「不追高、不砍底倉、掛好 4 筆深水單 ($926.07 U)、保留 $1,359.93 U 延長 224 天定投續航」的雙層防禦架構。',
    },
    agents: {
      dove: {
        stance: '偏鴿築底派 (Dove)',
        confidence: '64% (Medium)',
        coreView: '極度恐慌與熊市第 415 天顯示賣壓過度定價，總經尚未失速衰退，深水區具極佳賠率。',
        supportingEvidence: [
          '布蘭特原油回落至 $73.40，減輕後續 Headline 通膨二次上升風險。',
          '恐懼與貪婪指數達 11（歷史極端低位區），散戶與槓桿多頭已大幅出清。',
          'USDT 總供應量仍呈 7 日溫和增長 (+0.8%)，場外美元並未全面撤離幣圈。',
        ],
        counterEvidence: [
          '美國現貨 BTC ETF 11 月流出高達 -$4.71B，機構短期買盤確實缺席。',
          'Insufficient Data：11 月最終零售與 PCE 官方終值尚未公布。',
        ],
        centralBankImpact: '就業緩降將迫使 Fed 在 12/9 維持溫和基調，避免實質利率過高傷及經濟。',
        assetImpacts5: {
          equities: 'AI 與品質股維持多頭架構',
          bonds: '長端殖利率見頂回落空間大',
          usd: 'DXY 106.5 上方動能邊際衰竭',
          gold: '受降息預期與避險支撐',
          crypto: 'BTC/ETH 在 $52.6k / $1,558 具備強買盤承接',
        },
        invalidation: 'Core PCE 年率重新突破 3.2% 或失業率急速惡化引發美股系統性崩盤。',
      },
      hawk: {
        stance: '偏鷹防禦派 (Hawk)',
        confidence: '72% (High)',
        coreView: '美元流動性收緊與 ETF 巨額贖回尚未見底，防範 12/9 FOMC 前出現更深插針。',
        supportingEvidence: [
          '11 月現貨 BTC ETF 累計流出 -$4.71B，CEX 7 日淨流入 +14,200 BTC 反映現貨拋壓。',
          'US 10Y 殖利率守於 4.38%、DXY 站穩 106.45，全球金融條件仍偏緊。',
          '感恩節假期成交量稀薄，少數大額市價拋單即可擊穿淺層支撐。',
        ],
        counterEvidence: [
          'S&P 500 與 Nasdaq 100 仍收紅，尚未確認跨資產流動性危機。',
          'Insufficient Data：目前缺乏 12 月初機構 Rebalance 的實際委買深度資料。',
        ],
        centralBankImpact: '若通膨具黏性，Fed 12/9 可能釋出「Higher for Longer」訊號並下修 2027 降息次數。',
        assetImpacts5: {
          equities: '高估值成長股面臨利率再定價測試',
          bonds: '殖利率有再次測試 4.50% 風險',
          usd: 'DXY 保持強勢並壓抑非美與風險資產',
          gold: '短線受強美元壓制、高位震盪',
          crypto: 'BTC 測試 $52,650，ETH 存在掃至 $1,360–$1,160 風險',
        },
        invalidation: 'BTC ETF 連續 3 日轉為大額淨流入且 DXY 跌破 104.8。',
      },
      neutral: {
        stance: '中立紀律派 (Neutral)',
        confidence: '78% (High)',
        coreView: '不猜頂底、不賭數據方向，利用「現價底倉 + 4 筆深水單 + 224 天定投備援」通吃兩種劇本。',
        supportingEvidence: [
          '現有資金 $2,286.00 U 扣除 4 筆深水掛單 ($926.07 U) 後，仍剩 $1,359.93 U 可定投 224 天。',
          'BTC 已完成目標倉位 75.04% (0.01470 顆)，ETH 完成 56.79% (0.6305 顆)，進退皆有據。',
          '股幣脫鉤表示市場正針對加密槓桿進行局部出清，適合機械式低吸。',
        ],
        counterEvidence: [
          '若行情直接 V 轉突破 $64,500，未成交之 $926.07 U 將面臨短線踏空機會成本。',
          'Insufficient Data：各交易所未平倉合約清算地圖的即時微結構未完整納入。',
        ],
        centralBankImpact: '市場對 12/9 決議處於 50/50 博弈區，任何單邊押注期望值皆低於分層掛單。',
        assetImpacts5: {
          equities: '維持核心配置，留意休市波動',
          bonds: '短債領息作為現金等價物防線',
          usd: '以 106.5 為流動性分水嶺',
          gold: '中性配置不追高',
          crypto: '嚴守 $52,650 / $1,558 / $1,360 / $1,160 四道防線',
        },
        invalidation: '個人現金流發生重大變動或交易所託管風險出現異常。',
      },
    },
  },
  '2026-11-24': {
    date: '2026-11-24',
    headline: 'ETF 單週流出壓力升溫，恐懼指數跌至 14，嚴防感恩節前去槓桿回踩',
    agent4: {
      conclusion:
        '加密市場持續消化現貨 ETF 贖回潮，美股科技股表現相對抗跌。建議維持現金比例，暫緩手動加倉，等待本週 PCE 數據催化。',
      oneLiners: {
        dove: '過度悲觀情緒往往孕育階段反彈契機。',
        hawk: '機構連日減持 ETF 尚未出現止血訊號。',
        neutral: '保持既有定投節奏，檢查限價掛單深度。',
      },
      biggestDivergence: 'ETF 贖回是否純屬月底再平衡，抑或反映宏觀流動性收縮。',
      macroDashboard: [
        { dim: 'Growth 成長', status: '穩健', bias: 'neutral' },
        { dim: 'Inflation 通膨', status: '待 PCE 確認', bias: 'hawk' },
        { dim: 'Labor 就業', status: '平穩', bias: 'neutral' },
        { dim: 'Central Bank 央行', status: '觀望', bias: 'neutral' },
        { dim: 'Liquidity 流動性', status: '偏緊', bias: 'hawk' },
        { dim: 'Risk Sentiment 情緒', status: '恐慌 (14)', bias: 'dove' },
      ],
      scenarios: [
        { name: '區間磨底', prob: 50, trigger: '無重大宏觀意外', invalidation: '跌破 $52,000' },
        { name: '流動性下殺', prob: 30, trigger: 'ETF 續流出超 $500M/日', invalidation: '強勢收復 $64,500' },
        { name: '短線反彈', prob: 20, trigger: '空頭獲利回補', invalidation: '量能萎縮' },
      ],
      marketImpacts7: [
        { asset: '美股 (SPX)', shortTerm: '偏穩', midTerm: '中性偏多' },
        { asset: '美債 (US10Y)', shortTerm: '4.35% 震盪', midTerm: '中性' },
        { asset: '美元 (DXY)', shortTerm: '106.2 支撐', midTerm: '觀察 PCE' },
        { asset: '黃金 (Gold)', shortTerm: '整理', midTerm: '偏多' },
        { asset: '比特幣 (BTC)', shortTerm: '測試支撐', midTerm: '築底中' },
        { asset: '以太幣 (ETH)', shortTerm: '偏弱震盪', midTerm: '隨大盤修復' },
        { asset: '山寨 / RWA', shortTerm: '分化', midTerm: '定投佈局' },
      ],
      whatChanged: 'ETF 流出連續第四個交易日擴大，恐懼指數自 18 降至 14。',
      eventForks: [
        { event: '感恩節前籌碼調整', dovishPath: '賣壓消化完畢', hawkishPath: '流動性變薄加速下探' },
      ],
      finalConclusion: '以靜制動，備妥深水接針掛單並保留足夠定投彈藥。',
    },
    agents: {
      dove: {
        stance: '偏鴿築底派 (Dove)',
        confidence: '60%',
        coreView: '情緒指標降至極低水位，籌碼換手有助後續反彈。',
        supportingEvidence: ['恐懼指數跌至 14', '美股未現恐慌拋售'],
        counterEvidence: ['ETF 流出持續'],
        centralBankImpact: '靜待數據驗證',
        assetImpacts5: { equities: '穩定', bonds: '整理', usd: '遇阻', gold: '支撐', crypto: '接近超賣' },
        invalidation: '大盤放量破底',
      },
      hawk: {
        stance: '偏鷹防禦派 (Hawk)',
        confidence: '68%',
        coreView: '高利率與美元強勢壓抑風險預算，勿輕易接飛刀。',
        supportingEvidence: ['US10Y 4.35%', 'ETF 累積流出破 $4.4B'],
        counterEvidence: ['Insufficient Data：尚未取得跨月機構配置報告'],
        centralBankImpact: '維持限制性利率',
        assetImpacts5: { equities: '輪動', bonds: '承壓', usd: '偏強', gold: '震盪', crypto: '下行風險未除' },
        invalidation: 'ETF 轉淨流入',
      },
      neutral: {
        stance: '中立紀律派 (Neutral)',
        confidence: '75%',
        coreView: '依計畫推進定投，分批掛單勝過主觀預測。',
        supportingEvidence: ['熊市第 414 天', '倉位尚有 25%~43% 補倉空間'],
        counterEvidence: ['短線波動大'],
        centralBankImpact: '雙向應對',
        assetImpacts5: { equities: '持有', bonds: '現金等價物', usd: '觀察', gold: '中性', crypto: '依掛單表執行' },
        invalidation: '計畫前提改變',
      },
    },
  },
  '2026-11-23': {
    date: '2026-11-23',
    headline: '週末低量盤整迎戰感恩節週，美債殖利率成短期風險錨點',
    agent4: {
      conclusion: '週一開盤前市場關注機構 ETF 流向是否止穩，維持防禦配置等待流動性考驗。',
      oneLiners: {
        dove: '週線結構仍在長期上升趨勢線之上。',
        hawk: '高檔籌碼鬆動，下檔流動性缺口待回補。',
        neutral: '紀律執行雙交易所定投與預備金控管。',
      },
      biggestDivergence: '年底前是否有季節性聖誕行情，或受高利率壓抑延後。',
      macroDashboard: [
        { dim: 'Growth 成長', status: '穩健', bias: 'neutral' },
        { dim: 'Inflation 通膨', status: '黏滯', bias: 'hawk' },
        { dim: 'Labor 就業', status: '均衡', bias: 'neutral' },
        { dim: 'Central Bank 央行', status: '偏謹慎', bias: 'hawk' },
        { dim: 'Liquidity 流動性', status: '中性偏緊', bias: 'neutral' },
        { dim: 'Risk Sentiment 情緒', status: '恐慌 (18)', bias: 'dove' },
      ],
      scenarios: [
        { name: '先蹲後跳', prob: 45, trigger: '回測支撐後放量止跌', invalidation: '持續縮量陰跌' },
        { name: '震盪下行', prob: 35, trigger: '美元走高破 107', invalidation: '美債殖利率大跌' },
        { name: '直接突破', prob: 20, trigger: '買盤突然回流', invalidation: '遇阻回落' },
      ],
      marketImpacts7: [
        { asset: '美股 (SPX)', shortTerm: '區間', midTerm: '偏多' },
        { asset: '美債 (US10Y)', shortTerm: '震盪', midTerm: '中性' },
        { asset: '美元 (DXY)', shortTerm: '強勢', midTerm: '觀察' },
        { asset: '黃金 (Gold)', shortTerm: '高位盤整', midTerm: '偏多' },
        { asset: '比特幣 (BTC)', shortTerm: '測試 $60k 關口', midTerm: '待確認' },
        { asset: '以太幣 (ETH)', shortTerm: '跟隨測試', midTerm: '逢低佈局' },
        { asset: '山寨 / RWA', shortTerm: '低迷', midTerm: '精選標的' },
      ],
      whatChanged: '進入感恩節關鍵一週，市場提前降低槓桿部位。',
      eventForks: [
        { event: '週初 ETF 開盤流向', dovishPath: '轉為小幅淨流入', hawkishPath: '延續大額贖回' },
      ],
      finalConclusion: '把時間與現金當成護城河，不急於一日打光彈藥。',
    },
    agents: {
      dove: {
        stance: '偏鴿築底派 (Dove)',
        confidence: '58%',
        coreView: '去槓桿有助於降低後續上攻阻力。',
        supportingEvidence: ['合約資金費率降溫'],
        counterEvidence: ['現貨需求偏弱'],
        centralBankImpact: '中性',
        assetImpacts5: { equities: '強', bonds: '穩', usd: '平', gold: '穩', crypto: '籌碼沉澱' },
        invalidation: '跌破前低',
      },
      hawk: {
        stance: '偏鷹防禦派 (Hawk)',
        confidence: '66%',
        coreView: '謹防節前薄流動性引發連鎖清算。',
        supportingEvidence: ['美元維持強勢'],
        counterEvidence: ['Insufficient Data'],
        centralBankImpact: '偏緊',
        assetImpacts5: { equities: '震盪', bonds: '承壓', usd: '強', gold: '整理', crypto: '謹慎接刀' },
        invalidation: '放量收復關鍵壓力',
      },
      neutral: {
        stance: '中立紀律派 (Neutral)',
        confidence: '76%',
        coreView: '檢查 OKX 與幣安定投執行狀態，確保預備金充足。',
        supportingEvidence: ['定投天數充裕'],
        counterEvidence: ['短線不確定性高'],
        centralBankImpact: '靜待 PCE',
        assetImpacts5: { equities: '不追', bonds: '持有', usd: '觀察', gold: '中性', crypto: '掛單待命' },
        invalidation: '突發系統性事件',
      },
    },
  },
};
