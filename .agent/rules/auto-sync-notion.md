---
description: 每當功能更新、UI 改造、Bug 修復或實盤紀錄入帳並推送至 GitHub 後，自動同步更新至 Notion 專案歷程總覽頁
---

# Notion 歷程自動同步規範 (`auto-sync-notion`)

- **目標 Notion 頁面**：[Crypto Wealth Studio × Alpha123 — 專案演進與實戰歷程總覽](https://app.notion.com/p/432e3fb633cc813c9cd3e79bca57c4a8?pvs=204)
- **Page ID**：`432e3fb6-33cc-813c-9cd3-e79bca57c4a8`

## 觸發時機
1. **每次完成功能開發、UI/UX 改造、Bug 修復、架構異動，或補錄實盤成交／雙幣結算**並通過驗證推送至 `origin/main` 後，必須於同一次任務收尾時主動執行本規範，不需使用者再次提醒。
2. 僅更新每日 `09:05` 行情快照的例行 `chore: daily sync YYYY-MM-DD` 不需單獨編輯 Notion，待下次功能更新時一併更新最新同步日期與節點即可（除非使用者明確要求）。

## 標準更新步驟
1. 先確認 `notion://docs/notion-flavored-markdown-spec` 語法規則（禁止使用未受支援之原始 HTML 標籤，日期使用 `<date start="YYYY-MM-DD" />`），並對 `432e3fb6-33cc-813c-9cd3-e79bca57c4a8` 呼叫 `notion-fetch` 取得最新內容。
2. 使用 `notion-update-page`（`command: "update_content"`，搭配最小唯一 `old_str` / `new_str`）進行精準更新，嚴禁覆寫刪除無關的歷史紀錄：
   - **頂部 Callout**：更新最新同步日期與最新開發 Commit Hash。
   - **完整演進時間軸**：在表格新增或合併本次階段／日期／Commit Hash 與核心成果摘要。
   - **分階段詳細開發、修正與決策紀錄**：新增對應的 `<toggle heading="h3" color="gray_bg">` 區塊（或更新當前階段），精確記錄時間、Commit Hash、實作重點、修正原因與測試結果。
   - **關聯區塊連動**：
     - 若有實盤成交／雙幣交割／目標顆數異動 ➔ 同步更新「關鍵實盤入帳與倉位演進紀錄」。
     - 若有分頁、Vercel API、GitHub Actions 或測試套件數量變動 ➔ 同步更新「現行系統架構與驗證狀態」。
     - 若完成了「下一階段待評估提案（/swarm Backlog）」中的項目 ➔ 將該項由 `- [ ]` 改標為 `- [x]` 並註記完成日期與 Commit。
3. **誠實原則**：若當時無可用 Notion MCP 連線或寫入失敗，不可聲稱已更新，須明確回報失敗原因並附上待補充的更新摘要。
