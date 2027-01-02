import React from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  PlusCircle,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_REFERENCE_APR,
  MIN_ORDER_USD,
  TIER_META,
  buildSellHighExecutionTicket,
  ensureBuyLowStrike,
  ensureSellHighStrike,
  floor2,
  getTickSize,
} from '../utils/dualInvestEngine';
import { computeWolfyWave, estimateFallbackTipHeight } from '../utils/wolfyWaveEngine';

function maskValue(privacyMode, text) {
  return privacyMode ? '•••••' : text;
}

function resolveActiveDeepTick(sym, spot, portfolio) {
  const tick = getTickSize(sym);
  const filledMap = portfolio?.realFilledOrderIds || {};
  const prices = (Array.isArray(portfolio?.deepWaterOrders) ? portfolio.deepWaterOrders : [])
    .filter((o) => o && String(o.symbol || '').toUpperCase() === sym && o.id && !filledMap[o.id])
    .map((o) => Number(o.limitPrice))
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => b - a);
  if (prices.length === 0) {
    return sym === 'BTC' ? 52750 : 1555;
  }
  const below = prices.find((p) => spot > 0 && p < spot);
  const raw = below ?? prices[prices.length - 1];
  return Math.ceil(raw / tick) * tick;
}

function formatQty(sym, qty) {
  const n = Number(qty);
  if (!Number.isFinite(n)) return '0';
  return sym === 'BTC' ? n.toFixed(5) : n.toFixed(4);
}

function formatPriceUsd(sym, price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '$0';
  if (sym === 'BTC') {
    return `$${Math.round(n).toLocaleString('en-US')}`;
  }
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function DualCoinStrategyCard({
  sym,
  rec,
  manual,
  activeDecision,
  fundingHint,
  portfolio,
  slotInfo,
  privacyMode,
  fmtMoney,
  updateCoinConfig,
  setManualOpenMap,
  manualOpenMap,
  sellHighOpenMap,
  setSellHighOpenMap,
  sellHighCustomMap,
  setSellHighCustomMap,
  handleToggleEthDeepWater,
  handleCopyBuyLowTicket,
  handleQuickOpenBuyLowLeg,
  handleCopySellHighTicket,
  handleQuickOpenSellHighLeg,
  handleOpenManualOrder,
  showToast,
}) {
  const sig = rec.marketSignal || {};
  const frPct = fundingHint[sym];
  const isExtremeFr = Number.isFinite(frPct) && Math.abs(frPct) >= 0.03;
  const hasActiveOrder = !rec.isSkipped && rec.principalUsd >= MIN_ORDER_USD;
  const evStyle =
    rec.aprEvaluation?.status === 'fair_ev'
      ? 'cws-badge-pos'
      : rec.aprEvaluation?.status === 'low_yield_limit_better'
      ? 'cws-badge-warn'
      : 'cws-badge-neg';
  const isEthSwitchable = sym === 'ETH' && activeDecision.canSwitchEthToDeepWater;

  return (
    <div className="cws-card rounded-2xl p-4 space-y-3.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="px-2.5 py-1 rounded-lg text-xs font-bold font-num"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {sym} / USDT · 1 天期 (${rec.tickSize} 刻度)
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
              hasActiveOrder ? (rec.isYieldDefense ? 'cws-badge-info' : 'cws-badge-pos') : 'cws-badge-warn'
            }`}
          >
            {hasActiveOrder
              ? rec.isYieldDefense
                ? rec.isDustFull
                  ? '極端深水純收息（目標已滿）'
                  : '極端深水純收息'
                : '可開雙幣低買'
              : rec.isDustFull || rec.gapQty <= 0
              ? '目標已補齊 · 轉防守/生息'
              : '低缺口／風控觀望'}
          </span>
          <span className="text-xs font-num font-bold" style={{ color: 'var(--text-primary)' }}>
            現價 {formatPriceUsd(sym, rec.spot)}
          </span>
          <span
            className="text-xs font-num font-bold"
            style={{ color: rec.change24h >= 0 ? 'var(--positive)' : 'var(--negative)' }}
          >
            24H {rec.change24h >= 0 ? '+' : ''}
            {rec.change24h.toFixed(2)}%
          </span>
          {rec.inCooldown48h && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold cws-badge-warn">
              接幣 48H 冷卻（剩 {rec.hoursRemainingCooldown}H，折價 ×1.25）
            </span>
          )}
          {isExtremeFr && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold cws-badge-warn">
              永續費率 {frPct >= 0 ? '+' : ''}{frPct.toFixed(4)}%
            </span>
          )}
        </div>

        <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
          <input
            type="checkbox"
            checked={manual.cfg.autoSyncToPortfolio !== false}
            onChange={(e) => updateCoinConfig(sym, { autoSyncToPortfolio: e.target.checked })}
          />
          <span>結算自動入帳</span>
        </label>
      </div>

      {/* Telemetry Row */}
      <div className="cws-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-num" style={{ color: 'var(--text-secondary)' }}>
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <Activity className="w-3.5 h-3.5 inline mr-1" style={{ color: 'var(--accent)' }} />
            有效日波動 σ_eff <strong>{rec.sigmaEffPct.toFixed(2)}%</strong>
          </span>
          <span>
            24H 位置{' '}
            <strong>
              {Number.isFinite(sig.position24h) ? `${(sig.position24h * 100).toFixed(0)}%` : '—'}
            </strong>
          </span>
          <span>
            1H{' '}
            <strong style={{ color: (sig.change1hPct ?? 0) <= -1.5 ? 'var(--negative)' : 'var(--text-secondary)' }}>
              {Number.isFinite(sig.change1hPct) ? `${sig.change1hPct >= 0 ? '+' : ''}${sig.change1hPct.toFixed(2)}%` : '—'}
            </strong>
          </span>
          {Number.isFinite(sig.low7d) && (
            <span>7D 低 {formatPriceUsd(sym, sig.low7d)}</span>
          )}
        </div>
        <span style={{ color: 'var(--text-muted)' }}>
          訊號：{sig.signalQuality === 'full_klines' ? '1H/4H/1D K線' : sig.signalQuality === 'ticker_only' ? '24H高低備援' : '預設波動'}
        </span>
      </div>

      {/* Real Binance APR Input & EV Check */}
      <div className="cws-elevated rounded-xl p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold">幣安實盤 APR (%)：</span>
            <input
              type={privacyMode ? 'password' : 'number'}
              min="0"
              step="1"
              value={manual.cfg.aprPct ?? DEFAULT_REFERENCE_APR}
              onChange={(e) => updateCoinConfig(sym, { aprPct: e.target.value })}
              onBlur={() => {
                if (manual.cfg.aprPct === '' || !Number.isFinite(Number(manual.cfg.aprPct))) {
                  updateCoinConfig(sym, { aprPct: DEFAULT_REFERENCE_APR });
                }
              }}
              className="w-20 rounded-lg px-2 py-1 text-xs font-num font-bold cws-input"
            />
            <span className="font-semibold ml-1">遠檔 APR% (選填)：</span>
            <input
              type={privacyMode ? 'password' : 'number'}
              min="0"
              step="1"
              placeholder={String(manual.cfg.aprPct ?? DEFAULT_REFERENCE_APR)}
              value={manual.cfg.farAprPct ?? ''}
              onChange={(e) => updateCoinConfig(sym, { farAprPct: e.target.value })}
              className="w-16 rounded-lg px-2 py-1 text-xs font-num cws-input"
            />
            <span className="text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
              公平門檻 minFairApr：
              <strong className="ml-1" style={{ color: 'var(--accent)' }}>
                {rec.minFairAprPct.toFixed(1)}%
              </strong>
            </span>
          </div>

          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${evStyle}`}>
            {rec.aprEvaluation?.label}
          </span>
        </div>
        {rec.aprEvaluation?.status !== 'fair_ev' && (
          <div className="text-[11px]" style={{ color: rec.aprEvaluation?.status === 'low_yield_limit_better' ? 'var(--warning)' : 'var(--negative)' }}>
            {rec.aprEvaluation?.message}
          </div>
        )}
        {rec.farSpotLimitRecommended && (
          <div className="text-[11px] font-semibold" style={{ color: 'var(--warning)' }}>
            💡 遠檔獨立評估建議：遠檔 APR（{rec.suggestedFarAprPct}%）偏低，本輪建議僅開近防 40%，深防 60% 改留現貨深水限價單＋活期。
          </div>
        )}
      </div>

      {/* Always-Visible Auto-Judged Reference Strikes Readout */}
      {(() => {
        const refNear = rec.referenceStrikes?.near;
        const refFar = rec.referenceStrikes?.far;
        const refDeep = rec.referenceStrikes?.deep;
        const applyStrikeToManual = (strikeVal, tierLabel) => {
          updateCoinConfig(sym, {
            tier: 'custom',
            targetPrice: strikeVal,
          });
          setManualOpenMap((p) => ({ ...p, [sym]: true }));
          showToast(`已將 ${sym} ${tierLabel} (${formatPriceUsd(sym, strikeVal)}) 帶入下方試算區`);
        };
        const copyStrike = (strikeVal) => {
          const text = sym === 'BTC' ? String(Math.round(strikeVal)) : String(strikeVal);
          navigator.clipboard?.writeText(text)?.catch(() => {});
          showToast(`已複製 ${sym} 點位 $${text}`);
        };

        return (
          <div className="cws-elevated rounded-xl p-3 border text-xs space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold" style={{ color: 'var(--accent)' }}>
                🎯 自動判斷點位（買低參考 · 對齊 ${rec.tickSize} 刻度）
              </span>
              <span className="font-num" style={{ color: 'var(--text-muted)' }}>
                剩餘缺口 {maskValue(privacyMode, `${formatQty(sym, rec.gapQty)} ${sym}`)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  本輪建議申購
                </div>
                <div
                  className="font-num font-bold text-sm sm:text-base mt-0.5"
                  style={{ color: rec.isSkipped ? 'var(--warning)' : 'var(--accent)' }}
                >
                  {rec.isSkipped ? maskValue(privacyMode, '⛔ 暫停 ($0)') : fmtMoney(rec.principalUsd)}
                </div>
              </div>
              {[
                { item: refNear, fallbackTitle: '近防收息點位', tone: 'var(--positive)', isDeepChoice: false },
                { item: refFar, fallbackTitle: '深防接針點位', tone: 'var(--accent)', isDeepChoice: true },
                { item: refDeep, fallbackTitle: '極端深水線', tone: 'var(--text-primary)', isDeepChoice: true },
              ].map(({ item, fallbackTitle, tone, isDeepChoice }, idx) => {
                const strikeVal = item?.strikePrice ?? rec.strikePrice;
                const disc = item?.discountPct ?? rec.discountPct;
                const fair = item?.minFairAprPct ?? rec.minFairAprPct;
                const title = item?.label || fallbackTitle;
                const deployFrac = Math.max(0.15, (activeDecision.deployRatioPct || 25) / 100);
                const rawDeepUsd =
                  rec.gapQty > 0 && strikeVal > 0
                    ? floor2(rec.gapQty * strikeVal * deployFrac)
                    : 0;
                const deepTick = resolveActiveDeepTick(sym, rec.spot, portfolio);
                const isDeepEligible = strikeVal > 0 && strikeVal <= deepTick;
                const capCash = Math.max(
                  0,
                  Number(
                    isDeepEligible
                      ? activeDecision.deployableCashWithDeepWater
                      : activeDecision.deployableCashCap
                  ) || 0
                );
                const quickDeepUsd = Math.min(capCash, rawDeepUsd);
                const canDirectExecDeep =
                  isDeepChoice &&
                  rec.gapQty > 0 &&
                  (!rec.lowGapGuard || activeDecision.allowLowGapDeepOverride) &&
                  !rec.knifeStatus?.triggered &&
                  (!activeDecision.isCurrentRoundMacroAlert || activeDecision.allowTier1DeepOverride) &&
                  quickDeepUsd >= MIN_ORDER_USD &&
                  strikeVal > 0 &&
                  strikeVal < rec.spot;
                return (
                  <div key={`${sym}-ref-${idx}`} className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {title}
                    </div>
                    <div className="font-num font-bold text-sm sm:text-base" style={{ color: tone }}>
                      {formatPriceUsd(sym, strikeVal)}
                    </div>
                    <div className="font-num text-[10px]" style={{ color: 'var(--positive)' }}>
                      -{disc.toFixed(2)}% · Fair {fair.toFixed(0)}%
                    </div>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => copyStrike(strikeVal)}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] cws-card hover:opacity-85"
                        title="複製此點位價格"
                      >
                        <Copy className="w-2.5 h-2.5" /> 複製
                      </button>
                      <button
                        type="button"
                        onClick={() => applyStrikeToManual(strikeVal, title)}
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold hover:opacity-85"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        帶入試算
                      </button>
                      {canDirectExecDeep && (
                        <button
                          type="button"
                          onClick={() =>
                            handleQuickOpenBuyLowLeg({
                              sym,
                              strikePrice: strikeVal,
                              principalUsd: quickDeepUsd,
                              aprPct: rec.suggestedAprPct,
                              trancheLabel: title,
                              role: 'far',
                            })
                          }
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold hover:opacity-90"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                          title="按缺口上限一鍵記錄此深防低買單"
                        >
                          執行深防
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Active 40/60 Split Tranches OR Blocked / Skip Notice */}
      {rec.isSkipped ? (
        <div className="rounded-xl p-3 cws-badge-warn space-y-1.5 text-xs">
          <div className="font-bold">{rec.skipReason}</div>
          <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {rec.isDustFull || rec.gapQty <= 0
              ? `✅ ${sym} 已達成目標顆數，依紀律不重複開自動低買。上方「近防／深防／極端」點位為即時波動算出之安全接針參考（可直接點「帶入試算」或「複製」手動加碼／掛現貨單），主倉則靜待反彈至高賣安全線以上再開高賣賺息。`
              : rec.lowGapGuard
              ? `💡 剩餘缺口低於 15%，建議優先保留給現貨深水限價單接極端插針；若幣安實盤 APR 高於門檻 ${rec.minFairAprPct.toFixed(0)}% 且希望以雙幣接最後缺口，可點擊上方「帶入試算」於下方手動申購。`
              : '上方點位為即時波動計算參考（本輪依風控暫停自動下單；若確定要手動微調或掛單，可點上方深水覆寫或展開下方手動區）。'}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {rec.isYieldDefense
                ? `極端深水純收息模式（單輪上限 ${fmtMoney(rec.yieldDefenseEffectiveCapUsd)}）· 本輪配置 ${fmtMoney(rec.principalUsd)} · 預估 1D 息 +${fmtMoney(rec.estInterest1d, { decimals: 2 })}：`
                : `本輪建議拆單配置（共 ${fmtMoney(rec.principalUsd)} · 預估 1D 息 +${fmtMoney(rec.estInterest1d, { decimals: 2 })}）：`}
            </span>
            {isEthSwitchable && (
              <button
                type="button"
                onClick={handleToggleEthDeepWater}
                className="px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition hover:opacity-85"
                style={
                  activeDecision.ethUseDeepWater
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'var(--accent)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)', borderColor: 'var(--border-strong)' }
                }
              >
                {activeDecision.ethUseDeepWater
                  ? `已切深水（切回 ${formatPriceUsd('ETH', activeDecision.ethSupportStrike)}）`
                  : '一鍵鎖定深水防線'}
              </button>
            )}
          </div>

          <div className="space-y-2">
            {rec.tranches.map((tr) => {
              const effAcqQty =
                tr.strikePrice > 0 ? (tr.principalUsd + tr.estInterest1d) / tr.strikePrice : 0;
              const effEntry = effAcqQty > 0 ? tr.principalUsd / effAcqQty : 0;
              return (
                <div
                  key={tr.role}
                  className="cws-elevated rounded-xl p-3 border text-xs space-y-1.5"
                  style={{ borderColor: tr.isDeepWater ? 'var(--border-strong)' : 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md font-bold text-[11px]" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                        {tr.label}
                      </span>
                      <span className="font-num font-bold text-sm">{formatPriceUsd(sym, tr.strikePrice)}</span>
                      <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
                        (-{tr.discountPct.toFixed(2)}%)
                      </span>
                    </div>
                    <span className="font-num font-bold text-sm" style={{ color: 'var(--accent)' }}>
                      {fmtMoney(tr.principalUsd)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-num" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      1D 息 <strong style={{ color: 'var(--positive)' }}>+{fmtMoney(tr.estInterest1d, { decimals: 2 })}</strong>
                      {' '}（優於活期 +{fmtMoney(tr.netExcessVsFlex1d, { decimals: 2 })}）
                    </span>
                    <span>
                      行權均價 {maskValue(privacyMode, formatPriceUsd(sym, effEntry))} · 理論觸發率 ~{tr.impliedExerciseProbPct.toFixed(1)}% · Fair {tr.minFairAprPct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyBuyLowTicket({
                          sym,
                          strikePrice: tr.strikePrice,
                          principalUsd: tr.principalUsd,
                          aprPct: rec.suggestedAprPct,
                          trancheLabel: tr.label,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cws-card hover:opacity-85"
                    >
                      <Copy className="w-3 h-3" /> 複製下單參數
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickOpenBuyLowLeg({
                          sym,
                          strikePrice: tr.strikePrice,
                          principalUsd: tr.principalUsd,
                          aprPct: rec.suggestedAprPct,
                          trancheLabel: tr.label,
                          role: tr.role,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold hover:opacity-90"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      <PlusCircle className="w-3 h-3" /> 執行並記錄此單
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sell-High Cost Floor & Actionable Execution Workbench */}
      <div className="cws-elevated rounded-xl px-3 py-2.5 text-[11px] space-y-2">
        <button
          type="button"
          onClick={() => setSellHighOpenMap((p) => ({ ...p, [sym]: !p[sym] }))}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
        >
          <span className="flex items-center gap-1.5 font-semibold" style={{ color: rec.sellHighGuard.isUnlocked ? 'var(--positive)' : 'var(--warning)' }}>
            <Lock className="w-3.5 h-3.5 shrink-0" />
            高賣 (Sell-High) 防虧本賣飛鎖：{rec.sellHighGuard.isUnlocked ? '已達均價上緣，可開高賣' : '現價低於成本線，禁止低價高賣'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-num" style={{ color: 'var(--text-secondary)' }}>
            <span>
              安全線 {maskValue(privacyMode, formatPriceUsd(sym, rec.sellHighGuard.minSellHighStrike))}
              {!privacyMode && rec.sellHighGuard.suggestedNearStrike > 0
                ? ` · 建議 ${formatPriceUsd(sym, rec.sellHighGuard.suggestedNearStrike)}`
                : ''}
            </span>
            {sellHighOpenMap[sym] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>
        {sellHighOpenMap[sym] && (
          <div className="pt-2 border-t space-y-2.5 font-num" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            <div>
              {privacyMode
                ? rec.sellHighGuard.isUnlocked
                  ? '現價已站上成本保護線，高賣安全鎖已解鎖（詳情於隱私模式中遮罩）'
                  : '現價低於持倉均價成本保護地板，高賣功能已鎖定避免虧本賣飛'
                : rec.sellHighGuard.reason}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                持倉成本地板：{maskValue(privacyMode, formatPriceUsd(sym, rec.sellHighGuard.costFloorPrice))} ｜ 最低安全高賣：<strong>{maskValue(privacyMode, formatPriceUsd(sym, rec.sellHighGuard.minSellHighStrike))}</strong>
              </span>
              <span>
                可高賣餘額：<strong>{maskValue(privacyMode, `${formatQty(sym, rec.sellHighPlan?.availableSellHighQty || 0)} ${sym}`)}</strong>
              </span>
            </div>

            {(() => {
              const cycle = activeDecision?.cycleRegime;
              const hasLiveCycle = Boolean(cycle && Number.isFinite(Number(cycle.wwiValue)));
              const fallbackSnap = hasLiveCycle ? null : computeWolfyWave(estimateFallbackTipHeight());
              const wwiVal = hasLiveCycle ? Number(cycle.wwiValue) : Number(fallbackSnap?.wwi ?? 0.5);
              const isBullTransition = Boolean(cycle?.isBullTransitionConfirmed);
              const wwiLabel = isBullTransition
                ? '牛市切換確認（站上 BMSB）— 優先分批保護型高賣'
                : cycle?.bmsbPosition === 'above'
                ? '站上 BMSB 支撐帶觀察 — 謹慎試開遠檔高賣'
                : wwiVal < 0.25
                ? '週期冰點築底，謹防過早賤賣底倉'
                : wwiVal > 0.75
                ? '進入主升／過熱區，優先分批止盈或搭高賣'
                : '中性過渡區，維持成本底線保護';
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                  <span>
                    狼波 × BMSB 紀律錨點（WWI <strong className="font-num">{wwiVal.toFixed(2)}</strong>
                    {hasLiveCycle && cycle.bmsbPosition !== 'unknown' ? ` · ${cycle.shortLabel || cycle.bmsbPosition}` : ''}）
                  </span>
                  <span className="font-semibold" style={{ color: isBullTransition || wwiVal > 0.75 ? 'var(--warning)' : wwiVal < 0.25 ? 'var(--positive)' : 'var(--accent)' }}>
                    {wwiLabel}
                  </span>
                </div>
              );
            })()}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">高賣實盤 APR (%)：</span>
              <input
                type={privacyMode ? 'password' : 'number'}
                min="0"
                step="1"
                value={manual.cfg.sellHighAprPct ?? manual.cfg.aprPct ?? DEFAULT_REFERENCE_APR}
                onChange={(e) => updateCoinConfig(sym, { sellHighAprPct: e.target.value })}
                onBlur={() => {
                  if (manual.cfg.sellHighAprPct === '' || !Number.isFinite(Number(manual.cfg.sellHighAprPct))) {
                    updateCoinConfig(sym, { sellHighAprPct: manual.cfg.aprPct ?? DEFAULT_REFERENCE_APR });
                  }
                }}
                className="w-20 rounded-lg px-2 py-1 text-xs font-num font-bold cws-input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[rec.sellHighPlan?.near, rec.sellHighPlan?.far].filter(Boolean).map((leg) => (
                <div
                  key={`${sym}-${leg.role}`}
                  className="cws-card rounded-lg p-2.5 border space-y-1.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                      {leg.label}
                    </span>
                    <span className="font-bold" style={{ color: 'var(--positive)' }}>
                      {maskValue(privacyMode, `+${leg.premiumPct.toFixed(2)}%`)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-xs" style={{ color: 'var(--accent)' }}>
                      {maskValue(privacyMode, formatPriceUsd(sym, leg.strikePrice))}
                    </span>
                    <span>
                      數量 {maskValue(privacyMode, `${formatQty(sym, leg.coinQty)} ${sym}`)}
                    </span>
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Fair {maskValue(privacyMode, `${leg.minFairAprPct.toFixed(0)}%`)} · 預估息 +{maskValue(privacyMode, `${formatQty(sym, leg.estInterestCoin)} ${sym}`)}
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={!rec.sellHighPlan?.canExecute || leg.notionalUsd < MIN_ORDER_USD}
                      onClick={() =>
                        handleCopySellHighTicket({
                          sym,
                          strikePrice: leg.strikePrice,
                          coinQty: leg.coinQty,
                          aprPct: rec.sellHighPlan?.suggestedAprPct,
                          trancheLabel: leg.label,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold cws-elevated hover:opacity-85 disabled:opacity-40"
                    >
                      <Copy className="w-2.5 h-2.5" /> 複製高賣
                    </button>
                    <button
                      type="button"
                      disabled={!rec.sellHighPlan?.canExecute || leg.notionalUsd < MIN_ORDER_USD}
                      onClick={() =>
                        handleQuickOpenSellHighLeg({
                          sym,
                          strikePrice: leg.strikePrice,
                          coinQty: leg.coinQty,
                          aprPct: rec.sellHighPlan?.suggestedAprPct,
                          trancheLabel: leg.label,
                          role: leg.role,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold hover:opacity-90 disabled:opacity-40"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      <PlusCircle className="w-2.5 h-2.5" /> 記錄高賣單
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Custom Sell-High Qty & Strike Workbench */}
            {(() => {
              const avail = Number(rec.sellHighPlan?.availableSellHighQty || 0);
              const customSh = sellHighCustomMap[sym] || { strikePrice: null, coinQty: null };
              const defaultStrike =
                rec.sellHighPlan?.near?.strikePrice ||
                rec.sellHighGuard?.suggestedNearStrike ||
                ensureSellHighStrike((rec.spot || 0) * 1.03, rec.spot, rec.tickSize, sym);
              const defaultQty = Number((avail * 0.5).toFixed(sym === 'BTC' ? 5 : 4));
              const strikeIsSet = customSh.strikePrice !== null && customSh.strikePrice !== undefined;
              const qtyIsSet = customSh.coinQty !== null && customSh.coinQty !== undefined;
              const effShStrike =
                strikeIsSet && customSh.strikePrice !== '' && Number(customSh.strikePrice) > 0
                  ? Number(customSh.strikePrice)
                  : strikeIsSet && customSh.strikePrice === ''
                  ? 0
                  : defaultStrike;
              const effShQty =
                qtyIsSet && customSh.coinQty !== '' && Number(customSh.coinQty) >= 0
                  ? Number(customSh.coinQty)
                  : qtyIsSet && customSh.coinQty === ''
                  ? 0
                  : defaultQty;
              const shCustomTicket = buildSellHighExecutionTicket({
                sym,
                strikePrice: effShStrike,
                coinQty: effShQty,
                aprPct: rec.sellHighPlan?.suggestedAprPct,
                spot: rec.spot,
                costFloorPrice: rec.sellHighGuard?.costFloorPrice || 0,
                settlementLabel: activeDecision.settlementLabel || slotInfo.targetSettlementLabel,
                settlementDateKey: activeDecision.settlementDateKey || slotInfo.targetSettlementDateKey,
                trancheLabel: '自訂高賣',
                privacyMode,
              });
              const setShCustom = (patch) =>
                setSellHighCustomMap((p) => ({
                  ...p,
                  [sym]: { ...(p[sym] || { strikePrice: null, coinQty: null }), ...patch },
                }));

              return (
                <div
                  className="cws-card rounded-lg p-2.5 border space-y-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                      自訂高賣目標價與顆數（支援小倉位 50% / 100%）
                    </span>
                    <div className="flex items-center gap-1">
                      {[0.25, 0.5, 1].map((pct) => (
                        <button
                          key={`${sym}-sh-pct-${pct}`}
                          type="button"
                          disabled={avail <= 0}
                          onClick={() =>
                            setShCustom({
                              coinQty: String(Number((avail * pct).toFixed(sym === 'BTC' ? 5 : 4))),
                            })
                          }
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold cws-elevated hover:opacity-85 disabled:opacity-40"
                        >
                          {Math.round(pct * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] mb-0.5" style={{ color: 'var(--text-muted)' }}>
                        投入顆數 ({sym})
                      </label>
                      <input
                        type={privacyMode ? 'password' : 'number'}
                        min="0"
                        step={sym === 'BTC' ? '0.0001' : '0.001'}
                        value={qtyIsSet ? customSh.coinQty : String(defaultQty)}
                        onChange={(e) => setShCustom({ coinQty: e.target.value })}
                        onBlur={() => {
                          if (customSh.coinQty === '') setShCustom({ coinQty: null });
                        }}
                        className="w-full rounded-lg px-2 py-1 text-xs font-num cws-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] mb-0.5" style={{ color: 'var(--text-muted)' }}>
                        目標高賣價 (${rec.tickSize} 倍數)
                      </label>
                      <input
                        type={privacyMode ? 'password' : 'number'}
                        min="0"
                        step={rec.tickSize}
                        value={strikeIsSet ? customSh.strikePrice : String(defaultStrike || '')}
                        onChange={(e) => setShCustom({ strikePrice: e.target.value })}
                        onBlur={() => {
                          if (customSh.strikePrice === '') setShCustom({ strikePrice: null });
                        }}
                        className="w-full rounded-lg px-2 py-1 text-xs font-num cws-input"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span style={{ color: shCustomTicket.ok ? 'var(--text-muted)' : 'var(--warning)' }}>
                      {shCustomTicket.ok
                        ? `預估息 +${maskValue(privacyMode, `${formatQty(sym, shCustomTicket.estInterestCoin)} ${sym}`)} · 成交換回 ${fmtMoney(shCustomTicket.proceedsUsd)}`
                        : privacyMode
                        ? '高賣參數待調整或受成本地板保護'
                        : shCustomTicket.error}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!rec.sellHighPlan?.canExecute || !shCustomTicket.ok}
                        onClick={() =>
                          handleCopySellHighTicket({
                            sym,
                            strikePrice: effShStrike,
                            coinQty: effShQty,
                            aprPct: rec.sellHighPlan?.suggestedAprPct,
                            trancheLabel: '自訂高賣',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold cws-elevated hover:opacity-85 disabled:opacity-40"
                      >
                        <Copy className="w-2.5 h-2.5" /> 複製
                      </button>
                      <button
                        type="button"
                        disabled={!rec.sellHighPlan?.canExecute || !shCustomTicket.ok}
                        onClick={() =>
                          handleQuickOpenSellHighLeg({
                            sym,
                            strikePrice: effShStrike,
                            coinQty: effShQty,
                            aprPct: rec.sellHighPlan?.suggestedAprPct,
                            trancheLabel: '自訂高賣',
                            role: 'sh_custom',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold hover:opacity-90 disabled:opacity-40"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        <PlusCircle className="w-2.5 h-2.5" /> 記錄自訂高賣
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Collapsible Manual Override Drawer (No separate conflicting board!) */}
      <div className="rounded-xl border text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={() => setManualOpenMap((p) => ({ ...p, [sym]: !p[sym] }))}
          className="w-full px-3 py-2 flex items-center justify-between font-semibold hover:opacity-85"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            自訂微調試算／單筆手動申購（預設收合）
          </span>
          {manualOpenMap[sym] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {manualOpenMap[sym] && (
          <div className="p-3 pt-2 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.values(TIER_META).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    let nextTarget = manual.effTarget;
                    if (t.id === 'deepwater') {
                      const deepCand =
                        rec.referenceStrikes?.deep?.strikePrice ||
                        rec.referenceStrikes?.far?.strikePrice ||
                        manual.spot * (sym === 'BTC' ? 0.92 : 0.90);
                      nextTarget = ensureBuyLowStrike(deepCand, manual.spot, manual.tickSize, sym);
                    } else if (manual.spot > 0 && t.discountRate) {
                      nextTarget = ensureBuyLowStrike(manual.spot * (1 - t.discountRate), manual.spot, manual.tickSize, sym);
                    }
                    updateCoinConfig(sym, { tier: t.id, targetPrice: nextTarget, aprPct: t.defaultApr[sym] });
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold cws-elevated hover:opacity-85"
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  updateCoinConfig(sym, {
                    principalMode: 'custom',
                    customPrincipalUsd: String(rec.principalUsd || 0),
                    targetPrice: rec.strikePrice,
                  })
                }
                className="px-2 py-1 rounded-lg text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                帶入上方推薦
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  手動本金 (USDT)
                </label>
                <input
                  type={privacyMode ? 'password' : 'number'}
                  min="0"
                  step="1"
                  value={
                    manual.cfg.principalMode === 'custom'
                      ? manual.cfg.customPrincipalUsd
                      : String(rec.principalUsd || 0)
                  }
                  onChange={(e) =>
                    updateCoinConfig(sym, {
                      principalMode: 'custom',
                      customPrincipalUsd: e.target.value,
                    })
                  }
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs font-num cws-input"
                />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  目標低買價 (${manual.tickSize} 倍數)
                </label>
                <input
                  type="number"
                  min="0"
                  step={manual.tickSize}
                  value={
                    manual.cfg.targetPrice === ''
                      ? ''
                      : manual.cfg.tier === 'custom'
                      ? manual.cfg.targetPrice
                      : manual.effTarget || ''
                  }
                  onChange={(e) =>
                    updateCoinConfig(sym, {
                      tier: 'custom',
                      targetPrice: e.target.value,
                    })
                  }
                  onBlur={() => {
                    const parsed = Number(manual.cfg.targetPrice);
                    if (manual.cfg.targetPrice === '' || !Number.isFinite(parsed) || parsed <= 0) {
                      updateCoinConfig(sym, {
                        targetPrice: rec.strikePrice || manual.effTarget || 0,
                      });
                    }
                  }}
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs font-num cws-input"
                />
              </div>
            </div>

            {manual.isTargetAboveSpot && (
              <div className="text-xs font-semibold" style={{ color: 'var(--negative)' }}>
                ⚠️ 低買目標價必須小於現價 ({formatPriceUsd(sym, manual.spot)})
              </div>
            )}
            {!manual.isTickAligned && manual.effTarget > 0 && (
              <button
                type="button"
                onClick={() =>
                  updateCoinConfig(sym, {
                    targetPrice: ensureBuyLowStrike(manual.effTarget, manual.spot, manual.tickSize, sym),
                  })
                }
                className="text-xs underline"
                style={{ color: 'var(--warning)' }}
              >
                非 ${manual.tickSize} 刻度，點此對齊至 {formatPriceUsd(sym, ensureBuyLowStrike(manual.effTarget, manual.spot, manual.tickSize, sym))}
              </button>
            )}

            <div className="cws-elevated rounded-lg p-2.5 text-[11px] font-num space-y-1" style={{ color: 'var(--text-secondary)' }}>
              <div className="flex justify-between">
                <span>預估 1D 息 (APR {manual.apr}%)</span>
                <strong style={{ color: 'var(--positive)' }}>
                  +{fmtMoney(manual.estInterest1d, { decimals: 2 })} (月折算 +{fmtMoney(manual.monthlyEstInterest, { decimals: 2 })})
                </strong>
              </div>
              <div className="flex justify-between">
                <span>若行權接幣 / 等效均價</span>
                <strong>
                  +{maskValue(privacyMode, `${formatQty(sym, manual.acquiredQty)} ${sym}`)} @ {maskValue(privacyMode, formatPriceUsd(sym, manual.effectiveEntryPrice))}
                </strong>
              </div>
              {manual.postTargetPct !== null && (
                <div className="flex justify-between">
                  <span>達標進度 / 均價變化</span>
                  <span>
                    {maskValue(
                      privacyMode,
                      `${manual.curTargetPct.toFixed(1)}% ➔ ${manual.postTargetPct.toFixed(1)}% (${formatPriceUsd(sym, manual.curAvg)} ➔ ${formatPriceUsd(sym, manual.postAvgPrice)})`
                    )}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleOpenManualOrder(sym)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold cws-elevated border hover:opacity-85"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>手動記錄 1 筆申購（{slotInfo.targetSettlementLabel}）</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
