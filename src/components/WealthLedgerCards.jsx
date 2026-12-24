import React from 'react';
import { Receipt, Trash2 } from 'lucide-react';
import { formatMoney } from '../utils/currencyStore';
import { EmptyStateCard } from './ui/Primitives';

function maskText(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function formatQty(qty, symbol) {
  const val = Number(qty || 0);
  if (!Number.isFinite(val) || val === 0) return '0';
  const maxDigits = symbol === 'BTC' ? 6 : symbol === 'ETH' ? 5 : 4;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  });
}

function formatPrice(price, decimals = 2) {
  const val = Number(price || 0);
  if (!Number.isFinite(val)) return '—';
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export default function WealthLedgerCards({
  rows = [],
  privacyMode = false,
  currencyPrefs,
  coinMetaMap = {},
  onDeleteRow,
}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return (
      <EmptyStateCard
        icon={Receipt}
        title="目前無符合條件的流水紀錄"
        description="調整篩選條件，或新增賣出止盈／出入金／CSV 對帳紀錄。"
      />
    );
  }

  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const isSell = row.type === 'sell';
        const isDeposit = row.type === 'deposit';
        const isWithdraw = row.type === 'withdraw';
        const isOrderFill = row.type === 'order-fill';

        const badgeCls = isSell
          ? 'cws-badge-pos'
          : isDeposit
          ? 'cws-badge-info'
          : isWithdraw
          ? 'cws-badge-neg'
          : isOrderFill
          ? 'cws-badge-warn'
          : 'cws-badge-neutral';

        const typeLabel = isSell
          ? '賣出止盈'
          : isDeposit
          ? '入金'
          : isWithdraw
          ? '出金'
          : isOrderFill
          ? '掛單成交'
          : row.type === 'dca'
          ? '雙線定投'
          : row.type || '紀錄';

        const amountUsd = isSell
          ? Number(row.totalProceedsUsd || 0)
          : isDeposit || isWithdraw
          ? Number(row.amountUsd || 0)
          : Number(row.totalCostUsd || 0);
        const pnlUsd = isSell ? Number(row.realizedPnlUsd || 0) : null;
        const dateText = row.dateKey || String(row.timestamp || '').slice(0, 10) || '—';

        return (
          <article key={row.id} className="cws-card p-3.5 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeCls}`}>
                  {typeLabel}
                </span>
                <span className="font-num text-[11px] uppercase px-1.5 py-0.5 rounded cws-well" style={{ color: 'var(--text-secondary)' }}>
                  {row.exchange || '—'}
                </span>
                <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {dateText}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onDeleteRow?.(row)}
                aria-label="刪除此筆流水紀錄"
                title="僅刪除此筆流水紀錄（不更動實盤餘額）"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg cws-well hover:opacity-80 shrink-0"
                style={{ color: 'var(--negative)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1 font-num">
              {Array.isArray(row.items) && row.items.length > 0 ? (
                row.items.map((it, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2">
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                      {it.symbol} × {maskText(privacyMode, formatQty(it.qty, it.symbol))}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      @ {maskText(privacyMode, formatPrice(it.price, coinMetaMap[it.symbol]?.decimals || 2))}
                    </span>
                  </div>
                ))
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>現金劃轉</div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 font-num">
              <div className="cws-well px-2.5 py-2">
                <div className="cws-metric-label font-sans">金額</div>
                <div className="font-bold text-sm mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  {isWithdraw ? '−' : isDeposit || isSell ? '+' : ''}
                  {maskText(privacyMode, formatMoney(amountUsd, currencyPrefs))}
                </div>
              </div>
              <div className="cws-well px-2.5 py-2">
                <div className="cws-metric-label font-sans">已實現損益</div>
                <div
                  className="font-bold text-sm mt-0.5"
                  style={{
                    color:
                      pnlUsd === null
                        ? 'var(--text-muted)'
                        : pnlUsd >= 0
                        ? 'var(--positive)'
                        : 'var(--negative)',
                  }}
                >
                  {pnlUsd === null
                    ? '—'
                    : maskText(privacyMode, formatMoney(pnlUsd, currencyPrefs, { signed: true }))}
                </div>
              </div>
            </div>

            {(row.note || privacyMode) && (
              <div
                className="text-[11px] leading-snug pt-2 border-t truncate"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                備註：{privacyMode ? '•••••' : row.note}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
