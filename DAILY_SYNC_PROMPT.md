# 每日 09:00 自動更新指令（可直接貼入 Antigravity Scheduled Tasks）

請在工作區 `d:\Gemini Crypto` 執行每日 09:00（Asia/Taipei）加密貨幣與總經戰情室自動更新任務，嚴格遵守 **Evidence First（先證據、後觀點）** 原則，未取得確鑿來源之欄位一律標記 `"Insufficient Data"`，嚴禁編造數據：

1. **抓取最新市場證據（以當日最新數據為準）**：
   - **6 幣基準報價與 24h 漲跌幅**：`BTC`、`ETH`、`ADA`、`ONDO`、`HBAR`、`LINK`。
   - **美股 × 總經 6 大定價錨**：`S&P 500`、`Nasdaq 100`、`US 10Y 殖利率`、`DXY 美元指數`、`布蘭特原油`、以及「股幣聯動／脫鉤狀態」。
   - **美股焦點新聞與未來 72H 催化劑**：更新 `US_STOCK_HEADLINES` 與 `TIMELINE_CATALYSTS`（特別標註高波動或休市薄流動性事件）。
   - **美國現貨 BTC / ETH ETF 流向與鏈上指標**：更新 `ETF_AND_ONCHAIN`（含當月累計流向、最近單日流向、恐懼與貪婪指數、USDT 發行量、CEX 7D 淨流、熊市累積天數 `bearMarketDay` 與 ATH 回撤）。
   - **跨市場 5 則焦點快訊**：產出 5 則最新中文精選（涵蓋 `tech` / `macro` / `crypto`），每則附 `$Ticker`、情緒判別與「對幣圈與掛單傳導」一句話判讀。

2. **產出當日 4-Agent 總經智庫存檔**：
   - 在 `src/data/marketSnapshot.js` 的 `FOUR_AGENT_ARCHIVES` 新增當日日期鍵（例如 `'YYYY-MM-DD'`），保留既有歷史日期存檔。
   - 完整填入 `agent4`（9 大章節，確保情境權重總和為 `100%`）與 `agents`（`dove` / `hawk` / `neutral` 三方獨立報告與 Confidence 評級），並更新 `MACRO_CHECKLIST_10`、`SNAPSHOT_META.updatedAt` 與 `SNAPSHOT_META.bearMarketDay`。

3. **驗證並推送 GitHub**：
   - 執行 `npm run build` 確認 0 錯誤。
   - 依照 `.agent/rules/auto-sync-github.md` 執行 `git add .`、`git commit -m "chore: daily sync YYYY-MM-DD"` 與 `git push origin main`。
