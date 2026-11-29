import { CORRIDOR_THRESHOLDS, PORTFOLIO_BASELINE } from '../data/marketSnapshot';
import { readPortfolioState } from './portfolioStore';

export const ALERT_CONFIG_KEY = 'cws_v17_alert_config';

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

export function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export async function sendAlertNotification({ title, body, config }) {
  if (config?.soundEnabled) {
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
  if (config?.webhookUrl && /^https?:\/\//i.test(config.webhookUrl)) {
    const message = `**${title}**\n${body}`;
    try {
      await fetch(config.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message, text: `${title} - ${body}` }),
      });
    } catch {
      // ignore webhook CORS/network errors
    }
  }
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
    const live = prices[sym]?.price;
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

  const portfolio = readPortfolioState();
  const orders = PORTFOLIO_BASELINE?.deepWaterOrders || [];
  for (const order of orders) {
    if (portfolio.realFilledOrderIds?.[order.id]) continue;
    const live = prices[order.symbol]?.price;
    if (!Number.isFinite(live) || live <= 0) continue;
    if (live <= order.limitPrice) {
      checkTrigger(
        `order-${order.id}`,
        `🎯 深水掛單到價：${order.label}`,
        `${order.symbol} 現價 $${live.toLocaleString('en-US')} <= 掛單價 $${order.limitPrice.toLocaleString('en-US')}（${order.qty} 顆）`
      );
    }
  }

  for (const item of triggered) {
    sendAlertNotification({ title: item.title, body: item.body, config });
  }
  return triggered;
}
