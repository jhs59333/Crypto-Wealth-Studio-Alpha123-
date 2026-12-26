import React, { useEffect, useMemo, useRef, useState } from 'react';
import { COINS_CONFIG, RADAR_EVENTS } from '../data/marketSnapshot';
import { CLOUD_APPLIED_EVENT, isApplyingRemote, notifyLocalDataChanged } from '../utils/gistSync';
import {
  PORTFOLIO_UPDATED_EVENT,
  normalizePortfolioState,
  readPortfolioState,
  savePortfolioState,
  summarizeDeepWaterOrders,
} from '../utils/portfolioStore';
import DualInvestmentPanel from './DualInvestmentPanel';

/**
 * Dedicated first-class page container for the 16:00 CST Dual Investment workbench.
 * Syncs live Binance/OKX portfolio state, deep-water pending orders, and Gist updates.
 */
export default function DualTabWorkspace({
  prices = {},
  privacyMode = false,
  currencyPrefs = { currency: 'USD', usdTwdRate: 32.5, autoRate: true },
  radarEvents = RADAR_EVENTS,
  dualInvestBanner = null,
  onDismissDualBanner,
  onShowDualBanner,
  nowMsOverride = undefined,
}) {
  const [portfolio, setPortfolio] = useState(readPortfolioState);
  const mountedRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const emittingSaveRef = useRef(false);

  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    emittingSaveRef.current = true;
    try {
      savePortfolioState(portfolio);
    } finally {
      emittingSaveRef.current = false;
    }
    if (!isApplyingRemote()) {
      notifyLocalDataChanged();
    }
  }, [portfolio]);

  useEffect(() => {
    const onPortfolioUpdated = (evt) => {
      if (emittingSaveRef.current) return;
      const next = evt?.detail && typeof evt.detail === 'object' ? evt.detail : readPortfolioState();
      skipNextSaveRef.current = true;
      setPortfolio(normalizePortfolioState(next));
    };
    const onCloudApplied = (evt) => {
      const d = evt.detail || {};
      if (d.cws_v17_portfolio_state && typeof d.cws_v17_portfolio_state === 'object') {
        skipNextSaveRef.current = true;
        setPortfolio(normalizePortfolioState(d.cws_v17_portfolio_state));
      }
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
    window.addEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    return () => {
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, onPortfolioUpdated);
      window.removeEventListener(CLOUD_APPLIED_EVENT, onCloudApplied);
    };
  }, []);

  const fallbackPrices = useMemo(() => {
    const map = {};
    for (const c of COINS_CONFIG) map[c.symbol] = c.fallbackPrice;
    return map;
  }, []);

  const orderSummary = useMemo(
    () => summarizeDeepWaterOrders(portfolio, prices, fallbackPrices),
    [portfolio, prices, fallbackPrices]
  );

  return (
    <div className="space-y-5">
      <section className="cws-bento p-5 sm:p-6">
        <div className="mb-4">
          <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
            雙幣投資工作台
          </h2>
          <span className="cws-section-underline" aria-hidden="true" />
        </div>
        <DualInvestmentPanel
          prices={prices}
          portfolio={portfolio}
          onApplyPortfolioUpdate={setPortfolio}
          pendingOrdersSummary={orderSummary.pendingOrdersSummary}
          excessAfterBinanceOrders={orderSummary.excessAfterAllOrders}
          privacyMode={privacyMode}
          currencyPrefs={currencyPrefs}
          radarEvents={radarEvents}
          dualInvestBanner={dualInvestBanner}
          onDismissDualBanner={onDismissDualBanner}
          onShowDualBanner={onShowDualBanner}
          nowMsOverride={nowMsOverride}
        />
      </section>
    </div>
  );
}
