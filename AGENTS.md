# Crypto Wealth Studio × Alpha123 — Project Rules & Guardrails

## 1. Core Scope & Feature Discipline
- **Zero-leverage bear-market cockpit**: 6 coins only (`BTC`, `ETH`, `ADA` on Binance; `ONDO`, `HBAR`, `LINK` on OKX).
- **Dual Investment is strictly BTC & ETH ONLY**:
  - Binance real-market 1-Day tenor settled daily at **16:00 CST (`UTC+8`)** via **15:30–16:00 CST 30m TWAP**, with **23:59 CST** daily subscription cutoff awareness (golden entry window `22:30–23:45 CST`); never re-introduce legacy 8H (`00:00/08:00/16:00`) scheduling.
  - Strike prices must align to Binance ticks (**BTC `$250`**, **ETH `$5`**) via `floorToTick`, obey minimum discounts (**BTC `≥ 2.2%`**, **ETH `≥ 3.2%`**) scaled dynamically by `σ_eff * √τ`, and ALWAYS satisfy `strikePrice < spot`.
- **Do NOT re-add pruned features**: Never re-add the deleted web-UI Binance Alpha on-chain address monitor.
- **Protected external directory**: Never modify or stage `antigravity-context-viewer-main/`.

## 2. Financial & State Invariants (Lessons Learned)
- **Never hardcode baseline balances**: Never hardcode `2286` (or baseline order totals). Always derive live cash and positions from `portfolioStore` (`portfolio.binanceAvailableUsdt`, `portfolio.okxAvailableUsdt`, `positions`, `deepWaterOrders`).
- **Multi-layer cash, deep-water, and in-flight gap locks**:
  - Free deployable USDT MUST deduct active locked Dual Investment principal (`openLockedUsd`), **50% deep-water reserve** (unlocked only when strike `<=` deep-water ticks `BTC $52,750` / `ETH $1,555`), and the **`$600 U` Binance DCA reserve**, plus Binance **`$10 USDT`** minimum order floor.
  - Effective remaining gap MUST deduct open potential Buy-Low quantity (`target - held - openPotentialQty`), and automatically disable near-strike Buy-Low when remaining gap `< 15%`.
- **Precision sizing & 40/60 split (never single-shot 80%–100%)**: Cap single-round exposure at **25% (`normal_precision`)** or **15% (`macro_caution`)** of effective gap, and split into **40% near-income + 60% deep-defense** tranches when coin allocation `>= $40 U`. Never restore the legacy `oversold_dip` full-size knife-catching trap.
- **3-rule falling-knife breaker & BSM `minFairApr` gate**: Pause near-strike Buy-Low (`0% NO-TRADE`) when 1H drop `<= -1.5% (BTC) / -2.0% (ETH)`, 4H drawdown `>= 1.5×ATR_4H`, 24H position `< 20%` with `change24h <= -2.5%`, or extreme daily crash (`-4.5% / -6.0%`), with BTC -> ETH one-way contagion. Flag `APR < minFairApr` as negative EV, and `APR < 25%` (or `< $0.50` net interest) as better left in spot deep-water limit orders + Flexible Earn.
- **Always render live derived strikes**: Never let cached recommendations override live spot prices. Display and submission paths must re-verify `strikePrice < spot`, and persistence effects must track `spot`, `strikePrice`, `openLockedUsd`, and `principalUsd` drift. Enforce **48H cooldown** (`1.25×` discount boost) after exercise and **Sell-High cost floor** (`ceilToTick(costFloor * 1.005, tick)`).
- **Exact macro lock-in window & Tier-1/Tier-2 classification**: Evaluate macro risk strictly against `[now - 2H, targetSettlement16:00 + 2H]`:
  - **Tier-1 (FOMC/NFP/CPI/PCE/PPI)** inside lock-in window -> default **`0% NO-TRADE`** (with optional manual 15% deep-water override fixed via `Math.min`, never `Math.max`); Tier-1 in next round (`Scenario B`) or **Tier-2 (ISM/PMI/ADP/Claims)** in current round -> `15%` caution mode + wider strikes + yellow warning. Never revert to a coarse `<= 24H` check or exclude ISM/Claims.
- **No early `return` skipping co-scheduled triggers**: In periodic/visibility handlers (`runDualInvestWindowCheck` in `src/App.jsx`), forward updated local state so rollover/sync updates never skip the `15:50 CST` pre-rollover reminder.
- **Backwards-compatible schema migration everywhere**: Pass `isLegacySchema` (`schemaVersion < latest`) into record normalizers so stripped legacy 8H records migrate without `NaN` or losing historical interest/qty on BOTH `localStorage` load AND `src/utils/gistSync.js` export/import.
- **Idempotent pure helpers**: Keep financial calculations, migrations, TWAP settlement evaluation, and settlement-to-portfolio mutations as pure exported functions in `src/utils/*.js` keyed by record ID.

## 3. Privacy Mode & UI Verification
- **Zero-leak Privacy Mode**: Every monetary/principal/quantity readout (and strategy health-check summary) must render `•••••` when `privacyMode` is true, and sensitive numeric inputs must mask values (`type={privacyMode ? 'password' : 'number'}`).
- **Verification before commit**: Run `node --test scripts/test-dual-invest-engine.mjs`, `npm run validate`, and `npm run build` (all exit `0`) before staging/committing.

## 4. Shell, Git & Notion Hygiene (Windows)
- Windows PowerShell 5.1 does not support `&&`; chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.
- Never run `git add .`; always stage explicit tracked paths per `.agent/rules/auto-sync-github.md`.
- **Auto-sync feature updates to Notion**: After every verified feature upgrade, UI change, bug fix, or real-trade/settlement commit pushed to `origin/main`, automatically update Notion chronicle page `432e3fb6-33cc-813c-9cd3-e79bca57c4a8` (`Crypto Wealth Studio × Alpha123 — 專案演進與實戰歷程總覽`) per `.agent/rules/auto-sync-notion.md`.
