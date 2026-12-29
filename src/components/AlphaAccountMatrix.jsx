import React from 'react';
import { ChevronDown, ChevronUp, Users, Zap } from 'lucide-react';

export default function AlphaAccountMatrix({
  accounts,
  activeAccount,
  setActiveAccId,
  allAccountMatrix,
  matrixOpen,
  setMatrixOpen,
  selectedMonth,
  targetThreshold,
  todayKey,
  privacyMode,
  mask,
  maskMoney,
  handleBatchCarryForwardCheckin,
  batchCheckinNotice,
  quickCheckin,
  setQuickCheckin,
  updateEntry,
}) {
  return (
    <div className="cws-panel rounded-2xl p-4 space-y-3">
      <button
        type="button"
        onClick={() => setMatrixOpen((v) => !v)}
        className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold flex items-center gap-2">
            <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            全帳號總覽矩陣 &amp; 極速打卡（{accounts.length} 帳號）
          </span>
          <span className="font-num text-xs px-2 py-0.5 rounded-full cws-elevated">
            今日已刷 {allAccountMatrix.totals.todayDoneCount}/{accounts.length}
          </span>
          <span
            className="font-num text-xs font-bold px-2 py-0.5 rounded-full"
            style={{
              backgroundColor:
                allAccountMatrix.totals.allTimeNetProfit >= 0
                  ? 'rgba(52, 211, 153, 0.14)'
                  : 'rgba(251, 113, 133, 0.14)',
              color:
                allAccountMatrix.totals.allTimeNetProfit >= 0
                  ? 'var(--positive)'
                  : 'var(--negative)',
            }}
          >
            歷史累計總淨利 {maskMoney(allAccountMatrix.totals.allTimeNetProfit, { signed: true })}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {matrixOpen ? '收合矩陣' : '展開矩陣'}
          {matrixOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {matrixOpen && (
        <div className="space-y-2.5">
          {allAccountMatrix.rows.some((r) => !r.todayDone && r.latestRec) && (
            <div className="flex flex-wrap items-center justify-between gap-2 cws-card rounded-xl px-3 py-2 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>
                尚有 {allAccountMatrix.rows.filter((r) => !r.todayDone && r.latestRec).length} 個帳號有歷史配置可一鍵沿用今日刷量與磨損設定
              </span>
              <button
                type="button"
                onClick={handleBatchCarryForwardCheckin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl font-bold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Zap className="w-3.5 h-3.5" />
                一鍵沿用昨日配置打卡 ({allAccountMatrix.rows.filter((r) => !r.todayDone && r.latestRec).length})
              </button>
            </div>
          )}
          {batchCheckinNotice && (
            <div className="rounded-xl px-3 py-2 text-xs font-semibold cws-badge-pos">
              ✓ {batchCheckinNotice}
            </div>
          )}

          {/* Mobile account matrix cards */}
          <div className="md:hidden space-y-2.5">
            {allAccountMatrix.rows.map((r) => {
              const isActive = r.id === activeAccount.id;
              const reachTarget = r.rolling3dMax >= targetThreshold;
              return (
                <div
                  key={r.id}
                  className="cws-card rounded-xl p-3 space-y-2 text-xs border"
                  style={
                    isActive
                      ? { backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }
                      : { borderColor: 'var(--border-subtle)' }
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveAccId(r.id)}
                      className="font-bold text-sm text-left flex items-center gap-1.5 min-h-[32px]"
                    >
                      <span>{r.name}</span>
                      {isActive && <span className="text-[10px]" style={{ color: 'var(--accent)' }}>●</span>}
                    </button>
                    {r.todayDone ? (
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-pos">
                        今日已刷
                      </span>
                    ) : (
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-warn">
                        待刷
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-num text-[11px]">
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>15日淨分</div>
                      <div className="font-bold" style={{ color: 'var(--accent)' }}>{r.rolling15Net} 分</div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>3日可達</div>
                      <div className="font-semibold" style={{ color: reachTarget ? 'var(--positive)' : 'var(--text-secondary)' }}>
                        {r.rolling3dMax} 分 {reachTarget ? '✓' : ''}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>T-14 過期</div>
                      <div
                        style={{
                          color:
                            r.expiringTomorrow > 0
                              ? 'var(--warning)'
                              : r.expiringTomorrow < 0
                              ? 'var(--positive)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {r.expiringTomorrow > 0
                          ? `-${r.expiringTomorrow} 分`
                          : r.expiringTomorrow < 0
                          ? `+${Math.abs(r.expiringTomorrow)} 分`
                          : '0'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-num text-[11px] pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>{selectedMonth} 淨利：</span>
                      <span className="font-semibold" style={{ color: r.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                        {maskMoney(r.monthNetProfit, { signed: true })}
                      </span>
                    </div>
                    <div className="text-right">
                      <span style={{ color: 'var(--text-muted)' }}>總淨利：</span>
                      <span className="font-bold" style={{ color: r.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                        {maskMoney(r.allTimeNetProfit, { signed: true })}
                      </span>
                    </div>
                  </div>

                  {!r.todayDone && (
                    <div className="pt-1">
                      {quickCheckin?.accId === r.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            updateEntry(
                              todayKey,
                              {
                                actualVolume: Number(quickCheckin.actualVolume) || 0,
                                multiplier: Number(quickCheckin.multiplier) || 4,
                                balancePts: Number(quickCheckin.balancePts) || 0,
                                wearCost: Number(quickCheckin.wearCost) || 0,
                              },
                              r.id
                            );
                            setQuickCheckin(null);
                          }}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {mask(`$${Number(quickCheckin.actualVolume).toLocaleString('en-US')}×${quickCheckin.multiplier}x`)} 磨損
                          </span>
                          <input
                            type={privacyMode ? 'password' : 'number'}
                            step="any"
                            min="0"
                            autoFocus
                            value={quickCheckin.wearCost}
                            onChange={(e) => setQuickCheckin((q) => ({ ...q, wearCost: e.target.value }))}
                            className="cws-input rounded-lg px-2.5 py-2 min-h-[40px] w-24 text-right font-num"
                          />
                          <button
                            type="submit"
                            className="px-3 py-2 min-h-[40px] rounded-lg font-bold"
                            style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
                          >
                            儲存
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickCheckin(null)}
                            className="px-3 py-2 min-h-[40px] rounded-lg cws-elevated"
                          >
                            取消
                          </button>
                        </form>
                      ) : (
                        r.latestRec && (
                          <button
                            type="button"
                            onClick={() =>
                              setQuickCheckin({
                                accId: r.id,
                                actualVolume: r.latestRec.entry.actualVolume,
                                multiplier: r.latestRec.entry.multiplier || 4,
                                balancePts: r.latestRec.entry.balancePts ?? 2,
                                wearCost: String(r.latestRec.entry.wearCost ?? 3.4),
                              })
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl font-semibold cws-elevated"
                            style={{ color: 'var(--accent)' }}
                          >
                            <Zap className="w-3.5 h-3.5" /> 沿用昨日配置打卡
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop 9-col table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                  <th className="py-2.5 px-3 text-left font-semibold">帳號</th>
                  <th className="py-2.5 px-3 text-center font-semibold">今日進度 / 極速打卡</th>
                  <th className="py-2.5 px-3 text-right font-semibold">今日 15 日淨積分</th>
                  <th className="py-2.5 px-3 text-right font-semibold">3 日可達分</th>
                  <th className="py-2.5 px-3 text-right font-semibold">明日過期 (T-14)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{selectedMonth} 淨利</th>
                  <th className="py-2.5 px-3 text-right font-semibold">累計空投</th>
                  <th className="py-2.5 px-3 text-right font-semibold">累計磨損</th>
                  <th className="py-2.5 px-3 text-right font-semibold">歷史總淨利</th>
                </tr>
              </thead>
              <tbody>
                {allAccountMatrix.rows.map((r) => {
                  const isActive = r.id === activeAccount.id;
                  const reachTarget = r.rolling3dMax >= targetThreshold;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setActiveAccId(r.id)}
                      className="cws-table-row cursor-pointer border-b last:border-b-0"
                      style={isActive ? { borderColor: 'var(--border-subtle)', backgroundColor: 'var(--accent-soft)' } : { borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2 px-2 font-semibold">
                        {r.name} {isActive && <span className="text-[10px] ml-1" style={{ color: 'var(--accent)' }}>●</span>}
                      </td>
                      <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                        {r.todayDone ? (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-pos">
                            今日已刷
                          </span>
                        ) : quickCheckin?.accId === r.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              updateEntry(
                                todayKey,
                                {
                                  actualVolume: Number(quickCheckin.actualVolume) || 0,
                                  multiplier: Number(quickCheckin.multiplier) || 4,
                                  balancePts: Number(quickCheckin.balancePts) || 0,
                                  wearCost: Number(quickCheckin.wearCost) || 0,
                                },
                                r.id
                              );
                              setQuickCheckin(null);
                            }}
                            className="inline-flex items-center gap-1"
                          >
                            <span className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {mask(`$${Number(quickCheckin.actualVolume).toLocaleString('en-US')}×${quickCheckin.multiplier}x`)} 磨
                            </span>
                            <input
                              type={privacyMode ? 'password' : 'number'}
                              step="any"
                              min="0"
                              autoFocus
                              value={quickCheckin.wearCost}
                              onChange={(e) => setQuickCheckin((q) => ({ ...q, wearCost: e.target.value }))}
                              className="cws-input rounded px-1.5 py-0.5 w-14 text-right font-num"
                            />
                            <button
                              type="submit"
                              className="px-1.5 py-0.5 rounded font-semibold"
                              style={{ backgroundColor: 'var(--positive)', color: '#032014' }}
                            >
                              存
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickCheckin(null)}
                              className="px-1 text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              ×
                            </button>
                          </form>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold cws-badge-warn">
                              待刷
                            </span>
                            {r.latestRec && (
                              <button
                                type="button"
                                title={
                                  privacyMode
                                    ? `沿用 ${r.latestRec.dateKey} 昨日配置`
                                    : `沿用 ${r.latestRec.dateKey}：實刷 $${r.latestRec.entry.actualVolume} (${r.latestRec.entry.multiplier}x)`
                                }
                                onClick={() =>
                                  setQuickCheckin({
                                    accId: r.id,
                                    actualVolume: r.latestRec.entry.actualVolume,
                                    multiplier: r.latestRec.entry.multiplier || 4,
                                    balancePts: r.latestRec.entry.balancePts ?? 2,
                                    wearCost: String(r.latestRec.entry.wearCost ?? 3.4),
                                  })
                                }
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold cws-elevated hover:opacity-85"
                                style={{ color: 'var(--accent)' }}
                              >
                                <Zap className="w-2.5 h-2.5" /> 沿用
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-num font-bold" style={{ color: 'var(--accent)' }}>
                        {r.rolling15Net} 分
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-semibold"
                        style={{ color: reachTarget ? 'var(--positive)' : 'var(--text-secondary)' }}
                      >
                        {r.rolling3dMax} 分 {reachTarget ? '✓' : ''}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num"
                        style={{
                          color:
                            r.expiringTomorrow > 0
                              ? 'var(--warning)'
                              : r.expiringTomorrow < 0
                              ? 'var(--positive)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {r.expiringTomorrow > 0
                          ? `-${r.expiringTomorrow} 分`
                          : r.expiringTomorrow < 0
                          ? `+${Math.abs(r.expiringTomorrow)} 分 (回補)`
                          : '0'}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-semibold"
                        style={{ color: r.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {maskMoney(r.monthNetProfit, { signed: true })}
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                        {maskMoney(r.allTimeAirdrop, { signed: true })} ({r.allTimeAirdropCount}次)
                      </td>
                      <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                        {maskMoney(-Math.abs(r.allTimeWear))}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-num font-bold"
                        style={{ color: r.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                      >
                        {maskMoney(r.allTimeNetProfit, { signed: true })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {accounts.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 font-bold" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}>
                    <td className="py-2 px-2">全帳號合計</td>
                    <td className="py-2 px-2 text-center font-num">{allAccountMatrix.totals.todayDoneCount}/{accounts.length}</td>
                    <td colSpan={3} />
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.monthNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {maskMoney(allAccountMatrix.totals.monthNetProfit, { signed: true })}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--positive)' }}>
                      {maskMoney(allAccountMatrix.totals.allTimeAirdrop, { signed: true })}
                    </td>
                    <td className="py-2 px-2 text-right font-num" style={{ color: 'var(--negative)' }}>
                      {maskMoney(-Math.abs(allAccountMatrix.totals.allTimeWear))}
                    </td>
                    <td
                      className="py-2 px-2 text-right font-num"
                      style={{ color: allAccountMatrix.totals.allTimeNetProfit >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                    >
                      {maskMoney(allAccountMatrix.totals.allTimeNetProfit, { signed: true })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
