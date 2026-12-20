import React from 'react';
import { Check, CheckCircle2, Copy, Layers, Plus, Trash2, Undo2 } from 'lucide-react';

function maskText(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

export default function DeepWaterOrdersCards({
  orders = [],
  privacyMode = false,
  fmtUsdOrTwd,
  copiedId = null,
  onCopyLimit,
  onRealFill,
  onUndoRealFill,
  onDeleteOrder,
  onAddOrderClick,
}) {
  if (!Array.isArray(orders) || orders.length === 0) {
    return (
      <div
        role="status"
        className="cws-card rounded-2xl p-6 text-center space-y-2.5 text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        <Layers className="w-6 h-6 mx-auto opacity-60" style={{ color: 'var(--accent)' }} />
        <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          目前尚無深水限價單
        </p>
        <p>可新增掛單記錄目標接針點位，方便一鍵複製限價與成交入帳。</p>
        {onAddOrderClick && (
          <button
            type="button"
            onClick={onAddOrderClick}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增深水掛單</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {orders.map((order, idx) => {
        const marketPrice = Number(order.marketPrice || 0);
        const limitPrice = Number(order.limitPrice || 0);
        const qty = Number(order.qty || 0);
        const distPct = marketPrice > 0 ? ((limitPrice - marketPrice) / marketPrice) * 100 : 0;
        const limitPriceText = `$${limitPrice.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
        const qtyText = qty.toFixed(order.symbol === 'BTC' ? 5 : 4);
        const costText = fmtUsdOrTwd ? fmtUsdOrTwd(order.limitCost) : maskText(privacyMode, `$${Number(order.limitCost || 0).toFixed(2)}`);

        return (
          <article
            key={order.id}
            className="cws-card rounded-2xl p-3.5 space-y-2.5 text-xs"
            style={order.isFilled ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' } : undefined}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="w-5 h-5 rounded-full text-[11px] flex items-center justify-center font-num font-bold shrink-0"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    {idx + 1}
                  </span>
                  <span className="font-bold text-sm">{order.symbol}</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded font-num font-semibold"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                  >
                    {order.exchange === 'okx' ? 'OKX' : 'Binance'}
                  </span>
                  {order.isRealFilled && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold cws-badge-pos">
                      <CheckCircle2 className="w-3 h-3" /> 已實盤
                    </span>
                  )}
                </div>
                <div className="font-semibold truncate">{order.label}</div>
                <div className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {maskText(privacyMode, order.note)}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDeleteOrder?.(order)}
                aria-label="刪除此掛單"
                title="刪除此掛單"
                className="p-2 rounded-lg hover:opacity-75 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 font-num">
              <div
                className="rounded-xl px-2.5 py-2"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              >
                <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                  限價 (距現價)
                </div>
                <div className="font-bold text-sm mt-0.5" style={{ color: 'var(--accent)' }}>
                  {maskText(privacyMode, limitPriceText)}
                </div>
                <div
                  className="text-[11px] font-semibold"
                  style={{ color: distPct <= 0 ? 'var(--positive)' : 'var(--warning)' }}
                >
                  {maskText(privacyMode, `${distPct.toFixed(2)}%`)}
                </div>
              </div>
              <div
                className="rounded-xl px-2.5 py-2"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              >
                <div className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                  顆數 / 預估金額
                </div>
                <div className="font-bold text-sm mt-0.5">
                  {maskText(privacyMode, qtyText)}
                </div>
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {costText}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onCopyLimit?.(order)}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl font-semibold border transition hover:opacity-85"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
              >
                {copiedId === order.id ? (
                  <>
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
                    <span>已複製</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>複製限價</span>
                  </>
                )}
              </button>

              {order.isRealFilled ? (
                <button
                  type="button"
                  onClick={() => onUndoRealFill?.(order)}
                  className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl font-semibold cws-elevated hover:opacity-85"
                  style={{ color: 'var(--warning)' }}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>撤銷入帳</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRealFill?.(order)}
                  className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl font-bold border transition hover:opacity-90"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
                >
                  實盤成交
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
