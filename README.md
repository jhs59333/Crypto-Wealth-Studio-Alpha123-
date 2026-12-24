# Crypto Wealth Studio × Alpha123

> **v18 Precision Terminal** — A zero-leverage bear-market dual-exchange cockpit, automated Binance Alpha airdrop radar, and 2027–2031 structural crypto narrative tracker.

![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?logo=tailwindcss&logoColor=white)
![Vercel Serverless](https://img.shields.io/badge/Vercel_API-8%2F12-000000?logo=vercel&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-18_suites_%2F_114_pass-10B981)
![Zero Leverage](https://img.shields.io/badge/Strategy-Zero_Leverage_6_Coins-0D9488)

---

## Core Scope & Trading Discipline

This project is a personal **zero-leverage spot portfolio cockpit, risk-boundary engine, and market intelligence platform**. Every calculation enforces strict guardrails documented in [AGENTS.md](./AGENTS.md) and [docs/wealth-operating-manual.md](./docs/wealth-operating-manual.md):

- **6 Spot Coins Only (Zero Derivatives Leverage)**:
  - **Binance Main Account**: `BTC`, `ETH`, `ADA`
  - **OKX RWA Trio**: `ONDO`, `HBAR`, `LINK`
- **Dual Investment Strictly for `BTC` & `ETH` (1-Day Tenor)**: Aligned with Binance's real daily `16:00 CST (UTC+8)` settlement (`15:30–16:00 CST` 30-minute TWAP) and `23:59 CST` subscription cutoff (`22:30–23:45 CST` golden entry window). Deployable cash dynamically deducts active locked Dual Investment principal, the 50% deep-water reserve, and the `$600 USDT` daily DCA buffer.
- **Zero-Leak Privacy Mode**: One-click masking replaces all monetary values, average prices, quantities, PnL readouts, and tactical notes with `•••••`, and switches sensitive numeric inputs to password fields.
- **API-Key-Free, Local-First Persistence**: All portfolio and ledger records live locally in browser `localStorage` (`cws_v17_*` prefix) with optional **GitHub Private Gist** ID-merged cross-device sync.

---

## 6 Core Tabs & v18 Precision Terminal UX

The navigation rail groups views into **Core Operations** and **Intelligence & Arbitrage**, featuring a `244px` desktop sidebar and a `min-h-[52px]` fixed mobile bottom dock:

### Core Operations
1. **Overview**
   - Asymmetric cockpit layout: **Executive Hero** (dual-exchange liquidity proportion bar + `MetricWell` cash indicators), **Flagship Dual Core** (`BTC` / `ETH` wide 2-column cards highlighting `16:00` Dual eligibility), and **Accumulation & RWA Holdings** (`ADA` / `ONDO` / `HBAR` / `LINK` compact 4-column grid) with exchange filtering and contextual quick actions (`Averaging Calc`, `Dual`, `Take-Profit`, `Chart`).
   - **Daily Autopilot** 60-second ritual progress badge (Daily DCA / Alpha Check-in / 16:00 Dual) and **Gap-Aware Daily DCA** (zeros out target-reached coins and pauses filled exchanges to preserve USDT dry powder).
   - Deep-water limit orders: full desktop table + touch-friendly mobile cards ([DeepWaterOrdersCards.jsx](./src/components/DeepWaterOrdersCards.jsx)) with one-click limit copy, real-fill ledger booking, and lossless undo.
2. **16:00 Dual Investment**
   - Dedicated workbench with an automated **`16:00 -> next-day 16:00 CST` Trend Radar** (`DualTrendRadar.jsx`).
   - Dynamic volatility-scaled strikes (`BTC ≥ 2.2%` / `$250` tick, `ETH ≥ 3.2%` / `$5` tick, strictly `strikePrice < spot`), `40/60` near/deep split, 3-rule falling-knife circuit breaker (with one-way `BTC -> ETH` contagion), BSM `minFairApr` negative-EV gate, and exact Tier-1/Tier-2 macro lock-in windows.
   - Official macro catalyst calendar covering `2026-12` through `2027-02` (**34 radar events**, zero 14-day staleness warnings).
3. **Wealth Ledger**
   - Two-way view: **Allocation & Rebalance** (independent per-exchange gap-adjusted DCA weights) and **Take-Profit Ladders & Trade Ledger** (staged exit planner, realized PnL log, CSV export).
   - Mobile card view ([WealthLedgerCards.jsx](./src/components/WealthLedgerCards.jsx)) and a **local browser Exchange CSV Reconciler** ([CsvReconcileModal.jsx](./src/components/CsvReconcileModal.jsx)) supporting both desktop table and mobile stacked card previews.

### Intelligence & Arbitrage
4. **Alpha Ledger**
   - Multi-account 15-day rolling points matrix, trading-competition denoising, official Binance announcements + `Binance News v4 / Alpha Token Schedule` early airdrop forecasts, and one-click **`-15 pts`** claim prefill directly from alert banners.
5. **Market Structure**
   - Four-way view: **K-Lines & Spot ETF** (TradingView Weekly `Bull Market Support Band` `20W SMA + 21W EMA` + US BTC/ETH Spot ETF net flows), **6-Coin Perpetual Funding Radar** (1s Binance Futures WebSocket stream separating `ONDO 4H` from `8H` funding intervals), **Macro & US National Debt** (US Treasury Fiscal Data API `debt_to_penny` + `^TNX` 10Y Yield dual-axis overlay), and **Wolfy Wave Index (WWI)** block-native 4-phase cycle chart.
6. **Crypto Buzz**
   - Bridges 1.1M+ Telegram CT/whale/Chinese-community channels, PTT DigiCurrency, V2EX Crypto, EthResearch, and CoinGecko trending coins with **automated in-card takeaways** (summary, quantitative metric pills, PTT top replies, and 6-coin portfolio relevance).
   - **5-Year Breakout Tracks (2027–2031)**: 6 structural breakout theses (`Tier S × 3` + `Tier A × 3`), 3 survivorship-bias traps to avoid, a 6-coin value-capture matrix, and live narrative-heat quadrants (`High Heat` vs `Quiet Accumulation`).

### Cross-App Ergonomics & WCAG 2.2 AA
- **Dual Eye-Comfort Themes & Quick Dock**: **Obsidian Glow** (`#090b0f`) and **Frosted White** (`#f5f7fa`) built on refined hairline surface tokens (`--radius-lg/md/sm`), a one-click Theme + Privacy dock in the sidebar, and **A+ Large Font** (`+12.5%`).
- **Global Command Palette**: Press `Ctrl / Cmd + K` (or click Quick Jump) to navigate any tab, sub-view, or quick setting entirely by keyboard.
- **Accessibility & PWA Resilience**: Global `:focus-visible` outlines, Skip-to-Content link, calm static loading skeletons (no flashing `animate-pulse`), `Escape` modal dismissal, and `chunkRetry.js` + `sw.js v3` auto-recovery for stale lazy chunks after deployments.

---

## System Architecture

### Vercel Serverless APIs (`8 / 12` Hobby Limit)
| Endpoint | Purpose |
| --- | --- |
| `api/alpha-announcements.js` | Binance CMS announcements, News v4, Alpha Token Schedule & RSS fallback aggregation |
| `api/crypto-buzz.js` | Telegram CT/whale, PTT, V2EX, Discourse, CoinGecko trending & localized summaries |
| `api/derivatives-live.js` | 6-coin perpetual funding rates, OI & long/short account ratios (Binance primary / OKX fallback) |
| `api/klines-live.js` | Live 6-coin K-lines, weekly BMSB & `15:30–16:00 CST` 30m TWAP settlement prices |
| `api/live-news.js` | Traditional Chinese cross-market RSS news feed |
| `api/macro-live.js` | Fear & Greed Index, stablecoin supply, Farside Spot ETF net flows & 10Y Treasury yield |
| `api/send-alert.js` | SSRF-guarded webhook proxy supporting Telegram, Discord, Slack & Bark |
| `api/wolfy-wave-live.js` | Bitstamp / Coinbase historical cycle candles & Bitcoin mainnet block-height feed |

### GitHub Actions Automation
| Workflow | Schedule (UTC / CST) | Purpose |
| --- | --- | --- |
| `.github/workflows/alpha-airdrop-watch.yml` | Every 5 minutes | 24/7 Binance Alpha airdrop/TGE watcher with on-demand Gist points readiness alerts |
| `.github/workflows/alpha-daily-brief.yml` | `01:30 / 07:00 UTC` (`09:30 / 15:00 CST`) | Twice-daily Alpha airdrop forecast digest to Telegram |
| `.github/workflows/wealth-loop-daily.yml` | `08:00 UTC` (`16:00 CST`) | Daily 5-Step Wealth Operating Loop & Zero Audit Telegram digest |
| `.github/workflows/dual-invest-digest.yml` | `14:30 UTC` (`22:30 CST`) | Golden entry window Dual Investment strikes & macro lock status alert |
| `.github/workflows/ci-validate.yml` | On Push / PR | Runs all 18 test suites, snapshot validation, and production build |

> **Optional GitHub Repository Secrets** (configure in GitHub Settings; never commit values):
> `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `BARK_URL`, `ALPHA_WEBHOOK_URL`, `CWS_GIST_TOKEN`, `CWS_GIST_ID`, `WEALTH_LOOP_PRIVACY`

### Directory Structure
```text
├── api/                           # 8 Vercel Serverless API handlers
├── docs/
│   └── wealth-operating-manual.md # One-page Wealth Day operating manual (SSOT)
├── public/                        # PWA manifest, icon, sw.js v3 & historical archives
├── scripts/                       # 18 test suites, snapshot validator & CLI/GHA notifiers
├── src/
│   ├── components/                # Main tabs, charts, modals & mobile card components
│   │   └── ui/Primitives.jsx      # v18 composable primitives (SectionHeader / MetricWell / EmptyStateCard)
│   ├── data/marketSnapshot.js     # 6-coin config, macro anchors, 34 radar events & ETF snapshot
│   ├── utils/                     # Pure engines (Dual Invest, Autopilot, Buzz, WWI, Gist sync, CSV)
│   ├── App.jsx                    # v18 grouped rail / mobile dock shell & Cmd+K palette
│   └── index.css                  # Obsidian Glow / Frosted White themes & v18 design tokens
├── AGENTS.md                      # Project guardrails, financial invariants & workflow rules
└── package.json
```

---

## Local Development, Validation & Scripts

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Run Dual Investment engine tests
node --test scripts/test-dual-invest-engine.mjs

# Run all 18 test suites (114 tests)
node --test scripts/test-*.mjs

# Validate market snapshot & 14-day Tier-1 macro calendar guard
npm run validate

# Build production bundle
npm run build

# One-shot check / local background watcher for Binance Alpha airdrops
npm run check:alpha
npm run watch:alpha
```

> **Windows PowerShell 5.1 Note**: `&&` is not supported; chain commands using `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.

---

## Documentation & Disclaimer

- [AGENTS.md](./AGENTS.md) — Financial invariants, state boundaries, and verification rules
- [docs/wealth-operating-manual.md](./docs/wealth-operating-manual.md) — Wealth Day one-page operating manual & Zero Audit checklist (SSOT)

This repository is built strictly for personal portfolio discipline, public market data visualization, and workflow automation. **Nothing in this software constitutes financial advice or a guarantee of returns.** Keep your personal keys, Gist tokens, and webhook URLs strictly private and never commit credentials to a repository.
