import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FORCE_REALTIME_SYNC_EVENT,
  MACRO_LIVE_UPDATED_EVENT,
  broadcastForceRealtimeSync,
  broadcastMacroLiveUpdated,
  isPageVisible,
  mergeLivePriceIntoLatestCandle,
} from '../src/utils/realtimeBus.js';

test('mergeLivePriceIntoLatestCandle updates final candle close/high/low immutably', () => {
  const original = [
    { ts: 1000, open: 47000, high: 47500, low: 46800, close: 47200 },
    { ts: 2000, open: 47200, high: 47400, low: 47100, close: 47300 },
  ];

  // Spike upward expands high + updates close without mutating source
  const upMerged = mergeLivePriceIntoLatestCandle(original, 48100);
  assert.notEqual(upMerged, original);
  assert.equal(original[1].close, 47300);
  assert.equal(original[1].high, 47400);
  assert.equal(upMerged[0], original[0]);
  assert.equal(upMerged[1].close, 48100);
  assert.equal(upMerged[1].high, 48100);
  assert.equal(upMerged[1].low, 47100);

  // Drop downward expands low + updates close
  const downMerged = mergeLivePriceIntoLatestCandle(original, 46950);
  assert.equal(downMerged[1].close, 46950);
  assert.equal(downMerged[1].high, 47400);
  assert.equal(downMerged[1].low, 46950);

  // Invalid / empty inputs return input unchanged
  assert.equal(mergeLivePriceIntoLatestCandle(original, 0), original);
  assert.equal(mergeLivePriceIntoLatestCandle(original, NaN), original);
  assert.deepEqual(mergeLivePriceIntoLatestCandle([], 48000), []);
});

test('isPageVisible handles Node SSR and browser visibilityState safely', () => {
  assert.equal(isPageVisible(), true);
  const prevDoc = globalThis.document;
  try {
    globalThis.document = { visibilityState: 'hidden' };
    assert.equal(isPageVisible(), false);
    globalThis.document = { visibilityState: 'visible' };
    assert.equal(isPageVisible(), true);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('broadcastForceRealtimeSync & broadcastMacroLiveUpdated dispatch CustomEvents cleanly', () => {
  const prevWin = globalThis.window;
  const captured = [];
  globalThis.window = {
    dispatchEvent(evt) {
      captured.push(evt);
    },
  };
  try {
    broadcastForceRealtimeSync('online');
    broadcastMacroLiveUpdated({ anchors: { us10y: { price: 4.55 } } });
    assert.equal(captured.length, 2);
    assert.equal(captured[0].type, FORCE_REALTIME_SYNC_EVENT);
    assert.equal(captured[0].detail.reason, 'online');
    assert.equal(captured[1].type, MACRO_LIVE_UPDATED_EVENT);
    assert.equal(captured[1].detail.anchors.us10y.price, 4.55);
  } finally {
    globalThis.window = prevWin;
  }
});
