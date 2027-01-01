import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const ALLOW_SKIP_NO_BROWSER = process.argv.includes('--allow-skip-no-browser');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function findBrowserExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const winCandidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of winCandidates) {
    if (fs.existsSync(p)) return p;
  }
  const unixBins = ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const bin of unixBins) {
    const res = spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], {
      encoding: 'utf8',
    });
    if (res.status === 0 && res.stdout.trim()) {
      const first = res.stdout.trim().split(/\r?\n/)[0].trim();
      if (first && fs.existsSync(first)) return first;
    }
  }
  return null;
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      if (rawUrl.startsWith('/api/')) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, offlineSmoke: true }));
        return;
      }

      const relPath = rawUrl === '/' ? 'index.html' : rawUrl.replace(/^\/+/, '');
      let filePath = path.resolve(rootDir, relPath);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function launchHeadlessBrowser(exePath, userDataDir) {
  return new Promise((resolve, reject) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--disable-sync',
      '--no-first-run',
      '--mute-audio',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ];
    const proc = spawn(exePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderrBuf = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Timed out waiting for DevTools WebSocket URL. stderr:\n${stderrBuf}`));
    }, 15000);

    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk;
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ proc, browserWsUrl: match[1] });
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early (code ${code}). stderr:\n${stderrBuf}`));
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (ev) => reject(ev.error || new Error('WebSocket error')), {
        once: true,
      });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  async send(method, params = {}, sessionId = undefined) {
    await this.ready;
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function assert(cond, msg) {
  if (!cond) throw new Error(`E2E FAIL: ${msg}`);
}

async function run() {
  assert(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html missing — run npm run build first');

  const exePath = findBrowserExecutable();
  if (!exePath) {
    if (ALLOW_SKIP_NO_BROWSER) {
      console.log('ℹ️  No Chrome/Chromium/Edge binary found; skipping E2E smoke (--allow-skip-no-browser).');
      return;
    }
    throw new Error('No Chrome/Chromium/Edge binary found. Set CHROME_PATH or pass --allow-skip-no-browser.');
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cws-e2e-'));
  const { server, url } = await startStaticServer(DIST_DIR);
  let proc = null;
  let cdp = null;
  const pageErrors = [];

  try {
    const launched = await launchHeadlessBrowser(exePath, userDataDir);
    proc = launched.proc;
    cdp = new CdpClient(launched.browserWsUrl);
    await cdp.ready;

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    cdp.on('Runtime.exceptionThrown', (params) => {
      const desc = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || 'Uncaught exception';
      pageErrors.push(desc);
    });

    const evalJs = async (expression) => {
      const res = await cdp.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId
      );
      if (res.exceptionDetails) {
        throw new Error(`JS eval error: ${res.exceptionDetails.text}`);
      }
      return res.result?.value;
    };

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    // Block external APIs inside smoke so offline runs never hang or emit CORS errors
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send(
      'Network.setBlockedURLs',
      {
        urls: [
          '*://api.binance.com/*',
          '*://api1.binance.com/*',
          '*://data-api.binance.vision/*',
          '*://stream.binance.com/*',
          '*://www.okx.com/*',
          '*://api.coingecko.com/*',
          '*://api.llama.fi/*',
          '*://api.fiscaldata.treasury.gov/*',
          '*://api.github.com/*',
          '*://api.alternative.me/*',
          '*://fonts.googleapis.com/*',
          '*://fonts.gstatic.com/*',
        ],
      },
      sessionId
    );

    await cdp.send('Page.navigate', { url }, sessionId);

    // Wait for #root to hydrate
    let hydrated = false;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const len = await evalJs('document.getElementById("root")?.innerText?.trim().length || 0');
      if (len > 100) {
        hydrated = true;
        break;
      }
    }
    assert(hydrated, 'App failed to hydrate #root within 10s');

    const hasH1 = await evalJs('Boolean(document.querySelector("h1"))');
    assert(hasH1, 'Missing <h1> heading on desktop boot');

    const clickButtonByText = async (text) => {
      const ok = await evalJs(`(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const target = btns.find((b) => (b.innerText || '').trim().includes(${JSON.stringify(text)}) && b.offsetParent !== null);
        if (!target) return false;
        target.click();
        return true;
      })()`);
      assert(ok, `Could not find visible button containing "${text}"`);
      await sleep(600);
    };

    // 1. Switch across all 6 tabs
    for (const tabLabel of ['總覽', '16:00 雙幣', '資產止盈', 'Alpha 空投', '市場總經', '幣圈熱點']) {
      await clickButtonByText(tabLabel);
      const mainLen = await evalJs('document.querySelector("main")?.innerText?.trim().length || 0');
      assert(mainLen > 50, `Tab "${tabLabel}" rendered empty content`);
      console.log(`  ✓ Tab switched: ${tabLabel} (${mainLen} chars)`);
    }

    // 2. Test 5Y track SlideOverDrawer on 幣圈熱點 (if rendered)
    const openedTrackDrawer = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.innerText || '').includes('查看推薦佈局詳情') && b.offsetParent !== null
      );
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (openedTrackDrawer) {
      await sleep(300);
      const hasDialog = await evalJs('Boolean(document.querySelector("[role=dialog]"))');
      assert(hasDialog, '5Y Track SlideOverDrawer did not open');
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }, sessionId);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' }, sessionId);
      await sleep(250);
      const stillOpen = await evalJs('Boolean(document.querySelector("[role=dialog]"))');
      assert(!stillOpen, '5Y Track SlideOverDrawer did not close on Escape');
      console.log('  ✓ 5Y track SlideOverDrawer open & Escape close verified');
    } else {
      console.log('  ⚠ 5Y track drawer trigger not visible (skipped in offline mode)');
    }

    // 2b. Verify 巨鯨流向 sub-tab inside 幣圈熱點 renders non-empty content
    await clickButtonByText('巨鯨流向');
    const whaleLen = await evalJs('document.querySelector("main")?.innerText?.trim().length || 0');
    assert(whaleLen > 80, `巨鯨流向 sub-tab rendered empty content (${whaleLen} chars)`);
    console.log(`  ✓ 巨鯨流向 sub-tab rendered (${whaleLen} chars)`);

    // 3. Return to 總覽 and test Zero Audit WealthLoopDrawer
    await clickButtonByText('總覽');
    await sleep(300);
    const openedWealthDrawer = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const t = (b.innerText || '').trim();
        return (t.includes('Zero Audit') || t.includes('P0 紅線警報')) && b.offsetParent !== null;
      });
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert(openedWealthDrawer, 'Zero Audit pill button not found on 總覽');
    await sleep(300);
    const hasWealthDialog = await evalJs('Boolean(document.querySelector("[role=dialog]") && document.querySelector("[role=dialog]").innerText.includes("Wealth Operating Loop"))');
    assert(hasWealthDialog, 'WealthLoopDrawer did not open with Wealth Operating Loop content');
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' }, sessionId);
    await sleep(250);
    assert(!(await evalJs('Boolean(document.querySelector("[role=dialog]"))')), 'WealthLoopDrawer did not close on Escape');
    console.log('  ✓ WealthLoopDrawer open & Escape close verified');

    // 4. Theme toggle check (cyber <-> paper)
    const initialTheme = await evalJs('document.documentElement.dataset.theme || "cyber"');
    const toggledThemeBtn = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const label = (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '');
        return /護眼|暗色|亮色|主題/.test(label) && b.offsetParent !== null;
      });
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert(toggledThemeBtn, 'Theme toggle button not found');
    await sleep(250);
    const nextTheme = await evalJs('document.documentElement.dataset.theme || "cyber"');
    assert(nextTheme !== initialTheme, `Theme did not toggle (${initialTheme} -> ${nextTheme})`);
    console.log(`  ✓ Theme toggled: ${initialTheme} -> ${nextTheme}`);

    // Toggle theme back
    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const label = (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '');
        return /護眼|暗色|亮色|主題/.test(label) && b.offsetParent !== null;
      });
      btn?.click();
    })()`);
    await sleep(200);

    // 5. Privacy Mode zero-leak check
    const privacyBtnOk = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const txt = (b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '');
        return txt.includes('隱私') && b.offsetParent !== null;
      });
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert(privacyBtnOk, 'Privacy mode toggle button not found');
    await sleep(300);
    const bodyTextMasked = await evalJs('document.body.innerText');
    assert(bodyTextMasked.includes('•••••'), 'Privacy mode did not mask monetary values with •••••');
    assert(!bodyTextMasked.includes('1,399.06'), 'Privacy mode leaked baseline USDT balance 1,399.06');
    console.log('  ✓ Privacy mode zero-leak verified');
    // Restore privacy OFF
    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const txt = (b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '');
        return txt.includes('隱私') && b.offsetParent !== null;
      });
      btn?.click();
    })()`);
    await sleep(200);

    // 6. Mobile 390x844 zero horizontal overflow across key tabs
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      sessionId
    );
    await sleep(400);
    for (const mobileTab of ['總覽', '16:00 雙幣', '幣圈熱點']) {
      await evalJs(`(() => {
        const btns = Array.from(document.querySelectorAll('nav button, button'));
        const short = ${JSON.stringify(mobileTab === '16:00 雙幣' ? '雙幣' : mobileTab === '幣圈熱點' ? '熱點' : mobileTab)};
        const target = btns.find((b) => {
          const t = (b.innerText || '').trim();
          return (t === ${JSON.stringify(mobileTab)} || t === short) && b.offsetParent !== null;
        });
        target?.click();
      })()`);
      await sleep(500);
      const dims = await evalJs('({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })');
      assert(
        dims.scrollW <= dims.innerW + 2,
        `Mobile horizontal overflow on "${mobileTab}": scrollWidth=${dims.scrollW} > innerWidth=${dims.innerW}`
      );
      console.log(`  ✓ Mobile 390px no overflow on ${mobileTab} (${dims.scrollW}/${dims.innerW})`);
    }

    assert(pageErrors.length === 0, `Uncaught runtime exceptions:\n${pageErrors.join('\n')}`);
    console.log('✅ All headless E2E smoke assertions passed (0 uncaught errors).');
  } finally {
    cdp?.close();
    if (proc && !proc.killed) {
      proc.kill('SIGKILL');
    }
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors on Windows
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
