import React, { useEffect, useRef } from 'react';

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

export function SectionHeader({
  icon: Icon,
  title,
  subtitle = '',
  badge = null,
  actions = null,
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
