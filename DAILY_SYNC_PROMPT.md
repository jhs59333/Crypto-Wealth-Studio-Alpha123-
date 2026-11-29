# 每日 09:00 自動更新指令（可直接貼入 Antigravity Scheduled Tasks）

請在工作區 `d:\Gemini Crypto` 執行每日 09:00（Asia/Taipei）加密貨幣與總經戰情室自動更新任務，嚴格遵守 **Evidence First（先證據、後觀點）** 原則，未取得確鑿來源之欄位一律標記 `"Insufficient Data"`，嚴禁編造數據：

1. **抓取最新市場證據（以當日最新數據為準）**：
   - **6 幣基準報價與 24h 漲跌幅**：`BTC`、`ETH`、`ADA`、`ONDO`、`HBAR`、`LINK`（更新 `COINS_CONFIG`）。
   - **幣安 Alpha 新幣上線預告與時間表（UTC+8）**：主動搜尋 Binance 官方公告、Binance Wallet 官方 X (`@BinanceWallet`)、幣安 Alpha 專區及 `alpha123.uk`，更新 `BINANCE_ALPHA_UPCOMING`（含 `checkedAt`、`statusNote` 與 `items`；目前此區塊顯示於本機 Antigravity MCP 側邊欄 `Crypto Studio`）：
     - **嚴格核對年份與完整日期（`YYYY-MM-DD`）**，絕不把去年或過去月份的舊文章當成當日預告。
     - 僅填入經核實為「當日或未來」即將上線的幣種名稱、Symbol、換算為台灣時間 `YYYY-MM-DD HH:mm (UTC+8)` 的確切幾點幾分、積分門檻與來源；若無確切官方預告則保持 `items: []` 並誠實說明於 `statusNote`。
   - **美股 × 總經 6 大定價錨**：`S&P 500`、`Nasdaq 100`、`US 10Y 殖利率`、`DXY 美元指數`、`布蘭特原油`、以及「股幣聯動／脫鉤狀態」（更新 `MACRO_ANCHORS`）。
   - **美股焦點新聞與未來 72H 催化劑**：更新 `US_STOCK_HEADLINES`、`TIMELINE_CATALYSTS` 與 `RADAR_EVENTS`（特別標註高波動或休市薄流動性事件）。
   - **美國現貨 BTC / ETH ETF 流向與鏈上指標**：更新 `ETF_AND_ONCHAIN`（含當月累計流向 `btcEtfMonthlyFlow`／`ethEtfMonthlyFlow` 或既有關鍵字、最近單日流向、恐懼與貪婪指數、USDT 發行量、CEX 7D 淨流、熊市累積天數 `bearMarketDay` 與 ATH 回撤）與 **`ETF_DAILY_FLOW_TABLE`**（`btc` 與 `eth` 近 5 個交易日之總淨流與 `IBIT`/`FBTC`/`ETHA`/`FETH` 等發行商單日明細，無確鑿數字欄位標記 `null`）。
   - **跨市場 5 則焦點快訊**：產出 5 則最新中文精選（涵蓋 `tech` / `macro` / `crypto`），每則附 `$Ticker`、情緒判別與「對幣圈與掛單傳導」一句話判讀（更新 `FALLBACK_CROSS_MARKET_NEWS`）。

2. **產出當日 4-Agent 總經智庫存檔與戰術對齊**：
   - 在 `src/data/marketSnapshot.js` 的 `FOUR_AGENT_ARCHIVES` 新增當日日期鍵（例如 `'YYYY-MM-DD'`）；若 `FOUR_AGENT_ARCHIVES` 內嵌超過 3～5 天，執行 `npm run archive:export` 將舊存檔歸檔至 `public/archives/YYYY-MM.json` 並維持內嵌精簡。
   - 完整填入 `agent4`（9 大章節，確保情境權重總和為 `100%`）與 `agents`（`dove` / `hawk` / `neutral` 三方獨立報告與 Confidence 評級），並同步核對更新 `SCENARIO_SIMULATOR_PRESETS`、`CORRIDOR_THRESHOLDS`、`MACRO_CHECKLIST_10`、`SNAPSHOT_META.baselineDate`（當日日期 `YYYY/MM/DD`）、`SNAPSHOT_META.updatedAt` 與 `SNAPSHOT_META.bearMarketDay`（同步檢查 Header 顯示的 `戰情基準 ｜ 數據同步 ｜ 熊市第 N 天` 是否皆已更新至當日）。

3. **驗證並推送 GitHub（自動觸發 Vercel 同步更新）**：
   - 依序執行 `npm run validate` 與 `npm run build` 確認 0 錯誤。
   - 依照 `.agent/rules/auto-sync-github.md` 執行安全路徑暫存（勿用 `git add .` 誤納入未追蹤外部目錄）、`git commit -m "chore: daily sync YYYY-MM-DD"` 與 `git push origin main`。
