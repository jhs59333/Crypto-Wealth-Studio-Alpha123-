import React from 'react';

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
