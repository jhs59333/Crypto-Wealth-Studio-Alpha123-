const ALLOWED_WEBHOOK_RULES = [
  { host: 'discord.com', prefix: '/api/webhooks/' },
  { host: 'discordapp.com', prefix: '/api/webhooks/' },
  { host: 'hooks.slack.com', prefix: '/services/' },
  { host: 'api.telegram.org', prefix: '/bot' },
  { host: 'api.day.app', prefix: '/' },
];

export function validateRequestOrigin(req) {
  const originRaw = String(req?.headers?.origin || '').trim();
  const refererRaw = String(req?.headers?.referer || '').trim();
  const sourceHeader = originRaw || refererRaw;
  if (!sourceHeader) return { ok: true, reason: 'no-origin' };
  let parsed;
  try {
    parsed = new URL(sourceHeader);
  } catch {
    return { ok: false, error: 'Invalid Origin/Referer header' };
  }
  const srcHost = parsed.hostname.toLowerCase();
  if (srcHost === 'localhost' || srcHost === '127.0.0.1') {
    return { ok: true, host: srcHost };
  }
  const reqHostRaw = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim();
  const reqHost = reqHostRaw.split(',')[0].trim().split(':')[0].toLowerCase();
  if (reqHost && srcHost === reqHost) {
    return { ok: true, host: srcHost };
  }
  const normalizeAllowedHost = (entry) => {
    const trimmed = String(entry || '').trim();
    if (!trimmed) return '';
    try {
      return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname.toLowerCase();
    } catch {
      return trimmed.split('/')[0].split(':')[0].toLowerCase();
    }
  };
  const envAllowedHosts = new Set(
    [
      process.env.VERCEL_URL,
      ...String(process.env.ALLOWED_ALERT_ORIGINS || '').split(','),
    ]
      .map(normalizeAllowedHost)
      .filter(Boolean)
  );
  if (envAllowedHosts.has(srcHost)) {
    return { ok: true, host: srcHost };
  }
  return { ok: false, error: `Cross-origin request from "${srcHost}" is not allowed` };
}

export function validateAllowedWebhookUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) {
    return { ok: false, error: 'Missing webhookUrl' };
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, error: 'Invalid webhook URL format' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS webhooks are allowed' };
  }
  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, error: 'Webhook URL must not specify credentials or custom port' };
  }
  const hostname = parsed.hostname.toLowerCase();
  const rule = ALLOWED_WEBHOOK_RULES.find((r) => r.host === hostname);
  if (!rule) {
    return {
      ok: false,
      error: `Host "${hostname}" is not in allowlist (Discord / Slack / Telegram / Bark only)`,
    };
  }
  if (hostname === 'api.day.app') {
    if (!/^\/[^\s?#]+/.test(parsed.pathname) || parsed.pathname.length <= 1) {
      return { ok: false, error: 'Invalid Bark device path' };
    }
  } else if (
    !parsed.pathname.startsWith(rule.prefix) ||
    parsed.pathname.length <= rule.prefix.length
  ) {
    return {
      ok: false,
      error: `Path for "${hostname}" must start with ${rule.prefix}`,
    };
  }
  return { ok: true, hostname, url: parsed.toString() };
}

function buildWebhookPayload(hostname, title, body) {
  if (hostname === 'api.telegram.org') {
    return {
      text: `${title}\n${body}`,
      disable_web_page_preview: true,
    };
  }
  if (hostname === 'api.day.app') {
    return {
      title,
      body,
    };
  }
  return {
    content: `**${title}**\n${body}`,
    text: `${title} - ${body}`,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req?.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const originCheck = validateRequestOrigin(req);
  if (!originCheck.ok) {
    return res.status(403).json({ ok: false, error: originCheck.error });
  }

  let bodyObj = req.body;
  if (typeof bodyObj === 'string') {
    try {
      bodyObj = JSON.parse(bodyObj);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON body' });
    }
  }
  if (!bodyObj || typeof bodyObj !== 'object' || Array.isArray(bodyObj)) {
    return res.status(400).json({ ok: false, error: 'Invalid request body' });
  }

  const check = validateAllowedWebhookUrl(bodyObj.webhookUrl);
  if (!check.ok) {
    return res.status(400).json({ ok: false, error: check.error });
  }

  const title = (
    typeof bodyObj.title === 'string' && bodyObj.title.trim()
      ? bodyObj.title.trim()
      : 'Crypto Wealth Studio Alert'
  ).slice(0, 240);
  const body = (typeof bodyObj.body === 'string' ? bodyObj.body : '').slice(0, 1800);
  const payload = buildWebhookPayload(check.hostname, title, body);

  try {
    const upstream = await fetch(check.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
    });
    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return res.status(502).json({
        ok: false,
        status: upstream.status,
        error: `Upstream HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`,
      });
    }
    return res.status(200).json({ ok: true, status: upstream.status });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err?.message || 'Webhook proxy request failed',
    });
  }
}
