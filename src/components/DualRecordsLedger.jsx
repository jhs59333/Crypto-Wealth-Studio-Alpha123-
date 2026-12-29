import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { evaluateTwapSettlement } from '../utils/dualInvestEngine';
import DualPerformanceCard from './DualPerformanceCard';

function getRecord16hSettlementMeta(rec) {
  if (!rec) return null;
  const match = String(rec.settlementTime || rec.dateKey || '').match(/(\d{4}-\d{2}-\d{2})/);
  const dateKey = match ? match[1] : String(rec.dateKey || '').slice(0, 10).replace(/\//g, '-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const sym = String(rec.symbol || '').toUpperCase();
  if (sym !== 'BTC' && sym !== 'ETH') return null;
  return { sym, dateKey, key: `${sym}:${dateKey}` };
}

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function formatQty(sym, qty) {
  const n = Number(qty);
  if (!Number.isFinite(n)) return '0';
  return sym === 'BTC' ? n.toFixed(5) : n.toFixed(4);
}

function formatPriceUsd(sym, price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '$0';
  if (sym === 'BTC') {
    return `$${Math.round(n).toLocaleString('en-US')}`;
  }
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function DualRecordsLedger({
  dualState,
  ledgerStats,
  perfStats,
  batchTwapCandidates,
  handleBatchSettleTwap,
  ledgerFilter,
  setLedgerFilter,
  handleExportCsv,
  filteredRecords,
  prices,
  fallbackPriceMap,
  twapMap,
  privacyMode,
  fmtMoney,
  handleSettleRecord,
  syncRecordToPortfolio,
  showToast,
  handleDeleteRecord,
}) {
  return (
    <div className="cws-card rounded-2xl p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            每日 16:00 雙幣執行帳本與 30m TWAP 自動對帳（BTC &amp; ETH）
          </h3>
          <span className="cws-section-underline" aria-hidden="true" />
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            過 16:00 CST 自動讀取 15:30–16:00 現貨均價預判是否行權（確認後冪等寫入實盤帳本，向下相容歷史 8H 紀錄）。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {batchTwapCandidates.length > 0 && (
            <button
              type="button"
              onClick={handleBatchSettleTwap}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Zap className="w-3.5 h-3.5" /> 一鍵依 TWAP 結算全部 ({batchTwapCandidates.length})
            </button>
          )}
          <div className="flex rounded-xl p-0.5 cws-elevated">
            {[
              { id: 'all', label: `全部 (${dualState.records.length})` },
              { id: 'open', label: `進行中 (${ledgerStats.openCount})` },
              { id: 'settled', label: `已結算 (${ledgerStats.settledCount})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setLedgerFilter(f.id)}
                className="px-2.5 py-1 rounded-lg font-semibold transition"
                style={
                  ledgerFilter === f.id
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {f.label}
              </button>
            ))}
          </div>
          {dualState.records.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
            >
              <Download className="w-3.5 h-3.5" /> 匯出 CSV
            </button>
          )}
        </div>
      </div>

      {/* Upgraded Performance Scorecard + Breakdown Strip */}
      <DualPerformanceCard
        ledgerStats={ledgerStats}
        perfStats={perfStats}
        privacyMode={privacyMode}
        fmtMoney={fmtMoney}
      />

      {/* Records List */}
      {filteredRecords.length === 0 ? (
        <div
          className="cws-elevated rounded-xl py-6 px-4 text-center text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          尚無符合條件的雙幣紀錄。請確認上方動態精度決策後點「一鍵套用並記錄本輪雙幣」。
        </div>
      ) : (
        <div className="cws-card rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="hidden lg:flex items-center justify-between px-3 py-2.5 border-b text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            aria-hidden="true"
          >
            <span>結算節點 · 明細</span>
            <span>操作</span>
          </div>
          {filteredRecords.map((rec) => {
            const isOpen = rec.outcome === 'open';
            const isInterest = rec.outcome === 'interest';
            const isExercised = rec.outcome === 'exercised';
            const isSellHigh = String(rec.side || '').trim().toLowerCase() === 'sell_high';
            const liveSpot =
              Number(prices?.[rec.symbol]?.price) || fallbackPriceMap[rec.symbol] || 0;
            const bufferPct =
              isOpen && liveSpot > 0 && rec.targetPrice > 0
                ? isSellHigh
                  ? ((rec.targetPrice - liveSpot) / rec.targetPrice) * 100
                  : ((liveSpot - rec.targetPrice) / rec.targetPrice) * 100
                : null;
            const settleMeta = getRecord16hSettlementMeta(rec);
            const twapKey = settleMeta ? settleMeta.key : '';
            const twapVerdict = isOpen && twapKey ? evaluateTwapSettlement(rec, twapMap[twapKey]) : null;

            return (
              <div
                key={rec.id}
                className="cws-table-row border-b last:border-b-0 py-2.5 px-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-md font-num font-bold"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {rec.symbol}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isSellHigh ? 'cws-badge-info' : 'cws-badge-neutral'}`}>
                      {isSellHigh ? '高賣 Sell-High' : '低買 Buy-Low'}
                    </span>
                    <span className="font-num font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {rec.settlementTime || rec.nodeLabel || `${rec.dateKey} 16:00 CST`}
                    </span>
                    {rec.migratedFrom8h && (
                      <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold cws-badge-neutral">
                        8H 遷移
                      </span>
                    )}
                    {isOpen && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold cws-badge-warn">
                        進行中
                      </span>
                    )}
                    {isOpen && bufferPct !== null && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-num font-semibold ${
                          bufferPct <= 0
                            ? 'cws-badge-neg'
                            : bufferPct < 1.5
                            ? 'cws-badge-warn'
                            : 'cws-badge-pos'
                        }`}
                      >
                        {bufferPct <= 0
                          ? isSellHigh
                            ? `已漲穿高賣線 (${bufferPct.toFixed(2)}%)`
                            : `已跌穿行權線 (${bufferPct.toFixed(2)}%)`
                          : `安全緩衝 +${bufferPct.toFixed(2)}%`}
                      </span>
                    )}
                    {isInterest && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold cws-badge-pos">
                        {isSellHigh ? `賺幣息續抱 ${rec.symbol}` : '賺息續滾 USDT'}
                      </span>
                    )}
                    {isExercised && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold cws-badge-info">
                        {isSellHigh ? '高賣成交換 U' : `行權接幣 ${rec.symbol}`}
                      </span>
                    )}
                    {rec.syncedToPortfolio && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--positive)' }}>
                        <CheckCircle2 className="w-3 h-3" /> 已入實盤帳本
                      </span>
                    )}
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 font-num"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isSellHigh ? (
                      <span>
                        投入 {maskValue(privacyMode, `${formatQty(rec.symbol, rec.coinQty || rec.acquiredQty)} ${rec.symbol}`)} (約 {fmtMoney(rec.principalUsd)})
                      </span>
                    ) : (
                      <span>本金 {fmtMoney(rec.principalUsd)}</span>
                    )}
                    <span>{isSellHigh ? '目標高賣' : '目標買低'} {formatPriceUsd(rec.symbol, rec.targetPrice)}</span>
                    <span>APR {Number.isFinite(Number(rec.aprPct)) ? Number(rec.aprPct).toFixed(1) : '0.0'}%</span>
                    {isOpen && (
                      <span style={{ color: 'var(--positive)' }}>
                        預估{rec.migratedFrom8h ? ' 8H ' : ' 1D '}息 +{fmtMoney(rec.earnedInterestUsd, { decimals: 2 })}
                      </span>
                    )}
                    {isInterest && (
                      <span style={{ color: 'var(--positive)' }}>
                        實收利息 +{isSellHigh ? maskValue(privacyMode, `${formatQty(rec.symbol, rec.earnedCoinQty || rec.acquiredQty)} ${rec.symbol}`) : fmtMoney(rec.earnedInterestUsd, { decimals: 2 })}
                      </span>
                    )}
                    {isExercised && (
                      <span style={{ color: 'var(--accent)' }}>
                        {isSellHigh
                          ? `賣出換回 +${fmtMoney(rec.proceedsUsd || rec.principalUsd, { decimals: 2 })}`
                          : `接幣 +${maskValue(privacyMode, `${formatQty(rec.symbol, rec.acquiredQty)} ${rec.symbol}`)} @ 等效 ${maskValue(privacyMode, formatPriceUsd(rec.symbol, rec.effectiveEntryPrice))}`}
                      </span>
                    )}
                  </div>

                  {twapVerdict && (
                    <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: twapVerdict.suggestedOutcome === 'exercised' ? 'var(--info)' : 'var(--positive)' }}>
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>{twapVerdict.label}（{twapVerdict.candleCount} 根 1m · {twapVerdict.provider}）</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isOpen && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSettleRecord(rec, 'interest')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold cws-badge-pos hover:opacity-85"
                      >
                        <RefreshCw className="w-3 h-3" /> {isSellHigh ? `賺幣息續抱 ${rec.symbol}` : '賺息續滾 USDT'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSettleRecord(rec, 'exercised')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold cws-badge-info hover:opacity-85"
                      >
                        <Coins className="w-3 h-3" /> {isSellHigh ? '高賣成交換 U' : `行權接幣 ${rec.symbol}`}
                      </button>
                    </>
                  )}

                  {!isOpen && !rec.syncedToPortfolio && (
                    <button
                      type="button"
                      onClick={() => {
                        syncRecordToPortfolio(rec);
                        showToast(`已將 ${rec.symbol} 結算結果同步至實盤帳本`);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold border hover:opacity-85"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent)',
                      }}
                    >
                      <ArrowRight className="w-3 h-3" /> 同步至實盤帳本
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteRecord(rec)}
                    title="刪除此筆雙幣紀錄"
                    className="p-1.5 rounded-lg hover:opacity-75"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
