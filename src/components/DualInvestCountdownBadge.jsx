import React, { useEffect, useState } from 'react';
import { getDailySettlementSlot } from '../utils/dualInvestEngine';

export default function DualInvestCountdownBadge() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }, 1000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      clearInterval(id);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);
  const slot = getDailySettlementSlot(nowMs);
  return (
    <span
      className="font-num text-[11px] px-1.5 py-0.5 rounded-md border"
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--accent)',
      }}
      title={`${slot.activeCountdownLabel} (${slot.activeNodeLabel})｜${slot.entryWindow.label}`}
    >
      {slot.countdownText}
    </span>
  );
}
