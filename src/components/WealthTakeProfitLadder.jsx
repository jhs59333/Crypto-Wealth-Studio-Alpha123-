import React from 'react';
import { ChevronDown, ChevronUp, Layers, Plus, Trash2 } from 'lucide-react';
import { COINS_CONFIG } from '../data/marketSnapshot';
import { formatMoney } from '../utils/currencyStore';
import { getDefaultExchangeForSymbol } from '../utils/portfolioStore';
import { computeWolfyWave, estimateFallbackTipHeight } from '../utils/wolfyWaveEngine';

function maskText(privacyMode, text, placeholder = '•••••') {
  return privacyMode ? placeholder : text;
}

function getTodayTaipei() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

function formatQty(qty, symbol) {
  const n = Number(qty);
  if (!Number.isFinite(n)) return '0';
  if (symbol === 'BTC') return n.toFixed(5);
  if (symbol === 'ETH') return n.toFixed(4);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatPrice(price, decimals = 2) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `$${n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatSecondaryCurrency(usdAmount, currencyPrefs) {
  const cur = currencyPrefs?.currency === 'TWD' ? 'TWD' : 'USD';
  const rate = Number(currencyPrefs?.usdTwdRate) > 0 ? Number(currencyPrefs.usdTwdRate) : 32.5;
  const altPrefs = { currency: cur === 'TWD' ? 'USD' : 'TWD', usdTwdRate: rate };
  return formatMoney(usdAmount, altPrefs);
}

export default function WealthTakeProfitLadder({
  tpOpen,
  setTpOpen,
  tpSymbol,
  setTpSymbol,
  tpCoinInfo,
  tpSummary,
  tpDraft,
  setTpDraft,
  tpSavedNotice,
  wealthMetrics,
  privacyMode,
  currencyPrefs,
  handleApplyTpPreset,
  handleAddTpTranche,
  handleEditTpTranche,
  handleBlurTpTranche,
  handleRemoveTpTranche,
  handleCommitTpDraft,
  persistTpTranches,
  setSellForm,
  setSellFeedback,
  sellFormRef,
}) {
  return (
    <section className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setTpOpen((v) => !v)}
          className="flex flex-wrap items-center gap-2 text-left"
        >
          <Layers className="w-5 h-5" style={{ color: 'var(--accent)' }} />
          <div>
            <h3 className="text-base font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <span>6 幣分批止盈階梯試算器（Take-Profit Ladder）</span>
              {tpOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </h3>
            <span className="cws-section-underline" aria-hidden="true" />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              設定分批目標價與比例，計算零成本翻滾價 (Free Roll Price) 與保留 Moonbag（{tpSymbol} 已設 {tpSummary.rows.length} 階
              {tpSummary.freeRollPrice > 0
                ? ` · Free Roll ${maskText(privacyMode, formatPrice(tpSummary.freeRollPrice, tpCoinInfo.decimals))}`
                : ''}）
            </p>
          </div>
        </button>

        {tpOpen && (
          <div className="flex flex-wrap items-center gap-1.5">
            {COINS_CONFIG.map((c) => {
              const active = tpSymbol === c.symbol;
              const held = wealthMetrics.perCoin[c.symbol]?.held || 0;
              return (
                <button
                  key={c.symbol}
                  type="button"
                  onClick={() => setTpSymbol(c.symbol)}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-elevated)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    color: active ? 'var(--accent-contrast)' : 'var(--text-primary)',
                  }}
                >
                  <span>{c.symbol}</span>
                  <span
                    className="text-[10px] font-num opacity-80"
                    style={{ color: active ? 'var(--accent-contrast)' : 'var(--text-muted)' }}
                  >
                    {held > 0 ? '●' : '○'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {tpOpen && (
        <>
          <div className="cws-card rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span style={{ color: 'var(--text-muted)' }}>目前持有：</span>
                <span className="font-num font-bold" style={{ color: 'var(--text-primary)' }}>
                  {maskText(privacyMode, `${formatQty(tpCoinInfo.held, tpSymbol)} ${tpSymbol}`)}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>持倉均價：</span>
                <span className="font-num font-bold" style={{ color: 'var(--text-primary)' }}>
                  {tpCoinInfo.avgPrice > 0
                    ? maskText(privacyMode, formatPrice(tpCoinInfo.avgPrice, tpCoinInfo.decimals))
                    : '尚未設定'}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>即時報價：</span>
                <span className="font-num font-bold" style={{ color: 'var(--accent)' }}>
                  {formatPrice(tpCoinInfo.price, tpCoinInfo.decimals)}
                </span>
              </div>
              {(() => {
                const wwi = Number(computeWolfyWave(estimateFallbackTipHeight())?.wwi ?? 0.5);
                const tip =
                  wwi < 0.25 ? '週期冰點築底（慎防賤賣）' : wwi > 0.75 ? '主升過熱（優先分批落袋）' : '中性過渡區';
                return (
                  <span className="text-[11px] px-2 py-0.5 rounded-full cws-badge-info font-num font-semibold">
                    WWI {wwi.toFixed(2)} · {tip}
                  </span>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] mr-1" style={{ color: 'var(--text-muted)' }}>
                一鍵套用模板：
              </span>
              {[
                { id: 'breakeven', label: '回本出本' },
                { id: '1.5x', label: '1.5x' },
                { id: '2x', label: '2x' },
                { id: 'ath', label: 'ATH' },
              ].map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleApplyTpPreset(tpl.id)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-90 transition"
                  style={{ color: 'var(--accent)' }}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {tpSummary.isOver100 && (
            <div
              className="rounded-xl p-3 border text-xs font-semibold flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--negative)',
                color: 'var(--negative)',
              }}
            >
              <span>
                ⚠️ 累計賣出比例為 {tpSummary.totalSellPct.toFixed(1)}%，已超過 100%！請調降各階梯比例以免超出實盤持倉。
              </span>
            </div>
          )}

          <div className="space-y-2">
            {tpSummary.rows.length === 0 ? (
              <div className="cws-card rounded-xl p-5 text-center space-y-2" style={{ borderStyle: 'dashed' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {tpSymbol} 尚未建立止盈階梯，請點擊上方「一鍵套用模板」或手動新增階梯。
                </div>
                <button
                  type="button"
                  onClick={handleAddTpTranche}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Plus className="w-3.5 h-3.5" /> 新增首個止盈階梯
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {tpSummary.rows.map((tr) => (
                  <div
                    key={tr.id}
                    className="cws-card rounded-xl p-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center"
                  >
                    <div className="lg:col-span-3">
                      <label className="text-[10px] block mb-0.5" style={{ color: 'var(--text-muted)' }}>
                        階梯標籤
                      </label>
                      <input
                        type="text"
                        value={tr.label ?? ''}
                        onChange={(e) => handleEditTpTranche(tr.id, { label: e.target.value })}
                        onBlur={handleBlurTpTranche}
                        className="cws-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                        placeholder="例如：第一階梯出本"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 lg:col-span-4">
                      <div>
                        <label className="text-[10px] block mb-0.5" style={{ color: 'var(--text-muted)' }}>
                          目標價格 (USD)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={tr.rawTargetPrice ?? ''}
                          onChange={(e) => handleEditTpTranche(tr.id, { targetPrice: e.target.value })}
                          onBlur={handleBlurTpTranche}
                          className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] block mb-0.5" style={{ color: 'var(--text-muted)' }}>
                          賣出比例 (%)
                        </label>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max="100"
                          value={tr.rawSellPct ?? ''}
                          onChange={(e) => handleEditTpTranche(tr.id, { sellPct: e.target.value })}
                          onBlur={handleBlurTpTranche}
                          className="cws-input font-num w-full rounded-lg px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div className="lg:col-span-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          賣出顆數 / 距現價
                        </div>
                        <div className="font-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {maskText(privacyMode, `${formatQty(tr.sellQty, tpSymbol)} ${tpSymbol}`)}{' '}
                          <span
                            className="text-[11px]"
                            style={{ color: tr.gainVsLivePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                          >
                            ({tr.gainVsLivePct >= 0 ? '+' : ''}
                            {tr.gainVsLivePct.toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          預估回收 ({currencyPrefs?.currency === 'TWD' ? 'TWD / USD' : 'USD / TWD'})
                        </div>
                        <div className="font-num font-bold" style={{ color: 'var(--positive)' }}>
                          {maskText(privacyMode, formatMoney(tr.cashOutUsd, currencyPrefs))}
                        </div>
                        <div className="font-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          ≈ {maskText(privacyMode, formatSecondaryCurrency(tr.cashOutUsd, currencyPrefs))}
                        </div>
                      </div>
                    </div>
                    <div className="lg:col-span-1 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const nextList = tpDraft.map((item) =>
                            item.id === tr.id
                              ? item.status === 'executed'
                                ? { ...item, status: 'pending', executedAt: '' }
                                : {
                                    ...item,
                                    status: 'executed',
                                    executedAt: new Date().toISOString(),
                                    planBaseHeld: item.planBaseHeld || tpCoinInfo.held || 0,
                                  }
                              : item
                          );
                          setTpDraft(nextList);
                          persistTpTranches(nextList, false, false);
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                          tr.status === 'executed' ? 'cws-badge-pos' : 'cws-elevated'
                        }`}
                        title="切換階梯已執行狀態（已執行不再重複觸發止盈提醒）"
                      >
                        {tr.status === 'executed' ? '✓ 已執行' : '標記完成'}
                      </button>
                      {(tpSymbol === 'BTC' || tpSymbol === 'ETH') &&
                        tpCoinInfo.avgPrice > 0 &&
                        tr.targetPrice >= tpCoinInfo.avgPrice * 1.005 && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded cws-badge-info whitespace-nowrap"
                            title="此階梯已高於 1D 高賣成本保護底線 (*1.005)，可至 16:00 雙幣看板掛高賣"
                          >
                            可掛1D高賣
                          </span>
                        )}
                      <button
                        type="button"
                        onClick={() => {
                          setSellForm({
                            symbol: tpSymbol,
                            exchange: getDefaultExchangeForSymbol(tpSymbol),
                            qty: tr.sellQty > 0 ? String(Number(tr.sellQty.toFixed(8))) : '',
                            price: tr.targetPrice > 0 ? String(tr.targetPrice) : String(tpCoinInfo.price || ''),
                            feeUsd: '0',
                            dateKey: getTodayTaipei(),
                            note: tr.label || `止盈賣出：${tpSymbol}`,
                          });
                          setSellFeedback(`已帶入「${tr.label || tpSymbol}」止盈賣出試算至下方表單`);
                          sellFormRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                        }}
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85 whitespace-nowrap"
                        style={{ color: 'var(--accent)' }}
                        title="一鍵填入下方賣出入帳表單"
                      >
                        填入賣出
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveTpTranche(tr.id)}
                        className="p-1.5 rounded-lg cws-elevated hover:opacity-80"
                        title="刪除此階梯"
                        style={{ color: 'var(--negative)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px]" style={{ color: tpSavedNotice ? 'var(--positive)' : 'var(--text-muted)' }}>
                    {tpSavedNotice ? `✓ ${tpSavedNotice}` : '提示：目標價與賣出比例皆須大於 0，離開欄位或點擊儲存即自動寫入設定。'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCommitTpDraft}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      儲存階梯
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTpTranche}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cws-elevated"
                      style={{ color: 'var(--accent)' }}
                    >
                      <Plus className="w-3.5 h-3.5" /> 新增止盈階梯
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="cws-card rounded-xl p-3">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>預計賣出總比例</div>
              <div
                className="text-base font-bold font-num mt-0.5"
                style={{ color: tpSummary.isOver100 ? 'var(--negative)' : 'var(--text-primary)' }}
              >
                {tpSummary.totalSellPct.toFixed(1)}%
              </div>
              <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
                賣出 {maskText(privacyMode, `${formatQty(tpSummary.totalSoldQty, tpSymbol)} ${tpSymbol}`)}
              </div>
            </div>

            <div className="cws-card rounded-xl p-3">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>總回收現金預估</div>
              <div className="text-base font-bold font-num mt-0.5" style={{ color: 'var(--positive)' }}>
                {maskText(privacyMode, formatMoney(tpSummary.totalCashOutUsd, currencyPrefs))}
              </div>
              <div className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                {tpSummary.totalCostBasis > 0
                  ? maskText(privacyMode, `回收成本 ${tpSummary.costRecoveryPct.toFixed(0)}%`)
                  : '≈ ' + maskText(privacyMode, formatSecondaryCurrency(tpSummary.totalCashOutUsd, currencyPrefs))}
              </div>
            </div>

            <div className="cws-card rounded-xl p-3">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>零成本 Free Roll 均價</div>
              <div className="text-base font-bold font-num mt-0.5" style={{ color: 'var(--accent)' }}>
                {tpSummary.freeRollPrice > 0
                  ? maskText(privacyMode, formatPrice(tpSummary.freeRollPrice, tpCoinInfo.decimals))
                  : '—'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {tpSummary.costRecoveryPct >= 100
                  ? '本計畫已可 100% 回收成本 ✓'
                  : '達此均賣價即可零成本留尾倉'}
              </div>
            </div>

            <div className="cws-card rounded-xl p-3">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                保留 Moonbag ({tpSummary.moonbagPct.toFixed(1)}%)
              </div>
              <div className="text-base font-bold font-num mt-0.5" style={{ color: 'var(--warning)' }}>
                {maskText(privacyMode, `${formatQty(tpSummary.moonbagQty, tpSymbol)} ${tpSymbol}`)}
              </div>
              <div className="text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
                現價 {maskText(privacyMode, formatMoney(tpSummary.moonbagLiveUsd, currencyPrefs))} / 頂價{' '}
                {maskText(privacyMode, formatMoney(tpSummary.moonbagAtTopUsd, currencyPrefs))}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
