import {
  collectLiveTrackTokens,
  formatTaipeiMmDdHm,
} from '../src/utils/trackTokensEngine.js';

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');

  const method = req?.method ? String(req.method).toUpperCase() : 'GET';
  if (method === 'OPTIONS') {
    res.setHeader('Cache-Control', 'no-store');
    return typeof res.end === 'function' ? res.status(204).end() : res.status(204).json({});
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const isForce = String(req?.query?.force || '') === '1';
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY || '';
    const payload = await collectLiveTrackTokens({
      geminiApiKey,
      marketTimeoutMs: 3200,
      geminiTimeoutMs: 5200,
    });
    res.setHeader(
      'Cache-Control',
      isForce || payload.isFallback
        ? 'no-store'
        : 'public, max-age=0, s-maxage=1800, stale-while-revalidate=3600'
    );
    return res.status(200).json({
      ok: !payload.isFallback,
      ...payload,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      updatedAtMs: Date.now(),
      updatedAtLabel: formatTaipeiMmDdHm(Date.now()),
      source: 'error',
      isFallback: true,
      tracks: {},
      narrativeFallbacks: {},
      error: err?.message || 'Failed to update track recommended tokens',
    });
  }
}
