import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';

test('1. ModalShell avoids onClose effect churn, manages nested modal stack & renders tabIndex=-1', async () => {
  const primitivesSrc = fs.readFileSync(path.resolve('src/components/ui/Primitives.jsx'), 'utf8');
  assert.ok(primitivesSrc.includes('onCloseRef'), 'ModalShell must stabilize onClose with a ref');
  assert.ok(primitivesSrc.includes('}, [isOpen]);'), 'ModalShell effect must depend only on [isOpen]');
  assert.equal(primitivesSrc.includes('}, [isOpen, onClose]);'), false, 'onClose must not trigger effect cleanup');
  assert.ok(primitivesSrc.includes('openModalStack'), 'ModalShell must track nested modals via a stack');
  assert.ok(primitivesSrc.includes('savedBodyOverflow'), 'ModalShell must restore body overflow only when stack empties');
  assert.ok(primitivesSrc.includes('tabIndex={-1}'), 'ModalShell dialog must be programmatically focusable');

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/ui/Primitives.jsx');
    assert.equal(
      renderToStaticMarkup(React.createElement(mod.ModalShell, { isOpen: false, ariaLabel: 'closed' }, 'hi')),
      ''
    );
    const openHtml = renderToStaticMarkup(
      React.createElement(mod.ModalShell, { isOpen: true, ariaLabel: 'open-dialog' }, React.createElement('p', null, 'body'))
    );
    assert.ok(openHtml.includes('role="dialog"'));
    assert.ok(openHtml.includes('aria-modal="true"'));
    assert.ok(openHtml.includes('tabindex="-1"'));

    const confirmHtml = renderToStaticMarkup(
      React.createElement(mod.ConfirmDialog, {
        isOpen: true,
        title: '確認刪除',
        message: '確定嗎？',
        confirmLabel: '確定',
        cancelLabel: '取消',
        tone: 'danger',
      })
    );
    assert.ok(confirmHtml.includes('確認刪除'));
    assert.ok(confirmHtml.includes('確定嗎？'));
  } finally {
    await vite.close();
  }
});

test('2. Countdown badges pause 1s intervals when document is hidden', () => {
  const headerSrc = fs.readFileSync(path.resolve('src/components/HeaderAndRadar.jsx'), 'utf8');
  const badgeSrc = fs.readFileSync(path.resolve('src/components/DualInvestCountdownBadge.jsx'), 'utf8');
  assert.ok(headerSrc.includes("document.visibilityState === 'hidden'"), 'MacroCountdownChip must pause when hidden');
  assert.ok(headerSrc.includes("visibilitychange"), 'MacroCountdownChip must refresh on visibilitychange');
  assert.ok(badgeSrc.includes("document.visibilityState === 'hidden'"), 'DualInvestCountdownBadge must pause when hidden');
  assert.ok(badgeSrc.includes("visibilitychange"), 'DualInvestCountdownBadge must refresh on visibilitychange');
});
