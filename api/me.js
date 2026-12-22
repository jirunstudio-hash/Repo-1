const crypto = require('crypto');
const { readDb, writeDb } = require('../lib/db');
const { session, clearCookie } = require('../lib/auth');

function makeRoomId(username) {
  const slug =
    String(username || 'user')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

function findMemberBySession(members, s, now) {
  const list = Array.isArray(members) ? members : [];
  if (s.id) {
    const byId = list.find(x => x.id === s.id);
    if (byId) return byId;
  }
  if (s.deviceId) {
    const byDev = list.filter(x => x.deviceId === s.deviceId && !x.vip);
    if (byDev.length) {
      return (
        byDev.find(x => x.active && x.expiresAt && Date.parse(x.expiresAt) > now) ||
        byDev[0]
      );
    }
  }
  const uname = String(s.username || '').toLowerCase();
  if (uname) {
    return list.find(x => String(x.username || '').toLowerCase() === uname) || null;
  }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const now = Date.now();
  let checkRoom = '';
  try {
    checkRoom = new URL(req.url || '/', 'http://localhost').searchParams.get('checkRoom') || '';
  } catch {}

  if (checkRoom) {
    const r = String(checkRoom).trim();
    if (r === 'admin_studio' || r === 'default') {
      return res.status(200).json({ ok: true, active: true, roomId: r, serverTime: now });
    }
    try {
      const db = await readDb();
      const m = (db.members || []).find(x => x.roomId === r);
      const expired = Boolean(m && !m.vip && (!m.expiresAt || Date.parse(m.expiresAt) <= now));
      if (!m || !m.active || expired) {
        return res.status(403).json({
          ok: false,
          active: false,
          kicked: true,
          expired,
          error: expired ? 'Waktu akses sudah habis' : 'Akun dihapus atau dinonaktifkan',
          serverTime: now
        });
      }
      return res.status(200).json({
        ok: true,
        active: true,
        roomId: m.roomId,
        username: m.username,
        expiresAt: m.expiresAt || null,
        serverTime: now
      });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  const s = session(req);
  if (!s || !['member', 'admin'].includes(s.role)) {
    return res.status(401).json({ error: 'Belum login', kicked: true, serverTime: now });
  }
  if (s.role === 'admin') {
    return res.status(200).json({
      username: s.username || 'Admin',
      role: s.role,
      roomId: 'admin_studio',
      vip: true,
      expiresAt: null,
      serverTime: now
    });
  }

  try {
    const db = await readDb();
    const m = findMemberBySession(db.members, s, now);
    const deviceMismatch = Boolean(m && s.deviceId && m.deviceId && m.deviceId !== s.deviceId);
    const expired = Boolean(m && !m.vip && (!m.expiresAt || Date.parse(m.expiresAt) <= now));
    if (!m || !m.active || expired || deviceMismatch) {
      clearCookie(res);
      return res.status(401).json({
        error: expired ? 'Waktu akses sudah habis' : 'Akun telah dihapus atau dinonaktifkan',
        kicked: true,
        expired,
        serverTime: now
      });
    }
    if (!m.roomId) {
      m.roomId = makeRoomId(m.username);
      await writeDb(db);
    }
    return res.status(200).json({
      username: m.username,
      role: s.role,
      roomId: m.roomId,
      vip: !!m.vip,
      expiresAt: m.expiresAt || null,
      serverTime: now
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
