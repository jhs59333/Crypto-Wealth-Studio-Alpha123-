import { CORRIDOR_THRESHOLDS, PORTFOLIO_BASELINE } from '../data/marketSnapshot';
import { PORTFOLIO_UPDATED_EVENT, readPortfolioState } from './portfolioStore';

export const ALERT_CONFIG_KEY = 'cws_v17_alert_config';
const LIVE_PRICE_SOURCES = new Set(['ws', 'rest', 'okx-rest']);

let cachedPortfolio = null;
if (typeof window !== 'undefined') {
  window.addEventListener(PORTFOLIO_UPDATED_EVENT, (evt) => {
    cachedPortfolio = evt?.detail || readPortfolioState();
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
    cooldownMinutes: 15,
  };
}

export function readAlertConfig() {
  const defaults = createDefaultAlertConfig();
  try {
    const raw = localStorage.getItem(ALERT_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed.enabled),
      browserNotify: parsed.browserNotify !== false,
      soundEnabled: parsed.soundEnabled !== false,
      webhookUrl: typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : '',
      cooldownMinutes:
        Number.isFinite(Number(parsed.cooldownMinutes)) && Number(parsed.cooldownMinutes) >= 1
          ? Number(parsed.cooldownMinutes)
          : defaults.cooldownMinutes,
    };
  } catch {
    return defaults;
  }
}

export function saveAlertConfig(next) {
  const normalized = {
    enabled: Boolean(next?.enabled),
    browserNotify: next?.browserNotify !== false,
    soundEnabled: next?.soundEnabled !== false,
    webhookUrl: typeof next?.webhookUrl === 'string' ? next.webhookUrl.trim() : '',
    cooldownMinutes:
      Number.isFinite(Number(next?.cooldownMinutes)) && Number(next?.cooldownMinutes) >= 1
        ? Number(next.cooldownMinutes)
        : 15,
  };
  localStorage.setItem(ALERT_CONFIG_KEY, JSON.stringify(normalized));
  return normalized;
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

async function postWebhookMessage(webhookUrl, title, body) {
  if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) {
    return { webhookAttempted: false, webhookOk: true, webhookStatus: null, webhookError: '' };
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
    return postWebhookMessage(config.webhookUrl, title, body);
  }
  return { webhookAttempted: false, webhookOk: true, webhookStatus: null, webhookError: '' };
}

const lastTriggered = {};

export function evaluatePriceAlerts(prices, config) {
  if (!config?.enabled || !prices) return [];
  const nowMs = Date.now();
  const cooldownMs = (config.cooldownMinutes || 15) * 60 * 1000;
  const triggered = [];

  const checkTrigger = (key, title, body) => {
    if (lastTriggered[key] && nowMs - lastTriggered[key] < cooldownMs) return;
    lastTriggered[key] = nowMs;
    triggered.push({ key, title, body });
  };

  for (const sym of ['BTC', 'ETH']) {
    const quote = prices[sym];
    if (!quote || !LIVE_PRICE_SOURCES.has(quote.source)) continue;
    const live = quote.price;
    const cfg = CORRIDOR_THRESHOLDS?.[sym];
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

  const portfolio = getPortfolioSnapshot();
  const orders = PORTFOLIO_BASELINE?.deepWaterOrders || [];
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

  if (triggered.length > 0) {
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
      if (triggered.length === 1) {
        postWebhookMessage(config.webhookUrl, triggered[0].title, triggered[0].body);
      } else {
        postWebhookMessage(
          config.webhookUrl,
          `🔔 同時觸發 ${triggered.length} 筆價格預警`,
          triggered.map((t) => `• ${t.title}：${t.body}`).join('\n')
        );
      }
    }
  }
  return triggered;
}
