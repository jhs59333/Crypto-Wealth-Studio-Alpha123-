/**
 * Crypto Wealth Studio × Alpha123 (v17 精簡實戰版)
 * 核心策略參數、即時 API 備援快照與近戰事件節點
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-12-04 09:00 (UTC+8)',
  baselineDate: '2026/12/04',
  bearMarketDay: 424,
};

export const BINANCE_ALPHA_UPCOMING = {
  checkedAt: '2026-12-04 09:00 (UTC+8)',
  statusNote:
    '今日 (2026-12-04) 未查獲 Binance 官方公告或公開索引的新幣上線／突發 Alpha Box 空投領取排程（確切台灣時間與積分門檻：Insufficient Data；alpha123.uk 即時排程須於 App 內核對）。已核實最新活動節點（UTC+8）：1) 今晚截單：Concrete (CT) 第一期至 12/04 21:00 截止（834,000 CT 獎池，第二期 12/04 21:00–12/11 21:00 接續）與 Pieverse (PIEVERSE) 第二期於 12/04 21:00 截止（預計 12/18 開放領取）；2) 進行中：Doppler Finance (XDP) Alpha 交易競賽第一期於 12/02 21:00–12/09 21:00 進行（總獎池等值 $200,000，每期前 2,000 名均分 7,694,000 XDP 即每人 3,847 XDP，第二期 12/09 21:00–12/16 21:00）；River (RIVER) 第二期續行至 12/08 21:00；3) 平台動態：幣安現貨交易賽第 14 季於 12/03 啟動，12/04 調整部分 U 本位永續合約最小跳動點位。近期 Alpha Box 先到先得空投門檻參考區間約 240–256 分（領取扣 15 分，未搶完每 5 分鐘降 5 分），部分回饋空投曾採 200+ 分免扣分派發。',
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
    fallbackPrice: 52260.0,
    fallbackChange24h: -10.5,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1605.0,
    fallbackChange24h: -2.2,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.14,
    fallbackChange24h: -4.1,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.275,
    fallbackChange24h: -2.5,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.05,
    fallbackChange24h: -2.6,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 8.67,
    fallbackChange24h: -4.9,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'us-claims-ism-svc',
    title: '美國初領失業金／11 月 ISM 服務業 PMI',
    targetIso: '2026-12-03T21:30:00+08:00',
    level: '一級就業與服務業數據',
    note: '已公布：初領失業金驟降至 18.1 萬人（57 年新低）、ISM 服務業 PMI 升至 55.8%（價格降至 68.5%），支撐 DXY 破 105.04 與 US 10Y 守 5.075%。',
  },
  {
    id: 'alpha-ct-pieverse-end',
    title: 'Alpha Concrete (CT)／Pieverse 本期截止',
    targetIso: '2026-12-04T21:00:00+08:00',
    level: 'Alpha 競賽結算節點',
    note: '今晚 (12/04) 21:00 迎 CT 第一期 (834,000 CT，二期接續至 12/11 21:00) 與 Pieverse 二期截止；RIVER 二期續行至 12/08 21:00，XDP 一期至 12/09 21:00。',
  },
  {
    id: 'us-nfp-nov',
    title: '美國 11 月非農就業報告 (NFP)',
    targetIso: '2026-12-04T21:30:00+08:00',
    level: '一級就業催化劑',
    note: '市場共識新增 +9.0 萬至 9.2 萬人、失業率 4.1%、時薪月增 0.3%；昨晚初領失業金驟降至 18.1 萬人（57 年新低）且 ISM 服務業升至 55.8%，NFP 成 12/9 FOMC 前最終定價驗證。',
  },
  {
    id: 'alpha-river-xdp-end',
    title: 'Alpha RIVER 二期結算（XDP 一期 12/09 截止）',
    targetIso: '2026-12-08T21:00:00+08:00',
    level: 'Alpha 競賽結算節點',
    note: 'RIVER 第二期於 12/08 21:00 結算；Doppler Finance (XDP) 第一期於 12/09 21:00 截止（第二期 12/09–12/16）。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: 'US 10Y 穩站 5.075%、DXY 突破 105.04 創 2025/03 來新高，加上比特幣量子加密恐慌剛引發逾 $1.8B–$2.7B 爆倉，決議前後嚴守零槓桿與雙幣分層紀律。',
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
    source: 'US Market Close / Nasdaq',
    publishedAt: '2026-12-04 08:15',
    tickers: ['$SPX', '$NDX', '$CRM'],
    sentiment: '中性偏多',
    title: '美股分化修復：12/3 S&P 500 微漲 0.06% 收 7,405.98、Nasdaq 100 彈升 0.90% 收 27,610.99、道瓊跌 0.20% 收 51,156.87；Salesforce (CRM) 財測利空收跌 4.93% ($182.88)、NVDA 跌 0.8% ($150.57)，VIX 回升至 19.62',
    transmission: '美股科技止穩但未外溢至加密市場，股幣脫鉤擴大顯示加密自身結構性拋壓沉重。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'DOL / ISM Services / Oil',
    publishedAt: '2026-12-04 07:45',
    tickers: ['$ISM', '$CLAIMS', '$BRENT'],
    sentiment: '偏空',
    title: '美國初領失業金驟降 1 萬至 18.1 萬人（1969 年來 57 年新低），11 月 ISM 服務業 PMI 升至 55.8%（新訂單 61.9% 創 2021 年底來新高，價格分項降至 68.5%、就業 48.9%）；布蘭特原油回落 2.5% 至 $92.94（WTI $84.27）',
    transmission: '服務業與低裁員率強化美國經濟韌性，市場聚焦今晚 21:30 美國 11 月 NFP 是否再添鷹派壓力。',
  },
  {
    id: 'news-3',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Tradeweb / CBOE / Gold',
    publishedAt: '2026-12-04 08:00',
    tickers: ['$US10Y', '$DXY', '$GOLD'],
    sentiment: '偏空',
    title: 'US 10Y 殖利率續守 5% 上方報 5.075%、DXY 美元指數正式突破 105 關口報 105.04（創 2025/03 來新高）；加密避險撤出資金轉進貴金屬，推動黃金大漲 ~2% 至 $3,733–$3,770 區間',
    transmission: '長端美債破 5% 與 DXY 破 105 雙重壓抑流動性，嚴守 $926.07 U 分層深水限價單與零槓桿紀律。',
  },
  {
    id: 'news-4',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue / TradingView',
    publishedAt: '2026-12-04 08:30',
    tickers: ['$IBIT', '$ETHA', '$ETHB'],
    sentiment: '中性警戒',
    title: '12/2 美國現貨 BTC ETF 終止連 10 日流出、轉為淨流入 +$190.2M（IBIT 單日大吸 +$221.5M 抵銷 FBTC -$16.9M），ETH ETF 則連 12 日流出 -$8.2M（ETHA +$13.6M 不敵 ETHB -$13.8M）；12/3 暴跌首小時 BTC ETF 爆量換手逾 $4.5B（12/3 終值待公布：Insufficient Data）',
    transmission: '12/2 剛見機構單日回補即遭 12/3 突發暴跌洗盤，靜待 12/3 申贖終值確認機構是抄底抑或跟進贖回。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'NSA / CoinGlass / DeFiLlama',
    publishedAt: '2026-12-04 08:50',
    tickers: ['$BTC', '$ETH', '$USDT'],
    sentiment: '偏空',
    title: '後量子加密恐慌引爆爆倉潮：NSA/CISA 聯合科技巨頭加速抗量子轉型聲明觸發連鎖去槓桿，全網爆倉 $1.8B–$2.7B，BTC 一度插針 $50,926–$52,000（觸及歷史已實現價格 ~$52.8k 與 $52,650 深水區）、ETH 下測 ~$1,575–$1,610，恐懼指數墜至 7（極度恐慌），USDT 供給 ~$173.0B',
    transmission: '熊市進入第 424 天，極端插針已觸及 $52,650 深水接針主單區；雙帳戶維持每日 $6.07 定投與 0 槓桿，今晚 21:00 CT/Pieverse 截單、21:30 迎 NFP。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPY / SPX',
    value: '7,405.98',
    change: '+0.06% (+4.72 pts)',
    positive: true,
    note: '美股大盤風險偏好錨（即時由 /api/macro-live SPY 接管）',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'QQQ / NDX',
    value: '27,610.99',
    change: '+0.90% (+243.44 pts，科技股修復)',
    positive: true,
    note: '科技成長股與高 Beta 資產風險錨（即時由 QQQ 接管）',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '5.08%',
    change: '5.075% 續站 5% 上方 (+2 bps)',
    positive: false,
    note: '無風險利率上限警戒線（即時由 ^TNX 接管）',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '105.04',
    change: '+0.20% (突破 105，創 2025/03 來新高)',
    positive: false,
    note: '全球美元流動性寬緊錨（即時由 DX-Y.NYB 接管）',
  },
  {
    id: 'vix',
    name: 'VIX 恐慌指數',
    symbol: 'VIX',
    value: '19.62',
    change: '+7.4% (自 18.27 回升至 19.62)',
    positive: false,
    note: '美股隱含波動率（即時由 ^VIX 接管）',
  },
  {
    id: 'gold',
    name: '黃金現貨/期貨',
    symbol: 'GOLD',
    value: '$3,733.05',
    change: '+1.99% (避險急漲至 $3,733–$3,770)',
    positive: true,
    note: '抗通膨與避險資金流向（即時由 GC=F 接管）',
  },
];

export const ETF_AND_ONCHAIN = {
  fearGreedIndex: 7,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$173.0B',
  bearMarketDay: 424,
  bearCycleTotalAvgDays: 450,
};
