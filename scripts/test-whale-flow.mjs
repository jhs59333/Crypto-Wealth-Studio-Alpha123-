import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

import {
  buildWhaleFlowSummary,
  classifyWhaleFlowEvent,
  parseUsdAmountFromText,
  summarizeStablecoinFlows,
} from '../src/utils/whaleFlowEngine.js';

test('1. parseUsdAmountFromText parses English & Chinese USD amounts accurately', () => {
  assert.equal(parseUsdAmountFromText('Whale transferred $1.2B BTC to Binance'), 1_200_000_000);
  assert.equal(parseUsdAmountFromText('Deposited $42.5M ETH into Coinbase'), 42_500_000);
  assert.equal(parseUsdAmountFromText('Moved 18 million dollars in USDC'), 18_000_000);
  assert.equal(parseUsdAmountFromText('某巨鯨向幣安轉入 1.5 億美元 ETH'), 150_000_000);
  assert.equal(parseUsdAmountFromText('地址提幣 5,000 萬美元 USDT'), 50_000_000);
  assert.equal(parseUsdAmountFromText('50,000,000 #USDT (50,000,000 USD) transferred from Tether Treasury to #Binance'), 50_000_000);
  assert.equal(parseUsdAmountFromText('1,000 BTC (85,420,000 USD) transferred from unknown wallet to Coinbase'), 85_420_000);
  assert.equal(parseUsdAmountFromText('No monetary amount here, maybe $50 coffee'), null);
});

test('2. classifyWhaleFlowEvent classifies directions, avoids lowercase link false match & filters noise', () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0);

  const inflow = classifyWhaleFlowEvent({
    id: 'w1',
    source: 'TG · Lookonchain',
    title: 'A whale deposited $65M BTC to Binance',
    url: 'https://t.me/lookonchainchannel/1',
    publishedTs: nowMs - 1000,
  });
  assert.ok(inflow);
  assert.equal(inflow.direction, 'exchange_inflow');
  assert.equal(inflow.severity, 'high');
  assert.equal(inflow.isCore6, true);
  assert.deepEqual(inflow.portfolioSymbols, ['BTC']);

  const outflow = classifyWhaleFlowEvent({
    id: 'w2',
    source: 'TG · 餘燼 EmberCN',
    title: '巨鯨從幣安提幣 2,000 萬美元 ETH 至冷錢包',
    url: 'https://t.me/EmberCN/2',
    publishedTs: nowMs - 2000,
  });
  assert.ok(outflow);
  assert.equal(outflow.direction, 'exchange_outflow');
  assert.deepEqual(outflow.portfolioSymbols, ['ETH']);

  const mint = classifyWhaleFlowEvent({
    id: 'w3',
    source: 'TG · Whale Alert',
    title: 'Tether Treasury minted $1B USDT on Tron',
    url: 'https://t.me/whale_alert_io/3',
    publishedTs: nowMs - 3000,
  });
  assert.ok(mint);
  assert.equal(mint.direction, 'stablecoin_mint');

  // Transfer FROM Tether Treasury TO Binance must classify as exchange_inflow, NOT stablecoin_mint
  const treasuryToBinance = classifyWhaleFlowEvent({
    id: 'w3b',
    source: 'TG · Whale Alert',
    title: '50,000,000 #USDT (50,000,000 USD) transferred from Tether Treasury to #Binance',
    url: 'https://t.me/whale_alert_io/3b',
    publishedTs: nowMs - 3500,
  });
  assert.ok(treasuryToBinance);
  assert.equal(treasuryToBinance.direction, 'exchange_inflow');
  assert.equal(treasuryToBinance.usdValue, 50_000_000);
  assert.equal(treasuryToBinance.usdLabel, '$50.0M');

  // Lowercase English word "link" must NOT match $LINK portfolio ticker
  const lowerLink = classifyWhaleFlowEvent({
    id: 'w4',
    source: 'TG · Whale Alert',
    title: 'Whale transferred $12M SOL, check link for details',
    url: 'https://t.me/whale_alert_io/4',
    publishedTs: nowMs - 4000,
  });
  assert.ok(lowerLink);
  assert.equal(lowerLink.symbols.includes('LINK'), false);
  assert.equal(lowerLink.isCore6, false);

  // Noise must return null
  assert.equal(
    classifyWhaleFlowEvent({
      id: 'n1',
      source: 'TG · WatcherGuru',
      title: 'White House tariff talks continue ahead of FOMC',
      publishedTs: nowMs,
    }),
    null
  );
  assert.equal(
    classifyWhaleFlowEvent({
      id: 'n2',
      source: 'TG · Lookonchain',
      title: 'Trump says CPI data looks strong ahead of senate vote',
      publishedTs: nowMs,
    }),
    null
  );
});

test('3. summarizeStablecoinFlows & buildWhaleFlowSummary compute 7D net flows and dualRefBadge', () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0);
  const stable = summarizeStablecoinFlows({
    peggedAssets: [
      { symbol: 'USDT', circulating: { peggedUSD: 140e9 }, circulatingPrevWeek: { peggedUSD: 138e9 } },
      { symbol: 'USDC', circulating: { peggedUSD: 60e9 }, circulatingPrevWeek: { peggedUSD: 59e9 } },
      { symbol: 'USDE', circulating: { peggedUSD: 6e9 }, circulatingPrevWeek: { peggedUSD: 6.2e9 } },
    ],
  });
  assert.ok(stable);
  assert.equal(stable.totalCirculatingLabel, '$206.00B');
  assert.equal(stable.change7dLabel, '+$2.80B');
  assert.equal(stable.topAssets.length, 3);
  assert.equal(stable.topAssets[0].symbol, 'USDT');

  const summary = buildWhaleFlowSummary({
    discussions: [
      {
        id: 'ev1',
        source: 'TG · Lookonchain',
        title: 'Whale deposited $80M BTC to Binance',
        url: 'https://t.me/lookonchainchannel/10',
        publishedTs: nowMs - 3600_000,
      },
      {
        id: 'ev2',
        source: 'TG · Ai姨鏈上',
        title: '巨鯨向 OKX 轉入 3,000 萬美元 ETH',
        url: 'https://t.me/ai_9684xtpa/11',
        publishedTs: nowMs - 7200_000,
      },
      {
        id: 'ev3',
        source: 'TG · Whale Alert',
        title: 'Whale withdrew $15M ETH from Coinbase',
        url: 'https://t.me/whale_alert_io/12',
        publishedTs: nowMs - 9000_000,
      },
      // Duplicate URL must be deduplicated
      {
        id: 'ev1-dup',
        source: 'TG · Lookonchain',
        title: 'Whale deposited $80M BTC to Binance',
        url: 'https://t.me/lookonchainchannel/10',
        publishedTs: nowMs - 3600_000,
      },
    ],
    stablecoins: {
      peggedAssets: [
        { symbol: 'USDT', circulating: { peggedUSD: 140e9 }, circulatingPrevWeek: { peggedUSD: 139e9 } },
      ],
    },
    nowMs,
  });

  assert.equal(summary.events.length, 3);
  assert.equal(summary.stats.inflowCount, 2);
  assert.equal(summary.stats.outflowCount, 1);
  assert.equal(summary.stats.core6Count, 3);
  assert.equal(summary.dualRefBadge.show, true);
  assert.equal(summary.dualRefBadge.tone, 'warn');
  assert.ok(summary.dualRefBadge.label.includes('純參考'));
});

test('4. SSR renders WhaleFlowSection, CryptoBuzzTab (whales mode), and DualInvestmentPanel cleanly', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const [wfMod, buzzMod, dualMod] = await Promise.all([
      vite.ssrLoadModule('/src/components/WhaleFlowSection.jsx'),
      vite.ssrLoadModule('/src/components/CryptoBuzzTab.jsx'),
      vite.ssrLoadModule('/src/components/DualInvestmentPanel.jsx'),
    ]);

    const summary = buildWhaleFlowSummary({
      discussions: [
        {
          id: 'ev1',
          source: 'TG · Lookonchain',
          title: 'Whale deposited $65M BTC to Binance',
          url: 'https://t.me/lookonchainchannel/99',
          publishedTs: Date.UTC(2027, 0, 1, 10, 0),
        },
      ],
      stablecoins: {
        peggedAssets: [
          { symbol: 'USDT', circulating: { peggedUSD: 140e9 }, circulatingPrevWeek: { peggedUSD: 139e9 } },
        ],
      },
      nowMs: Date.UTC(2027, 0, 1, 12, 0),
    });

    const wfHtml = renderToStaticMarkup(
      React.createElement(wfMod.default, { whaleFlow: summary, loading: false, onRefresh: () => {} })
    );
    assert.ok(wfHtml.includes('巨鯨與鏈上流向雷達'));
    assert.ok(wfHtml.includes('USDT'));
    assert.ok(wfHtml.includes('Whale deposited $65M BTC to Binance'));
    assert.equal(wfHtml.includes('NaN'), false);

    const buzzHtml = renderToStaticMarkup(
      React.createElement(buzzMod.default, { initialViewMode: 'whales' })
    );
    assert.ok(buzzHtml.includes('巨鯨流向'));
    assert.ok(buzzHtml.includes('巨鯨與鏈上流向雷達'));
    assert.equal(buzzHtml.includes('NaN'), false);

    const dualHtml = renderToStaticMarkup(
      React.createElement(dualMod.default, {
        prices: { BTC: { price: 85000, change24h: -0.5 }, ETH: { price: 2900, change24h: 0.4 } },
        portfolio: { binanceAvailableUsdt: 1500, positions: {}, deepWaterOrders: [] },
        privacyMode: false,
      })
    );
    assert.ok(dualHtml.includes('每日 16:00 雙幣動態精度看板'));
    assert.equal(dualHtml.includes('NaN'), false);
  } finally {
    await vite.close();
  }
});
