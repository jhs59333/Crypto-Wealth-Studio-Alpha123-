# 策略參數與關鍵事件更新指南（Zero-CMS 精簡版）

本專案的即時行情、K 線、合約費率、恐慌貪婪指數、USDT 供給、美股 6 大定價錨與中文跨市場快訊已全部改由無金鑰即時 API 自動抓取，**不再需要每日人工或排程填寫 ETF 明細表、靜態美股新聞或 4-Agent 長文**。

僅在以下情況按需更新 [src/data/marketSnapshot.js](src/data/marketSnapshot.js)：

1. **調整策略基準**：變更 `COINS_CONFIG`、`CORRIDOR_THRESHOLDS`（BTC/ETH 上下緣）或 `PORTFOLIO_BASELINE` 預設參數。
2. **新增重要總經或 Alpha 事件**：更新 `RADAR_EVENTS`（頂欄單行倒數）或 `BINANCE_ALPHA_UPCOMING`（本機 MCP 側邊欄活動排程，務必核對確切年份與 UTC+8 時間）。
3. **同步熊市天數或備援數據**：視需要更新 `SNAPSHOT_META` 與 `ETF_AND_ONCHAIN.bearMarketDay`。

每次修改後請執行：
1. `npm run validate`
2. `npm run build`
3. 明確列出檔案路徑 `git add ...`（勿用 `git add .`）後提交並推送至 `origin main`。
