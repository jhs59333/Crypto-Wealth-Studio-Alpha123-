import React from 'react';

function maskText(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

export default function DualPerformanceCard({
  ledgerStats,
  perfStats,
  privacyMode = false,
  fmtMoney,
}) {
  const nearStats = perfStats?.byTranche?.near;
  const deepStats = perfStats?.byTranche?.deep;
  const hasTrancheSplit = (nearStats?.count || 0) > 0 || (deepStats?.count || 0) > 0;
  const hasSavings = (perfStats?.exercisedSavings?.count || 0) > 0;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
        <div className="cws-elevated rounded-xl px-3 py-2.5">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            執行輪數與未行權勝率
          </div>
          <div className="font-num font-bold text-base mt-0.5">
            {maskText(privacyMode, `${ledgerStats.settledCount} 輪已結算 / ${ledgerStats.openCount} 進行中`)}
            {ledgerStats.interestWinRatePct !== null && !privacyMode && (
              <span className="ml-1.5 text-xs" style={{ color: 'var(--positive)' }}>
                (勝率 {ledgerStats.interestWinRatePct}%)
              </span>
            )}
          </div>
          {perfStats?.weightedRealizedApr !== null && perfStats?.weightedRealizedApr !== undefined && (
            <div className="font-num text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              實收加權年化{' '}
              <strong style={{ color: 'var(--accent)' }}>
                {maskText(privacyMode, `${perfStats.weightedRealizedApr}%`)}
              </strong>
              {!privacyMode && perfStats.aprAlphaMultiple !== null && (
                <span>（活期 {perfStats.aprAlphaMultiple}x）</span>
              )}
            </div>
          )}
        </div>

        <div className="cws-elevated rounded-xl px-3 py-2.5">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            累計賺取雙幣利息（折合 USDT）
          </div>
          <div className="font-num font-bold text-base mt-0.5" style={{ color: 'var(--positive)' }}>
            +{fmtMoney(ledgerStats.totalUsdtInterest, { decimals: 2 })}
          </div>
          {ledgerStats.sellHighCoinInterestUsd > 0 && (
            <div className="font-num text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              含高賣幣息 +{maskText(privacyMode, `${ledgerStats.sellHighCoinInterestBySym.BTC.toFixed(5)} BTC · ${ledgerStats.sellHighCoinInterestBySym.ETH.toFixed(4)} ETH`)}
            </div>
          )}
        </div>

        <div className="cws-elevated rounded-xl px-3 py-2.5">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            行權已接幣顆數與現價損益
          </div>
          <div className="font-num font-bold text-sm mt-0.5" style={{ color: 'var(--accent)' }}>
            {maskText(
              privacyMode,
              `${ledgerStats.btcAcquired.toFixed(5)} BTC · ${ledgerStats.ethAcquired.toFixed(4)} ETH`
            )}
          </div>
          {ledgerStats.exercisedCount > 0 && (
            <div
              className="font-num text-[11px] mt-0.5"
              style={{ color: ledgerStats.exercisedUnrealizedUsd >= 0 ? 'var(--positive)' : 'var(--negative)' }}
            >
              接幣浮盈虧 {fmtMoney(ledgerStats.exercisedUnrealizedUsd, { signed: true })}
            </div>
          )}
        </div>

        <div className="cws-elevated rounded-xl px-3 py-2.5">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            策略真實健檢（息 + 接幣價差）
          </div>
          <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {privacyMode ? '•••••' : ledgerStats.diagnosis}
          </div>
        </div>
      </div>

      {/* Compact Breakdown Strip: BTC vs ETH + 40/60 Tranche + Discount Savings */}
      {perfStats && perfStats.settledCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {['BTC', 'ETH'].map((sym) => {
            const s = perfStats.bySymbol?.[sym];
            if (!s || s.settledCount === 0) return null;
            return (
              <span key={sym} className="cws-badge-neutral px-2.5 py-1 rounded-full font-num">
                {sym}：
                {privacyMode
                  ? '•••••'
                  : `${s.settledCount} 輪 · 勝率 ${s.winRatePct ?? 0}% · +${fmtMoney(s.interestUsd, { decimals: 2 })}`}
              </span>
            );
          })}
          {hasTrancheSplit && (
            <>
              <span className="cws-badge-info px-2.5 py-1 rounded-full font-num">
                近防 40%：{maskText(privacyMode, `${nearStats.count} 輪 · 勝率 ${nearStats.winRatePct ?? 0}%`)}
              </span>
              <span className="cws-badge-pos px-2.5 py-1 rounded-full font-num">
                深防 60%：{maskText(privacyMode, `${deepStats.count} 輪 · 勝率 ${deepStats.winRatePct ?? 0}%`)}
              </span>
            </>
          )}
          {hasSavings && (
            <span
              className={`${
                perfStats.exercisedSavings.avgDiscountSavedPct >= 0 ? 'cws-badge-pos' : 'cws-badge-warn'
              } px-2.5 py-1 rounded-full font-num`}
            >
              接幣平均折讓：
              {privacyMode
                ? '•••••'
                : `${perfStats.exercisedSavings.avgDiscountSavedPct >= 0 ? '+' : ''}${perfStats.exercisedSavings.avgDiscountSavedPct}%（${perfStats.exercisedSavings.totalSavedUsd >= 0 ? '省' : '溢價'} ${fmtMoney(Math.abs(perfStats.exercisedSavings.totalSavedUsd), { decimals: 2 })}）`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
