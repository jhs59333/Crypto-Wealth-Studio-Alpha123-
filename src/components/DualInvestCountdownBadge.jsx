import React, { useEffect, useState } from 'react';
import { getDailySettlementSlot } from '../utils/dualInvestEngine';

export default function DualInvestCountdownBadge() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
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
