# 每日 09:00 自動更新指令（可直接貼入 Antigravity Scheduled Tasks）

請在工作區 `d:\Gemini Crypto` 執行每日 09:00（Asia/Taipei）加密貨幣與總經戰情室自動更新任務，嚴格遵守 **Evidence First（先證據、後觀點）** 原則，未取得確鑿來源之欄位一律標記 `"Insufficient Data"`，嚴禁編造數據：

1. **抓取最新市場證據（以當日最新數據為準）**：
   - **6 幣基準報價與 24h 漲跌幅**：`BTC`、`ETH`、`ADA`、`ONDO`、`HBAR`、`LINK`（更新 `COINS_CONFIG`）。
   - **幣安 Alpha 新幣上線預告與時間表（UTC+8）**：主動搜尋 Binance 官方公告、Binance Wallet 官方 X (`@BinanceWallet`)、幣安 Alpha 專區及 `alpha123.uk`，更新 `BINANCE_ALPHA_UPCOMING`（含 `checkedAt` 與 `items`）：
     - 務必列出**即將上線或今日上線的新幣名稱與代幣符號（Symbol）**。
     - 將官方公告的上線時間明確換算為 **台灣時間 `YYYY-MM-DD HH:mm (UTC+8)`**（例如 `16:00 (UTC+8)` 或 `20:00 (UTC+8)`），若有確定未來時間請一併填入 `countdownIso`（例如 `'2026-11-27T16:00:00+08:00'`），未公告確切幾點則填 `countdownIso: null` 並標記 `"Insufficient Data"`。
     - 標註 **積分門檻、空投數量／領取機制與消息來源**；若當日尚無未來排期公告，保留明確狀態標記 `"待官方公告"` 與 `"Insufficient Data"`。
   - **美股 × 總經 6 大定價錨**：`S&P 500`、`Nasdaq 100`、`US 10Y 殖利率`、`DXY 美元指數`、`布蘭特原油`、以及「股幣聯動／脫鉤狀態」（更新 `MACRO_ANCHORS`）。
   - **美股焦點新聞與未來 72H 催化劑**：更新 `US_STOCK_HEADLINES`、`TIMELINE_CATALYSTS` 與 `RADAR_EVENTS`（特別標註高波動或休市薄流動性事件）。
   - **美國現貨 BTC / ETH ETF 流向與鏈上指標**：更新 `ETF_AND_ONCHAIN`（含當月累計流向、最近單日流向、恐懼與貪婪指數、USDT 發行量、CEX 7D 淨流、熊市累積天數 `bearMarketDay` 與 ATH 回撤）。
   - **跨市場 5 則焦點快訊**：產出 5 則最新中文精選（涵蓋 `tech` / `macro` / `crypto`），每則附 `$Ticker`、情緒判別與「對幣圈與掛單傳導」一句話判讀（更新 `FALLBACK_CROSS_MARKET_NEWS`）。

2. **產出當日 4-Agent 總經智庫存檔**：
   - 在 `src/data/marketSnapshot.js` 的 `FOUR_AGENT_ARCHIVES` 新增當日日期鍵（例如 `'YYYY-MM-DD'`），保留既有歷史日期存檔。
   - 完整填入 `agent4`（9 大章節，確保情境權重總和為 `100%`）與 `agents`（`dove` / `hawk` / `neutral` 三方獨立報告與 Confidence 評級），並更新 `MACRO_CHECKLIST_10`、`SNAPSHOT_META.updatedAt` 與 `SNAPSHOT_META.bearMarketDay`。

3. **驗證並推送 GitHub（自動觸發 Vercel 同步更新）**：
   - 執行 `npm run build` 確認 0 錯誤。
   - 依照 `.agent/rules/auto-sync-github.md` 執行 `git add .`、`git commit -m "chore: daily sync YYYY-MM-DD"` 與 `git push origin main`。
