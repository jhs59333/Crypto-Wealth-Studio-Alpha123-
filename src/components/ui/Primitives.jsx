import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let modalIdSeq = 0;
const openModalStack = [];
let savedBodyOverflow = null;

export function ModalShell({
  isOpen,
  onClose,
  ariaLabel,
  maxWidthClass = 'max-w-lg',
  align = 'center',
  className = '',
  children,
}) {
  const panelRef = useRef(null);
  const prevFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') return undefined;
    const id = ++modalIdSeq;
    prevFocusRef.current = document.activeElement;
    if (openModalStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalStack.push(id);

    // Move focus into the dialog once on open without re-running on parent re-renders
    if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
      try {
        panelRef.current.focus();
      } catch {
        // ignore focus errors in non-DOM envs
      }
    }

    const onKeyDown = (e) => {
      // Only the topmost open modal handles Escape and Tab trapping
      if (openModalStack[openModalStack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusables = Array.from(panelRef.current.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const idx = openModalStack.lastIndexOf(id);
      if (idx !== -1) openModalStack.splice(idx, 1);
      if (openModalStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }
      const prevEl = prevFocusRef.current;
      if (prevEl && (openModalStack.length === 0 || prevEl.isConnected)) {
        try {
          prevEl.focus?.();
        } catch {
          // ignore detached node
        }
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const alignClass = align === 'top' ? 'items-start pt-[10vh]' : 'items-center';

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-sm ${alignClass}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current?.();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        className={`cws-bento w-full ${maxWidthClass} max-h-[92vh] overflow-y-auto shadow-2xl border outline-none ${className}`}
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  isOpen,
  title = '確認操作',
  message = '',
  confirmLabel = '確定',
  cancelLabel = '取消',
  tone = 'accent',
  onConfirm,
  onCancel,
}) {
  if (!isOpen) return null;
  const confirmStyle =
    tone === 'danger'
      ? { backgroundColor: 'var(--negative)', color: '#ffffff' }
      : { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onCancel}
      ariaLabel={title}
      maxWidthClass="max-w-md"
      className="p-5 space-y-4"
    >
      <div className="space-y-1.5">
        <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h3>
        {message && (
          <p
            className="text-xs sm:text-sm leading-relaxed whitespace-pre-line break-words"
            style={{ color: 'var(--text-secondary)' }}
          >
            {message}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold cws-elevated hover:opacity-90"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition hover:opacity-90"
          style={confirmStyle}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}

export function SlideOverDrawer({
  isOpen,
  onClose,
  ariaLabel,
  title,
  subtitle = '',
  headerBadge = null,
  footer = null,
  widthClass = 'max-w-xl',
  children,
}) {
  const panelRef = useRef(null);
  const prevFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') return undefined;
    const id = ++modalIdSeq;
    prevFocusRef.current = document.activeElement;
    if (openModalStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalStack.push(id);

    if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
      try {
        panelRef.current.focus();
      } catch {
        // ignore focus errors in non-DOM envs
      }
    }

    const onKeyDown = (e) => {
      if (openModalStack[openModalStack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusables = Array.from(panelRef.current.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const idx = openModalStack.lastIndexOf(id);
      if (idx !== -1) openModalStack.splice(idx, 1);
      if (openModalStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }
      const prevEl = prevFocusRef.current;
      if (prevEl && (openModalStack.length === 0 || prevEl.isConnected)) {
        try {
          prevEl.focus?.();
        } catch {
          // ignore detached node
        }
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current?.();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
        tabIndex={-1}
        className={`cws-drawer-panel w-full ${widthClass} h-full flex flex-col shadow-2xl border-l outline-none`}
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-strong)',
        }}
      >
        {/* Sticky Header */}
        <div
          className="px-5 py-4 border-b shrink-0 flex items-start justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel)' }}
        >
          <div className="min-w-0 space-y-1">
            {headerBadge && <div className="flex flex-wrap items-center gap-1.5">{headerBadge}</div>}
            <h3 className="text-base font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h3>
            <span className="cws-section-underline" aria-hidden="true" />
            {subtitle && (
              <p className="text-xs leading-relaxed pt-1" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉詳情抽屜"
            className="p-1.5 rounded-lg border shrink-0 transition hover:opacity-80"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <div
            className="px-5 py-3 border-t shrink-0"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function SectionHeader({
  icon: Icon,
  title,
  subtitle = '',
  badge = null,
  actions = null,
  underline = false,
  className = '',
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
      <div className="space-y-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {Icon && (
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Icon className="w-4 h-4" />
            </span>
          )}
          <h2 className="text-sm sm:text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {title}
          </h2>
          {badge && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full cws-badge-neutral">
              {badge}
            </span>
          )}
        </div>
        {underline && <span className="cws-section-underline" aria-hidden="true" />}
        {subtitle && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function MetricWell({
  label,
  value,
  subtext = '',
  valueTone = '',
  badge = null,
  className = '',
}) {
  const toneColor =
    valueTone === 'pos'
      ? 'var(--positive)'
      : valueTone === 'neg'
      ? 'var(--negative)'
      : valueTone === 'accent'
      ? 'var(--accent)'
      : valueTone === 'warn'
      ? 'var(--warning)'
      : 'var(--text-primary)';

  return (
    <div className={`cws-well px-3.5 py-3 flex flex-col justify-between gap-1 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="cws-metric-label truncate">{label}</span>
        {badge}
      </div>
      <div className="font-num text-base sm:text-lg font-bold leading-tight" style={{ color: toneColor }}>
        {value}
      </div>
      {subtext && (
        <div className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
          {subtext}
        </div>
      )}
    </div>
  );
}

export function EmptyStateCard({
  icon: Icon,
  title,
  description = '',
  actionLabel = '',
  onAction,
  className = '',
}) {
  return (
    <div
      role="status"
      className={`cws-card p-6 text-center space-y-2 text-xs ${className}`}
      style={{ color: 'var(--text-muted)' }}
    >
      {Icon && <Icon className="w-6 h-6 mx-auto opacity-65" style={{ color: 'var(--accent)' }} />}
      <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
        {title}
      </p>
      {description && <p className="max-w-sm mx-auto leading-relaxed">{description}</p>}
      {actionLabel && onAction && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * WAI-ARIA APG Segmented Tabs with roving tabindex and ArrowLeft/ArrowRight/Home/End support.
 */
export function SegmentedTabs({
  items = [],
  value,
  onChange,
  ariaLabel,
  className = '',
  size = 'md',
}) {
  const btnRefs = useRef([]);
  const safeItems = Array.isArray(items) ? items : [];
  const activeIdx = Math.max(
    0,
    safeItems.findIndex((it) => it.id === value)
  );

  const handleKeyDown = (e, idx) => {
    const len = safeItems.length;
    if (len === 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % len;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + len) % len;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = len - 1;
    if (nextIdx === -1) return;
    e.preventDefault();
    const nextItem = safeItems[nextIdx];
    if (nextItem) {
      onChange?.(nextItem.id);
      btnRefs.current[nextIdx]?.focus?.();
    }
  };

  const padClass = size === 'sm' ? 'px-2.5 py-1 text-[11px] min-h-[28px]' : '';

  return (
    <div className={`cws-segment-bar ${className}`} role="tablist" aria-label={ariaLabel}>
      {safeItems.map((item, idx) => {
        const active = item.id === value || (activeIdx === idx && !safeItems.some((it) => it.id === value));
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-active={active ? 'true' : 'false'}
            onClick={() => onChange?.(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`cws-segment-btn ${padClass}`}
          >
            {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
              <span className="font-num text-[10px] px-1.5 py-0.5 rounded-full cws-badge-neutral">
                {item.badge}
              </span>
            )}
            {typeof item.count === 'number' && (
              <span className="font-num text-[10px] opacity-80">({item.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Calm, eye-safe 24H intraday price range bar (low -> current -> high) with tabular-nums readouts.
 */
export function IntradayRangeBar({
  low,
  high,
  current,
  decimals = 0,
  label = '24H 區間',
  className = '',
}) {
  const lo = Number(low);
  const hi = Number(high);
  const cur = Number(current);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(cur) || hi <= lo || lo <= 0) {
    return null;
  }
  const pct = Math.max(0, Math.min(100, ((cur - lo) / (hi - lo)) * 100));
  const fmt = (n) =>
    `$${n.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;

  return (
    <div className={`space-y-1 ${className}`}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
        <span className="truncate">
          {label} · <strong style={{ color: 'var(--text-secondary)' }}>{pct.toFixed(0)}%</strong>
        </span>
        <span className="shrink-0">
          {fmt(lo)} – {fmt(hi)}
        </span>
      </div>
      <div
        className="cws-range-track"
        role="img"
        aria-label={`${label}：低點 ${fmt(lo)}，高點 ${fmt(hi)}，現價位於 ${pct.toFixed(0)}%`}
      >
        <div className="cws-range-fill" style={{ width: `${pct.toFixed(1)}%` }} />
        <div className="cws-range-dot" style={{ left: `${pct.toFixed(1)}%` }} />
      </div>
    </div>
  );
}

/**
 * Accessible non-blocking status toast (role="status" aria-live="polite").
 */
export function StatusToast({ message, tone = 'info', onDismiss, className = '' }) {
  if (!message) return null;
  const badgeClass =
    tone === 'pos'
      ? 'cws-badge-pos'
      : tone === 'warn'
      ? 'cws-badge-warn'
      : tone === 'neg'
      ? 'cws-badge-neg'
      : 'cws-badge-info';

  return (
    <div role="status" aria-live="polite" className={`cws-toast ${badgeClass} ${className}`}>
      <span className="flex-1 min-w-0 break-words">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="關閉提示"
          className="px-1.5 py-0.5 rounded hover:opacity-75 text-xs font-bold shrink-0"
        >
          ×
        </button>
      )}
    </div>
  );
}
