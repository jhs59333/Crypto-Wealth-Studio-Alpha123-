/**
 * Dynamic 5-Year Track Recommended Tokens Engine.
 * Pure ESM with zero browser-only dependencies so CLI cron scripts, Vercel Serverless APIs,
 * and React components share identical schemas, ranking rules, and fallback protection.
 *
 * Schedule: Every Monday 00:00 Asia/Taipei (UTC+8) -> UTC cron `0 16 * * 0`.
 * Data sources: CoinGecko /coins/markets (primary), DeFiLlama /protocols (TVL), Binance 24hr Ticker (fallback),
 * optional Gemini API refinement (strict JSON schema).
 */

export const TRACK_TOKENS_CACHE_KEY = 'cws_v17_track_tokens_cache';
export const TRACK_TOKENS_COOLDOWN_MS = 60_000;
export const TRACK_TOKENS_SNAPSHOT_URL = '/data/track-recommended-tokens.json';
export const TRACK_TOKENS_API_URL = '/api/track-recommended-tokens';
export const TRACK_TOKENS_SCHEDULE_LABEL = '每週一 00:00 自動更新';

export const TRACK_TOKEN_TIERS = ['核心龍頭', '成長中堅', '高潛力黑馬'];
export const TRACK_TOKEN_RISK_LEVELS = ['低', '中', '高', '極高'];
export const PORTFOLIO_CORE_SYMBOLS = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);

const VALID_TIER_SET = new Set(TRACK_TOKEN_TIERS);
const VALID_RISK_SET = new Set(TRACK_TOKEN_RISK_LEVELS);

/**
 * Candidate pools covering 100% of:
 * - All 6 FIVE_YEAR_BREAKOUT_TRACKS
 * - All 10 BUZZ_NARRATIVES fallback IDs
 * Each pool contains >= 3 candidates spanning all 3 tiers so live ranking can dynamically
 * rotate leaders/growth/dark-horse picks while guaranteeing zero blank tracks.
 */
export const TRACK_CANDIDATE_POOLS = {
  // === 6 Structural 5-Year Breakout Tracks ===
  rwa_institutional_settlement: [
    {
      symbol: 'LINK',
      name: 'Chainlink',
      coingeckoId: 'chainlink',
      binanceSymbol: 'LINKUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '核心長抱',
      shortNote: '跨鏈結算與預言機標準',
      buyThesis: '壟斷多鏈數據喂價、PoR 儲備證明與機構跨鏈 CCIP 結算標準',
      catalyst5Y: '2026–2031 傳統銀行與清算所將 CCIP 納入代幣化基金與股票 24/7 結算標準管線。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'ONDO',
      name: 'Ondo Finance',
      coingeckoId: 'ondo-finance',
      defiLlamaSlug: 'ondo-finance',
      binanceSymbol: 'ONDOUSDT',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '美債代幣化機構龍頭',
      buyThesis: '合規美債與貨幣基金上鏈領頭羊，直接承接機構無風險收益需求',
      catalyst5Y: '代幣化美債獲准充當全球衍生品保證金與鏈上回購抵押品，帶動 TVL 倍數成長。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'PENDLE',
      name: 'Pendle',
      coingeckoId: 'pendle',
      defiLlamaSlug: 'pendle',
      binanceSymbol: 'PENDLEUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: 'RWA收益拆分利率引擎',
      buyThesis: '卡位鏈上固定利率與生息資產本息拆分市場，協議費用彈性極高',
      catalyst5Y: '生息穩定幣與 RWA 債息普及，讓鏈上利率衍生品成為兆級機構避險標配。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'HBAR',
      name: 'Hedera',
      coingeckoId: 'hedera-hashgraph',
      binanceSymbol: 'HBARUSDT',
      preferredTier: '成長中堅',
      riskLevel: '中',
      allocationRole: '逢回分批',
      shortNote: '企業治理合規清算帳本',
      buyThesis: '大型企業理事會治理與低費高確定性最終確認，契合機構代幣化需求',
      catalyst5Y: '跨境銀行清算、碳權與企業供應鏈資產代幣化於主網規模化落地。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'SYRUP',
      name: 'Maple Finance',
      coingeckoId: 'syrup',
      defiLlamaSlug: 'maple',
      preferredTier: '高潛力黑馬',
      riskLevel: '極高',
      allocationRole: '小倉博弈',
      shortNote: '機構級鏈上私募信貸',
      buyThesis: '專攻機構超額抵押信貸與現金管理池，受惠私募信貸代幣化趨勢',
      catalyst5Y: '合規信貸基金轉向鏈上透明放貸，帶動協議費與回購現金流躍升。',
      fallbackMarketCapTier: 'Small Cap',
    },
  ],
  stablecoin_payfi_rails: [
    {
      symbol: 'ETH',
      name: 'Ethereum',
      coingeckoId: 'ethereum',
      binanceSymbol: 'ETHUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '核心長抱',
      shortNote: '最大穩定幣結算母鏈',
      buyThesis: '承載全球過半合規穩定幣流動性與 L2 匯總結算安全性',
      catalyst5Y: '歐美穩定幣法案落地，銀行與科技巨頭優先在以太坊及其 L2 生態部署支付軌。',
      fallbackMarketCapTier: 'Mega Cap',
    },
    {
      symbol: 'XRP',
      name: 'XRP',
      coingeckoId: 'ripple',
      binanceSymbol: 'XRPUSDT',
      preferredTier: '成長中堅',
      riskLevel: '中',
      allocationRole: '逢回分批',
      shortNote: '跨境支付合規清算網',
      buyThesis: '長期深耕銀行與匯款機構通道，搭配合規穩定幣拓展全球清算版圖',
      catalyst5Y: '跨境支付機構與金融科技平台擴大採用鏈上即時流動性清算網路。',
      fallbackMarketCapTier: 'Mega Cap',
    },
    {
      symbol: 'TRX',
      name: 'TRON',
      coingeckoId: 'tron',
      binanceSymbol: 'TRXUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '中',
      allocationRole: '收益配置',
      shortNote: '高頻USDT轉帳結算層',
      buyThesis: '新興市場與商戶小額高頻穩定幣轉帳護城河深厚，手續費收入穩健',
      catalyst5Y: '全球穩定幣支付滲透率攀升，持續推高底層網路轉帳量與通縮銷毀。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'BNB',
      name: 'BNB',
      coingeckoId: 'binancecoin',
      binanceSymbol: 'BNBUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '核心長抱',
      shortNote: '全球交易與穩定幣入口',
      buyThesis: '頭部交易所現金流與季度銷毀支撐，並承接大量零售穩定幣結算流量',
      catalyst5Y: '法幣合規通道與支付卡生態擴張，鞏固全球最大散戶鏈上流動性入口。',
      fallbackMarketCapTier: 'Mega Cap',
    },
    {
      symbol: 'XLM',
      name: 'Stellar',
      coingeckoId: 'stellar',
      binanceSymbol: 'XLMUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: '低費跨境匯款與USDC軌',
      buyThesis: '專注普惠金融與法幣出入金網關，具備穩固的合規穩定幣合作網路',
      catalyst5Y: '新興市場匯款與人道救援發放全面導入低成本穩定幣結算軌道。',
      fallbackMarketCapTier: 'Large Cap',
    },
  ],
  sovereign_btc_btcfi: [
    {
      symbol: 'BTC',
      name: 'Bitcoin',
      coingeckoId: 'bitcoin',
      binanceSymbol: 'BTCUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '低',
      allocationRole: '核心長抱',
      shortNote: '機構ETF與主權儲備',
      buyThesis: '全球唯一去中心化硬通貨，主權債務擴張背景下的資產負債表核心底倉',
      catalyst5Y: '2028 減半疊加主權基金與財富管理機構配置比例常態化推升稀缺溢價。',
      fallbackMarketCapTier: 'Mega Cap',
    },
    {
      symbol: 'STX',
      name: 'Stacks',
      coingeckoId: 'blockstack',
      binanceSymbol: 'STXUSDT',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '比特幣智能合約與L2',
      buyThesis: '最成熟的比特幣二層合約生態之一，直接受惠 BTC 資產資本效率釋放',
      catalyst5Y: 'sBTC 去中心化雙向錨定成熟後，引導龐大沉睡比特幣流入鏈上借貸與支付。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'SOLV',
      name: 'Solv Protocol',
      coingeckoId: 'solv-protocol',
      defiLlamaSlug: 'solv-protocol',
      binanceSymbol: 'SOLVUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: 'BTCFi機構質押生息層',
      buyThesis: '打造跨鏈比特幣儲備與低風險收益層，搶佔機構級 BTC 流動性入口',
      catalyst5Y: '機構託管商支援合規 BTC 生息產品，帶動鏈上 BTCFi 總鎖倉量跳躍成長。',
      fallbackMarketCapTier: 'Small Cap',
    },
    {
      symbol: 'BB',
      name: 'BounceBit',
      coingeckoId: 'bouncebit',
      defiLlamaSlug: 'bouncebit',
      binanceSymbol: 'BBUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '極高',
      allocationRole: '小倉博弈',
      shortNote: 'CeDeFi比特幣再質押',
      buyThesis: '結合合規託管收益與鏈上資金費率套利，切入 BTC 收益化利基市場',
      catalyst5Y: 'RWA 國債收益結合比特幣抵押套利模式獲更多高淨值與機構資金採用。',
      fallbackMarketCapTier: 'Small Cap',
    },
    {
      symbol: 'WBTC',
      name: 'Wrapped Bitcoin',
      coingeckoId: 'wrapped-bitcoin',
      binanceSymbol: 'WBTCUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '低',
      allocationRole: '核心長抱',
      shortNote: 'DeFi主流錨定比特幣',
      buyThesis: '跨鏈與以太坊生態歷史最悠久的 BTC 抵押品形態，流動性深度居首',
      catalyst5Y: '鏈上借貸與永續抵押市場擴容，持續帶動錨定比特幣跨鏈結算需求。',
      fallbackMarketCapTier: 'Large Cap',
    },
  ],
  agentic_ai_economy: [
    {
      symbol: 'TAO',
      name: 'Bittensor',
      coingeckoId: 'bittensor',
      binanceSymbol: 'TAOUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '高',
      allocationRole: '核心長抱',
      shortNote: '去中心化AI子網龍頭',
      buyThesis: '以代幣激勵全球開源模型與推理子網協作，具備 AI×Crypto 最強共識',
      catalyst5Y: '子網生態走向商業 API 收費與企業推理採購，形成真實需求與稀缺供給飛輪。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'RENDER',
      name: 'Render Network',
      coingeckoId: 'render-token',
      binanceSymbol: 'RENDERUSDT',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '分散式GPU算力租賃',
      buyThesis: '整合全球閒置 GPU 算力服務影視渲染與 AI 推論，具真實付費銷毀模型',
      catalyst5Y: '生成式 AI 與空間運算算力缺口延續，推動分散式算力網路商用訂單放量。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'NEAR',
      name: 'NEAR Protocol',
      coingeckoId: 'near',
      binanceSymbol: 'NEARUSDT',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '鏈抽象與AI原生公鏈',
      buyThesis: '主打鏈抽象與用戶意圖交易架構，大幅降低 AI 代理跨鏈自主操作門檻',
      catalyst5Y: '多代理協作框架將帳戶抽象錢包設為預設，帶動鏈上高頻微支付筆數爆發。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'VIRTUAL',
      name: 'Virtuals Protocol',
      coingeckoId: 'virtual-protocol',
      preferredTier: '高潛力黑馬',
      riskLevel: '極高',
      allocationRole: '小倉博弈',
      shortNote: 'AI代理經濟變現入口',
      buyThesis: '聚焦 AI Agent 發行、協作與鏈上收益分配，屬於高彈性敘事領跑標的',
      catalyst5Y: '自主代理跨平台接單與 M2M 微支付標準化，催生新型代理經濟體系。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'FET',
      name: 'Artificial Superintelligence',
      coingeckoId: 'fetch-ai',
      binanceSymbol: 'FETUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '多代理聯盟與數據路由',
      buyThesis: '整合多家老牌 AI 專案資源，專攻自動化代理框架與商業任務調度',
      catalyst5Y: '企業內部多代理工作流接軌外部鏈上結算與 API 按次計費協定。',
      fallbackMarketCapTier: 'Mid Cap',
    },
  ],
  onchain_orderbook_cashflow_defi: [
    {
      symbol: 'AAVE',
      name: 'Aave',
      coingeckoId: 'aave',
      defiLlamaSlug: 'aave',
      binanceSymbol: 'AAVEUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '核心長抱',
      shortNote: '去中心化借貸霸主基座',
      buyThesis: '多輪牛熊零壞帳實戰驗證，TVL 與真實借貸利息收入穩居 DeFi 之首',
      catalyst5Y: 'V4 統一流動性與機構白名單資金池上線，疊加代幣經濟回購與現金流捕獲。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'UNI',
      name: 'Uniswap',
      coingeckoId: 'uniswap',
      defiLlamaSlug: 'uniswap',
      binanceSymbol: 'UNIUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '核心長抱',
      shortNote: '最大DEX與費用開關潛力',
      buyThesis: '全網現貨 DEX 絕對流量入口，品牌認知與開發者生態難以撼動',
      catalyst5Y: '法規明朗化推動手續費開關啟動與自有 L2 結算層收入持續回流。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'HYPE',
      name: 'Hyperliquid',
      coingeckoId: 'hyperliquid',
      defiLlamaSlug: 'hyperliquid',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '頂級創收鏈上永續DEX',
      buyThesis: '自建高性能訂單簿 L1 逼近 CEX 體驗，手續費收入高度集中用於回購',
      catalyst5Y: '永續 DEX 市佔率持續侵蝕二三線 CEX，並延伸至外匯與 24/7 股指衍生品。',
      fallbackMarketCapTier: 'Large Cap',
    },
    {
      symbol: 'ENA',
      name: 'Ethena',
      coingeckoId: 'ethena',
      defiLlamaSlug: 'ethena',
      binanceSymbol: 'ENAUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: '合成美元費率套利引擎',
      buyThesis: '以現貨抵押搭配永續空單對沖創造原生收益，資金規模隨牛市彈性放大',
      catalyst5Y: 'USDe 成為主流交易所與 DeFi 抵押保證金，放大協議現金流與網路效應。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'MORPHO',
      name: 'Morpho',
      coingeckoId: 'morpho',
      defiLlamaSlug: 'morpho',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: '模組化策展借貸金庫',
      buyThesis: '極簡無許可借貸底層搭配風險策展金庫，深受機構與頭部錢包整合青睞',
      catalyst5Y: '成為新一代機構級 RWA 抵押與錢包內建理財的標準化鏈上收益層。',
      fallbackMarketCapTier: 'Mid Cap',
    },
  ],
  zk_verifiable_compute_privacy: [
    {
      symbol: 'ZEC',
      name: 'Zcash',
      coingeckoId: 'zcash',
      binanceSymbol: 'ZECUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '高',
      allocationRole: '逢回分批',
      shortNote: '零知識隱私協議先驅',
      buyThesis: '最深厚的零知識密碼學研究傳承，支援可選擇性揭露兼顧隱私與稽核',
      catalyst5Y: '企業與個人對合規鏈上隱私支付需求升溫，重塑成熟隱私資產估值。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'STRK',
      name: 'Starknet',
      coingeckoId: 'starknet',
      binanceSymbol: 'STRKUSDT',
      preferredTier: '成長中堅',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: 'STARK可驗證計算基建',
      buyThesis: '抗量子潛力 STARK 證明技術領先，支援鏈外重計算與高併發應用架構',
      catalyst5Y: '即時證明硬體成本指數下降，打通 ZK-ML、遊戲與比特幣結算層驗證需求。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'ZK',
      name: 'ZKsync',
      coingeckoId: 'zksync',
      binanceSymbol: 'ZKUSDT',
      preferredTier: '高潛力黑馬',
      riskLevel: '高',
      allocationRole: '小倉博弈',
      shortNote: 'ZK擴容與企業彈性鏈',
      buyThesis: 'Elastic Chain 架構讓銀行與企業可發行共享流動性的零知識專屬鏈',
      catalyst5Y: '機構級 RWA 私有驗證鏈接入公開以太坊流動性，推高證明與跨鏈需求。',
      fallbackMarketCapTier: 'Mid Cap',
    },
    {
      symbol: 'RAIL',
      name: 'Railgun',
      coingeckoId: 'railgun',
      preferredTier: '高潛力黑馬',
      riskLevel: '極高',
      allocationRole: '小倉博弈',
      shortNote: '鏈上隱私DeFi交易中繼',
      buyThesis: '直接嵌入 EVM 智能合約提供隱私交易與餘額保護，屬高風險利基先鋒',
      catalyst5Y: 'ZK-KYC 與合規來源證明完善後，釋放專業交易員與企業財務隱私需求。',
      fallbackMarketCapTier: 'Small Cap',
    },
    {
      symbol: 'ADA',
      name: 'Cardano',
      coingeckoId: 'cardano',
      binanceSymbol: 'ADAUSDT',
      preferredTier: '核心龍頭',
      riskLevel: '中',
      allocationRole: '逢回分批',
      shortNote: '形式化驗證與隱私側鏈',
      buyThesis: '學術同行評審與高安全架構穩健，積極布局可審計隱私側鏈生態',
      catalyst5Y: '隱私側鏈與跨鏈互操作架構上線，吸引重視合規揭露的企業應用落地。',
      fallbackMarketCapTier: 'Large Cap',
    },
  ],

  // === 10 BUZZ_NARRATIVES Fallback Pools (100% Narrative Coverage) ===
  rwa: [
    { symbol: 'LINK', name: 'Chainlink', coingeckoId: 'chainlink', binanceSymbol: 'LINKUSDT', preferredTier: '核心龍頭', riskLevel: '中', allocationRole: '核心長抱', shortNote: '跨鏈預言機標準基建', buyThesis: '跨鏈預言機與傳統金融上鏈標準基建', catalyst5Y: '機構資產全天候鏈上清算標準化落地。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'ONDO', name: 'Ondo Finance', coingeckoId: 'ondo-finance', binanceSymbol: 'ONDOUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '美債代幣化代表標的', buyThesis: '美債與機構級資產代幣化代表標的', catalyst5Y: '代幣化國債廣泛充當衍生品抵押品。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'PENDLE', name: 'Pendle', coingeckoId: 'pendle', binanceSymbol: 'PENDLEUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '小倉博弈', shortNote: 'RWA收益拆分協議', buyThesis: 'RWA 鏈上收益拆分與機構利率協議', catalyst5Y: '生息資產擴容帶動鏈上利率市場爆發。', fallbackMarketCapTier: 'Mid Cap' },
  ],
  stablecoin_payfi: [
    { symbol: 'BNB', name: 'BNB', coingeckoId: 'binancecoin', binanceSymbol: 'BNBUSDT', preferredTier: '核心龍頭', riskLevel: '中', allocationRole: '核心長抱', shortNote: '交易所現金流與入口', buyThesis: '頭部交易所現金流、銷毀通縮與支付入口', catalyst5Y: '合規法幣出入金與穩定幣清算流量攀升。', fallbackMarketCapTier: 'Mega Cap' },
    { symbol: 'XRP', name: 'XRP', coingeckoId: 'ripple', binanceSymbol: 'XRPUSDT', preferredTier: '成長中堅', riskLevel: '中', allocationRole: '逢回分批', shortNote: '跨境支付合規清算層', buyThesis: '跨境支付合規清算與機構結算通道', catalyst5Y: '機構支付網路採用鏈上即時美元結算。', fallbackMarketCapTier: 'Mega Cap' },
    { symbol: 'TRX', name: 'TRON', coingeckoId: 'tron', binanceSymbol: 'TRXUSDT', preferredTier: '高潛力黑馬', riskLevel: '中', allocationRole: '收益配置', shortNote: '高頻USDT轉帳結算層', buyThesis: '全球高頻 USDT 穩定幣轉帳結算層', catalyst5Y: '新興市場穩定幣支付滲透率持續拉升。', fallbackMarketCapTier: 'Large Cap' },
  ],
  btc_etf: [
    { symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', binanceSymbol: 'BTCUSDT', preferredTier: '核心龍頭', riskLevel: '低', allocationRole: '核心長抱', shortNote: 'ETF與主權儲備核心', buyThesis: '機構現貨 ETF 與主權儲備核心資產', catalyst5Y: '2028 減半疊加機構與主權儲備常態配置。', fallbackMarketCapTier: 'Mega Cap' },
    { symbol: 'STX', name: 'Stacks', coingeckoId: 'blockstack', binanceSymbol: 'STXUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '比特幣L2智能合約', buyThesis: '比特幣智能合約與 L2 擴容龍頭', catalyst5Y: 'BTCFi 雙向錨定釋放沉睡比特幣流動性。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'SOLV', name: 'Solv Protocol', coingeckoId: 'solv-protocol', binanceSymbol: 'SOLVUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '小倉博弈', shortNote: 'BTCFi質押收益協議', buyThesis: 'BTCFi 質押收益與機構流動性釋放', catalyst5Y: '合規託管帶動比特幣鏈上生息規模倍增。', fallbackMarketCapTier: 'Small Cap' },
  ],
  ai_agents: [
    { symbol: 'TAO', name: 'Bittensor', coingeckoId: 'bittensor', binanceSymbol: 'TAOUSDT', preferredTier: '核心龍頭', riskLevel: '高', allocationRole: '核心長抱', shortNote: '去中心化AI子網算力', buyThesis: '去中心化 AI 子網算力與推理激勵龍頭', catalyst5Y: '子網商業推理採購推升真實需求飛輪。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'RENDER', name: 'Render Network', coingeckoId: 'render-token', binanceSymbol: 'RENDERUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '分散式GPU算力租賃', buyThesis: '分散式 GPU 算力租賃與渲染網路基建', catalyst5Y: 'AI 推論算力缺口推動商用租賃放量。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'VIRTUAL', name: 'Virtuals Protocol', coingeckoId: 'virtual-protocol', preferredTier: '高潛力黑馬', riskLevel: '極高', allocationRole: '小倉博弈', shortNote: 'AI代理經濟變現入口', buyThesis: 'AI Agent 經濟變現與自主協作平台', catalyst5Y: '機器間微支付標準成熟催生代理經濟。', fallbackMarketCapTier: 'Mid Cap' },
  ],
  defi_perp: [
    { symbol: 'AAVE', name: 'Aave', coingeckoId: 'aave', binanceSymbol: 'AAVEUSDT', preferredTier: '核心龍頭', riskLevel: '中', allocationRole: '核心長抱', shortNote: '去中心化借貸霸主', buyThesis: '去中心化借貸霸主與機構級資金池基座', catalyst5Y: '統一流動性架構疊加協議回購價值捕獲。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'HYPE', name: 'Hyperliquid', coingeckoId: 'hyperliquid', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '高創收鏈上永續DEX', buyThesis: '頂級創收鏈上永續訂單簿 DEX 標竿', catalyst5Y: '永續 DEX 市佔持續侵蝕二三線中心化平台。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'ENA', name: 'Ethena', coingeckoId: 'ethena', binanceSymbol: 'ENAUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '小倉博弈', shortNote: '合成美元費率套利', buyThesis: '合成美元與衍生品資金費率套利引擎', catalyst5Y: '成為跨平台主流保證金抵押穩定資產。', fallbackMarketCapTier: 'Mid Cap' },
  ],
  l2_zk: [
    { symbol: 'ARB', name: 'Arbitrum', coingeckoId: 'arbitrum', binanceSymbol: 'ARBUSDT', preferredTier: '核心龍頭', riskLevel: '高', allocationRole: '逢回分批', shortNote: '以太坊主流Rollup核心', buyThesis: '以太坊流動性最深厚的主流 Rollup 核心', catalyst5Y: '共享排序器與企業級專屬鏈生態擴張。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'ZRO', name: 'LayerZero', coingeckoId: 'layerzero', binanceSymbol: 'ZROUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '波段配置', shortNote: '全鏈資產跨鏈傳輸標準', buyThesis: '全鏈資產與訊息跨鏈傳輸標準協議', catalyst5Y: '多鏈流動性碎片化推升通用互操作需求。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'ZK', name: 'ZKsync', coingeckoId: 'zksync', binanceSymbol: 'ZKUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '小倉博弈', shortNote: '零知識擴容企業架構', buyThesis: '零知識證明擴容與企業彈性鏈架構', catalyst5Y: '機構隱私鏈與公開以太坊互操作加速。', fallbackMarketCapTier: 'Mid Cap' },
  ],
  l1_infra: [
    { symbol: 'ETH', name: 'Ethereum', coingeckoId: 'ethereum', binanceSymbol: 'ETHUSDT', preferredTier: '核心龍頭', riskLevel: '中', allocationRole: '核心長抱', shortNote: '機構級結算母鏈霸主', buyThesis: '機構結算基座與最深厚 DeFi 抵押品母鏈', catalyst5Y: 'RWA 與合規穩定幣持續沉澱於核心生態。', fallbackMarketCapTier: 'Mega Cap' },
    { symbol: 'SUI', name: 'Sui', coingeckoId: 'sui', binanceSymbol: 'SUIUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '高效Move語言新公鏈', buyThesis: '新一代 Move 語言高效鏈與低延遲體驗', catalyst5Y: '消費級應用與高頻鏈上訂單簿持續吸客。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'AVAX', name: 'Avalanche', coingeckoId: 'avalanche-2', binanceSymbol: 'AVAXUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '波段配置', shortNote: '企業客製化子網生態', buyThesis: '企業客製化子網與機構鏈上試驗首選之一', catalyst5Y: '金融機構專屬合規子網進入正式商用階段。', fallbackMarketCapTier: 'Large Cap' },
  ],
  depin: [
    { symbol: 'TAO', name: 'Bittensor', coingeckoId: 'bittensor', binanceSymbol: 'TAOUSDT', preferredTier: '核心龍頭', riskLevel: '高', allocationRole: '核心長抱', shortNote: '去中心化AI算力激勵', buyThesis: '去中心化 AI 子網算力與模型激勵龍頭', catalyst5Y: '企業推理採購與專業模型市場成形。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'RENDER', name: 'Render Network', coingeckoId: 'render-token', binanceSymbol: 'RENDERUSDT', preferredTier: '成長中堅', riskLevel: '高', allocationRole: '逢回分批', shortNote: '分散式GPU算力租賃', buyThesis: '分散式 GPU 算力租賃與 AI 渲染基礎設施', catalyst5Y: '全球 GPU 算力緊缺帶動真實商用現金流。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'HBAR', name: 'Hedera', coingeckoId: 'hedera-hashgraph', binanceSymbol: 'HBARUSDT', preferredTier: '高潛力黑馬', riskLevel: '中', allocationRole: '逢回分批', shortNote: '企業物聯網可稽核帳本', buyThesis: '企業理事會治理與低費高確定性微支付帳本', catalyst5Y: '企業物聯網與數據簽章稽核規模上鏈。', fallbackMarketCapTier: 'Large Cap' },
  ],
  meme: [
    { symbol: 'DOGE', name: 'Dogecoin', coingeckoId: 'dogecoin', binanceSymbol: 'DOGEUSDT', preferredTier: '核心龍頭', riskLevel: '高', allocationRole: '波段配置', shortNote: '最強迷因共識風向標', buyThesis: '全球最強迷因共識與高流動性情緒風向標', catalyst5Y: '社群文化與潛在微支付應用持續帶動流動性。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'PEPE', name: 'Pepe', coingeckoId: 'pepe', binanceSymbol: 'PEPEUSDT', preferredTier: '成長中堅', riskLevel: '極高', allocationRole: '小倉博弈', shortNote: '高彈性社群情緒指標', buyThesis: '以太坊生態代表性高流動性迷因情緒載體', catalyst5Y: '週期流動性外溢時具備高度β彈性表現。', fallbackMarketCapTier: 'Mid Cap' },
    { symbol: 'TON', name: 'Toncoin', coingeckoId: 'the-open-network', binanceSymbol: 'TONUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '小倉博弈', shortNote: 'Telegram超級社交入口', buyThesis: '背靠十億級社交應用入口與小遊戲分發通道', catalyst5Y: '社交內建錢包推動加密支付大眾普及化。', fallbackMarketCapTier: 'Large Cap' },
  ],
  macro_policy: [
    { symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', binanceSymbol: 'BTCUSDT', preferredTier: '核心龍頭', riskLevel: '低', allocationRole: '核心長抱', shortNote: '主權債與法幣對沖核心', buyThesis: '主權債務剛性擴張背景下的全球硬通貨錨', catalyst5Y: '各國央行與財政風險加劇推動儲備需求。', fallbackMarketCapTier: 'Mega Cap' },
    { symbol: 'LINK', name: 'Chainlink', coingeckoId: 'chainlink', binanceSymbol: 'LINKUSDT', preferredTier: '成長中堅', riskLevel: '中', allocationRole: '核心長抱', shortNote: '合規跨鏈與PoR驗證層', buyThesis: '監管明朗後金融機構接入鏈上的標準驗證橋', catalyst5Y: '跨銀行儲備證明與合規結算全面導入。', fallbackMarketCapTier: 'Large Cap' },
    { symbol: 'ONDO', name: 'Ondo Finance', coingeckoId: 'ondo-finance', binanceSymbol: 'ONDOUSDT', preferredTier: '高潛力黑馬', riskLevel: '高', allocationRole: '逢回分批', shortNote: '合規美債利率上鏈代表', buyThesis: '直接受惠美國高利率環境與證券法規明朗化', catalyst5Y: '傳統貨幣基金加快上鏈並開通二級抵押。', fallbackMarketCapTier: 'Mid Cap' },
  ],
};

const GENERIC_FALLBACK_TOKENS = [
  TRACK_CANDIDATE_POOLS.sovereign_btc_btcfi[0], // BTC
  TRACK_CANDIDATE_POOLS.stablecoin_payfi_rails[0], // ETH
  TRACK_CANDIDATE_POOLS.rwa_institutional_settlement[0], // LINK
];

const FIVE_YEAR_TRACK_IDS = [
  'rwa_institutional_settlement',
  'stablecoin_payfi_rails',
  'sovereign_btc_btcfi',
  'agentic_ai_economy',
  'onchain_orderbook_cashflow_defi',
  'zk_verifiable_compute_privacy',
];

const NARRATIVE_IDS = [
  'rwa',
  'stablecoin_payfi',
  'btc_etf',
  'ai_agents',
  'defi_perp',
  'l2_zk',
  'l1_infra',
  'depin',
  'meme',
  'macro_policy',
];

function toFiniteOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function truncateShortNote(str, maxLen = 15) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '賽道結構核心觀察';
  return Array.from(clean).slice(0, maxLen).join('');
}

export function classifyMarketCapTier(marketCapUsd, fallbackTier = 'Mid Cap') {
  const cap = toFiniteOrNull(marketCapUsd);
  if (cap === null || cap <= 0) return fallbackTier;
  if (cap >= 50e9) return 'Mega Cap';
  if (cap >= 5e9) return 'Large Cap';
  if (cap >= 1e9) return 'Mid Cap';
  return 'Small Cap';
}

export function formatTaipeiMmDdHm(tsMs = Date.now()) {
  const safeMs = Number.isFinite(Number(tsMs)) ? Number(tsMs) : Date.now();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(safeMs));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hr = map.hour === '24' ? '00' : map.hour;
  return `${map.month}/${map.day} ${hr}:${map.minute}`;
}

export function formatCompactUsd(val) {
  const n = toFiniteOrNull(val);
  if (n === null || n <= 0) return '—';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function formatSignedPct(val, digits = 1) {
  const n = toFiniteOrNull(val);
  if (n === null) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

const DEFAULT_INVALIDATION_BY_TIER = {
  核心龍頭: '連續兩季核心網路用量或機構流入轉負，或協議安全出現系統性缺陷即降級重評。',
  成長中堅: '鏈上市占與協議收入連續兩季衰退，且被競品取代關鍵標準管線即暫停加倉。',
  高潛力黑馬: 'TVL 或真實交易費連跌逾 50% 或代幣經濟出現惡性稀釋時，移除追蹤清單。',
};

const VALID_ROTATION_STATUS_SET = new Set(['new_entry', 'momentum_up', 'cooling_watch', 'unchanged']);

function defaultInvalidationRule(tier, symbol) {
  if (symbol === 'BTC') return '協定安全遭破壞或全球主權/ETF 機構儲備邏輯出現結構性反轉即重評。';
  if (symbol === 'ETH') return '主網共識失效或 RWA/L2 結算份額連兩季大幅流失予競品時降級。';
  if (symbol === 'LINK') return '機構預言機/CCIP 跨鏈標準遭大規模取代或協議安全性失效即重評。';
  return DEFAULT_INVALIDATION_BY_TIER[tier] || DEFAULT_INVALIDATION_BY_TIER['成長中堅'];
}

function buildDefaultWeeklyPulse(trackId, tokens = [], diffInfo = {}) {
  const added = Array.isArray(diffInfo.addedSymbols) ? diffInfo.addedSymbols : [];
  const up = tokens.filter((t) => t.rotationStatus === 'momentum_up').map((t) => t.symbol);
  const down = tokens.filter((t) => t.rotationStatus === 'cooling_watch').map((t) => t.symbol);
  if (added.length > 0) {
    return `本週輪動：${added.join('/')} 新進榜，持續檢視鏈上真實需求與現金流延續性。`;
  }
  if (up.length > 0) {
    return `${up.join('/')} 近 7D 動能轉強，留意估值與基本面 TVL 是否同步擴張。`;
  }
  if (down.length > 0) {
    return `${down.join('/')} 近 7D 動能降溫，維持分批觀察紀律並檢核證偽條件。`;
  }
  const lead = tokens[0]?.symbol || '龍頭標的';
  return `本週維持原定三層名單，以 ${lead} 領軍追蹤結構性採用與機構管線進度。`;
}

function normalizeCandidateToken(raw, fallback = null) {
  const symbol = String(raw?.symbol || fallback?.symbol || '').toUpperCase().trim();
  if (!symbol) return null;
  const tier = VALID_TIER_SET.has(raw?.tier)
    ? raw.tier
    : VALID_TIER_SET.has(raw?.preferredTier)
    ? raw.preferredTier
    : VALID_TIER_SET.has(fallback?.preferredTier)
    ? fallback.preferredTier
    : '成長中堅';
  const riskLevel = VALID_RISK_SET.has(raw?.riskLevel)
    ? raw.riskLevel
    : VALID_RISK_SET.has(fallback?.riskLevel)
    ? fallback.riskLevel
    : '高';
  const metricsRaw = raw?.metrics && typeof raw.metrics === 'object' ? raw.metrics : {};
  const marketCapUsd = toFiniteOrNull(metricsRaw.marketCapUsd);
  const priceUsd = toFiniteOrNull(metricsRaw.priceUsd);
  const volume24hUsd = toFiniteOrNull(metricsRaw.volume24hUsd);
  const change24hPct = toFiniteOrNull(metricsRaw.change24hPct);
  const change7dPct = toFiniteOrNull(metricsRaw.change7dPct);
  const change30dPct = toFiniteOrNull(metricsRaw.change30dPct);
  const tvlUsd = toFiniteOrNull(metricsRaw.tvlUsd);

  const rawInvalidation = String(raw?.invalidationRule || fallback?.invalidationRule || '').trim();
  const invalidationRule = rawInvalidation
    ? rawInvalidation.slice(0, 80)
    : defaultInvalidationRule(tier, symbol);
  const rotationStatus = VALID_ROTATION_STATUS_SET.has(raw?.rotationStatus)
    ? raw.rotationStatus
    : 'unchanged';

  return {
    symbol,
    name: String(raw?.name || fallback?.name || symbol).trim(),
    tier,
    riskLevel,
    allocationRole: String(raw?.allocationRole || fallback?.allocationRole || '逢回分批').trim(),
    shortNote: truncateShortNote(raw?.shortNote || fallback?.shortNote || raw?.buyThesis || fallback?.buyThesis, 15),
    buyThesis: String(raw?.buyThesis || fallback?.buyThesis || '').trim() || '賽道關鍵基礎設施與流動性承接標的。',
    catalyst5Y: String(raw?.catalyst5Y || fallback?.catalyst5Y || '').trim() || '隨 2026–2031 產業採用率與機構資金流入釋放長線空間。',
    invalidationRule,
    rotationStatus,
    isPortfolioCore: PORTFOLIO_CORE_SYMBOLS.has(symbol),
    metrics: {
      priceUsd: priceUsd !== null && priceUsd > 0 ? priceUsd : null,
      marketCapUsd: marketCapUsd !== null && marketCapUsd > 0 ? marketCapUsd : null,
      marketCapTier: String(
        metricsRaw.marketCapTier ||
          classifyMarketCapTier(marketCapUsd, fallback?.fallbackMarketCapTier || 'Mid Cap')
      ),
      volume24hUsd: volume24hUsd !== null && volume24hUsd >= 0 ? volume24hUsd : null,
      change24hPct: change24hPct !== null ? Number(change24hPct.toFixed(2)) : null,
      change7dPct: change7dPct !== null ? Number(change7dPct.toFixed(2)) : null,
      change30dPct: change30dPct !== null ? Number(change30dPct.toFixed(2)) : null,
      tvlUsd: tvlUsd !== null && tvlUsd > 0 ? tvlUsd : null,
    },
  };
}

function buildMetricsLookup({ cgMarkets = [], defiLlamaProtocols = [], binanceTickers = [] }) {
  const cgById = new Map();
  for (const row of Array.isArray(cgMarkets) ? cgMarkets : []) {
    if (row && row.id) cgById.set(String(row.id).toLowerCase(), row);
  }
  const llamaBySlug = new Map();
  for (const row of Array.isArray(defiLlamaProtocols) ? defiLlamaProtocols : []) {
    if (row && row.slug) llamaBySlug.set(String(row.slug).toLowerCase(), row);
  }
  const bnBySymbol = new Map();
  for (const row of Array.isArray(binanceTickers) ? binanceTickers : []) {
    if (row && row.symbol) bnBySymbol.set(String(row.symbol).toUpperCase(), row);
  }
  return { cgById, llamaBySlug, bnBySymbol };
}

function enrichCandidate(cand, lookup) {
  const cg = cand.coingeckoId ? lookup.cgById.get(String(cand.coingeckoId).toLowerCase()) : null;
  const ll = cand.defiLlamaSlug ? lookup.llamaBySlug.get(String(cand.defiLlamaSlug).toLowerCase()) : null;
  const bn = cand.binanceSymbol ? lookup.bnBySymbol.get(String(cand.binanceSymbol).toUpperCase()) : null;

  const priceUsd = toFiniteOrNull(cg?.current_price) ?? toFiniteOrNull(bn?.lastPrice);
  const marketCapUsd = toFiniteOrNull(cg?.market_cap);
  const volume24hUsd = toFiniteOrNull(cg?.total_volume) ?? toFiniteOrNull(bn?.quoteVolume);
  const change24hPct =
    toFiniteOrNull(cg?.price_change_percentage_24h_in_currency ?? cg?.price_change_percentage_24h) ??
    toFiniteOrNull(bn?.priceChangePercent);
  const change7dPct =
    toFiniteOrNull(cg?.price_change_percentage_7d_in_currency) ?? toFiniteOrNull(ll?.change_7d);
  const change30dPct = toFiniteOrNull(cg?.price_change_percentage_30d_in_currency);
  const tvlUsd = toFiniteOrNull(ll?.tvl);

  const hasLive =
    priceUsd !== null ||
    marketCapUsd !== null ||
    volume24hUsd !== null ||
    change24hPct !== null ||
    change7dPct !== null ||
    tvlUsd !== null;

  return {
    cand,
    hasLive,
    metrics: {
      priceUsd: priceUsd !== null && priceUsd > 0 ? priceUsd : null,
      marketCapUsd: marketCapUsd !== null && marketCapUsd > 0 ? marketCapUsd : null,
      marketCapTier: classifyMarketCapTier(marketCapUsd, cand.fallbackMarketCapTier),
      volume24hUsd: volume24hUsd !== null && volume24hUsd >= 0 ? volume24hUsd : null,
      change24hPct: change24hPct !== null ? Number(change24hPct.toFixed(2)) : null,
      change7dPct: change7dPct !== null ? Number(change7dPct.toFixed(2)) : null,
      change30dPct: change30dPct !== null ? Number(change30dPct.toFixed(2)) : null,
      tvlUsd: tvlUsd !== null && tvlUsd > 0 ? tvlUsd : null,
    },
  };
}

function scoreCandidateForTier(enriched, tier, idx) {
  const { metrics } = enriched;
  const mcapLog = metrics.marketCapUsd ? Math.log10(Math.max(metrics.marketCapUsd, 1e6)) : 0;
  const volLog = metrics.volume24hUsd ? Math.log10(Math.max(metrics.volume24hUsd, 1e5)) : 0;
  const tvlLog = metrics.tvlUsd ? Math.log10(Math.max(metrics.tvlUsd, 1e6)) : 0;
  const chg7 = metrics.change7dPct ?? 0;
  const chg30 = metrics.change30dPct ?? 0;
  const turnover =
    metrics.marketCapUsd && metrics.volume24hUsd
      ? Math.min(1, metrics.volume24hUsd / metrics.marketCapUsd)
      : 0;
  const tieBreak = Math.max(0, 1 - idx * 0.05);

  if (tier === '核心龍頭') {
    return mcapLog * 12 + tvlLog * 5 + volLog * 3 + Math.max(-10, Math.min(15, chg30 * 0.25)) + tieBreak;
  }
  if (tier === '成長中堅') {
    return mcapLog * 5 + tvlLog * 3 + volLog * 4 + turnover * 20 + Math.max(-15, Math.min(25, chg7 * 0.6 + chg30 * 0.3)) + tieBreak;
  }
  // 高潛力黑馬: favor momentum & turnover activity while rewarding live TVL/volume
  return turnover * 28 + Math.max(-15, Math.min(35, chg7 * 0.9 + chg30 * 0.45)) + volLog * 3 + tvlLog * 2 + tieBreak;
}

function selectThreeTierTokens(pool, lookup, aiTrackOverride = null) {
  const enrichedList = pool.map((cand) => enrichCandidate(cand, lookup));
  const used = new Set();
  const selected = [];

  for (const tier of TRACK_TOKEN_TIERS) {
    // Allow AI override pick if symbol is well-formed and not duplicated
    const aiPick = Array.isArray(aiTrackOverride)
      ? aiTrackOverride.find((x) => x?.tier === tier && x?.symbol && !used.has(String(x.symbol).toUpperCase()))
      : null;

    if (aiPick) {
      const matched = enrichedList.find((e) => e.cand.symbol === String(aiPick.symbol).toUpperCase());
      if (matched) {
        const norm = normalizeCandidateToken(
          {
            ...aiPick,
            metrics: matched.metrics,
          },
          matched.cand
        );
        if (norm) {
          used.add(norm.symbol);
          selected.push(norm);
          continue;
        }
      }
    }

    const tierPool = enrichedList
      .map((e, idx) => ({ e, idx }))
      .filter(({ e }) => e.cand.preferredTier === tier && !used.has(e.cand.symbol));
    const fallbackPool =
      tierPool.length > 0
        ? tierPool
        : enrichedList
            .map((e, idx) => ({ e, idx }))
            .filter(({ e }) => !used.has(e.cand.symbol));

    if (fallbackPool.length === 0) continue;

    fallbackPool.sort(
      (a, b) => scoreCandidateForTier(b.e, tier, b.idx) - scoreCandidateForTier(a.e, tier, a.idx)
    );
    const winner = fallbackPool[0].e;
    const norm = normalizeCandidateToken(
      {
        ...winner.cand,
        tier,
        metrics: winner.metrics,
      },
      winner.cand
    );
    if (norm) {
      used.add(norm.symbol);
      selected.push(norm);
    }
  }

  // Final hard guard: never fewer than 3 tokens
  for (const fb of GENERIC_FALLBACK_TOKENS) {
    if (selected.length >= 3) break;
    if (used.has(fb.symbol)) continue;
    const norm = normalizeCandidateToken({ ...fb, tier: TRACK_TOKEN_TIERS[selected.length] || '高潛力黑馬' }, fb);
    if (norm) {
      used.add(norm.symbol);
      selected.push(norm);
    }
  }
  return selected;
}

/**
 * Pure deterministic builder used by both CLI updater, Serverless API, and offline fallbacks.
 */
export function buildDynamicTrackTokens({
  cgMarkets = [],
  defiLlamaProtocols = [],
  binanceTickers = [],
  aiOverrides = null,
  nowMs = Date.now(),
  sourceLabel = null,
} = {}) {
  const lookup = buildMetricsLookup({ cgMarkets, defiLlamaProtocols, binanceTickers });
  const hasAnyLiveMarketData =
    (Array.isArray(cgMarkets) && cgMarkets.length > 0) ||
    (Array.isArray(defiLlamaProtocols) && defiLlamaProtocols.length > 0) ||
    (Array.isArray(binanceTickers) && binanceTickers.length > 0);

  const isFallback = !hasAnyLiveMarketData && !aiOverrides;
  const resolvedSource =
    sourceLabel ||
    (aiOverrides
      ? 'ai_live'
      : hasAnyLiveMarketData
      ? 'live_rules'
      : 'static_fallback');

  const tracks = {};
  for (const trackId of FIVE_YEAR_TRACK_IDS) {
    const pool = TRACK_CANDIDATE_POOLS[trackId] || GENERIC_FALLBACK_TOKENS;
    tracks[trackId] = selectThreeTierTokens(pool, lookup, aiOverrides?.tracks?.[trackId]);
  }

  const narrativeFallbacks = {};
  for (const narId of NARRATIVE_IDS) {
    const pool = TRACK_CANDIDATE_POOLS[narId] || GENERIC_FALLBACK_TOKENS;
    narrativeFallbacks[narId] = selectThreeTierTokens(pool, lookup, null);
  }

  return {
    schemaVersion: 1,
    scheduleNote: '每週一 00:00 (Asia/Taipei)',
    scheduleCronUtc: '0 16 * * 0',
    updatedAtMs: Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now(),
    updatedAtLabel: formatTaipeiMmDdHm(nowMs),
    source: resolvedSource,
    isFallback,
    aiEnriched: Boolean(aiOverrides),
    tracks,
    trackInsights: {},
    narrativeFallbacks,
  };
}

/**
 * Pure diff evaluator comparing next vs previous 5Y track token snapshots.
 * Flags new entries, removed symbols, 7D momentum surges (>= +10%) / cooling (<= -10%).
 */
export function computeTrackRotationDiff(nextPayload, prevPayload = null) {
  const diffByTrack = {};
  const hasPrevTracks = Boolean(
    prevPayload && typeof prevPayload === 'object' && prevPayload.tracks && typeof prevPayload.tracks === 'object'
  );

  for (const trackId of FIVE_YEAR_TRACK_IDS) {
    const nextList = Array.isArray(nextPayload?.tracks?.[trackId]) ? nextPayload.tracks[trackId] : [];
    const prevList = hasPrevTracks && Array.isArray(prevPayload.tracks[trackId]) ? prevPayload.tracks[trackId] : [];
    const prevMap = new Map(prevList.map((t) => [String(t?.symbol || '').toUpperCase(), t]));
    const nextSet = new Set(nextList.map((t) => String(t?.symbol || '').toUpperCase()));

    const addedSymbols = [];
    const removedSymbols = [];
    const statusBySymbol = {};

    for (const token of nextList) {
      const sym = String(token?.symbol || '').toUpperCase();
      if (!sym) continue;
      if (hasPrevTracks && prevList.length > 0 && !prevMap.has(sym)) {
        addedSymbols.push(sym);
        statusBySymbol[sym] = 'new_entry';
      } else {
        const chg7 = toFiniteOrNull(token?.metrics?.change7dPct);
        if (chg7 !== null && chg7 >= 10) statusBySymbol[sym] = 'momentum_up';
        else if (chg7 !== null && chg7 <= -10) statusBySymbol[sym] = 'cooling_watch';
        else statusBySymbol[sym] = 'unchanged';
      }
    }

    if (hasPrevTracks && prevList.length > 0) {
      for (const prevTok of prevList) {
        const sym = String(prevTok?.symbol || '').toUpperCase();
        if (sym && !nextSet.has(sym)) removedSymbols.push(sym);
      }
    }

    diffByTrack[trackId] = { addedSymbols, removedSymbols, statusBySymbol };
  }

  return diffByTrack;
}

/**
 * Attaches rotationStatus badges, trackInsights (weeklyPulse, added/removed symbols),
 * and gracefully preserves prior AI insights when fresh refresh falls back to rules-only.
 */
export function attachTrackRotationDiff(nextPayload, prevPayload = null, aiInsightsOverride = null) {
  if (!nextPayload || typeof nextPayload !== 'object' || !nextPayload.tracks) return nextPayload;
  const diffByTrack = computeTrackRotationDiff(nextPayload, prevPayload);
  const nextTracks = {};
  const nextInsights = {};
  const isFreshAi = Boolean(nextPayload.aiEnriched || aiInsightsOverride);
  const canPreservePrevAi = Boolean(!isFreshAi && prevPayload?.aiEnriched);

  for (const trackId of Object.keys(nextPayload.tracks)) {
    const rawList = Array.isArray(nextPayload.tracks[trackId]) ? nextPayload.tracks[trackId] : [];
    const diff = diffByTrack[trackId] || { addedSymbols: [], removedSymbols: [], statusBySymbol: {} };
    const prevTrackMap = new Map(
      (Array.isArray(prevPayload?.tracks?.[trackId]) ? prevPayload.tracks[trackId] : []).map((t) => [
        String(t?.symbol || '').toUpperCase(),
        t,
      ])
    );

    const enrichedList = rawList.map((tok) => {
      const sym = String(tok?.symbol || '').toUpperCase();
      const prevTok = prevTrackMap.get(sym);
      const preservedInvalidation =
        canPreservePrevAi && prevTok?.invalidationRule ? prevTok.invalidationRule : tok?.invalidationRule;
      return {
        ...tok,
        rotationStatus: diff.statusBySymbol[sym] || tok?.rotationStatus || 'unchanged',
        invalidationRule: String(preservedInvalidation || defaultInvalidationRule(tok?.tier, sym)).slice(0, 80),
      };
    });

    nextTracks[trackId] = enrichedList;

    const nextExistingInsight = nextPayload.trackInsights?.[trackId];
    const aiPulseRaw =
      aiInsightsOverride?.[trackId]?.weeklyPulse ||
      (nextPayload.aiEnriched && nextExistingInsight?.aiEnriched ? nextExistingInsight.weeklyPulse : null);
    const prevInsight = prevPayload?.trackInsights?.[trackId];
    const weeklyPulse =
      typeof aiPulseRaw === 'string' && aiPulseRaw.trim()
        ? aiPulseRaw.trim().slice(0, 80)
        : canPreservePrevAi && typeof prevInsight?.weeklyPulse === 'string' && prevInsight.weeklyPulse.trim()
        ? prevInsight.weeklyPulse.trim().slice(0, 80)
        : buildDefaultWeeklyPulse(trackId, enrichedList, diff);

    nextInsights[trackId] = {
      weeklyPulse,
      addedSymbols: diff.addedSymbols,
      removedSymbols: diff.removedSymbols,
      aiEnriched: Boolean(
        (typeof aiPulseRaw === 'string' && aiPulseRaw.trim()) ||
          (canPreservePrevAi && prevInsight?.aiEnriched)
      ),
    };
  }

  return {
    ...nextPayload,
    aiEnriched: Boolean(isFreshAi || Object.values(nextInsights).some((i) => i.aiEnriched)),
    tracks: nextTracks,
    trackInsights: nextInsights,
  };
}

/**
 * Formats a concise <= 25-line Taiwan Traditional Chinese Telegram weekly rotation brief.
 */
export function buildWeeklyTrackTokensDigest(
  winner,
  previous = null,
  { privacyMode = false, testMode = false } = {}
) {
  const TRACK_SHORT_NAMES = {
    rwa_institutional_settlement: 'RWA 機構結算',
    stablecoin_payfi_rails: '穩定幣 / PayFi',
    sovereign_btc_btcfi: '主權債 / BTCFi',
    agentic_ai_economy: 'AI Agent M2M',
    onchain_orderbook_cashflow_defi: 'DeFi 永續/金庫',
    zk_verifiable_compute_privacy: 'ZK / 合規隱私',
  };

  const withDiff =
    winner?.trackInsights && Object.keys(winner.trackInsights).length > 0
      ? winner
      : attachTrackRotationDiff(winner, previous);

  const srcBadge = withDiff?.aiEnriched
    ? 'Gemini AI 動態推演'
    : withDiff?.isFallback
    ? '靜態備援'
    : '動態規則引擎';

  const lines = [
    `• 更新：${withDiff?.updatedAtLabel || formatTaipeiMmDdHm()} (UTC+8)｜引擎：${srcBadge}`,
  ];

  let rotatedCount = 0;
  for (const trackId of FIVE_YEAR_TRACK_IDS) {
    const tokens = Array.isArray(withDiff?.tracks?.[trackId]) ? withDiff.tracks[trackId] : [];
    const insight = withDiff?.trackInsights?.[trackId] || {};
    const added = Array.isArray(insight.addedSymbols) ? insight.addedSymbols : [];
    const up = tokens.filter((t) => t.rotationStatus === 'momentum_up').map((t) => t.symbol);
    const down = tokens.filter((t) => t.rotationStatus === 'cooling_watch').map((t) => t.symbol);
    if (added.length > 0) rotatedCount += 1;

    const tags = [];
    if (added.length > 0) tags.push(`🆕${added.join('/')}`);
    if (up.length > 0) tags.push(`⬆️${up.join('/')}`);
    if (down.length > 0) tags.push(`⚠️${down.join('/')}`);
    const tagStr = tags.length > 0 ? ` [${tags.join(' ')}]` : '';
    const syms = tokens.map((t) => t.symbol).join('·');
    lines.push(`• ${TRACK_SHORT_NAMES[trackId] || trackId}：${syms}${tagStr}`);
    if (insight.weeklyPulse) {
      lines.push(`  ↳ ${String(insight.weeklyPulse).slice(0, 60)}`);
    }
  }

  lines.push(
    privacyMode
      ? `• 備註：週度輪動 ${rotatedCount} 個賽道異動（純研究追蹤，不構成投資建議）`
      : `• 輪動摘要：本週共 ${rotatedCount} 個賽道有新進榜（僅供研究追蹤，嚴守 6 幣零槓桿）`
  );

  const prefix = testMode ? '[測試] ' : '';
  const title = `${prefix}🧭 5 年賽道週度輪動簡報｜${srcBadge}`;
  return {
    title,
    body: lines.slice(0, 22).join('\n'),
    lineCount: Math.min(22, lines.length),
    rotatedCount,
  };
}

/**
 * Guarantees 100% track coverage with >= 3 tiered recommended tokens.
 * Strict precedence:
 * 1. dynamicPayload.tracks[track.id]
 * 2. track.recommendedTokens (if valid >= 3)
 * 3. dynamicPayload.narrativeFallbacks[track.primaryNarrativeId]
 * 4. static TRACK_CANDIDATE_POOLS[track.id] / [track.primaryNarrativeId]
 * 5. GENERIC_FALLBACK_TOKENS (BTC / ETH / LINK)
 */
export function ensureTrackRecommendedTokens(track, dynamicPayload = null) {
  const trackId = typeof track === 'string' ? track : track?.id;
  const primaryNarId = typeof track === 'object' ? track?.primaryNarrativeId : null;

  const isValidList = (arr) => Array.isArray(arr) && arr.length >= 3;

  let rawList = null;
  if (dynamicPayload?.tracks && trackId && isValidList(dynamicPayload.tracks[trackId])) {
    rawList = dynamicPayload.tracks[trackId];
  } else if (typeof track === 'object' && isValidList(track?.recommendedTokens)) {
    rawList = track.recommendedTokens;
  } else if (
    dynamicPayload?.narrativeFallbacks &&
    primaryNarId &&
    isValidList(dynamicPayload.narrativeFallbacks[primaryNarId])
  ) {
    rawList = dynamicPayload.narrativeFallbacks[primaryNarId];
  } else if (trackId && isValidList(TRACK_CANDIDATE_POOLS[trackId])) {
    rawList = selectThreeTierTokens(TRACK_CANDIDATE_POOLS[trackId], buildMetricsLookup({}));
  } else if (primaryNarId && isValidList(TRACK_CANDIDATE_POOLS[primaryNarId])) {
    rawList = selectThreeTierTokens(TRACK_CANDIDATE_POOLS[primaryNarId], buildMetricsLookup({}));
  } else {
    rawList = GENERIC_FALLBACK_TOKENS;
  }

  const normalized = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = normalizeCandidateToken(rawList[i], null);
    if (!item || seen.has(item.symbol)) continue;
    seen.add(item.symbol);
    normalized.push(item);
  }

  // Ensure all 3 tiers are present and length >= 3
  const presentTiers = new Set(normalized.map((t) => t.tier));
  for (const tier of TRACK_TOKEN_TIERS) {
    if (presentTiers.has(tier)) continue;
    const pool = TRACK_CANDIDATE_POOLS[trackId] || TRACK_CANDIDATE_POOLS[primaryNarId] || GENERIC_FALLBACK_TOKENS;
    const candidate = pool.find((c) => c.preferredTier === tier && !seen.has(c.symbol));
    if (candidate) {
      const norm = normalizeCandidateToken({ ...candidate, tier }, candidate);
      if (norm) {
        seen.add(norm.symbol);
        presentTiers.add(tier);
        normalized.push(norm);
      }
    }
  }

  for (const fb of GENERIC_FALLBACK_TOKENS) {
    if (normalized.length >= 3) break;
    if (seen.has(fb.symbol)) continue;
    const norm = normalizeCandidateToken(
      { ...fb, tier: TRACK_TOKEN_TIERS[normalized.length] || '高潛力黑馬' },
      fb
    );
    if (norm) {
      seen.add(norm.symbol);
      normalized.push(norm);
    }
  }

  const tierOrder = { 核心龍頭: 0, 成長中堅: 1, 高潛力黑馬: 2 };
  return normalized.sort((a, b) => (tierOrder[a.tier] ?? 9) - (tierOrder[b.tier] ?? 9));
}

/**
 * Prevents static fallback payloads from ever overwriting a fresher live/scheduled snapshot.
 */
export function mergeTrackTokensPayloads(preferred, secondary) {
  const valid = (p) => p && typeof p === 'object' && p.tracks && typeof p.tracks === 'object';
  if (!valid(preferred) && !valid(secondary)) return null;
  if (valid(preferred) && !valid(secondary)) return preferred;
  if (!valid(preferred) && valid(secondary)) return secondary;

  if (!preferred.isFallback && secondary.isFallback) return preferred;
  if (preferred.isFallback && !secondary.isFallback) return secondary;

  const prefTs = Number(preferred.updatedAtMs) || 0;
  const secTs = Number(secondary.updatedAtMs) || 0;
  return prefTs >= secTs ? preferred : secondary;
}

export function getAllCandidateCoinGeckoIds() {
  const ids = new Set();
  for (const pool of Object.values(TRACK_CANDIDATE_POOLS)) {
    for (const c of pool) {
      if (c.coingeckoId) ids.add(c.coingeckoId);
    }
  }
  return Array.from(ids);
}

export function readTrackTokensCache(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    if (!storage) return null;
    const raw = storage.getItem(TRACK_TOKENS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.tracks || typeof parsed.tracks !== 'object') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeTrackTokensCache(
  payload,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  try {
    if (!storage || !payload || typeof payload !== 'object' || !payload.tracks) return;
    const existing = readTrackTokensCache(storage);
    const winner = mergeTrackTokensPayloads(payload, existing);
    if (winner === payload) {
      storage.setItem(TRACK_TOKENS_CACHE_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore storage quota errors
  }
}

async function fetchJsonWithTimeout(fetchImpl, url, timeoutMs = 4500) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'CryptoWealthStudio/18' },
      signal: controller?.signal,
    });
    if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function maybeRefineWithGemini({
  fetchImpl,
  geminiApiKey,
  basePayload,
  timeoutMs = 5200,
}) {
  if (!geminiApiKey) return null;
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiApiKey
    )}`;
    const compactTracks = {};
    for (const tid of FIVE_YEAR_TRACK_IDS) {
      const insight = basePayload.trackInsights?.[tid] || {};
      compactTracks[tid] = {
        addedSymbols: insight.addedSymbols || [],
        removedSymbols: insight.removedSymbols || [],
        tokens: (basePayload.tracks[tid] || []).map((t) => ({
          symbol: t.symbol,
          tier: t.tier,
          riskLevel: t.riskLevel,
          marketCapTier: t.metrics?.marketCapTier,
          change7dPct: t.metrics?.change7dPct,
          change30dPct: t.metrics?.change30dPct,
          tvlUsd: t.metrics?.tvlUsd,
          rotationStatus: t.rotationStatus || 'unchanged',
          shortNote: t.shortNote,
        })),
      };
    }
    const prompt = [
      '你是加密貨幣產業結構研究員（嚴禁預測短期價格漲跌）。請根據以下各賽道最新市場數據、TVL 與本週輪動變化，針對每個賽道維持「核心龍頭 / 成長中堅 / 高潛力黑馬」三層配置，僅輸出純 JSON 物件格式：',
      '{"tracks":{"<trackId>":[{"symbol","tier","riskLevel","allocationRole","shortNote"(<=15字繁中),"buyThesis"(<=35字繁中),"catalyst5Y"(<=60字繁中),"invalidationRule"(<=45字繁中，具體說明何時認錯不看)}]},"trackInsights":{"<trackId>":{"weeklyPulse"(<=55字繁中，點出本週結構變化與動能重點)}}}',
      '規則：不可編造不存在的代幣代號，不可輸出投資保證或短期價位預測。',
      JSON.stringify(compactTracks),
    ].join('\n');

    const safeTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 500
      ? Number(timeoutMs)
      : 5200;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), safeTimeout) : null;
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller?.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      });
      if (!res?.ok) return null;
      const body = await res.json();
      const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) return null;
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && parsed.tracks ? parsed : null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function fetchBinanceTickersWithFallback(fetchImpl, timeoutMs = 3200) {
  const hosts = [
    'https://api.binance.com/api/v3/ticker/24hr',
    'https://data-api.binance.vision/api/v3/ticker/24hr',
  ];
  for (const url of hosts) {
    try {
      const rows = await fetchJsonWithTimeout(fetchImpl, url, timeoutMs);
      if (Array.isArray(rows) && rows.length > 0) return rows;
    } catch {
      // Fall through to mirror host on geo-block (451) or transient error
    }
  }
  return [];
}

/**
 * Collects live public market data (CoinGecko + DeFiLlama + Binance fallback)
 * and builds a fresh dynamic recommended-tokens snapshot.
 */
export async function collectLiveTrackTokens({
  fetchImpl = globalThis.fetch,
  geminiApiKey = '',
  previousPayload = null,
  marketTimeoutMs = 3400,
  geminiTimeoutMs = 5200,
  nowMs = Date.now(),
} = {}) {
  const cgIds = getAllCandidateCoinGeckoIds().join(',');
  const cgUrl = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(
    cgIds
  )}&order=market_cap_desc&per_page=100&page=1&sparkline=false&price_change_percentage=24h,7d,30d`;
  const llamaUrl = 'https://api.llama.fi/protocols';

  const safeMarketTimeout = Number.isFinite(Number(marketTimeoutMs)) && Number(marketTimeoutMs) > 500
    ? Number(marketTimeoutMs)
    : 3400;

  const [cgRes, llRes, bnRes] = await Promise.allSettled([
    fetchJsonWithTimeout(fetchImpl, cgUrl, safeMarketTimeout),
    fetchJsonWithTimeout(fetchImpl, llamaUrl, Math.min(safeMarketTimeout, 3200)),
    fetchBinanceTickersWithFallback(fetchImpl, Math.min(safeMarketTimeout, 3200)),
  ]);

  const cgMarkets = cgRes.status === 'fulfilled' && Array.isArray(cgRes.value) ? cgRes.value : [];
  const defiLlamaProtocols = llRes.status === 'fulfilled' && Array.isArray(llRes.value) ? llRes.value : [];
  const binanceTickers = bnRes.status === 'fulfilled' && Array.isArray(bnRes.value) ? bnRes.value : [];

  const activeFeeds = [];
  if (cgMarkets.length > 0) activeFeeds.push('CoinGecko');
  if (defiLlamaProtocols.length > 0) activeFeeds.push('DeFiLlama');
  if (binanceTickers.length > 0) activeFeeds.push('Binance');

  const rawBase = buildDynamicTrackTokens({
    cgMarkets,
    defiLlamaProtocols,
    binanceTickers,
    nowMs,
    sourceLabel: activeFeeds.length > 0 ? activeFeeds.join(' + ') : 'static_fallback',
  });
  const basePayload = attachTrackRotationDiff(rawBase, previousPayload);

  if (geminiApiKey && !basePayload.isFallback) {
    const aiOverrides = await maybeRefineWithGemini({
      fetchImpl,
      geminiApiKey,
      basePayload,
      timeoutMs: geminiTimeoutMs,
    });
    if (aiOverrides) {
      const aiBuilt = buildDynamicTrackTokens({
        cgMarkets,
        defiLlamaProtocols,
        binanceTickers,
        aiOverrides,
        nowMs,
        sourceLabel: `${activeFeeds.join(' + ')} + AI`,
      });
      return {
        ...attachTrackRotationDiff(aiBuilt, previousPayload, aiOverrides.trackInsights || null),
        dataSources: activeFeeds,
      };
    }
  }

  return {
    ...basePayload,
    dataSources: activeFeeds,
  };
}
