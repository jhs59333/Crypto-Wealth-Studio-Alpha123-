import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

function listFilesRecursive(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFilesRecursive(full));
    else if (ent.isFile() && /\.(jsx?|mjs|tsx?)$/.test(ent.name)) out.push(full);
  }
  return out;
}

function hexToRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  assert.match(clean, /^[0-9a-f]{6}$/i, `Expected 6-digit hex color, got: ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relLuminance(hex) {
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relLuminance(fgHex);
  const l2 = relLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseThemeVars(cssBlock) {
  const map = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(cssBlock)) !== null) {
    map[m[1]] = m[2].trim();
  }
  return map;
}

test('1. Zero native window.confirm() or window.alert() calls remain in src/components', () => {
  const files = listFilesRecursive(path.resolve('src/components'));
  const offenders = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    if (/window\.(confirm|alert)\s*\(/.test(src)) {
      offenders.push(path.relative(process.cwd(), file));
    }
  }
  assert.deepEqual(offenders, [], `Found native browser dialogs in: ${offenders.join(', ')}`);
});

test('2. WCAG 2.2 AA contrast (>= 4.5:1) passes for all text tokens across both themes & forced-colors', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(css.includes('@media (forced-colors: active)'), 'Missing Windows High Contrast forced-colors styles');

  const cyberMatch = css.match(/\[data-theme='cyber'\][\s\S]*?\{([\s\S]*?)\}/);
  const paperMatch = css.match(/\[data-theme='paper'\][\s\S]*?\{([\s\S]*?)\}/);
  assert.ok(cyberMatch && paperMatch, 'Both cyber and paper theme blocks must exist');

  const themes = [
    { name: 'cyber', vars: parseThemeVars(cyberMatch[1]) },
    { name: 'paper', vars: parseThemeVars(paperMatch[1]) },
  ];
  const bgTokens = ['--bg-panel', '--bg-card', '--bg-elevated'];
  const textTokens = ['--text-primary', '--text-secondary', '--text-muted'];

  for (const t of themes) {
    for (const bgKey of bgTokens) {
      for (const fgKey of textTokens) {
        const fg = t.vars[fgKey];
        const bg = t.vars[bgKey];
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${t.name} theme contrast failure: ${fgKey} (${fg}) on ${bgKey} (${bg}) = ${ratio.toFixed(2)}:1 (< 4.5:1)`
        );
      }
    }
  }
});

test('3. SegmentedTabs, IntradayRangeBar & StatusToast SSR semantics and edge safety', async () => {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const prim = await vite.ssrLoadModule('/src/components/ui/Primitives.jsx');

    const tabsHtml = renderToStaticMarkup(
      React.createElement(prim.SegmentedTabs, {
        ariaLabel: '檢視切換',
        value: 'b',
        onChange: () => {},
        items: [
          { id: 'a', label: '總覽' },
          { id: 'b', label: '進階', badge: 'NEW', count: 3 },
        ],
      })
    );
    assert.ok(tabsHtml.includes('role="tablist"'));
    assert.ok(tabsHtml.includes('aria-label="檢視切換"'));
    assert.ok(tabsHtml.includes('role="tab"'));
    assert.ok(tabsHtml.includes('aria-selected="true"'));
    assert.ok(tabsHtml.includes('aria-selected="false"'));
    assert.ok(tabsHtml.includes('tabindex="0"'));
    assert.ok(tabsHtml.includes('tabindex="-1"'));
    assert.equal(/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/is.test(tabsHtml), false);

    // IntradayRangeBar valid & invalid edge cases
    const rangeHtml = renderToStaticMarkup(
      React.createElement(prim.IntradayRangeBar, { low: 40000, high: 50000, current: 45000, decimals: 0 })
    );
    assert.ok(rangeHtml.includes('cws-range-track'));
    assert.ok(rangeHtml.includes('50%'));
    assert.ok(rangeHtml.includes('$40,000'));
    assert.ok(rangeHtml.includes('$50,000'));
    assert.equal(rangeHtml.includes('NaN'), false);

    assert.equal(
      renderToStaticMarkup(
        React.createElement(prim.IntradayRangeBar, { low: 100, high: 100, current: 100 })
      ),
      ''
    );
    assert.equal(
      renderToStaticMarkup(
        React.createElement(prim.IntradayRangeBar, { low: NaN, high: 200, current: 150 })
      ),
      ''
    );

    const toastHtml = renderToStaticMarkup(
      React.createElement(prim.StatusToast, { message: '已儲存變更', tone: 'pos', onDismiss: () => {} })
    );
    assert.ok(toastHtml.includes('role="status"'));
    assert.ok(toastHtml.includes('aria-live="polite"'));
    assert.ok(toastHtml.includes('aria-label="關閉提示"'));
    assert.ok(toastHtml.includes('已儲存變更'));
    assert.equal(renderToStaticMarkup(React.createElement(prim.StatusToast, { message: '' })), '');
  } finally {
    await vite.close();
  }
});

test('4. Unified ModalShell adoption, visible mobile h1, and App privacy shortcut / mobile indicator', () => {
  const modalConsumers = [
    'src/components/CloudSyncModal.jsx',
    'src/components/CsvReconcileModal.jsx',
    'src/components/CommandPaletteModal.jsx',
    'src/components/AlphaLedgerTab.jsx',
    'src/components/HeaderAndRadar.jsx',
  ];
  for (const rel of modalConsumers) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(src.includes('<ModalShell'), `${rel} must use unified ModalShell`);
  }

  const headerSrc = fs.readFileSync(path.resolve('src/components/HeaderAndRadar.jsx'), 'utf8');
  assert.equal(
    headerSrc.includes('hidden lg:flex items-center gap-2 shrink-0">\r\n              <h1'),
    false,
    'HeaderAndRadar h1 must remain visible on mobile viewports'
  );
  assert.ok(headerSrc.includes('aria-pressed={privacyMode}'));
  assert.ok(headerSrc.includes('aria-haspopup="dialog"'));

  const appSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes("key === 'p'"), 'App.jsx should bind Ctrl/Cmd+Shift+P privacy toggle');
  assert.ok(appSrc.includes('⌘⇧P'), 'Command palette should advertise ⌘⇧P shortcut');
  assert.ok(appSrc.includes('cws-nav-pill-indicator'), 'Mobile bottom nav should render active pill indicator');
});
