/**
 * Wolfy Wave Index (WWI) — Pure Block-Native Bitcoin 4-Year Cycle Engine
 * Faithful replication of @WolfyXBT's Wolfy Wave cycle theory:
 *   1. Every 210,000 blocks is one halving-anchored cycle.
 *   2. 3:1 Bull-to-Bear block allocation (157,500 Bull blocks / 52,500 Bear blocks).
 *   3. Each halving (k * 210,000) sits cleanly at the midpoint of the Bull phase (WWI = 0.5).
 *
 * Pure ESM, zero external dependencies. Safe for Vite browser + Node ESM tests.
 */

export const CYCLE_BLOCKS = 210000;
export const BULL_BLOCKS = 157500;
export const BEAR_BLOCKS = 52500;
export const HALF_BULL_BLOCKS = 78750;
export const AVG_BLOCK_MS = 10 * 60 * 1000; // 10 minutes = 600,000 ms
export const BLOCKS_PER_DAY = 144;

export const WOLFY_LINKS = {
  site: 'https://wolfyxbt.github.io/wolfy-wave-index/',
  github: 'https://github.com/wolfyxbt/wolfy-wave-index',
  author: '@WolfyXBT (殺破狼)',
};

// Historical Bitcoin block-height -> real UTC timestamp anchors
export const BLOCK_TIME_ANCHORS = [
  { height: 0, tsMs: Date.parse('2009-01-03T18:15:05Z'), label: '創世區塊 (Genesis)' },
  { height: 105000, tsMs: Date.parse('2011-01-28T06:00:00Z'), label: '2011 初啟' },
  { height: 131250, tsMs: Date.parse('2011-06-15T12:00:00Z'), label: '第 1 輪理論起點' },
  { height: 210000, tsMs: Date.parse('2012-11-28T15:24:38Z'), label: '第 1 次減半' },
  { height: 288750, tsMs: Date.parse('2014-03-04T00:00:00Z'), label: '第 1 輪理論牛頂' },
  { height: 341250, tsMs: Date.parse('2015-01-31T00:00:00Z'), label: '第 1 輪理論熊底' },
  { height: 420000, tsMs: Date.parse('2016-07-09T16:46:13Z'), label: '第 2 次減半' },
  { height: 498750, tsMs: Date.parse('2017-12-11T00:00:00Z'), label: '第 2 輪理論牛頂' },
  { height: 551250, tsMs: Date.parse('2018-11-24T00:00:00Z'), label: '第 2 輪理論熊底' },
  { height: 630000, tsMs: Date.parse('2020-05-11T19:23:43Z'), label: '第 3 次減半' },
  { height: 708750, tsMs: Date.parse('2021-11-08T00:00:00Z'), label: '第 3 輪理論牛頂' },
  { height: 761250, tsMs: Date.parse('2022-11-02T00:00:00Z'), label: '第 3 輪理論熊底' },
  { height: 840000, tsMs: Date.parse('2024-04-20T00:09:27Z'), label: '第 4 次減半' },
  { height: 880000, tsMs: Date.parse('2025-01-20T00:00:00Z'), label: '2025 Q1 區塊錨點' },
  { height: 918750, tsMs: Date.parse('2025-10-16T00:00:00Z'), label: '第 4 輪理論牛頂' },
];

// Curated early BTC/USD monthly/biweekly OHLC benchmarks (2011–2017) prior to USDT perpetual/spot feeds
export const EARLY_BTC_OHLC = [
  { ts: Date.parse('2011-01-01T00:00:00Z'), open: 0.3, high: 0.5, low: 0.29, close: 0.45 },
  { ts: Date.parse('2011-02-15T00:00:00Z'), open: 0.45, high: 1.1, low: 0.42, close: 0.95 },
  { ts: Date.parse('2011-04-15T00:00:00Z'), open: 0.95, high: 1.8, low: 0.78, close: 1.15 },
  { ts: Date.parse('2011-06-08T00:00:00Z'), open: 1.15, high: 31.9, low: 1.1, close: 29.6 },
  { ts: Date.parse('2011-08-15T00:00:00Z'), open: 29.6, high: 29.6, low: 8.1, close: 10.5 },
  { ts: Date.parse('2011-11-18T00:00:00Z'), open: 10.5, high: 10.8, low: 2.01, close: 2.25 },
  { ts: Date.parse('2012-02-15T00:00:00Z'), open: 2.25, high: 7.2, low: 2.2, close: 4.9 },
  { ts: Date.parse('2012-06-15T00:00:00Z'), open: 4.9, high: 7.1, low: 4.6, close: 6.4 },
  { ts: Date.parse('2012-08-15T00:00:00Z'), open: 6.4, high: 15.4, low: 6.2, close: 11.8 },
  { ts: Date.parse('2012-11-28T00:00:00Z'), open: 11.8, high: 13.7, low: 10.2, close: 12.4 },
  { ts: Date.parse('2013-02-15T00:00:00Z'), open: 12.4, high: 32.0, low: 12.2, close: 28.5 },
  { ts: Date.parse('2013-04-10T00:00:00Z'), open: 28.5, high: 259.0, low: 28.0, close: 165.0 },
  { ts: Date.parse('2013-07-06T00:00:00Z'), open: 165.0, high: 168.0, low: 65.5, close: 74.0 },
  { ts: Date.parse('2013-10-15T00:00:00Z'), open: 74.0, high: 215.0, low: 72.0, close: 196.0 },
  { ts: Date.parse('2013-11-30T00:00:00Z'), open: 196.0, high: 1163.0, low: 195.0, close: 1127.0 },
  { ts: Date.parse('2014-01-15T00:00:00Z'), open: 1127.0, high: 1135.0, low: 680.0, close: 840.0 },
  { ts: Date.parse('2014-03-04T00:00:00Z'), open: 840.0, high: 860.0, low: 480.0, close: 660.0 },
  { ts: Date.parse('2014-06-01T00:00:00Z'), open: 660.0, high: 680.0, low: 360.0, close: 630.0 },
  { ts: Date.parse('2014-10-05T00:00:00Z'), open: 630.0, high: 645.0, low: 275.0, close: 320.0 },
  { ts: Date.parse('2015-01-14T00:00:00Z'), open: 320.0, high: 335.0, low: 152.4, close: 178.0 },
  { ts: Date.parse('2015-05-01T00:00:00Z'), open: 178.0, high: 285.0, low: 175.0, close: 236.0 },
  { ts: Date.parse('2015-08-24T00:00:00Z'), open: 236.0, high: 310.0, low: 198.0, close: 228.0 },
  { ts: Date.parse('2015-11-04T00:00:00Z'), open: 228.0, high: 504.0, low: 225.0, close: 410.0 },
  { ts: Date.parse('2016-03-01T00:00:00Z'), open: 410.0, high: 465.0, low: 350.0, close: 425.0 },
  { ts: Date.parse('2016-07-09T00:00:00Z'), open: 425.0, high: 778.0, low: 420.0, close: 651.0 },
  { ts: Date.parse('2016-11-01T00:00:00Z'), open: 651.0, high: 755.0, low: 560.0, close: 730.0 },
  { ts: Date.parse('2017-01-05T00:00:00Z'), open: 730.0, high: 1161.0, low: 725.0, close: 1015.0 },
  { ts: Date.parse('2017-03-25T00:00:00Z'), open: 1015.0, high: 1325.0, low: 890.0, close: 968.0 },
  { ts: Date.parse('2017-06-11T00:00:00Z'), open: 968.0, high: 3000.0, low: 960.0, close: 2950.0 },
  { ts: Date.parse('2017-08-14T00:00:00Z'), open: 2950.0, high: 4480.0, low: 2650.0, close: 4150.0 },
];

export const WOLFY_HISTORICAL_CYCLES = [
  {
    cycle: 1,
    name: '第 1 輪週期（2011–2015）',
    bottomStartHeight: 131250,
    halvingHeight: 210000,
    peakHeight: 288750,
    bottomEndHeight: 341250,
    halvingDate: '2012-11-28',
    theoreticalPeakDate: '2014-03-04',
    actualPeakDate: '2013-11-30',
    actualPeakPrice: '$1,163',
    theoreticalBottomDate: '2015-01-31',
    actualBottomDate: '2015-01-14',
    actualBottomPrice: '$152',
    accuracyNote: '理論熊底 2015/01/31 vs 實際 2015/01/14（誤差 17 天）',
  },
  {
    cycle: 2,
    name: '第 2 輪週期（2015–2018）',
    bottomStartHeight: 341250,
    halvingHeight: 420000,
    peakHeight: 498750,
    bottomEndHeight: 551250,
    halvingDate: '2016-07-09',
    theoreticalPeakDate: '2017-12-11',
    actualPeakDate: '2017-12-17',
    actualPeakPrice: '$19,666',
    theoreticalBottomDate: '2018-11-24',
    actualBottomDate: '2018-12-15',
    actualBottomPrice: '$3,122',
    accuracyNote: '理論牛頂 2017/12/11 vs 實際 2017/12/17（誤差僅 6 天）；熊底誤差 21 天',
  },
  {
    cycle: 3,
    name: '第 3 輪週期（2018–2022）',
    bottomStartHeight: 551250,
    halvingHeight: 630000,
    peakHeight: 708750,
    bottomEndHeight: 761250,
    halvingDate: '2020-05-11',
    theoreticalPeakDate: '2021-11-08',
    actualPeakDate: '2021-11-10',
    actualPeakPrice: '$69,000',
    theoreticalBottomDate: '2022-11-02',
    actualBottomDate: '2022-11-21',
    actualBottomPrice: '$15,476',
    accuracyNote: '理論牛頂 2021/11/08 vs 實際 2021/11/10（誤差僅 2 天）；FTX 熊底誤差 19 天',
  },
  {
    cycle: 4,
    name: '第 4 輪週期（2022–2026）',
    bottomStartHeight: 761250,
    halvingHeight: 840000,
    peakHeight: 918750,
    bottomEndHeight: 971250,
    halvingDate: '2024-04-20',
    theoreticalPeakDate: '2025-10-16',
    actualPeakDate: '2025-10-06（參照區）',
    actualPeakPrice: '周期高檔',
    theoreticalBottomDate: '2026-10 / 971,250 塊',
    actualBottomDate: '結構驗證中',
    actualBottomPrice: '實盤追蹤',
    accuracyNote: '918,750 塊理論牛頂落於 2025/10；971,250 塊理論熊底落於 2026 Q4 前後',
  },
  {
    cycle: 5,
    name: '第 5 輪週期推演（2026–2030）',
    bottomStartHeight: 971250,
    halvingHeight: 1050000,
    peakHeight: 1128750,
    bottomEndHeight: 1181250,
    halvingDate: '約 2028-04',
    theoreticalPeakDate: '約 2029-10',
    actualPeakDate: '未來推演',
    actualPeakPrice: '—',
    theoreticalBottomDate: '約 2030-10',
    actualBottomDate: '未來推演',
    actualBottomPrice: '—',
    accuracyNote: '減半 1,050,000 塊 → 理論牛頂 1,128,750 塊 → 理論熊底 1,181,250 塊',
  },
];

const COLOR_STOPS = [
  { t: 0.0, rgb: [37, 99, 235] },   // #2563eb (Ice Blue / Bottom)
  { t: 0.25, rgb: [6, 182, 212] },  // #06b6d4 (Cyan)
  { t: 0.5, rgb: [16, 185, 129] },  // #10b981 (Emerald / Halving)
  { t: 0.75, rgb: [245, 158, 11] }, // #f59e0b (Amber / Expansion)
  { t: 1.0, rgb: [239, 68, 68] },   // #ef4444 (Overheated Red / Peak)
];

function lerpByte(a, b, t) {
  return Math.round(a + (b - a) * t);
}

/**
 * Semantic Blue (0.0) -> Red (1.0) color interpolation matching Wolfy Wave Index.
 */
export function getWwiColor(wwi) {
  const val = Math.max(0, Math.min(1, Number(wwi) || 0));
  for (let i = 0; i < COLOR_STOPS.length - 1; i += 1) {
    const left = COLOR_STOPS[i];
    const right = COLOR_STOPS[i + 1];
    if (val >= left.t && val <= right.t) {
      const localT = (val - left.t) / (right.t - left.t);
      const r = lerpByte(left.rgb[0], right.rgb[0], localT);
      const g = lerpByte(left.rgb[1], right.rgb[1], localT);
      const b = lerpByte(left.rgb[2], right.rgb[2], localT);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return 'rgb(239, 68, 68)';
}

function buildCombinedAnchors(liveAnchor) {
  const base = [...BLOCK_TIME_ANCHORS];
  const liveH = Number(liveAnchor?.height);
  const liveTs = Number(liveAnchor?.tsMs);
  if (Number.isFinite(liveH) && liveH > 0 && Number.isFinite(liveTs) && liveTs > 0) {
    const filtered = base.filter((a) => Math.abs(a.height - liveH) >= 500);
    filtered.push({ height: liveH, tsMs: liveTs, label: '即時區塊頂端' });
    filtered.sort((a, b) => a.height - b.height);
    return filtered;
  }
  return base;
}

/**
 * Maps Bitcoin block height to actual (interpolated) or projected (10 min/block) UTC ms.
 */
export function heightToTimestampMs(height, liveAnchor = null) {
  const h = Math.max(0, Number(height) || 0);
  const anchors = buildCombinedAnchors(liveAnchor);
  if (h <= anchors[0].height) return anchors[0].tsMs;

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (h >= a.height && h <= b.height) {
      const span = b.height - a.height;
      const frac = span > 0 ? (h - a.height) / span : 0;
      return Math.round(a.tsMs + frac * (b.tsMs - a.tsMs));
    }
  }

  const last = anchors[anchors.length - 1];
  return Math.round(last.tsMs + (h - last.height) * AVG_BLOCK_MS);
}

/**
 * Maps UTC timestamp ms back to approximate Bitcoin block height.
 */
export function timestampMsToHeight(tsMs, liveAnchor = null) {
  const ts = Number(tsMs);
  const anchors = buildCombinedAnchors(liveAnchor);
  if (!Number.isFinite(ts) || ts <= anchors[0].tsMs) return 0;

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (ts >= a.tsMs && ts <= b.tsMs) {
      const spanTs = b.tsMs - a.tsMs;
      const frac = spanTs > 0 ? (ts - a.tsMs) / spanTs : 0;
      return Math.round(a.height + frac * (b.height - a.height));
    }
  }

  const last = anchors[anchors.length - 1];
  return Math.max(0, Math.round(last.height + (ts - last.tsMs) / AVG_BLOCK_MS));
}

export function estimateFallbackTipHeight(nowMs = Date.now()) {
  const refHeight = 840000;
  const refMs = Date.parse('2024-04-20T00:09:27Z');
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  return Math.max(refHeight, Math.round(refHeight + (safeNow - refMs) / AVG_BLOCK_MS));
}

export function getWolfyTacticalZone(wwi, phase) {
  const v = Number(wwi) || 0;
  if (phase === 'bull') {
    if (v <= 0.2) {
      return {
        id: 'deep_accumulation',
        label: '冰點底部建倉區（WWI 0.00–0.20）',
        summary: '週期剛完成重置或剛脫離熊底，風險報酬比最佳，適合現貨主力定投與低買雙幣積極累計底倉。',
        actionBadge: '分批滿血建倉／深水吸籌',
      };
    }
    if (v < 0.5) {
      return {
        id: 'early_bull',
        label: '減半前初升蓄積區（WWI 0.20–0.50）',
        summary: '牛市上半場走向減半點（0.50），趨勢逐步走高，保留底倉並以安全折扣雙幣賺取現金流。',
        actionBadge: '堅守底倉／穩健低買賺息',
      };
    }
    if (v <= 0.8) {
      return {
        id: 'post_halving_expansion',
        label: '減半後主升加速區（WWI 0.50–0.80）',
        summary: '跨過 0.50 減半中點進入主升段擴張，停用低價割肉，開始對照右側止踏空階梯準備分批收割。',
        actionBadge: '坐穩主升浪／逐步設定止盈階梯',
      };
    }
    return {
      id: 'overheated_distribution',
      label: '週期過熱派發區（WWI 0.80–1.00）',
      summary: '逼近理論牛頂（1.00），嚴禁追高槓桿！切換分批止盈或高賣雙幣（Sell High）將籌碼換回 USDT。',
      actionBadge: '分批止盈／高賣換回現金',
    };
  }

  if (v >= 0.35) {
    return {
      id: 'bear_markdown',
      label: '熊市主跌去槓桿區（熊市段 WWI 1.00→0.35）',
      summary: '處於 1/4 熊市回調段前半程，反彈皆屬結構降險窗口；嚴守 0 槓桿，靠深水限價單＋窄倉位雙幣防接飛刀。',
      actionBadge: '嚴控倉位／只接深水防線',
    };
  }
  return {
    id: 'late_bear_capitulation',
    label: '熊尾極恐築底區（熊市段 WWI 0.35→0.00）',
    summary: '接近日內與週期雙重冰點（逼近 WWI = 0.00 起跳點），保留足夠 USDT 迎最後恐慌插針，準備進入下一輪起漲。',
    actionBadge: '保留子彈／對齊深水主單接針',
  };
}

/**
 * Computes exact Wolfy Wave Index (WWI) & structural cycle coordinates for any block height.
 */
export function computeWolfyWave(blockHeight, liveAnchor = null) {
  const h = Math.max(0, Math.floor(Number(blockHeight) || 0));
  const shifted = h + HALF_BULL_BLOCKS;
  const cycleNumber = Math.floor(shifted / CYCLE_BLOCKS);
  const s = ((shifted % CYCLE_BLOCKS) + CYCLE_BLOCKS) % CYCLE_BLOCKS;

  let phase;
  let wwi;
  if (s < BULL_BLOCKS) {
    phase = 'bull';
    wwi = s / BULL_BLOCKS;
  } else {
    phase = 'bear';
    wwi = 1 - (s - BULL_BLOCKS) / BEAR_BLOCKS;
  }

  const clampedWwi = Math.max(0, Math.min(1, Number(wwi.toFixed(6))));
  const cycleStartBottom = cycleNumber * CYCLE_BLOCKS - HALF_BULL_BLOCKS;
  const cycleHalving = cycleNumber * CYCLE_BLOCKS;
  const cyclePeak = cycleHalving + HALF_BULL_BLOCKS;
  const cycleEndBottom = cyclePeak + BEAR_BLOCKS;

  let nextMilestone;
  if (h < cycleHalving) {
    nextMilestone = { type: 'halving', label: `第 ${cycleNumber} 次減半 (WWI = 0.50)`, height: cycleHalving };
  } else if (h < cyclePeak) {
    nextMilestone = { type: 'peak', label: `第 ${cycleNumber} 輪理論牛頂 (WWI = 1.00)`, height: cyclePeak };
  } else {
    nextMilestone = { type: 'bottom', label: `第 ${cycleNumber} 輪理論熊底 (WWI = 0.00)`, height: cycleEndBottom };
  }

  const blocksToNextMilestone = Math.max(0, nextMilestone.height - h);
  const estDaysToNextMilestone = Number((blocksToNextMilestone / BLOCKS_PER_DAY).toFixed(1));
  const estNextMilestoneMs = heightToTimestampMs(nextMilestone.height, liveAnchor);
  const blockTsMs = heightToTimestampMs(h, liveAnchor);

  return {
    blockHeight: h,
    cycleNumber,
    phaseOffset: s,
    phase,
    phaseLabel: phase === 'bull' ? '牛市段（3/4 週期 · 每塊 +1/157,500）' : '熊市段（1/4 週期 · 每塊 -1/52,500）',
    wwi: clampedWwi,
    wwiPct: Number((clampedWwi * 100).toFixed(2)),
    colorHex: getWwiColor(clampedWwi),
    zone: getWolfyTacticalZone(clampedWwi, phase),
    milestones: {
      cycleStartBottom,
      cycleHalving,
      cyclePeak,
      cycleEndBottom,
    },
    nextMilestone,
    blocksToNextMilestone,
    estDaysToNextMilestone,
    estNextMilestoneMs,
    estNextMilestoneDate: new Date(estNextMilestoneMs).toISOString().slice(0, 10),
    blockTsMs,
    blockDateStr: new Date(blockTsMs).toISOString().slice(0, 10),
  };
}

/**
 * Merges 2011–2017 historical BTC/USD OHLC + live weekly candles mapped strictly onto Block-Height X-axis,
 * plus forward deterministic WWI curve projection through Cycle 5 Bear Bottom (1,181,250).
 */
export function buildWolfyChartSeries(
  liveWeeklyCandles = [],
  liveAnchor = null,
  liveSpotPrice = null
) {
  const safeTipHeight =
    Number(liveAnchor?.height) > 0
      ? Math.floor(Number(liveAnchor.height))
      : estimateFallbackTipHeight();
  const resolvedAnchor = liveAnchor || { height: safeTipHeight, tsMs: Date.now() };

  const rawLive = Array.isArray(liveWeeklyCandles)
    ? liveWeeklyCandles
        .filter(
          (c) =>
            Number.isFinite(Number(c?.ts)) &&
            Number(c?.close) > 0 &&
            Number(c?.high) > 0 &&
            Number(c?.low) > 0
        )
        .map((c) => ({
          ts: Number(c.ts),
          open: Number(c.open) || Number(c.close),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          isSeed: false,
        }))
    : [];

  const firstLiveTs = rawLive.length > 0 ? rawLive[0].ts : Infinity;
  const seedCandles = EARLY_BTC_OHLC.filter((c) => c.ts < firstLiveTs).map((c) => ({
    ...c,
    isSeed: true,
  }));

  const combined = [...seedCandles, ...rawLive].sort((a, b) => a.ts - b.ts);
  const pricePoints = [];

  for (const c of combined) {
    const h = Math.min(safeTipHeight, Math.max(0, timestampMsToHeight(c.ts, resolvedAnchor)));
    const wave = computeWolfyWave(h, resolvedAnchor);
    pricePoints.push({
      height: h,
      ts: c.ts,
      dateStr: new Date(c.ts).toISOString().slice(0, 10),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      wwi: wave.wwi,
      phase: wave.phase,
      colorHex: wave.colorHex,
      isSeed: Boolean(c.isSeed),
      isFuture: false,
    });
  }

  const spotNum = Number(liveSpotPrice);
  if (Number.isFinite(spotNum) && spotNum > 0) {
    const tipWave = computeWolfyWave(safeTipHeight, resolvedAnchor);
    const lastPt = pricePoints[pricePoints.length - 1];
    if (lastPt && Math.abs(lastPt.height - safeTipHeight) < 300) {
      lastPt.height = safeTipHeight;
      lastPt.close = spotNum;
      lastPt.high = Math.max(lastPt.high, spotNum);
      lastPt.low = Math.min(lastPt.low, spotNum);
      lastPt.wwi = tipWave.wwi;
      lastPt.phase = tipWave.phase;
      lastPt.colorHex = tipWave.colorHex;
      lastPt.dateStr = tipWave.blockDateStr;
    } else {
      pricePoints.push({
        height: safeTipHeight,
        ts: resolvedAnchor.tsMs,
        dateStr: tipWave.blockDateStr,
        open: spotNum,
        high: spotNum,
        low: spotNum,
        close: spotNum,
        wwi: tipWave.wwi,
        phase: tipWave.phase,
        colorHex: tipWave.colorHex,
        isSeed: false,
        isFuture: false,
      });
    }
  }

  // Build continuous sawtooth WWI polyline (105,000 -> 1,181,250) passing cleanly through exact Cycle Peaks & Bottoms
  const startHeight = pricePoints.length > 0 ? Math.min(105000, pricePoints[0].height) : 105000;
  const endProjectionHeight = 1181250; // Cycle 5 Bear Bottom (~2030)
  const keyHeights = new Set([startHeight, safeTipHeight, endProjectionHeight]);
  for (let k = 0; k <= 6; k += 1) {
    const halving = k * CYCLE_BLOCKS;
    const peak = halving + HALF_BULL_BLOCKS;
    const bottom = halving - HALF_BULL_BLOCKS;
    for (const mh of [bottom, halving, peak]) {
      if (mh >= startHeight && mh <= endProjectionHeight) keyHeights.add(mh);
    }
  }
  for (let h = Math.ceil(startHeight / 4000) * 4000; h <= endProjectionHeight; h += 4000) {
    keyHeights.add(h);
  }

  const wwiCurve = [...keyHeights]
    .sort((a, b) => a - b)
    .map((h) => {
      const w = computeWolfyWave(h, resolvedAnchor);
      return {
        height: h,
        wwi: w.wwi,
        phase: w.phase,
        colorHex: w.colorHex,
        dateStr: w.blockDateStr,
        isFuture: h > safeTipHeight,
      };
    });

  return {
    tipHeight: safeTipHeight,
    startHeight,
    endProjectionHeight,
    pricePoints,
    wwiCurve,
  };
}
