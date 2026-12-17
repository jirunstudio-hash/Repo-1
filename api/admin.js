const crypto = require('crypto');
const { readDb, writeDb } = require('../lib/db');
const { session, hashPassword } = require('../lib/auth');

function makeRoomId(username) {
  const slug = String(username || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12) || 'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

function normalizeTiktok(tt) {
  const src = tt && typeof tt === 'object' ? tt : {};
  const isLive = Boolean(src.isLive);
  return {
    avatar: String(src.avatar || src.avatarUrl || ''),
    displayName: String(src.displayName || src.nickname || 'Belum tertaut'),
    handle: String(src.handle || src.uniqueId || '-'),
    isLive,
    following: Number(src.following ?? src.followingCount ?? 0),
    followers: Number(src.followers ?? src.followerCount ?? 0),
    likes: Number(src.likes ?? src.heartCount ?? 0),
    liveViewers: isLive ? Number(src.liveViewers ?? src.viewerCount ?? 0) : 0
  };
}

function normalizeHistory(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item, i) => ({
    id: String(item.id || `inc_${i}_${Date.now()}`),
    title: String(item.title || item.source || 'Pendapatan Live'),
    amount: Number(item.amount || 0),
    time: String(item.time || item.createdAt || new Date().toISOString())
  }));
}

function serializeMember(m) {
  const isLive = Boolean(m.tiktok && m.tiktok.isLive);
  const appOpen = Boolean(m.active) && Boolean(m.appOpen);
  return {
    id: m.id,
    username: m.username,
    active: Boolean(m.active),
    appOpen,
    lastAppSeen: m.lastAppSeen || (appOpen ? 'Aktif sekarang' : 'Belum terdeteksi'),
    createdAt: m.createdAt,
    roomId: m.roomId,
    tiktok: {
      ...normalizeTiktok(m.tiktok),
      isLive: Boolean(m.active) && isLive,
      liveViewers: Boolean(m.active) && isLive ? Number(m.tiktok.liveViewers || 0) : 0
    },
    incomeHistory: normalizeHistory(m.incomeHistory)
  };
}

module.exports = async (req, res) => {
  const s = session(req);
  if (!s || s.role !== 'admin') {
    return res.status(401).json({ error: 'Silakan login sebagai admin' });
  }

  try {
    const db = await readDb();
    db.members = Array.isArray(db.members) ? db.members : [];

    let changed = false;
    db.members.forEach(m => {
      if (!m.roomId) {
        m.roomId = makeRoomId(m.username);
        changed = true;
      }
      if (!Array.isArray(m.incomeHistory)) {
        m.incomeHistory = [];
        changed = true;
      }
    });
    if (changed) await writeDb(db);

    if (req.method === 'GET') {
      return res.status(200).json({
        members: db.members.map(serializeMember)
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method tidak diizinkan' });
    }

    const { action, id, username, password, historyId } = req.body || {};

    if (action === 'add') {
      const u = String(username || '').trim();
      if (!/^[a-zA-Z0-9._-]{3,30}$/.test(u)) {
        return res.status(400).json({
          error: 'Username 3–30 karakter, gunakan huruf/angka/._-'
        });
      }
      if (String(password || '').length < 8) {
        return res.status(400).json({
          error: 'Password minimal 8 karakter'
        });
      }
      if (db.members.some(m => m.username.toLowerCase() === u.toLowerCase())) {
        return res.status(409).json({
          error: 'Username sudah digunakan'
        });
      }

      const h = hashPassword(password);
      const roomId = makeRoomId(u);
      const newMember = {
        id: crypto.randomUUID(),
        username: u,
        roomId,
        active: true,
        appOpen: false,
        lastAppSeen: 'Belum login',
        createdAt: new Date().toISOString(),
        salt: h.salt,
        passwordHash: h.hash,
        tiktok: {
          avatar: '',
          displayName: 'Belum tertaut',
          handle: '-',
          isLive: false,
          following: 0,
          followers: 0,
          likes: 0,
          liveViewers: 0
        },
        incomeHistory: []
      };

      db.members.push(newMember);
      await writeDb(db);
      return res.status(200).json({ ok: true, roomId, member: serializeMember(newMember) });
    }

    const m = db.members.find(x => x.id === id);
    if (!m) {
      return res.status(404).json({ error: 'Member tidak ditemukan' });
    }

    if (action === 'toggle') {
      m.active = !m.active;
      if (!m.active) {
        m.appOpen = false;
        if (m.tiktok) {
          m.tiktok.isLive = false;
          m.tiktok.liveViewers = 0;
        }
      }
    } else if (action === 'regen_room') {
      m.roomId = makeRoomId(m.username);
    } else if (action === 'delete') {
      db.members = db.members.filter(x => x.id !== id);
    } else if (action === 'delete_income') {
      if (!historyId) {
        return res.status(400).json({ error: 'historyId wajib diisi' });
      }
      m.incomeHistory = (Array.isArray(m.incomeHistory) ? m.incomeHistory : [])
        .filter(item => String(item.id) !== String(historyId));
    } else {
      return res.status(400).json({ error: 'Aksi tidak dikenal' });
    }

    await writeDb(db);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
