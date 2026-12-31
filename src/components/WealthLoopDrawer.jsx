import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatMoney } from '../utils/currencyStore';
import {
  CORE_DECISION_CARDS,
  CRASH_LETTER_RULES,
  normalizeWealthLoopPrefs,
} from '../utils/wealthLoopCore';
import { SlideOverDrawer } from './ui/Primitives';

const CHECK_BADGE = {
  pass: { cls: 'cws-badge-pos', label: '通過' },
  warn: { cls: 'cws-badge-warn', label: '警戒' },
  fail: { cls: 'cws-badge-neg', label: '違規' },
  neutral: { cls: 'cws-badge-neutral', label: '未設' },
};

function getTodayDateKey() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

export default function WealthLoopDrawer({
  open = false,
  onClose,
  zeroAudit = null,
  runway = null,
  prefs = null,
  onUpdatePrefs,
  crashState = null,
  privacyMode = false,
  currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: true },
}) {
  const [frictionDraft, setFrictionDraft] = useState('');
  const [proposalDraft, setProposalDraft] = useState('');
  const [showDecisionCards, setShowDecisionCards] = useState(true);

  const safePrefs = useMemo(() => normalizeWealthLoopPrefs(prefs), [prefs]);
  const [targetMonthsDraft, setTargetMonthsDraft] = useState(String(safePrefs.enoughTargetMonths));

  useEffect(() => {
    setTargetMonthsDraft(String(safePrefs.enoughTargetMonths));
  }, [safePrefs.enoughTargetMonths]);

  const isAlert = zeroAudit?.status === 'P0_ALERT';
  const warningCount = Array.isArray(zeroAudit?.warnings) ? zeroAudit.warnings.length : 0;

  const mask = (text) => (privacyMode ? '•••••' : text);
  const fmtMoney = (usd, opts) => mask(formatMoney(usd, currencyPrefs, opts));

  const updateNumericField = (field, raw) => {
    if (!onUpdatePrefs) return;
    if (raw === '') {
      onUpdatePrefs(normalizeWealthLoopPrefs({ ...safePrefs, [field]: 0 }));
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return;
    onUpdatePrefs(normalizeWealthLoopPrefs({ ...safePrefs, [field]: n }));
  };

  const handleAddFriction = (e) => {
    e.preventDefault();
    const text = frictionDraft.trim();
    if (!text || !onUpdatePrefs) return;
    const nowIso = new Date().toISOString();
    const dateKey = getTodayDateKey();
    const newEntry = {
      id: `fric-${dateKey}-${Date.now()}`,
      dateKey,
      text,
      proposal: proposalDraft.trim(),
      createdAt: nowIso,
    };
    onUpdatePrefs(
      normalizeWealthLoopPrefs({
        ...safePrefs,
        frictionLogs: [newEntry, ...safePrefs.frictionLogs],
      })
    );
    setFrictionDraft('');
    setProposalDraft('');
  };

  const handleDeleteFriction = (id) => {
    if (!onUpdatePrefs) return;
    onUpdatePrefs(
      normalizeWealthLoopPrefs({
        ...safePrefs,
        frictionLogs: safePrefs.frictionLogs.filter((item) => item.id !== id),
      })
    );
  };

  const runwayToneClass =
    !runway?.configured
      ? 'cws-badge-neutral'
      : runway.status === 'danger'
      ? 'cws-badge-neg'
      : runway.status === 'caution'
      ? 'cws-badge-warn'
      : 'cws-badge-pos';

  const headerBadge = (
    <>
      <span
        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
          isAlert ? 'cws-badge-neg' : warningCount > 0 ? 'cws-badge-warn' : 'cws-badge-pos'
        }`}
      >
        {isAlert ? 'P0 阻斷警報' : warningCount > 0 ? `GREEN · ${warningCount} 項提醒` : 'Zero Audit ✅ GREEN'}
      </span>
      {crashState?.active && (
        <span
          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
            crashState.severity === 'high' ? 'cws-badge-neg' : 'cws-badge-warn'
          }`}
        >
          Crash Letter 冷卻生效中
        </span>
      )}
    </>
  );

  return (
    <SlideOverDrawer
      isOpen={open}
      onClose={onClose}
      title="Wealth Operating Loop · 防歸零作戰手冊"
      subtitle="單一真相來源（SSOT）對齊每日 16:05 CST TG 推播｜所有敏感金額完整支援隱私遮罩"
      headerBadge={headerBadge}
      widthClass="max-w-xl"
      footer={
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          ※ 交易所外現金與月支出僅儲存於本機瀏覽器（若已啟用 Gist 則隨雲端同步），不傳送至任何第三方行情 API。
        </p>
      }
    >
      {/* 1. Zero Audit Four Redlines */}
      <section className="cws-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold flex items-center gap-2">
            {isAlert ? (
              <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--negative)' }} />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
            )}
            Zero Audit 四條防歸零紅線
          </h4>
          <span className="font-num text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            幣安可用 {fmtMoney(zeroAudit?.liveCash ?? 0, { decimals: 2 })}
          </span>
        </div>

        <div className="space-y-2">
          {(Array.isArray(zeroAudit?.checks) ? zeroAudit.checks : []).map((chk) => {
            const meta = CHECK_BADGE[chk.status] || CHECK_BADGE.neutral;
            return (
              <div
                key={chk.id}
                className="cws-elevated rounded-xl px-3 py-2 flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {chk.label}
                  </div>
                  <div className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {chk.isSensitive ? mask(chk.detail) : chk.detail}
                  </div>
                </div>
                <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${meta.cls}`}>
                  {meta.label}
                </span>
              </div>
            );
          })}
        </div>

        {Array.isArray(zeroAudit?.reasons) && zeroAudit.reasons.length > 0 && (
          <div className="cws-badge-neg rounded-xl px-3 py-2 text-xs space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> 阻斷警報（暫停進攻開單）
            </div>
            {zeroAudit.reasons.map((r, i) => (
              <div key={i}>• {r}</div>
            ))}
          </div>
        )}

        {Array.isArray(zeroAudit?.warnings) && zeroAudit.warnings.length > 0 && (
          <div className="cws-badge-warn rounded-xl px-3 py-2 text-xs space-y-1">
            <div className="font-bold">風控提醒</div>
            {zeroAudit.warnings.map((w, i) => {
              const isSensitiveWarning = /生活跑道/.test(String(w));
              return (
                <div key={i}>
                  • {privacyMode && isSensitiveWarning ? '交易所外生活跑道偏低（隱私模式已遮罩月數）' : w}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Runway & Enough Calculator */}
      <section className="cws-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold">Runway &amp; Enough 自由跑道</h4>
          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${runwayToneClass}`}>
            {privacyMode && runway?.configured ? '•••••' : runway?.label || '尚未設定月支出'}
          </span>
        </div>

        <div className="cws-elevated rounded-xl p-3 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              能說「不」的自由月數
            </span>
            <span className="font-num text-xl font-bold" style={{ color: 'var(--accent)' }}>
              {runway?.configured ? mask(`${runway.runwayMonths} 個月`) : '—'}
            </span>
          </div>
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--border-subtle)' }}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={privacyMode ? 0 : runway?.progressPct || 0}
            aria-label="自由跑道目標達成進度"
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${privacyMode ? 0 : runway?.progressPct || 0}%`,
                backgroundColor:
                  runway?.status === 'danger'
                    ? 'var(--negative)'
                    : runway?.status === 'caution'
                    ? 'var(--warning)'
                    : 'var(--positive)',
              }}
            />
          </div>
          <div className="flex justify-between text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
            <span>目前進度 {mask(`${runway?.progressPct || 0}%`)}</span>
            <span>Enough 目標 {safePrefs.enoughTargetMonths} 個月</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="block" style={{ color: 'var(--text-muted)' }}>
              交易所外現金 (USD)
            </span>
            <input
              type={privacyMode ? 'password' : 'number'}
              min="0"
              step="100"
              value={safePrefs.outsideLiquidCashUsd === 0 ? '' : String(safePrefs.outsideLiquidCashUsd)}
              placeholder="例如 18000"
              onChange={(e) => updateNumericField('outsideLiquidCashUsd', e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border font-num outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1">
            <span className="block" style={{ color: 'var(--text-muted)' }}>
              每月基本支出 (USD)
            </span>
            <input
              type={privacyMode ? 'password' : 'number'}
              min="0"
              step="50"
              value={safePrefs.monthlyExpenseUsd === 0 ? '' : String(safePrefs.monthlyExpenseUsd)}
              placeholder="例如 1500"
              onChange={(e) => updateNumericField('monthlyExpenseUsd', e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border font-num outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1">
            <span className="block" style={{ color: 'var(--text-muted)' }}>
              Enough 目標（月）
            </span>
            <input
              type="number"
              min="1"
              max="120"
              step="1"
              value={targetMonthsDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setTargetMonthsDraft(raw);
                if (raw === '' || !onUpdatePrefs) return;
                const n = Number(raw);
                if (Number.isFinite(n) && n >= 1) {
                  onUpdatePrefs(
                    normalizeWealthLoopPrefs({
                      ...safePrefs,
                      enoughTargetMonths: Math.min(120, Math.round(n)),
                    })
                  );
                }
              }}
              onBlur={() => {
                const n = Number(targetMonthsDraft);
                if (!Number.isFinite(n) || n < 1) {
                  setTargetMonthsDraft(String(safePrefs.enoughTargetMonths));
                  return;
                }
                const clamped = Math.min(120, Math.round(n));
                setTargetMonthsDraft(String(clamped));
                if (onUpdatePrefs && clamped !== safePrefs.enoughTargetMonths) {
                  onUpdatePrefs(
                    normalizeWealthLoopPrefs({ ...safePrefs, enoughTargetMonths: clamped })
                  );
                }
              }}
              className="w-full px-2.5 py-2 rounded-xl border font-num outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        </div>
      </section>

      {/* 3. Crash Letter & 6-Coin Decision Cards */}
      <section className="cws-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold">Crash Letter 恐慌期守則</h4>
          <span
            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full font-num ${
              crashState?.active ? 'cws-badge-warn' : 'cws-badge-neutral'
            }`}
          >
            BTC {crashState?.btcDrawdownPct !== null && crashState?.btcDrawdownPct !== undefined ? `${crashState.btcDrawdownPct}%` : '—'}
            {' · '}
            ETH {crashState?.ethDrawdownPct !== null && crashState?.ethDrawdownPct !== undefined ? `${crashState.ethDrawdownPct}%` : '—'}
          </span>
        </div>

        {crashState?.active && (
          <div className="cws-badge-warn rounded-xl px-3 py-2 text-xs space-y-1">
            <div className="font-bold">⚠️ 已進入冷卻保護區間</div>
            {crashState.reasons.map((r, i) => (
              <div key={i}>• {r}</div>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          {CRASH_LETTER_RULES.map((rule, idx) => (
            <div key={rule.id} className="cws-elevated rounded-xl px-3 py-2 text-xs">
              <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {idx + 1}. {rule.title}
              </div>
              <div className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {rule.detail}
              </div>
            </div>
          ))}
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowDecisionCards((v) => !v)}
            className="text-xs font-semibold underline"
            style={{ color: 'var(--accent)' }}
          >
            {showDecisionCards ? '收合 6 幣核心持倉決策卡' : '展開 6 幣核心持倉決策卡'}
          </button>

          {showDecisionCards && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
              {CORE_DECISION_CARDS.map((card) => (
                <div key={card.symbol} className="cws-elevated rounded-xl p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold">{card.symbol}</span>
                    <span className="cws-badge-neutral px-2 py-0.5 rounded-full text-[10px] font-semibold">
                      {card.exchange} · {card.role}
                    </span>
                  </div>
                  <p className="leading-snug text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    <strong>邏輯：</strong>{card.buyThesis}
                  </p>
                  <p className="leading-snug text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <strong>邊界：</strong>{card.exitBoundary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. Friction Capture Log */}
      <section className="cws-card rounded-2xl p-4 space-y-3">
        <h4 className="text-sm font-bold flex items-center gap-2">
          <ClipboardList className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          今日摩擦點與規則微迭代紀錄
        </h4>

        <form onSubmit={handleAddFriction} className="space-y-2 text-xs">
          <input
            type="text"
            value={frictionDraft}
            onChange={(e) => setFrictionDraft(e.target.value)}
            placeholder="記錄今日摩擦點（例如：急跌時想手動改低掛單）"
            className="w-full px-3 py-2 rounded-xl border outline-none"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={proposalDraft}
              onChange={(e) => setProposalDraft(e.target.value)}
              placeholder="選填：Loop Refine 規則優化提案"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={!frictionDraft.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl font-semibold shrink-0 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 新增
            </button>
          </div>
        </form>

        {safePrefs.frictionLogs.length === 0 ? (
          <div className="cws-elevated rounded-xl py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            尚無紀錄；每次遇盤勢波動或操作猶豫時記一筆，每週復盤即可迭代規則。
          </div>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
            {safePrefs.frictionLogs.map((log) => (
              <div
                key={log.id}
                className="cws-elevated rounded-xl px-3 py-2 text-xs flex items-start justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-num" style={{ color: 'var(--text-muted)' }}>
                    <CheckCircle2 className="w-3 h-3 shrink-0" style={{ color: 'var(--positive)' }} />
                    <span>{log.dateKey}</span>
                  </div>
                  <div className="leading-snug" style={{ color: 'var(--text-primary)' }}>
                    {privacyMode ? '•••••（隱私模式已遮罩）' : log.text}
                  </div>
                  {log.proposal && (
                    <div className="text-[11px] leading-snug" style={{ color: 'var(--accent)' }}>
                      提案：{privacyMode ? '•••••' : log.proposal}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteFriction(log.id)}
                  aria-label="刪除此紀錄"
                  className="p-1 rounded hover:opacity-75 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </SlideOverDrawer>
  );
}
