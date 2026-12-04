import { fetchBinanceAlphaAnnouncements } from '../src/utils/alphaAnnouncementCore.js';

export default async function handler(req, res) {
  const isForce = String(req?.query?.force || '') === '1';
  const onlyAirdrop = String(req?.query?.onlyAirdrop || '') === '1';

  try {
    const result = await fetchBinanceAlphaAnnouncements({
      includeListings: !onlyAirdrop,
      timeoutMs: 5500,
    });

    res.setHeader(
      'Cache-Control',
      isForce || !result.ok ? 'no-store' : 'public, s-maxage=90, stale-while-revalidate=180'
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
