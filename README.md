# Crypto Wealth Studio × Alpha123

> **v18 Precision Terminal** — 零槓桿熊市實戰雙帳戶戰情室 × 幣安 Alpha 空投全自動監控平台 × 2027–2031 長線賽道雷達

![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?logo=tailwindcss&logoColor=white)
![Vercel Serverless](https://img.shields.io/badge/Vercel_API-8%2F12-000000?logo=vercel&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-18_suites_%2F_114_pass-10B981)
![Zero Leverage](https://img.shields.io/badge/Strategy-Zero_Leverage_6_Coins-0D9488)

---

## 核心定位與交易紀律

本專案為個人化的**零槓桿現貨資產配置、風險邊界控管與資訊自動化戰情室**，嚴格遵守以下核心不變量（詳見 [AGENTS.md](./AGENTS.md) 與 [docs/wealth-operating-manual.md](./docs/wealth-operating-manual.md)）：

- **嚴格限定 6 幣現貨（零合約槓桿）**：
  - **Binance 主帳戶**：`BTC`、`ETH`、`ADA`
  - **OKX RWA 鐵三角**：`ONDO`、`HBAR`、`LINK`
- **雙幣投資嚴守 `BTC` & `ETH` 1 天期實盤時制**：對齊幣安每日 `16:00 CST (UTC+8)` 結算（`15:30–16:00 CST` 30m TWAP）與 `23:59 CST` 截單（黃金進場窗 `22:30–23:45 CST`），動態扣除在途鎖倉本金、50% 深水預備金與 `$600 U` 每日定投保留金。
- **零洩漏外出隱私模式（Privacy Mode）**：一鍵將所有金額、均價、顆數、損益與戰術備註遮罩為 `•••••`，敏感受保護輸入框自動切換為密碼欄。
- **免 API Key、純瀏覽器本地優先**：帳本與持倉資料預設儲存於本地 `localStorage`（前綴 `cws_v17_*`），選配 **GitHub Private Gist** 進行跨裝置依 ID 冪等合併同步。

---

## 6 大核心分頁與 v18 介面特色

左側導覽欄依使用頻率分為 **「核心作戰」** 與 **「情報與套利」** 兩大群組，支援桌機 `244px` 分組側欄與手機底部固定導覽列（`min-h-[52px]`）：

### 核心作戰
1. **總覽（Overview）**
   - 非對稱實戰格局：**Executive Hero**（雙帳戶流動性占比條 + `MetricWell` 現金指標）＋ **旗艦雙核**（`BTC / ETH` 寬幅 2 欄，標記 `16:00 雙幣`）＋ **累積與 RWA 底倉**（`ADA / ONDO / HBAR / LINK` 緊湊 4 欄），附交易所篩選與單幣快捷列（攤平試算／雙幣／止盈／K線）。
   - **Daily Autopilot** 每日 60 秒閉環進度徽章（今日定投 / Alpha 打卡 / 16:00 雙幣）、缺口導向動態定投（達標幣自動歸零、整組全滿停扣保留 USDT 乾粉）。
   - 深水限價單：桌機完整表格＋手機觸控友善卡片（[DeepWaterOrdersCards.jsx](./src/components/DeepWaterOrdersCards.jsx)），支援一鍵複製限價、實盤成交入帳與無損撤銷。
2. **16:00 雙幣（Dual Investment）**
   - 獨立工作台：每日 `16:00 ➔ 隔天 16:00 CST` 自動趨勢判讀雷達（`DualTrendRadar.jsx`）。
   - 動態波動折扣（BTC `≥ 2.2%` / `$250` 刻度、ETH `≥ 3.2%` / `$5` 刻度，必滿足 `strikePrice < spot`）、`40/60` 分層配置、3 規則接飛刀熔斷（含 BTC → ETH 單向傳染）、BSM `minFairApr` 公平利率門檻與 Tier-1/Tier-2 總經鎖倉窗。
   - 內建 `2026-12` 至 `2027-02` 官方總經雷達事件（`34` 筆，零 14 日過期警告）。
3. **資產止盈（Wealth Ledger）**
   - 分段視圖：**資產總覽 & 再平衡**（各交易所獨立缺口權重微調）｜**止盈階梯 & 交易流水**（分批止盈試算、賣出與出入金流水、CSV 匯出）。
   - 手機流水卡片（[WealthLedgerCards.jsx](./src/components/WealthLedgerCards.jsx)）與 **純瀏覽器交易所 CSV 對帳匯入器**（[CsvReconcileModal.jsx](./src/components/CsvReconcileModal.jsx)，支援桌機表格／手機卡片雙視圖）。

### 情報與套利
4. **Alpha 空投（Alpha Ledger）**
   - 多帳號 15 日滾動積分矩陣、交易競賽分離除噪、官方公告與 `Binance News v4 / Alpha Token Schedule` 搶先空投預報，並支援橫幅一鍵預填 **`-15 分`** 登記領獎。
5. **市場總經（Market Structure）**
   - 四段式切換：**K 線結構 & ETF**（TradingView `Bull Market Support Band · W` `20W SMA + 21W EMA` ＋ 美國 BTC/ETH 現貨 ETF 淨流向）｜**6 幣資金費率**（Binance Futures WebSocket 1s 串流，精確區分 `ONDO 4H` 與其餘 `8H`）｜**總經 & 美國國債**（美國財政部 Fiscal Data API `debt_to_penny` ＋ 10Y 殖利率 `^TNX` 雙軸）｜**狼波週期 (WWI)**（純區塊高度四階段模型）。
6. **幣圈熱點（Crypto Buzz）**
   - 直連 Telegram 百萬級 CT／巨鯨／華語社群頻道、PTT 數位貨幣板、V2EX 幣圈、EthResearch 與 CoinGecko 全球熱搜，並提供**站內自動重點分析**（核心摘要、量化數據膠囊、PTT 鄉民熱評、關聯 6 幣標記）。
   - **5 年爆發推演（2027–2031）**：內建 6 大長線結構爆發賽道（Tier S × 3＋Tier A × 3）、3 大避坑過濾器、6 幣價值捕獲矩陣，並即時連動今日社群熱度識別 **`長線主升 × 今日高熱`** 與 **`高確信潛伏 × 低噪累積`** 象限。

### 跨站效率、視覺與無障礙（v18 Precision Terminal）
- **雙護眼主題 & 一鍵底座**：**純黑微光**（`#090b0f`）與 **極簡霧白**（`#f5f7fa`）收斂圓角與髮絲線設計令牌，左側欄底部一鍵切換主題與隱私遮罩，支援 **A+ 護眼大字**（`+12.5%`）。
- **全域快速指令面板**：按下 `Ctrl / Cmd + K`（或點「快速跳轉」）即可用鍵盤直達任意分頁／子視圖與快捷設定。
- **WCAG 2.2 AA & PWA 自癒**：全域 `:focus-visible` 高對比焦點框、`跳至主內容` Skip Link、無閃爍靜態骨架屏（`.cws-skeleton`）、`Esc` 關閉彈窗、以及 `chunkRetry.js` + `sw.js v3` 解決部署後舊版分頁動態載入失敗。

---

## 架構總覽

### Vercel Serverless API（`8 / 12` Hobby 上限內）
| 端點 | 用途 |
| --- | --- |
| `api/alpha-announcements.js` | Binance CMS 官方公告、News v4、Alpha 代幣排程與 RSS 備援聚合 |
| `api/crypto-buzz.js` | Telegram CT/巨鯨、PTT、V2EX、Discourse、CoinGecko 熱搜與重點繁中整理 |
| `api/derivatives-live.js` | 6 幣永續合約資金費率、OI 與多空帳戶比（Binance 優先 / OKX 備援） |
| `api/klines-live.js` | 6 幣即時 K 線、週線 BMSB 與 `15:30–16:00 CST` 30m TWAP 結算均價 |
| `api/live-news.js` | 繁體中文跨市場 RSS 即時新聞彙整 |
| `api/macro-live.js` | F&G 恐慌貪婪、穩定幣供給、Farside 現貨 ETF 淨流向與 10Y 美債殖利率 |
| `api/send-alert.js` | Webhook 安全推播代理（含白名單防 SSRF，支援 Telegram / Discord / Slack / Bark） |
| `api/wolfy-wave-live.js` | Bitstamp / Coinbase 歷史週期價格與主網區塊高度數據 |

### GitHub Actions 自動化工作流
| 工作流 | 排程（UTC / CST） | 用途 |
| --- | --- | --- |
| `.github/workflows/alpha-airdrop-watch.yml` | 每 5 分鐘 | 24/7 盯盤幣安 Alpha 新空投／TGE 公告並急推 Telegram（含按需 Gist 積分感知） |
| `.github/workflows/alpha-daily-brief.yml` | `01:30 / 07:00 UTC`（`09:30 / 15:00 CST`） | 每日早晚 Alpha 今日空投預報簡報推播 |
| `.github/workflows/wealth-loop-daily.yml` | `08:00 UTC`（`16:00 CST`） | 每日 5-Step Wealth Operating Loop 檢核與 Zero Audit 推播 |
| `.github/workflows/dual-invest-digest.yml` | `14:30 UTC`（`22:30 CST`） | 雙幣黃金進場窗安全刻度與總經鎖倉狀態推播 |
| `.github/workflows/ci-validate.yml` | Push / PR | 自動執行全部單元測試、快照校驗與生產建置 |

> **可選 GitHub Repository Secrets（僅填名稱於後台，切勿寫入程式碼）**：
> `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`、`BARK_URL`、`ALPHA_WEBHOOK_URL`、`CWS_GIST_TOKEN`、`CWS_GIST_ID`、`WEALTH_LOOP_PRIVACY`

### 專案目錄結構
```text
├── api/                          # 8 支 Vercel Serverless API
├── docs/
│   └── wealth-operating-manual.md # 一頁財富作業手冊（SSOT）
├── public/                       # PWA manifest、icon、sw.js v3 與歷史歸檔
├── scripts/                      # 18 套自動化測試、快照校驗與 CLI/GHA 推播腳本
├── src/
│   ├── components/               # 各主分頁、圖表、彈窗與行動端卡片元件
│   │   └── ui/Primitives.jsx     # v18 共用介面原語（SectionHeader / MetricWell / EmptyStateCard）
│   ├── data/marketSnapshot.js    # 6 幣基準設定、總經錨點、34 筆雷達事件與 ETF 快照
│   ├── utils/                    # 純函式量化引擎（雙幣、Autopilot、Buzz、WWI、Gist 同步、CSV 對帳）
│   ├── App.jsx                   # v18 分組側欄 / 手機底欄 App Shell 與全域 Cmd+K 面板
│   └── index.css                 # 純黑微光 / 極簡霧白主題與 v18 設計令牌
├── AGENTS.md                     # 專案核心規則、金融不變量與開發護欄
└── package.json
```

---

## 本地開發、驗證與常用指令

```bash
# 安裝依賴
npm install

# 啟動本地開發伺服器
npm run dev

# 執行核心雙幣引擎測試
node --test scripts/test-dual-invest-engine.mjs

# 執行全部 18 套測試（114 項）
node --test scripts/test-*.mjs

# 校驗市場快照與 14 日 Tier-1 總經行事曆
npm run validate

# 建置生產版本
npm run build

# 單次檢查／本機背景監控幣安 Alpha 空投公告
npm run check:alpha
npm run watch:alpha
```

> **Windows PowerShell 5.1 提醒**：不支援 `&&`，請改用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` 串接指令。

---

## 相關文件與免責聲明

- [AGENTS.md](./AGENTS.md) — 專案金融邊界、狀態不變量與自動化規範
- [docs/wealth-operating-manual.md](./docs/wealth-operating-manual.md) — Wealth Day 一頁操作手冊與防歸零紅線（SSOT）

本專案僅供個人財務紀律紀錄、公開市場數據視覺化與流程自動化參考，**不構成任何投資建議或收益保證**。請妥善保管個人私鑰、Gist Token 與 Webhook 憑證，切勿將任何機密資訊提交至公開倉庫。
