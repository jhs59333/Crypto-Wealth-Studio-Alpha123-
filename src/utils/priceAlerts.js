import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from './portfolioStore.js';

export const ALERT_CONFIG_KEY = 'cws_v17_alert_config';
export const ALERT_HISTORY_KEY = 'cws_v17_alert_history';
export const ALERT_COOLDOWNS_KEY = 'cws_v17_alert_cooldowns';
export const ALERT_HISTORY_UPDATED_EVENT = 'cws-alert-history-updated';

const LIVE_PRICE_SOURCES = new Set(['ws', 'rest', 'okx-rest']);
const VALID_SYMBOLS = new Set(['BTC', 'ETH', 'ADA', 'ONDO', 'HBAR', 'LINK']);
const VALID_CONDITIONS = new Set(['below', 'above', 'pctUp', 'pctDown']);

let cachedPortfolio = null;
if (typeof window !== 'undefined') {
  window.addEventListener(PORTFOLIO_UPDATED_EVENT, (evt) => {
    cachedPortfolio = evt?.detail || readPortfolioState();
  });
  window.addEventListener('cws-cloud-sync-applied', () => {
    cachedPortfolio = null;
  });
}

function getPortfolioSnapshot() {
  if (!cachedPortfolio) {
    cachedPortfolio = readPortfolioState();
  }
  return cachedPortfolio;
}

export function createDefaultAlertConfig() {
  return {
    enabled: false,
    browserNotify: true,
    soundEnabled: true,
    webhookUrl: '',
    useProxy: true,
    cooldownMinutes: 15,
    customRules: [],
    alphaAirdropEnabled: true,
    alphaOnlyConfirmedAirdrops: false,
    alphaPollMinutes: 1,
  };
}

function normalizeCustomRules(rawRules) {
  if (!Array.isArray(rawRules)) return [];
  return rawRules
    .filter((r) => r && typeof r === 'object')
    .map((r, idx) => {
      const symbol = String(r.symbol || 'BTC').toUpperCase();
      const condition = VALID_CONDITIONS.has(r.condition) ? r.condition : 'below';
      const target = Number(r.target);
      return {
        id: typeof r.id === 'string' && r.id ? r.id : `rule-${Date.now()}-${idx}`,
        symbol: VALID_SYMBOLS.has(symbol) ? symbol : 'BTC',
        condition,
        target: Number.isFinite(target) && target > 0 ? target : 0,
        enabled: r.enabled !== false,
        note: typeof r.note === 'string' ? r.note.trim() : '',
      };
    })
    .filter((r) => r.target > 0)
    .slice(0, 30);
}

export function readAlertConfig() {
  const defaults = createDefaultAlertConfig();
  try {
    const raw = localStorage.getItem(ALERT_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const pollMins = Number(parsed.alphaPollMinutes);
    return {
      enabled: Boolean(parsed.enabled),
      browserNotify: parsed.browserNotify !== false,
      soundEnabled: parsed.soundEnabled !== false,
      webhookUrl: typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : '',
      useProxy: parsed.useProxy !== false,
      cooldownMinutes:
        Number.isFinite(Number(parsed.cooldownMinutes)) && Number(parsed.cooldownMinutes) >= 1
          ? Number(parsed.cooldownMinutes)
          : defaults.cooldownMinutes,
      customRules: normalizeCustomRules(parsed.customRules),
      alphaAirdropEnabled: parsed.alphaAirdropEnabled !== false,
      alphaOnlyConfirmedAirdrops: Boolean(parsed.alphaOnlyConfirmedAirdrops),
      alphaPollMinutes:
        Number.isFinite(pollMins) && pollMins >= 1
          ? Math.min(30, Math.round(pollMins))
          : defaults.alphaPollMinutes,
    };
  } catch {
    return defaults;
  }
}

export function saveAlertConfig(next) {
  const pollMins = Number(next?.alphaPollMinutes);
  const normalized = {
    enabled: Boolean(next?.enabled),
    browserNotify: next?.browserNotify !== false,
    soundEnabled: next?.soundEnabled !== false,
    webhookUrl: typeof next?.webhookUrl === 'string' ? next.webhookUrl.trim() : '',
    useProxy: next?.useProxy !== false,
    cooldownMinutes:
      Number.isFinite(Number(next?.cooldownMinutes)) && Number(next?.cooldownMinutes) >= 1
        ? Number(next.cooldownMinutes)
        : 15,
    customRules: normalizeCustomRules(next?.customRules),
    alphaAirdropEnabled: next?.alphaAirdropEnabled !== false,
    alphaOnlyConfirmedAirdrops: Boolean(next?.alphaOnlyConfirmedAirdrops),
    alphaPollMinutes:
      Number.isFinite(pollMins) && pollMins >= 1 ? Math.min(30, Math.round(pollMins)) : 1,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ALERT_CONFIG_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore storage quota/privacy errors
  }
  return normalized;
}

export function readAlertHistory() {
  try {
    const raw = localStorage.getItem(ALERT_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function appendAlertHistory(items) {
  if (!Array.isArray(items) || items.length === 0) return readAlertHistory();
  const prev = readAlertHistory();
  const nowIso = new Date().toISOString();
  const added = items.map((it) => ({
    id: `${it.key || 'alert'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    key: it.key || 'alert',
    title: it.title || '',
    body: it.body || '',
    triggeredAt: nowIso,
  }));
  const next = [...added, ...prev].slice(0, 50);
  try {
    localStorage.setItem(ALERT_HISTORY_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ALERT_HISTORY_UPDATED_EVENT, { detail: next }));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearAlertHistory() {
  try {
    localStorage.removeItem(ALERT_HISTORY_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ALERT_HISTORY_UPDATED_EVENT, { detail: [] }));
    }
  } catch {
    // ignore
  }
  return [];
}

export async function requestBrowserNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
}

let sharedAudioCtx = null;

export function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export async function postWebhookMessage(webhookUrl, title, body, useProxy = true) {
  if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) {
    return { webhookAttempted: false, webhookOk: true, webhookStatus: null, webhookError: '' };
  }

  if (useProxy) {
    try {
      const proxyRes = await fetch('/api/send-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl, title, body }),
        signal: AbortSignal.timeout(6000),
      });
      const ct = proxyRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const json = await proxyRes.json().catch(() => ({}));
        if (proxyRes.ok && json?.ok) {
          return { webhookAttempted: true, webhookOk: true, webhookStatus: proxyRes.status, webhookError: '' };
        }
        return {
          webhookAttempted: true,
          webhookOk: false,
          webhookStatus: proxyRes.status,
          webhookError: json?.error || `Proxy HTTP ${proxyRes.status}`,
        };
      }
    } catch {
      // fall through to direct fetch when local Vite dev lacks /api/send-alert
    }
  }

  const message = `**${title}**\n${body}`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message, text: `${title} - ${body}` }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return {
        webhookAttempted: true,
        webhookOk: false,
        webhookStatus: res.status,
        webhookError: `HTTP ${res.status}`,
      };
    }
    return { webhookAttempted: true, webhookOk: true, webhookStatus: res.status, webhookError: '' };
  } catch (err) {
    return {
      webhookAttempted: true,
      webhookOk: false,
      webhookStatus: null,
      webhookError: err?.message || '網路或 CORS 錯誤',
    };
  }
}

export async function sendAlertNotification({ title, body, config, skipSound = false, skipWebhook = false }) {
  if (config?.soundEnabled && !skipSound) {
    playAlertBeep();
  }
  if (
    config?.browserNotify &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(title, { body });
    } catch {
      // ignore notification construction errors
    }
  }
  if (!skipWebhook && config?.webhookUrl && /^https?:\/\//i.test(config.webhookUrl)) {
    return postWebhookMessage(config.webhookUrl, title, body, config?.useProxy !== false);
  }
  return { webhookAttempted: false, webhookOk: true, webhookStatus: null, webhookError: '' };
}

let lastTriggeredMem = {};

function readAlertCooldowns() {
  try {
    if (typeof localStorage === 'undefined') return lastTriggeredMem;
    const raw = localStorage.getItem(ALERT_COOLDOWNS_KEY);
    if (!raw) return lastTriggeredMem;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const merged = { ...parsed };
      for (const [key, val] of Object.entries(lastTriggeredMem)) {
        const memTs = Number(val || 0);
        const storedTs = Number(merged[key] || 0);
        if (memTs > storedTs) {
          merged[key] = memTs;
        }
      }
      lastTriggeredMem = merged;
    }
  } catch {
    // ignore
  }
  return lastTriggeredMem;
}

function writeAlertCooldowns(map) {
  lastTriggeredMem = map;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ALERT_COOLDOWNS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

export function resetAlertCooldowns() {
  lastTriggeredMem = {};
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ALERT_COOLDOWNS_KEY);
    }
  } catch {
    // ignore
  }
}

export function evaluatePriceAlerts(prices, config) {
  if (!config?.enabled || !prices) return [];
  const nowMs = Date.now();
  const cooldownMs = (config.cooldownMinutes || 15) * 60 * 1000;
  const triggered = [];
  const cooldowns = { ...readAlertCooldowns() };
  let cooldownDirty = false;

  const checkTrigger = (key, title, body) => {
    if (cooldowns[key] && nowMs - cooldowns[key] < cooldownMs) return;
    cooldowns[key] = nowMs;
    cooldownDirty = true;
    triggered.push({ key, title, body });
  };

  const portfolio = getPortfolioSnapshot();
  const thresholds = portfolio.corridorThresholds || {};

  for (const sym of ['BTC', 'ETH']) {
    const quote = prices[sym];
    if (!quote || !LIVE_PRICE_SOURCES.has(quote.source)) continue;
    const live = quote.price;
    const cfg = thresholds[sym];
    if (!Number.isFinite(live) || !cfg) continue;
    if (live <= cfg.low) {
      checkTrigger(
        `corridor-low-${sym}`,
        `🚨 ${sym} 觸及深水接針線 ($${cfg.low.toLocaleString('en-US')})`,
        `${sym} 現價 $${live.toLocaleString('en-US')} 已進入 ${cfg.lowLabel} 區間！`
      );
    } else if (live >= cfg.high) {
      checkTrigger(
        `corridor-high-${sym}`,
        `⚡ ${sym} 突破右側止踏空線 ($${cfg.high.toLocaleString('en-US')})`,
        `${sym} 現價 $${live.toLocaleString('en-US')} 已觸及 ${cfg.highLabel}！`
      );
    }
  }

  const orders = Array.isArray(portfolio.deepWaterOrders) ? portfolio.deepWaterOrders : [];
  for (const order of orders) {
    if (portfolio.realFilledOrderIds?.[order.id]) continue;
    const quote = prices[order.symbol];
    if (!quote || !LIVE_PRICE_SOURCES.has(quote.source)) continue;
    const live = quote.price;
    if (!Number.isFinite(live) || live <= 0) continue;
    if (live <= order.limitPrice) {
      checkTrigger(
        `order-${order.id}`,
        `🎯 深水掛單到價：${order.label}`,
        `${order.symbol} 現價 $${live.toLocaleString('en-US')} <= 掛單價 $${order.limitPrice.toLocaleString('en-US')}（${order.qty} 顆）`
      );
    }
  }

  const customRules = Array.isArray(config.customRules) ? config.customRules : [];
  for (const rule of customRules) {
    if (!rule?.enabled) continue;
    const quote = prices[rule.symbol];
    if (!quote || !LIVE_PRICE_SOURCES.has(quote.source)) continue;
    const live = Number(quote.price);
    const chg = Number(quote.change24h);
    const noteSuffix = rule.note ? `（${rule.note}）` : '';

    if (rule.condition === 'below' && Number.isFinite(live) && live <= rule.target) {
      checkTrigger(
        `custom-${rule.id}`,
        `📉 自訂低價警報：${rule.symbol} <= $${rule.target.toLocaleString('en-US')}`,
        `${rule.symbol} 現價 $${live.toLocaleString('en-US')}${noteSuffix}`
      );
    } else if (rule.condition === 'above' && Number.isFinite(live) && live >= rule.target) {
      checkTrigger(
        `custom-${rule.id}`,
        `📈 自訂高價警報：${rule.symbol} >= $${rule.target.toLocaleString('en-US')}`,
        `${rule.symbol} 現價 $${live.toLocaleString('en-US')}${noteSuffix}`
      );
    } else if (rule.condition === 'pctUp' && Number.isFinite(chg) && chg >= rule.target) {
      checkTrigger(
        `custom-${rule.id}`,
        `🚀 24h 急漲警報：${rule.symbol} +${chg.toFixed(2)}%`,
        `${rule.symbol} 現價 $${live.toLocaleString('en-US')}，超過 +${rule.target}%${noteSuffix}`
      );
      } else if (rule.condition === 'pctDown' && Number.isFinite(chg) && chg <= -Math.abs(rule.target)) {
      checkTrigger(
        `custom-${rule.id}`,
        `🩸 24h 急跌警報：${rule.symbol} ${chg.toFixed(2)}%`,
        `${rule.symbol} 現價 $${live.toLocaleString('en-US')}，跌破 -${Math.abs(rule.target)}%${noteSuffix}`
      );
    }
  }

  // Evaluate Take-Profit Ladder targets across holdings
  const tpPlans = portfolio.takeProfitPlans || {};
  for (const sym of Object.keys(tpPlans)) {
    const held = Number(portfolio.positions?.[sym]?.held || 0);
    if (!Number.isFinite(held) || held <= 0) continue;
    const quote = prices[sym];
    if (!quote || !LIVE_PRICE_SOURCES.has(quote.source)) continue;
    const live = Number(quote.price);
    if (!Number.isFinite(live) || live <= 0) continue;
    const tranches = Array.isArray(tpPlans[sym]) ? tpPlans[sym] : [];
    for (const tranche of tranches) {
      if (!tranche || tranche.status === 'executed') continue;
      if (!(tranche.targetPrice > 0) || !(tranche.sellPct > 0)) continue;
      if (live >= tranche.targetPrice) {
        checkTrigger(
          `tp-${sym}-${tranche.id}`,
          `💰 止盈梯隊到價：${sym} ${tranche.label || '目標檔位'}`,
          `${sym} 現價 $${live.toLocaleString('en-US')} >= 目標 $${Number(tranche.targetPrice).toLocaleString('en-US')}（建議賣出 ${tranche.sellPct}%）`
        );
      }
    }
  }

  if (triggered.length > 0) {
    if (cooldownDirty) {
      writeAlertCooldowns(cooldowns);
    }
    appendAlertHistory(triggered);
    if (config?.soundEnabled) {
      playAlertBeep();
    }
    for (const item of triggered) {
      sendAlertNotification({
        title: item.title,
        body: item.body,
        config,
        skipSound: true,
        skipWebhook: true,
      });
    }
    if (config?.webhookUrl && /^https?:\/\//i.test(config.webhookUrl)) {
      const dispatchTitle =
        triggered.length === 1
          ? triggered[0].title
          : `🔔 同時觸發 ${triggered.length} 筆價格預警`;
      const dispatchBody =
        triggered.length === 1
          ? triggered[0].body
          : triggered.map((t) => `• ${t.title}：${t.body}`).join('\n');
      Promise.resolve(
        postWebhookMessage(
          config.webhookUrl,
          dispatchTitle,
          dispatchBody,
          config?.useProxy !== false
        )
      )
        .then((res) => {
          if (res && res.webhookAttempted && !res.webhookOk) {
            appendAlertHistory([
              {
                key: `webhook-err-${nowMs}`,
                title: '⚠️ Webhook 推播失敗',
                body: `${res.webhookError || '未知錯誤'}（原提醒：${dispatchTitle}）`,
              },
            ]);
          }
        })
        .catch(() => {});
    }
  }
  return triggered;
}
