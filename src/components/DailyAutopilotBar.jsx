import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Gift,
  Layers,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';

const SEVERITY_BADGE = {
  high: 'cws-badge-warn',
  medium: 'cws-badge-info',
  low: 'cws-badge-neutral',
};

const KIND_BADGE = {
  macro_calendar_stale: 'cws-badge-warn',
  alpha_airdrop_new: 'cws-badge-pos',
  allocation_drift: 'cws-badge-info',
  cycle_switch_bull: 'cws-badge-pos',
};

const KIND_ICON = {
  dual_settlement_due: Layers,
  deep_water_hit: Target,
  take_profit_hit: Coins,
  alpha_airdrop_unread: Gift,
  alpha_airdrop_new: Gift,
  dca_pending: Zap,
  dual_golden_window: Layers,
  alpha_checkin_pending: CheckCircle2,
  macro_calendar_stale: CalendarClock,
  allocation_drift: Scale,
  cycle_switch_bull: TrendingUp,
};

function getAutopilotDismissKey() {
  const dateKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  return `cws_v17_autopilot_dismissed_${dateKey}`;
}

function readDismissedIds() {
  try {
    if (typeof sessionStorage === 'undefined') return {};
    const raw = sessionStorage.getItem(getAutopilotDismissKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDismissedIds(next) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(getAutopilotDismissKey(), JSON.stringify(next || {}));
  } catch {
    // ignore storage errors
  }
}

function DailyAutopilotBar({
  actions = [],
  ritualProgress = null,
  zeroAudit = null,
  onOpenWealthLoop = null,
  onExecuteAction,
}) {
  const [expanded, setExpanded] = useState(() => actions.some((a) => a.severity === 'high'));
  const [dismissedIds, setDismissedIds] = useState(readDismissedIds);
  const userToggledRef = useRef(false);

  const visibleActions = actions.filter((a) => !dismissedIds[a.id]);
  const hasVisibleHigh = visibleActions.some((a) => a.severity === 'high');

  useEffect(() => {
    if (!userToggledRef.current && hasVisibleHigh) {
      setExpanded(true);
    }
  }, [hasVisibleHigh]);

  const handleActionClick = (act) => {
    if (!act) return;
    onExecuteAction?.(act);
    if (typeof window === 'undefined') return;
    if (
      (act.section === 'radar' && (!act.tab || act.tab === 'overview')) ||
      act.kind === 'alpha_airdrop_new'
    ) {
      window.dispatchEvent(new CustomEvent('cws-autopilot-navigate', { detail: act }));
      if (act.section === 'radar' && (!act.tab || act.tab === 'overview')) {
        window.scrollTo?.({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const renderZeroAuditPill = () => {
    if (!zeroAudit) return null;
    const isP0 = zeroAudit.status === 'P0_ALERT';
    const warnCount = Array.isArray(zeroAudit.warnings) ? zeroAudit.warnings.length : 0;
    const cls = isP0 ? 'cws-badge-neg' : warnCount > 0 ? 'cws-badge-warn' : 'cws-badge-pos';
    const Icon = isP0 ? ShieldAlert : ShieldCheck;
    const label = isP0
      ? 'P0 紅線警報'
      : warnCount > 0
      ? `Zero Audit (${warnCount})`
      : 'Zero Audit ✅';
    return (
      <button
        type="button"
        onClick={() => onOpenWealthLoop?.()}
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition hover:opacity-85 ${cls}`}
        title="開啟 Wealth Operating Loop · Zero Audit 防歸零手冊"
      >
        <Icon className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </button>
    );
  };

  const renderRitualBadges = () => {
    const hasRitual =
      ritualProgress && Array.isArray(ritualProgress.items) && ritualProgress.items.length > 0;
    if (!hasRitual && !zeroAudit) {
      return null;
    }
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {renderZeroAuditPill()}
        {hasRitual && (
          <span
            className={`px-2 py-0.5 rounded-full font-num font-bold ${
              ritualProgress.allDone ? 'cws-badge-pos' : 'cws-badge-info'
            }`}
          >
            今日閉環 {ritualProgress.completedCount}/{ritualProgress.totalCount}
          </span>
        )}
        {hasRitual &&
          ritualProgress.items.map((step) =>
            step.done ? (
              <span
                key={step.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold cws-badge-pos"
              >
                ✓ {step.label}
              </span>
            ) : (
              <button
                key={step.id}
                type="button"
                onClick={() => handleActionClick({ kind: step.actionKind, section: 'overview' })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold cws-elevated hover:opacity-85 transition"
                style={{ color: 'var(--text-secondary)' }}
              >
                ○ {step.label}
              </button>
            )
          )}
      </div>
    );
  };

  if (visibleActions.length === 0) {
    return (
      <div
        className="cws-card rounded-2xl px-4 py-2.5 flex flex-col gap-2 text-xs"
        style={{ borderColor: 'var(--pos-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              今日自動化巡檢完成
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              定投、深水限價單、16:00 雙幣結算與 Alpha 空投目前皆無待處理項目
            </span>
          </div>
          {Object.keys(dismissedIds).length > 0 && (
            <button
              type="button"
              onClick={() => setDismissedIds({})}
              className="text-xs font-medium underline shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              重設略過項
            </button>
          )}
        </div>
        {renderRitualBadges()}
      </div>
    );
  }

  const warnCount = visibleActions.filter(
    (a) => a.severity === 'high' || a.kind === 'macro_calendar_stale'
  ).length;
  const topAction = visibleActions[0];

  return (
    <section
      className="cws-panel rounded-2xl px-4 py-3 space-y-2.5"
      aria-label="每日自動化巡檢待辦"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            userToggledRef.current = true;
            setExpanded((v) => !v);
          }}
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          <span
            className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Bot className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
              <span>每日自動巡檢待辦</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-num ${warnCount > 0 ? 'cws-badge-warn' : 'cws-badge-info'}`}>
                {visibleActions.length} 項待執行
              </span>
              {!expanded && topAction && (
                <span className="text-xs font-normal truncate max-w-[380px]" style={{ color: 'var(--text-secondary)' }}>
                  優先：{topAction.title}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {!expanded && topAction && (
            <button
              type="button"
              onClick={() => handleActionClick(topAction)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <span>{topAction.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              userToggledRef.current = true;
              setExpanded((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium cws-elevated"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>{expanded ? '收合' : '展開全部'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {renderRitualBadges()}

      {expanded && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-1">
          {visibleActions.map((act) => {
            const Icon = KIND_ICON[act.kind] || Bot;
            const badgeClass =
              KIND_BADGE[act.kind] || SEVERITY_BADGE[act.severity] || 'cws-badge-neutral';
            return (
              <div
                key={act.id}
                className="cws-card rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${badgeClass}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-sm font-semibold truncate">{act.title}</div>
                    <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {act.detail}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleActionClick(act)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    <span>{act.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedIds((prev) => {
                        const next = { ...prev, [act.id]: true };
                        writeDismissedIds(next);
                        return next;
                      })
                    }
                    aria-label="今日暫時略過此提示"
                    title="今日暫時略過此提示"
                    className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:opacity-75"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default React.memo(DailyAutopilotBar);
