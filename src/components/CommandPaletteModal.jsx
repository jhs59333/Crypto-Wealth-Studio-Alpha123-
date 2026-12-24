import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';

function CommandPaletteModal({ isOpen, onClose, commands = [] }) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = Array.isArray(commands) ? commands : [];
    if (!q) return list;
    return list.filter((cmd) => {
      const hay = `${cmd.label || ''} ${cmd.hint || ''} ${cmd.group || ''} ${cmd.keywords || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [commands, query]);

  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((cmd, flatIdx) => {
      const g = cmd.group || '快捷動作';
      if (!map.has(g)) map.set(g, []);
      map.get(g).push({ ...cmd, flatIdx });
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const raf = typeof requestAnimationFrame !== 'undefined'
      ? requestAnimationFrame(() => inputRef.current?.focus())
      : null;
    return () => {
      if (raf !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(raf);
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(0);
    }
  }, [filtered.length, activeIndex]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (filtered.length > 0) {
          setActiveIndex((i) => (i + 1) % filtered.length);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (filtered.length > 0) {
          setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
        }
        return;
      }
      if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const cmd = filtered[activeIndex];
        onClose?.();
        cmd.onSelect?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, filtered, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-3 sm:p-6 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="快速指令面板"
        className="cws-bento w-full max-w-lg overflow-hidden shadow-2xl border"
        style={{ borderColor: 'var(--border-strong)' }}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="輸入分頁、賽道或快捷設定..."
            aria-label="搜尋分頁或指令"
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉快速指令面板"
            className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:opacity-75 shrink-0"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-2">
          {filtered.length === 0 ? (
            <div role="status" className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              找不到符合「{query}」的指令，試試搜尋「雙幣」、「5年」、「隱私」或「K線」。
            </div>
          ) : (
            grouped.map(([groupName, items]) => (
              <div key={groupName} className="space-y-1">
                <div
                  className="px-2.5 pt-1 text-[11px] font-semibold tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {groupName}
                </div>
                {items.map((cmd) => {
                  const isActive = cmd.flatIdx === activeIndex;
                  const Icon = cmd.icon || null;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(cmd.flatIdx)}
                      onClick={() => {
                        onClose?.();
                        cmd.onSelect?.();
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-xs sm:text-sm transition"
                      style={
                        isActive
                          ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                          : { color: 'var(--text-primary)' }
                      }
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        {Icon && <Icon className="w-4 h-4 shrink-0 opacity-85" />}
                        <span className="font-semibold truncate">{cmd.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-2 shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {cmd.hint && <span className="truncate max-w-[140px]">{cmd.hint}</span>}
                        {isActive && <CornerDownLeft className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div
          className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <kbd className="cws-kbd">↑↓</kbd> 選擇
            <kbd className="cws-kbd ml-1">Enter</kbd> 執行
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="cws-kbd">Esc</kbd> 關閉
          </span>
        </div>
      </div>
    </div>
  );
}

export default React.memo(CommandPaletteModal);
