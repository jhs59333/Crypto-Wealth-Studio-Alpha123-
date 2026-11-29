# 輕量盤中快訊巡檢指令（搭配 /schedule 使用）

建議頻率：每日關鍵時段（例如 `09:00` 亞盤、`15:00` 歐盤、`21:00` 美股盤前），或每小時執行一次輕量巡檢。

請在工作區 `d:\Gemini Crypto` 執行輕量級最新消息更新，嚴格遵守 **Evidence First** 原則（不編造數字、核對完整年份與日期 `YYYY-MM-DD`）：

1. **僅檢查與更新即時異動欄位**（不重寫完整 4-Agent 長篇報告，完整版留待每日 09:00 `DAILY_SYNC_PROMPT.md`）：
   - 搜尋過去 1–3 小時內最新的總經突發、美股期指/殖利率/油價異動、ETF 流向新披露、以及幣安官方公告／幣安 Alpha 新幣預告。
   - 更新 `src/data/marketSnapshot.js` 中的：
     - `BINANCE_ALPHA_UPCOMING`（`checkedAt`、`statusNote`、`items`）
     - `FALLBACK_CROSS_MARKET_NEWS`（更新為最新 5 則中文跨市場精選與對掛單傳導）
     - `SNAPSHOT_META.updatedAt`（更新為當下 `YYYY-MM-DD HH:mm (UTC+8)`）
2. **無實質新消息則不空推版**：
   - 若市場無重大新頭條且 Alpha 無新排程，僅更新本機檔案或直接回報「無重大異動」，避免無意義觸發 GitHub / Vercel 部署。
   - 若有實質異動，依 `.agent/rules/auto-sync-github.md` 執行 `npm run validate` 與 `npm run build`，並只暫存專案安全路徑（勿用 `git add .` 誤納入未追蹤外部目錄）：`git add src/ public/ scripts/ api/ index.html package.json package-lock.json DAILY_SYNC_PROMPT.md INTRADAY_NEWS_SYNC_PROMPT.md .agent/rules/ .agent/plugins/crypto-wealth-studio/ .gitignore`、`git commit -m "chore: intraday news sync YYYY-MM-DD HHmm"`、`git push origin main`。
