const { readDb } = require('../lib/db');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method tidak diizinkan' });
  }
  try {
    const db = await readDb();
    const s = db.settings || {};
    const giftVideos = s.giftVideos && typeof s.giftVideos === 'object' ? s.giftVideos : {};
    const customGifts = Array.isArray(s.customGifts) ? s.customGifts : [];
    return res.status(200).json({
      ok: true,
      giftVideos,
      customGifts,
      updatedAt: s.giftsUpdatedAt || null,
      serverTime: Date.now()
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
