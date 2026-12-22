const fs = require('fs');
const path = require('path');
const { readDb } = require('../lib/db');
const { session, clearCookie } = require('../lib/auth');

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
  const s = session(req);
  if (!s || !['member', 'admin'].includes(s.role)) {
    res.writeHead(302, { Location: '/login.html' });
    return res.end();
  }
  if (s.role === 'member') {
    try {
      const db = await readDb();
      const now = Date.now();
      const m = findMemberBySession(db.members, s, now);
      const deviceMismatch = Boolean(m && s.deviceId && m.deviceId && m.deviceId !== s.deviceId);
      const expired = Boolean(m && !m.vip && (!m.expiresAt || Date.parse(m.expiresAt) <= now));
      if (!m || !m.active || expired || deviceMismatch) {
        clearCookie(res);
        res.writeHead(302, { Location: expired ? '/login.html?expired=1' : '/login.html' });
        return res.end();
      }
    } catch {
      res.writeHead(302, { Location: '/login.html' });
      return res.end();
    }
  }
  const file = path.join(process.cwd(), 'private', 'auction.html');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(file).pipe(res);
};
