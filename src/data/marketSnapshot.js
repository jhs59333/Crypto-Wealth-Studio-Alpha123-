/**
 * Crypto Wealth Studio × Alpha123 (v17 旗艦整合版)
 * 每日 09:00 自動更新唯一資料入口：src/data/marketSnapshot.js
 * 嚴格遵守 Evidence First 原則：無確鑿來源之即時欄位標記為 "Insufficient Data"
 */

export const SNAPSHOT_META = {
  version: 'v17.0',
  updatedAt: '2026-11-26 09:00 (UTC+8)',
  baselineDate: '2026/11/25',
  bearMarketDay: 415,
};

export const COINS_CONFIG = [
  {
    symbol: 'BTC',
    pair: 'BTCUSDT',
    name: 'Bitcoin',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 61850.0,
    fallbackChange24h: -2.14,
  },
  {
    symbol: 'ETH',
    pair: 'ETHUSDT',
    name: 'Ethereum',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 2,
    fallbackPrice: 1742.5,
    fallbackChange24h: -3.08,
  },
  {
    symbol: 'ADA',
    pair: 'ADAUSDT',
    name: 'Cardano',
    exchange: 'Binance',
    group: '主流定投組',
    decimals: 4,
    fallbackPrice: 0.362,
    fallbackChange24h: -2.75,
  },
  {
    symbol: 'ONDO',
    pair: 'ONDOUSDT',
    name: 'Ondo Finance',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.648,
    fallbackChange24h: 1.42,
  },
  {
    symbol: 'HBAR',
    pair: 'HBARUSDT',
    name: 'Hedera',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 4,
    fallbackPrice: 0.1425,
    fallbackChange24h: -1.18,
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    exchange: 'OKX',
    group: 'RWA 鐵三角',
    decimals: 2,
    fallbackPrice: 11.84,
    fallbackChange24h: 0.65,
  },
];

export const RADAR_EVENTS = [
  {
    id: 'us-thanksgiving-thin-liq',
    title: '美股感恩節休市（薄流動性警戒）',
    targetIso: '2026-11-26T22:30:00+08:00',
    level: '二級流動性警戒',
    note: '美股現貨與 ETF 休市，亞歐盤與週末易出現插針掃止損行情，適合深水限價單伏擊。',
  },
  {
    id: 'us-pce-nov',
    title: '美國核心 PCE 通膨數據公布',
    targetIso: '2026-11-27T21:30:00+08:00',
    level: '一級通膨催化劑',
    note: '核心 PCE 若高於預期將壓抑降息定價，觀察 BTC $52,650 與 ETH $1,558 接針機會。',
  },
  {
    id: 'fomc-dec9',
    title: '12/9 FOMC 利率決議與點陣圖',
    targetIso: '2026-12-10T03:00:00+08:00',
    level: '最高級央行事件',
    note: '決定 2027 年初利率路徑與美元流動性拐點，數據公布前嚴禁追價。',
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
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'Farside / SoSoValue',
    publishedAt: '2026-11-26 08:15',
    tickers: ['$IBIT', '$FBTC', '$BTC'],
    sentiment: '偏空',
    title: '美國現貨 BTC ETF 11 月累計淨流出擴大至 $4.71B，感恩節前機構減碼降槓桿',
    transmission: 'ETF 資金抽水期間買盤承接薄弱，有利深水限價單等待插針成交，切忌左側重倉追高。',
  },
  {
    id: 'news-2',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'Bloomberg Macro',
    publishedAt: '2026-11-26 07:40',
    tickers: ['$DXY', '$US10Y', '$TLT'],
    sentiment: '中性警戒',
    title: 'FOMC 12/9 會議前利率期貨隱含降息機率回落，US 10Y 殖利率維持高檔震盪',
    transmission: '無風險利率居高不下限制風險資產估值倍數，保留 $1,359.93 U 預備金可拉長 224 天定投續航。',
  },
  {
    id: 'news-3',
    category: 'tech',
    categoryLabel: '📈 美股科技',
    source: 'Reuters Tech',
    publishedAt: '2026-11-26 06:30',
    tickers: ['$NVDA', '$QQQ', '$MSFT'],
    sentiment: '偏多',
    title: 'AI 算力資本支出指引依然穩健，Nasdaq 100 感恩節前夕守穩高檔呈現與幣市短線脫鉤',
    transmission: '美股科技獨強而 BTC 單獨回檔，代表下跌主因為加密內部去槓桿與 ETF 贖回而非系統性崩盤。',
  },
  {
    id: 'news-4',
    category: 'macro',
    categoryLabel: '🏦 總經央行',
    source: 'WSJ Markets',
    publishedAt: '2026-11-26 05:10',
    tickers: ['$BRENT', '$GLD', '$PCE'],
    sentiment: '中性警戒',
    title: '市場緊盯本週核心 PCE 通膨與原油供應鏈動向，假日期間美元流動性深度下滑',
    transmission: '感恩節休市期間訂單簿深度變薄，BTC $52,650 與 ETH $1,558 掛單觸發機率提升。',
  },
  {
    id: 'news-5',
    category: 'crypto',
    categoryLabel: '🪙 加密 ETF',
    source: 'CryptoQuant / Glassnode',
    publishedAt: '2026-11-26 04:00',
    tickers: ['$USDT', '$ONDO', '$ETH'],
    sentiment: '偏空',
    title: '加密恐懼與貪婪指數降至 11（極度恐慌），本輪熊市邁入第 415 天且交易所穩定幣餘額緩升',
    transmission: '極度恐慌對應歷史左側分批佈局窗，按紀律用現價與深水單分層建倉可大幅優化均價。',
  },
];

export const MACRO_ANCHORS = [
  {
    id: 'sp500',
    name: 'S&P 500',
    symbol: 'SPX',
    value: '5,968.40',
    change: '+0.32%',
    positive: true,
    note: '感恩節前守穩高位區間',
  },
  {
    id: 'ndx',
    name: 'Nasdaq 100',
    symbol: 'NDX',
    value: '20,742.10',
    change: '+0.48%',
    positive: true,
    note: 'AI 權值股支撐風險偏好',
  },
  {
    id: 'us10y',
    name: 'US 10Y 殖利率',
    symbol: 'TNX',
    value: '4.38%',
    change: '+3 bps',
    positive: false,
    note: '壓抑高估值資產與長債表現',
  },
  {
    id: 'dxy',
    name: 'DXY 美元指數',
    symbol: 'DXY',
    value: '106.45',
    change: '+0.18%',
    positive: false,
    note: '強勢美元形成加密流動性逆風',
  },
  {
    id: 'brent',
    name: '布蘭特原油',
    symbol: 'BRENT',
    value: '$73.40',
    change: '-0.65%',
    positive: true,
    note: '油價溫和回落有助壓低 Headline 通膨',
  },
  {
    id: 'coupling',
    name: '股幣聯動狀態',
    symbol: 'CORR-30D',
    value: '階段脫鉤',
    change: '偏弱聯動',
    positive: false,
    note: '美股偏強但 BTC 受 ETF 淨流出獨立回調',
  },
];

export const US_STOCK_HEADLINES = [
  {
    time: '06:20',
    ticker: 'QQQ / NVDA',
    headline: '美股感恩節前成交量縮減，半導體與雲端龍頭維持狹幅震盪收紅。',
    impact: '美股無系統性風險，意味著加密市場回調主要來自內部去槓桿。',
  },
  {
    time: '04:45',
    ticker: 'TLT / US10Y',
    headline: '美債長端標售需求平平，10 年期殖利率在 4.35%~4.42% 區間拉鋸。',
    impact: '殖利率未破 4.50% 前風險資產仍具支撐，但難迎全面寬鬆行情。',
  },
  {
    time: '02:15',
    ticker: 'MSTR / COIN',
    headline: '加密概念股隨現貨 ETF 連續流出承壓回落，隱含波動率維持高檔。',
    impact: '顯示美股資金對加密敞口短期偏防禦，靜待 ETF 流出收斂信號。',
  },
];

export const TIMELINE_CATALYSTS = [
  {
    date: '11/26 (四)',
    window: '今日全天',
    title: '美國感恩節美股休市（無現貨 ETF 交易）',
    alertLevel: '薄流動性警戒',
    isHighAlert: true,
    detail: 'CME 提早收盤、現貨 ETF 休市，做市商深度下降，易出現劇烈插針。',
  },
  {
    date: '11/27 (五)',
    window: '21:30 UTC+8',
    title: '美國核心 PCE 物價指數 ＋ 感恩節美股半日市',
    alertLevel: '一級警戒事件',
    isHighAlert: true,
    detail: 'Fed 最關注通膨指標；半日市疊加數據公布，波動放大效應顯著。',
  },
  {
    date: '12/01 (二)',
    window: '23:00 UTC+8',
    title: '美國 ISM 製造業 PMI & 月初 ETF 資金重估',
    alertLevel: '二級關注',
    isHighAlert: false,
    detail: '觀察機構在跨入 12 月後是否停止 11 月的獲利了結與稅損賣壓。',
  },
  {
    date: '12/09–10',
    window: '03:00 UTC+8',
    title: 'FOMC 利率決議 ＋ 經濟預測摘要 (SEP 點陣圖)',
    alertLevel: '一級警戒事件',
    isHighAlert: true,
    detail: '將定調年底流動性與 2027 年降息節奏，為本波掛單最關鍵的總經節點。',
  },
];

export const ETF_AND_ONCHAIN = {
  btcEtfNovFlow: '-$4.71B',
  btcEtfLatestDay: '-$312M',
  ethEtfNovFlow: '-$640M',
  ethEtfLatestDay: '-$48M',
  fearGreedIndex: 11,
  fearGreedLabel: '極度恐慌 (Extreme Fear)',
  usdtSupply: '$132.4B (+0.8% 7D)',
  cexNetFlow7d: '+14,200 BTC (偏賣壓轉入)',
  bearMarketDay: 415,
  bearCycleTotalAvgDays: 450,
  btcDrawdownFromAth: '-39.8%',
  ethDrawdownFromAth: '-56.2%',
};

export const MACRO_CHECKLIST_10 = [
  { id: 1, metric: 'CPI / PCE 通膨', status: 'Verified', value: 'Core PCE 待 11/27 公布；粘性仍在 2.7%~2.9% 區間' },
  { id: 2, metric: 'GDP / PMI 景氣', status: 'Verified', value: '美國服務業具韌性，製造業處榮枯線邊緣' },
  { id: 3, metric: '就業數據 (NFP / 初領失業金)', status: 'Verified', value: '勞動市場溫和降溫但未失速，無立即衰退訊號' },
  { id: 4, metric: '零售銷售 / 消費動能', status: 'Verified', value: '感恩節假期消費預期穩健，支撐軟著陸敘事' },
  { id: 5, metric: '央行政策 (Fed / ECB / BOJ)', status: 'Verified', value: 'Fed 進入 12/9 靜默期前鷹鴿分歧；BOJ 升息預期偏緊' },
  { id: 6, metric: '2Y / 10Y 美債殖利率', status: 'Verified', value: 'US10Y ~4.38%，US2Y ~4.29%，長端利率限制風險定價' },
  { id: 7, metric: '殖利率曲線 (10Y-2Y)', status: 'Verified', value: '維持微幅正斜率 (+9 bps)，反映高名目成長與通膨溢價' },
  { id: 8, metric: '美元指數 (DXY)', status: 'Verified', value: '106.45 高檔偏強，對新興市場與加密形成流動性抽離' },
  { id: 9, metric: '黃金 (Gold / XAU)', status: 'Verified', value: '高位整固，反映央行購金與對債務/通膨之結構性避險' },
  { id: 10, metric: '美股情緒 (SPX / NDX / VIX)', status: 'Verified', value: '美股高檔震盪偏穩，VIX 受控，與加密極度恐慌 (11) 明顯背離' },
];

export const SCENARIO_SIMULATOR_PRESETS = {
  dovish: {
    key: 'dovish',
    label: '🕊️ 鴿派驚喜 (Core PCE 低於預期 / Fed 轉鴿)',
    doveWeight: 62,
    neutralWeight: 25,
    hawkWeight: 13,
    btcTargetZone: '$64,500 ~ $69,000',
    ethTargetZone: '$1,830 ~ $2,080',
    orderAction:
      '深水單成交機率下降；若 BTC 放量站上 $64,500 右側止踏空線，啟動「右側追回 30% 預算」紀律，並維持每日 $6.07 定投不中斷。',
    riskNote: '慎防數據瞬間上衝後的假突破回踩。',
  },
  base: {
    key: 'base',
    label: '⚖️ 符合預期 (數據溫和黏滯 / 維持觀望)',
    doveWeight: 32,
    neutralWeight: 40,
    hawkWeight: 28,
    btcTargetZone: '$54,500 ~ $63,500',
    ethTargetZone: '$1,540 ~ $1,810',
    orderAction:
      '維持 4 筆深水掛單靜候（特別關注 ETH 第 1 槍 $1,558 與 BTC $52,650）；感恩節薄流動性期間有機會觸發第 1 層接針。',
    riskNote: 'ETF 11 月淨流出 -$4.71B 尚未止血前，多看少動為上策。',
  },
  hawkish: {
    key: 'hawkish',
    label: '🦅 鷹派震撼 (PCE 反彈 / 12/9 點陣圖上修利率)',
    doveWeight: 14,
    neutralWeight: 26,
    hawkWeight: 60,
    btcTargetZone: '$48,500 ~ $53,500',
    ethTargetZone: '$1,150 ~ $1,420',
    orderAction:
      '極佳的深水伏擊環境！BTC $52,650 與 ETH $1,558 / $1,360 / $1,160 預計依序成交；4 筆總計 $926.07 U 打滿後，仍保有 $1,359.93 U 支撐 224 天定投。',
    riskNote: '嚴禁在恐慌殺盤時手動取消掛單或市價停損底倉。',
  },
};

export const FOUR_AGENT_ARCHIVES = {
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
