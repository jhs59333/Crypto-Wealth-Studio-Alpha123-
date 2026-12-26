import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import macroLiveHandler, { fetchFarsideEtfFlows, parseFarsideEtfHtml } from '../api/macro-live.js';
import { ETF_DAILY_FLOW_TABLE } from '../src/data/marketSnapshot.js';

const SAMPLE_BTC_HTML = `
<html>
  <body>
    <table class="etf">
      <thead>
        <tr>
          <th>Date</th>
          <th>IBIT</th>
          <th>FBTC</th>
          <th>BITB</th>
          <th>ARKB</th>
          <th>GBTC</th>
          <th>BTC</th>
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>01 Dec 2026</td>
          <td>(398.4)</td>
          <td>21.0</td>
          <td>(12.5)</td>
          <td>-</td>
          <td>(24.5)</td>
          <td>100.0</td>
          <td>(314.4)</td>
        </tr>
        <tr>
          <td>2026-12-02</td>
          <td>1,234.5</td>
          <td>&nbsp;-&nbsp;</td>
          <td>15.2</td>
          <td>(10.0)</td>
          <td>-</td>
          <td>-</td>
          <td>1,239.7</td>
        </tr>
        <tr>
          <td>03 Dec 2026</td>
          <td>Holiday</td>
          <td>-</td>
          <td>-</td>
          <td>-</td>
          <td>-</td>
          <td>-</td>
          <td>-</td>
        </tr>
        <tr>
          <td>Total</td>
          <td>836.1</td>
          <td>21.0</td>
          <td>2.7</td>
          <td>-10.0</td>
          <td>-24.5</td>
          <td>100.0</td>
          <td>925.3</td>
        </tr>
      </tbody>
    </table>
  </body>
</html>
`;

const SAMPLE_ETH_HTML = `
<html>
  <body>
    <table class="etf">
      <thead>
        <tr>
          <th>Date</th>
          <th>ETHA</th>
          <th>FETH</th>
          <th>ETHW</th>
          <th>ETHE</th>
          <th>ETH</th>
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>01 Dec 2026</td>
          <td>(19.8)</td>
          <td>19.3</td>
          <td>-</td>
          <td>0.0</td>
          <td>-</td>
          <td>(0.5)</td>
        </tr>
        <tr>
          <td>08 Dec 2026</td>
          <td>12.5</td>
          <td>-</td>
          <td>(4.2)</td>
          <td>-</td>
          <td>-</td>
          <td>-</td>
        </tr>
        <tr>
          <td>09 Dec 2026</td>
          <td>33.7</td>
          <td>(13.8)</td>
          <td>-</td>
          <td>0.0</td>
          <td>(13.8)</td>
          <td>6.1</td>
        </tr>
      </tbody>
    </table>
  </body>
</html>
`;

test('1. parseFarsideEtfHtml parses BTC HTML tables newest-first with commas, parens, dashes, Grayscale sum, and holidays', () => {
  const rows = parseFarsideEtfHtml(SAMPLE_BTC_HTML, 'btc');
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, 3);

  // Newest-first order
  assert.equal(rows[0].date, '2026-12-03 (週四)');
  assert.equal(rows[0].status, '休市');
  assert.equal(rows[0].totalM, null);

  assert.equal(rows[1].date, '2026-12-02 (週三)');
  assert.equal(rows[1].status, '交易日');
  assert.equal(rows[1].ibitM, 1234.5);
  assert.equal(rows[1].fbtcM, null);
  assert.equal(rows[1].grayscaleM, null);
  assert.equal(rows[1].totalM, 1239.7);
  assert.ok(rows[1].note.includes('BITB +$15.2M'));
  assert.ok(rows[1].note.includes('ARKB -$10.0M'));

  assert.equal(rows[2].date, '2026-12-01 (週二)');
  assert.equal(rows[2].ibitM, -398.4);
  assert.equal(rows[2].fbtcM, 21);
  assert.equal(rows[2].grayscaleM, 75.5); // -24.5 + 100.0
  assert.equal(rows[2].totalM, -314.4);
  assert.ok(rows[2].note.includes('BITB -$12.5M'));
});

test('2. parseFarsideEtfHtml caps to 15 trading days newest-first and parses ETH tables cleanly', () => {
  const ethRows = parseFarsideEtfHtml(SAMPLE_ETH_HTML, 'eth');
  assert.ok(Array.isArray(ethRows));
  assert.equal(ethRows.length, 3);

  assert.equal(ethRows[0].date, '2026-12-09 (週三)');
  assert.equal(ethRows[0].totalM, 6.1);
  assert.equal(ethRows[0].ethaM, 33.7);
  assert.equal(ethRows[0].fethM, -13.8);
  assert.equal(ethRows[0].etheM, 0);
  assert.equal(ethRows[0].status, '交易日');
  assert.ok(ethRows[0].note.includes('ETH -$13.8M'));

  assert.equal(ethRows[1].date, '2026-12-08 (週二)');
  assert.equal(ethRows[1].totalM, null);
  assert.equal(ethRows[1].ethaM, 12.5);
  assert.equal(ethRows[1].status, '待確認');

  assert.equal(ethRows[2].date, '2026-12-01 (週二)');
  assert.equal(ethRows[2].totalM, -0.5);
  assert.equal(ethRows[2].etheM, 0);

  // >15 days truncation check
  const manyRowsHtml = `
    <table>
      <tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>GBTC</th><th>Total</th></tr>
      ${Array.from({ length: 20 }, (_, i) => {
        const day = String(i + 1).padStart(2, '0');
        return `<tr><td>${day} Dec 2026</td><td>${i + 1}.0</td><td>-</td><td>-</td><td>${i + 1}.0</td></tr>`;
      }).join('')}
    </table>
  `;
  const capped = parseFarsideEtfHtml(manyRowsHtml, 'btc');
  assert.equal(capped.length, 15);
  assert.equal(capped[0].date, '2026-12-20 (週日)');
  assert.equal(capped[14].date, '2026-12-06 (週日)');
});

test('3. parseFarsideEtfHtml and fetchFarsideEtfFlows handle Cloudflare/403/empty HTML gracefully', async () => {
  assert.equal(parseFarsideEtfHtml('', 'btc'), null);
  assert.equal(parseFarsideEtfHtml(null, 'eth'), null);
  assert.equal(
    parseFarsideEtfHtml('<html><title>Just a moment...</title><div>Cloudflare</div></html>', 'btc'),
    null
  );
  assert.equal(
    parseFarsideEtfHtml(
      '<table><tr><th>Date</th><th>IBIT</th><th>Total</th></tr><tr><td>09 Dec 2026</td><td>-</td><td>-</td></tr></table>',
      'btc'
    ),
    null
  );

  // Mock fetch returning 403 for Farside while Fear&Greed / DefiLlama / Yahoo succeed
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('farside.co.uk')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (s.includes('alternative.me')) {
      return new Response(
        JSON.stringify({
          data: [{ value: '5', value_classification: 'Extreme Fear', timestamp: '1796860800' }],
        }),
        { status: 200 }
      );
    }
    if (s.includes('stablecoins.llama.fi')) {
      return new Response(
        JSON.stringify({
          peggedAssets: [{ symbol: 'USDT', circulating: { peggedUSD: 171.8e9 } }],
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ chart: { result: [] } }), { status: 200 });
  };

  try {
    const etfNull = await fetchFarsideEtfFlows();
    assert.equal(etfNull, null);

    let statusCode = 0;
    let payload = null;
    const headers = {};
    await macroLiveHandler(
      { query: {} },
      {
        setHeader: (k, v) => {
          headers[k] = v;
        },
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              payload = data;
              return data;
            },
          };
        },
      }
    );

    assert.equal(statusCode, 200);
    assert.ok(payload.fearGreed);
    assert.ok(payload.stablecoins);
    assert.equal(payload.etfFlows, null);
    assert.equal(payload.sources.includes('Farside ETF'), false);
    assert.ok(payload.sources.includes('Alternative.me'));
    assert.ok(payload.sources.includes('DefiLlama'));

    // Now test when Farside succeeds alongside other sources
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('bitcoin-etf-flow-all-data')) {
        return new Response(SAMPLE_BTC_HTML, { status: 200 });
      }
      if (s.includes('ethereum-etf-flow-all-data')) {
        return new Response(SAMPLE_ETH_HTML, { status: 200 });
      }
      if (s.includes('alternative.me')) {
        return new Response(
          JSON.stringify({
            data: [{ value: '5', value_classification: 'Extreme Fear', timestamp: '1796860800' }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('stablecoins.llama.fi')) {
        return new Response(
          JSON.stringify({
            peggedAssets: [{ symbol: 'USDT', circulating: { peggedUSD: 171.8e9 } }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ chart: { result: [] } }), { status: 200 });
    };

    let okStatus = 0;
    let okPayload = null;
    await macroLiveHandler(
      { query: {} },
      {
        setHeader: () => {},
        status: (code) => {
          okStatus = code;
          return {
            json: (data) => {
              okPayload = data;
              return data;
            },
          };
        },
      }
    );

    assert.equal(okStatus, 200);
    assert.ok(okPayload.sources.includes('Farside ETF'));
    assert.equal(okPayload.etfFlows?.source, 'Farside Investors (Live)');
    assert.equal(okPayload.etfFlows?.btc?.length, 3);
    assert.equal(okPayload.etfFlows?.eth?.length, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('4. ETF_DAILY_FLOW_TABLE snapshot contains verified Dec 2026 BTC & ETH rows', () => {
  assert.ok(ETF_DAILY_FLOW_TABLE);
  assert.ok(typeof ETF_DAILY_FLOW_TABLE.updatedAt === 'string' && ETF_DAILY_FLOW_TABLE.updatedAt.length > 0);
  assert.ok(typeof ETF_DAILY_FLOW_TABLE.source === 'string' && ETF_DAILY_FLOW_TABLE.source.length > 0);

  assert.ok(ETF_DAILY_FLOW_TABLE.btc.length >= 7);
  assert.ok(ETF_DAILY_FLOW_TABLE.eth.length >= 7);
  const btc1209 = ETF_DAILY_FLOW_TABLE.btc.find((r) => String(r.date).startsWith('2026-12-09'));
  const btc1201 = ETF_DAILY_FLOW_TABLE.btc.find((r) => String(r.date).startsWith('2026-12-01'));
  assert.ok(btc1209 && btc1209.totalM === 177.1);
  assert.ok(btc1201 && btc1201.totalM === -314.4);
  assert.ok(String(ETF_DAILY_FLOW_TABLE.btc[0].date) >= String(ETF_DAILY_FLOW_TABLE.btc[1].date));

  const eth1209 = ETF_DAILY_FLOW_TABLE.eth.find((r) => String(r.date).startsWith('2026-12-09'));
  const eth1201 = ETF_DAILY_FLOW_TABLE.eth.find((r) => String(r.date).startsWith('2026-12-01'));
  assert.ok(eth1209 && eth1209.totalM === 6.1);
  assert.ok(eth1201 && eth1201.totalM === -0.5);
});

test('5. Vite SSR renders EtfFlowChart and MarketStructureTab cleanly with ETF flow integration', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const chartMod = await vite.ssrLoadModule('/src/components/EtfFlowChart.jsx');
    const marketMod = await vite.ssrLoadModule('/src/components/MarketStructureTab.jsx');

    const btcTradingDays = ETF_DAILY_FLOW_TABLE.btc.filter(
      (r) => r.status !== '休市' && typeof r.totalM === 'number'
    ).length;
    const ethTradingDays = ETF_DAILY_FLOW_TABLE.eth.filter(
      (r) => r.status !== '休市' && typeof r.totalM === 'number'
    ).length;

    const btcChartHtml = renderToStaticMarkup(
      React.createElement(chartMod.default, {
        rows: ETF_DAILY_FLOW_TABLE.btc,
        etfTab: 'btc',
      })
    );
    assert.ok(btcChartHtml.includes('區間累計淨流'));
    assert.ok(btcChartHtml.includes(`${btcTradingDays} 交易日`));
    assert.ok(btcChartHtml.includes('IBIT'));
    assert.ok(btcChartHtml.includes('FBTC'));
    assert.equal(btcChartHtml.includes('NaN'), false);

    const ethChartHtml = renderToStaticMarkup(
      React.createElement(chartMod.default, {
        rows: ETF_DAILY_FLOW_TABLE.eth,
        etfTab: 'eth',
      })
    );
    assert.ok(ethChartHtml.includes(`${ethTradingDays} 交易日`));
    assert.ok(ethChartHtml.includes('ETHA'));
    assert.equal(ethChartHtml.includes('NaN'), false);

    // Leading holiday row with numeric 0.0 totalM must be excluded from default selection and tradingDays
    const holidayChartHtml = renderToStaticMarkup(
      React.createElement(chartMod.default, {
        rows: [
          {
            date: '2026-12-25 (五)',
            totalM: 0.0,
            ibitM: 0.0,
            fbtcM: 0.0,
            grayscaleM: 0.0,
            status: '休市',
            note: '休市',
          },
          {
            date: '2026-12-24 (四)',
            totalM: 281.7,
            ibitM: 135.7,
            fbtcM: 140.8,
            grayscaleM: 0.0,
            status: '交易日',
            note: 'ok',
          },
        ],
        etfTab: 'btc',
      })
    );
    assert.ok(holidayChartHtml.includes('IBIT'), 'Holiday row should not hide latest trading day issuer IBIT');
    assert.ok(holidayChartHtml.includes('FBTC'), 'Holiday row should not hide latest trading day issuer FBTC');
    assert.ok(holidayChartHtml.includes('1 交易日'), 'Holiday row with totalM=0.0 must not count as a trading day');

    // Blank string / NaN issuer fields must render 待公布 / 待結算 rather than $0.0M or NaN
    const blankRowChartHtml = renderToStaticMarkup(
      React.createElement(chartMod.default, {
        rows: [
          {
            date: '2026-12-10 (週四)',
            status: '交易日',
            totalM: '',
            ibitM: '',
            fbtcM: NaN,
            grayscaleM: null,
            note: '',
          },
        ],
        etfTab: 'btc',
      })
    );
    assert.ok(blankRowChartHtml.includes('待結算'));
    assert.ok(blankRowChartHtml.includes('待公布'));
    assert.equal(blankRowChartHtml.includes('$0.0M'), false);
    assert.equal(blankRowChartHtml.includes('NaN'), false);

    const memStore = new Map();
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    };
    try {
      const marketHtml = renderToStaticMarkup(
        React.createElement(marketMod.default, {
          prices: { BTC: { price: 50177, change24h: 5.75 }, ETH: { price: 1505, change24h: 5.1 } },
          privacyMode: false,
        })
      );
      assert.ok(marketHtml.includes('美國現貨 BTC / ETH ETF 淨流向圖表與明細'));
      assert.ok(marketHtml.includes('快照基準'));
      assert.ok(marketHtml.includes('Farside 原表'));
      assert.equal(marketHtml.includes('NaN'), false);
    } finally {
      globalThis.localStorage = prevStorage;
    }
  } finally {
    await vite.close();
  }
});
