const fs = require('fs');
const path = require('path');
const { readDb } = require('../lib/db');
const { session, clearCookie } = require('../lib/auth');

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
      const m = (db.members || []).find(
        x => x.id === s.id || x.username.toLowerCase() === String(s.username || '').toLowerCase()
      );
      const expired = Boolean(m && !m.vip && (!m.expiresAt || Date.parse(m.expiresAt) <= now));
      if (!m || !m.active || expired) {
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
