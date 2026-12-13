import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BINANCE_FUTURES_SYMBOLS,
  BINANCE_MARK_PRICE_WS_URL,
  classifyFundingRisk,
  computeAnnualizedFundingPct,
  formatFundingCountdown,
  mergeWsMarkPriceIntoCoin,
  parseBinanceMarkPriceWsMessage,
  toFiniteNumberOrNull,
} from '../src/utils/derivativesRealtime.js';
import { classifyFundingRisk as classifyApiFundingRisk } from '../api/derivatives-live.js';

test('BINANCE_MARK_PRICE_WS_URL uses /market/stream routed path for all 6 tracked coins', () => {
  assert.ok(BINANCE_MARK_PRICE_WS_URL.startsWith('wss://fstream.binance.com/market/stream?streams='));
  for (const sym of BINANCE_FUTURES_SYMBOLS) {
    assert.ok(
      BINANCE_MARK_PRICE_WS_URL.includes(`${sym.toLowerCase()}usdt@markPrice@1s`),
      `Missing 1s stream for ${sym}`
    );
  }
});

test('parseBinanceMarkPriceWsMessage parses combined & raw markPriceUpdate frames and ignores non-6-coin/malformed frames', () => {
  const btcCombined = JSON.stringify({
    stream: 'btcusdt@markPrice@1s',
    data: {
      e: 'markPriceUpdate',
      E: 1797200000123,
      s: 'BTCUSDT',
      p: '47762.50',
      i: '47770.10',
      r: '-0.00000268',
      T: 1797206400000,
    },
  });
  const btcParsed = parseBinanceMarkPriceWsMessage(btcCombined);
  assert.ok(btcParsed);
  assert.equal(btcParsed.symbol, 'BTC');
  assert.equal(btcParsed.pair, 'BTCUSDT');
  assert.ok(Math.abs(btcParsed.fundingRatePct - -0.000268) < 1e-9);
  assert.equal(btcParsed.markPrice, 47762.5);
  assert.equal(btcParsed.indexPrice, 47770.1);
  assert.equal(btcParsed.nextFundingTimeMs, 1797206400000);
  assert.equal(btcParsed.eventTimeMs, 1797200000123);

  const ondoRaw = {
    e: 'markPriceUpdate',
    E: 1797191000000,
    s: 'ONDOUSDT',
    p: '0.21300000',
    i: '0.21310000',
    r: '0.00035000',
    T: 1797192000000,
  };
  const ondoParsed = parseBinanceMarkPriceWsMessage(ondoRaw);
  assert.ok(ondoParsed);
  assert.equal(ondoParsed.symbol, 'ONDO');
  assert.ok(Math.abs(ondoParsed.fundingRatePct - 0.035) < 1e-9);

  // Untracked coin should be ignored cleanly
  const dogeIgnored = parseBinanceMarkPriceWsMessage(
    JSON.stringify({
      stream: 'dogeusdt@markPrice@1s',
      data: { e: 'markPriceUpdate', s: 'DOGEUSDT', p: '0.1', r: '0.0001', T: 1797206400000 },
    })
  );
  assert.equal(dogeIgnored, null);

  // Wrong event / malformed JSON -> null
  assert.equal(parseBinanceMarkPriceWsMessage('not-json{'), null);
  assert.equal(parseBinanceMarkPriceWsMessage(JSON.stringify({ e: 'aggTrade', s: 'BTCUSDT' })), null);
});

test('computeAnnualizedFundingPct handles 8H and 4H (ONDO) intervals and null inputs safely', () => {
  const ann8h = computeAnnualizedFundingPct(0.01, 8);
  assert.ok(Math.abs(ann8h - 10.95) < 1e-9);

  const ann4h = computeAnnualizedFundingPct(-0.005, 4);
  assert.ok(Math.abs(ann4h - -10.95) < 1e-9);

  assert.equal(computeAnnualizedFundingPct(null, 8), null);
  assert.equal(computeAnnualizedFundingPct(undefined, 4), null);
  assert.equal(computeAnnualizedFundingPct('', 8), null);
  // Invalid interval falls back to 8H
  assert.ok(Math.abs(computeAnnualizedFundingPct(0.01, 0) - 10.95) < 1e-9);
});

test('mergeWsMarkPriceIntoCoin updates funding rate, annualized %, risk, and recalculates OI USD from openInterestCoin', () => {
  const existing = {
    symbol: 'ONDO',
    provider: 'Binance Futures',
    fundingRatePct: -0.0046,
    fundingIntervalHours: 4,
    annualizedPct: -10.074,
    markPrice: 0.2,
    openInterestCoin: 30_000_000,
    openInterestUsd: 6_000_000,
    longShortRatio: 1.0982,
    risk: { level: 'squeeze', label: '空頭擁擠・接針高勝率', tone: 'positive' },
  };
  const wsUpdate = {
    symbol: 'ONDO',
    fundingRatePct: 0.032,
    markPrice: 0.25,
    indexPrice: 0.2501,
    nextFundingTimeMs: 1797192000000,
    nextFundingTime: '2026-12-13T16:00:00.000Z',
    eventTimeMs: 1797191500000,
  };

  const merged = mergeWsMarkPriceIntoCoin(existing, wsUpdate, { ONDO: 4 });
  assert.equal(merged.provider, 'Binance Futures WS');
  assert.equal(merged.fundingRatePct, 0.032);
  assert.equal(merged.fundingIntervalHours, 4);
  assert.ok(Math.abs(merged.annualizedPct - 0.032 * 6 * 365) < 1e-9);
  assert.equal(merged.markPrice, 0.25);
  assert.equal(merged.openInterestCoin, 30_000_000);
  assert.equal(merged.openInterestUsd, 7_500_000);
  assert.equal(merged.longShortRatio, 1.0982);
  assert.equal(merged.risk.level, 'overheated');
});

test('toFiniteNumberOrNull prevents null/empty longShortRatio from coercing to 0.00', () => {
  assert.equal(toFiniteNumberOrNull(null), null);
  assert.equal(toFiniteNumberOrNull(undefined), null);
  assert.equal(toFiniteNumberOrNull(''), null);
  assert.equal(toFiniteNumberOrNull('   '), null);
  assert.equal(toFiniteNumberOrNull(false), null);
  assert.equal(toFiniteNumberOrNull(NaN), null);
  assert.equal(toFiniteNumberOrNull(0), 0);
  assert.equal(toFiniteNumberOrNull('1.0576'), 1.0576);
});

test('formatFundingCountdown formats HH:MM:SS cleanly and clamps expired timestamps', () => {
  const baseNow = 1_797_200_000_000;
  // +2h 05m 09s = 7509s
  assert.equal(formatFundingCountdown(baseNow + 7509 * 1000, baseNow), '02:05:09');
  // Already past -> 00:00:00
  assert.equal(formatFundingCountdown(baseNow - 5000, baseNow), '00:00:00');
  // Missing / invalid -> dash
  assert.equal(formatFundingCountdown(null, baseNow), '—');
  assert.equal(formatFundingCountdown(undefined, baseNow), '—');
});

test('classifyFundingRisk matches API handler classification identically', () => {
  const samples = [null, undefined, '', -0.023, -0.0001, 0, 0.015, 0.03, 0.055];
  for (const val of samples) {
    assert.deepEqual(
      classifyFundingRisk(val),
      classifyApiFundingRisk(val),
      `Mismatch for fundingRatePct=${String(val)}`
    );
  }
  assert.equal(classifyFundingRisk(null).level, 'unknown');
  assert.equal(classifyFundingRisk(-0.001).level, 'squeeze');
  assert.equal(classifyFundingRisk(0.01).level, 'neutral');
  assert.equal(classifyFundingRisk(0.03).level, 'overheated');
});
