const crypto = require('crypto');
const { readDb, writeDb } = require('../lib/db');
const { sign, cookie, checkPassword } = require('../lib/auth');

function makeRoomId(username) {
  const slug =
    String(username || 'user')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan' });
  }
  try {
    const { username, password, deviceId } = req.body || {};
    const db = await readDb();
    const now = Date.now();
    let m = null;

    if (deviceId) {
      const cleanDev = String(deviceId).trim();
      m = (db.members || []).find(x => x.deviceId === cleanDev && !x.vip);
      if (!m || !m.active || !m.expiresAt || Date.parse(m.expiresAt) <= now) {
        return res.status(401).json({
          error: 'Perangkat belum di-ACC admin atau waktu akses sudah habis.',
          expired: Boolean(m && m.expiresAt && Date.parse(m.expiresAt) <= now)
        });
      }
    } else {
      if (!username || !password) {
        return res.status(400).json({ error: 'Masukkan perangkat yang sudah disetujui.' });
      }
      m = (db.members || []).find(
        x => x.username.toLowerCase() === String(username).trim().toLowerCase()
      );
      if (
        !m ||
        !m.active ||
        (!m.vip && (!m.expiresAt || Date.parse(m.expiresAt) <= now)) ||
        !checkPassword(password, m.salt, m.passwordHash)
      ) {
        return res.status(401).json({
          error: 'Akun tidak ditemukan, password salah, atau waktu akses sudah habis.'
        });
      }
    }

    if (!m.roomId) {
      m.roomId = makeRoomId(m.username);
      await writeDb(db);
    }

    const expMs =
      !m.vip && m.expiresAt
        ? Math.min(Date.parse(m.expiresAt), now + 30 * 24 * 60 * 60 * 1000)
        : now + 30 * 24 * 60 * 60 * 1000;
    const maxAgeSeconds = Math.max(60, Math.floor((expMs - now) / 1000));

    cookie(
      res,
      sign({ role: 'member', id: m.id, username: m.username, roomId: m.roomId, exp: expMs }),
      maxAgeSeconds
    );

    return res.status(200).json({
      ok: true,
      username: m.username,
      roomId: m.roomId,
      vip: !!m.vip,
      expiresAt: m.expiresAt || null,
      serverTime: now
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
