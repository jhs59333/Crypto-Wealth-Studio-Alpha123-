---
description: 自動同步更新後的戰情室資料或程式碼至 GitHub 倉庫（觸發 Vercel 部署）
---

# GitHub 自動同步規範 (`auto-sync-github`)

每當更新 `src/data/marketSnapshot.js` 或任何前端元件程式碼時，必須依序執行以下流程：

1. **資料校驗、單元測試與編譯驗證**：在專案根目錄依序執行 `node --test scripts/test-dual-invest-engine.mjs`、`npm run validate` 與 `npm run build`（Windows PowerShell 5.1 請以 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` 串接，勿用 `&&`），確認 exit code 皆為 `0`。
2. **暫存變更**：僅暫存本次明確異動的檔案路徑（如 `git add -- <files>`），禁止直接執行 `git add .`，嚴禁異動或納入 `antigravity-context-viewer-main/`、`.env`、機密金鑰或臨時檔案。
3. **建立提交**：執行 `git commit -m "chore: daily sync YYYY-MM-DD"`（將 `YYYY-MM-DD` 替換為當日日期；若非每日資料同步，可使用對應的 Conventional Commit 訊息）。
4. **推送遠端**：執行 `git push origin main` 推送至 `https://github.com/jhs59333/Crypto-Wealth-Studio-Alpha123-.git`，觸發後續部署流程。
