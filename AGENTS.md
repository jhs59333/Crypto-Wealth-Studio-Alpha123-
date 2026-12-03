# Crypto Wealth Studio × Alpha123 — Project Rules & Guardrails

## 1. Core Scope & Feature Discipline
- **Zero-leverage bear-market cockpit**: 6 coins only (`BTC`, `ETH`, `ADA` on Binance; `ONDO`, `HBAR`, `LINK` on OKX).
- **Dual Investment is strictly BTC & ETH ONLY**:
  - Binance real-market 1-Day tenor settled daily at **16:00 CST (`UTC+8`)**; never re-introduce legacy 8H (`00:00/08:00/16:00`) scheduling.
  - Strike prices must align to Binance ticks (**BTC `$250`**, **ETH `$5`**) via `floorToTick`, and must ALWAYS satisfy `strikePrice < spot`.
- **Do NOT re-add pruned features**: Never re-add the deleted web-UI Binance Alpha on-chain address monitor.
- **Protected external directory**: Never modify or stage `antigravity-context-viewer-main/`.

## 2. Financial & State Invariants (Lessons Learned)
- **Never hardcode baseline balances**: Never hardcode `2286` (or baseline order totals). Always derive live cash and positions from `portfolioStore` (`portfolio.binanceAvailableUsdt`, `portfolio.okxAvailableUsdt`, `positions`, `deepWaterOrders`).
- **Cash & DCA protection**: Dual Investment total allocation must respect the `$600 U` Binance DCA reserve (`Math.max(0, liveAvailableCash - 600)`) and Binance `$10 USDT` minimum order floor.
- **Always render live derived strikes**: Never let cached recommendations override live spot prices. Display and submission paths must re-verify `strikePrice < spot`, and persistence effects must track `spot`, `strikePrice`, and `principalUsd` drift.
- **Exact macro lock-in window**: Evaluate macro risk (NFP/CPI/PCE/FOMC) strictly against `[now, targetSettlement16:00 + 2H]`:
  - Inside lock-in window -> Scenario A (defensive strikes + 40%–50% deploy ratio).
  - After `targetSettlement + 2H` and before next settlement -> Scenario B (keep current round normal + yellow next-round warning). Never revert to a coarse `<= 24H` check.
- **No early `return` skipping co-scheduled triggers**: In periodic/visibility handlers (e.g., `runDualInvestWindowCheck` in `src/App.jsx`), forward updated local state so rollover/sync updates never skip the `15:50 CST` pre-rollover reminder.
- **Backwards-compatible schema migration everywhere**: Pass `isLegacySchema` (`schemaVersion < latest`) into record normalizers so stripped legacy 8H records (missing `windowSlot`, `settlementTime`, or `tenorDays`) migrate without `NaN` or losing historical interest/qty. Invoke normalizers on BOTH `localStorage` load AND `src/utils/gistSync.js` export/import boundaries.
- **Idempotent pure helpers**: Keep financial calculations, migrations, and settlement-to-portfolio mutations as pure exported functions in `src/utils/*.js` keyed by record ID so duplicate clicks cannot double-credit cash or holdings.

## 3. Privacy Mode & UI Verification
- **Zero-leak Privacy Mode**: Every monetary/principal/quantity readout must render `•••••` when `privacyMode` is true, and sensitive numeric inputs must mask values (`type={privacyMode ? 'password' : 'number'}`).
- **Verification before commit**: Run `node --test scripts/test-dual-invest-engine.mjs`, `npm run validate`, and `npm run build` (all exit `0`) before staging/committing.

## 4. Shell & Git Hygiene (Windows)
- Windows PowerShell 5.1 does not support `&&`; chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.
- Never run `git add .`; always stage explicit tracked paths per `.agent/rules/auto-sync-github.md`.
