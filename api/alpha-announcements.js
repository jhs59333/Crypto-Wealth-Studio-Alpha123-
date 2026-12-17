import { fetchBinanceAlphaAnnouncements } from '../src/utils/alphaAnnouncementCore.js';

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
  const onlyAirdrop = String(req?.query?.onlyAirdrop || '') === '1';

  try {
    const result = await fetchBinanceAlphaAnnouncements({
      includeListings: !onlyAirdrop,
      timeoutMs: 5500,
    });

    res.setHeader(
      'Cache-Control',
      isForce || !result.ok
        ? 'no-store'
        : 'public, max-age=0, s-maxage=25, stale-while-revalidate=45'
    );

    return res.status(200).json(result);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      fetchedAt: new Date().toISOString(),
      sources: [],
      officialAvailable: false,
      items: [],
      totalScanned: 0,
      error: err?.message || 'Failed to fetch Alpha announcements',
    });
  }
}
