import React, { useMemo, useState } from 'react';
import { CalendarRange, Coins, Gift, TrendingUp, Wallet } from 'lucide-react';
import { formatMoney } from '../utils/currencyStore';
import { summarizeMonthlyPassiveCashflow } from '../utils/monthlyCashflow';

function maskText(privacyMode, text, placeholder = '•••••') {
  return privacyMode ? placeholder : text;
}

function formatMonthLabel(key) {
  if (key === 'ALL') return '全部累計';
  return key;
}

export default function MonthlyCashflowCard({
  dualRecords = [],
  alphaAccounts = [],
  tradeHistory = [],
  prices = {},
  dailyDcaTotalUsd = 0,
  currencyPrefs,
  privacyMode = false,
}) {
  const [selectedKey, setSelectedKey] = useState(null);

  const report = useMemo(
    () =>
      summarizeMonthlyPassiveCashflow({
        dualRecords,
        alphaAccounts,
        tradeHistory,
        prices,
        dailyDcaTotalUsd,
        monthKey: selectedKey,
      }),
    [dualRecords, alphaAccounts, tradeHistory, prices, dailyDcaTotalUsd, selectedKey]
  );

  const { summary, availableMonths, selectedMonthKey } = report;
  const pillKeys = [...availableMonths, 'ALL'];

  return (
    <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarRange className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <h3 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              月度被動現金流總表
            </h3>
          </div>
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            彙總雙幣已實現利息 + Alpha 月度淨利（空投 − 磨損）+ 現貨／高賣行權已實現損益，已隔離重複入帳
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="月度現金流月份切換"
        >
          {pillKeys.map((mk) => {
            const active = selectedMonthKey === mk;
            return (
              <button
                key={mk}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedKey(mk)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold font-num border transition"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-contrast)',
                      }
                    : {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {formatMonthLabel(mk)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* KPI 1: Total Monthly Passive Cashflow */}
        <div className="cws-card rounded-xl p-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-muted)' }}>
              {selectedMonthKey === 'ALL' ? '累計總被動現金流' : `${selectedMonthKey} 總現金流`}
            </span>
            <Wallet className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          </div>
          <div
            className="text-lg font-extrabold font-num"
            style={{
              color:
                summary.totalCashflowUsd > 0
                  ? 'var(--positive)'
                  : summary.totalCashflowUsd < 0
                  ? 'var(--negative)'
                  : 'var(--text-primary)',
            }}
          >
            {maskText(
              privacyMode,
              formatMoney(summary.totalCashflowUsd, currencyPrefs, { signed: true })
            )}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            {dailyDcaTotalUsd > 0
              ? `可補貼定投 ${maskText(privacyMode, `${summary.dcaCoverageDays.toFixed(1)} 天`)}`
              : '未設定每日定投額'}
            {summary.momDeltaUsd !== null
              ? ` · MoM ${maskText(privacyMode, formatMoney(summary.momDeltaUsd, currencyPrefs, { signed: true }))}`
              : ''}
          </div>
        </div>

        {/* KPI 2: Dual Investment Realized Interest */}
        <div className="cws-card rounded-xl p-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-muted)' }}>雙幣已實現利息</span>
            <Coins className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
          </div>
          <div className="text-lg font-bold font-num" style={{ color: 'var(--positive)' }}>
            {maskText(
              privacyMode,
              formatMoney(summary.dualInterestTotalUsd, currencyPrefs, { signed: summary.dualInterestTotalUsd > 0 })
            )}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            買低 {maskText(privacyMode, formatMoney(summary.dualBuyLowInterestUsd, currencyPrefs))} · 高賣幣息{' '}
            {maskText(privacyMode, formatMoney(summary.dualSellHighInterestUsd, currencyPrefs))}
            （{summary.dualInterestCount} 筆收息）
          </div>
        </div>

        {/* KPI 3: Alpha Monthly Net Profit */}
        <div className="cws-card rounded-xl p-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-muted)' }}>Alpha 月度淨利</span>
            <Gift className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          </div>
          <div
            className="text-lg font-bold font-num"
            style={{
              color:
                summary.alphaNetUsd > 0
                  ? 'var(--positive)'
                  : summary.alphaNetUsd < 0
                  ? 'var(--negative)'
                  : 'var(--text-primary)',
            }}
          >
            {maskText(
              privacyMode,
              formatMoney(summary.alphaNetUsd, currencyPrefs, { signed: true })
            )}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            空投 {maskText(privacyMode, formatMoney(summary.alphaAirdropUsd, currencyPrefs))} − 磨損{' '}
            {maskText(privacyMode, formatMoney(summary.alphaWearUsd, currencyPrefs))}
            {summary.alphaRoiPct !== null ? ` · ROI ${maskText(privacyMode, `${summary.alphaRoiPct > 0 ? '+' : ''}${summary.alphaRoiPct.toFixed(1)}%`)}` : ''}
          </div>
        </div>

        {/* KPI 4: Spot + Dual Exercised Sell Realized P&L */}
        <div className="cws-card rounded-xl p-3.5 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-muted)' }}>現貨＋高賣已實現</span>
            <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--warning)' }} />
          </div>
          <div
            className="text-lg font-bold font-num"
            style={{
              color:
                summary.realizedSellTotalUsd > 0
                  ? 'var(--positive)'
                  : summary.realizedSellTotalUsd < 0
                  ? 'var(--negative)'
                  : 'var(--text-primary)',
            }}
          >
            {maskText(
              privacyMode,
              formatMoney(summary.realizedSellTotalUsd, currencyPrefs, { signed: true })
            )}
          </div>
          <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
            純現貨 {maskText(privacyMode, formatMoney(summary.spotSellRealizedPnlUsd, currencyPrefs, { signed: true }))} · 高賣行權{' '}
            {maskText(privacyMode, formatMoney(summary.dualExercisedSellPnlUsd, currencyPrefs, { signed: true }))}
          </div>
        </div>
      </div>

      {/* Compact Breakdown Strip */}
      <div
        className="cws-elevated rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>
          雙幣結算：收息 <strong>{summary.dualInterestCount}</strong> 筆 / 行權 <strong>{summary.dualExercisedCount}</strong> 筆
          {summary.dualSellHighInterestCoinBySym.BTC > 0
            ? ` · BTC 幣息 +${maskText(privacyMode, summary.dualSellHighInterestCoinBySym.BTC.toFixed(5))}`
            : ''}
          {summary.dualSellHighInterestCoinBySym.ETH > 0
            ? ` · ETH 幣息 +${maskText(privacyMode, summary.dualSellHighInterestCoinBySym.ETH.toFixed(4))}`
            : ''}
        </span>
        <span>
          Alpha 打卡 <strong>{summary.alphaCheckinsCount}</strong> 次 / 領取 <strong>{summary.alphaClaimsCount}</strong> 次 · 賣出 <strong>{summary.spotSellCount + summary.dualExercisedSellCount}</strong> 筆
        </span>
      </div>
    </section>
  );
}
