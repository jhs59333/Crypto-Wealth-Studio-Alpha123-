import React from 'react';
import { ShieldCheck } from 'lucide-react';

export default function DualYieldDefenseBar({
  enabled = true,
  capBySym = { BTC: 100, ETH: 100 },
  privacyMode = false,
  onUpdateCap,
  onToggle,
}) {
  const helperText = privacyMode
    ? '單檔鎖定極端深水線滾息（0 = 停開該幣；Tier-2 減半；Tier-1 / 接飛刀 0%；嚴守定投與深水預備金隔離）'
    : '單檔鎖定極端深水線滾息（0 = 停開該幣；Tier-2 減半；Tier-1 / 接飛刀 0%；不動用 $600 定投與 50% 深水預備金）';

  return (
    <div
      className="rounded-xl p-3 cws-elevated border flex flex-wrap items-center justify-between gap-2.5 text-xs"
      style={{ borderColor: enabled ? 'var(--border-strong)' : 'var(--border-subtle)' }}
    >
      <div className="space-y-0.5 min-w-[220px] flex-1">
        <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>極端深水純收息模式（滿倉 / &lt;15% 自動啟用）</span>
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {helperText}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-num">
        {['BTC', 'ETH'].map((s) => (
          <label
            key={s}
            className="inline-flex items-center gap-1 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>{s}</span>
            <input
              type={privacyMode ? 'password' : 'number'}
              min="0"
              step="10"
              aria-label={`${s} 極端深水收息單輪上限`}
              value={capBySym?.[s] ?? 100}
              onChange={(e) => onUpdateCap?.(s, e.target.value)}
              className="cws-input rounded-lg px-2 py-1 w-20 text-xs"
            />
          </label>
        ))}
        <button
          type="button"
          onClick={() => onToggle?.()}
          className="px-3 py-1 rounded-lg font-bold border transition hover:opacity-90"
          style={
            enabled
              ? {
                  backgroundColor: 'var(--accent)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }
              : {
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }
          }
        >
          {enabled ? '已啟用' : '已關閉'}
        </button>
      </div>
    </div>
  );
}
