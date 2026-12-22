const crypto = require('crypto');
const { readDb, writeDb } = require('../lib/db');
const { session, hashPassword } = require('../lib/auth');
const { uploadImageToRailway, deleteImageFromRailway, isHttpUrl } = require('../lib/media');

const BACKEND_URL = 'https://jirun-backend-production.up.railway.app';
const PRICE_PER_DAY = 50000;
const HOURS_PER_DAY = 24;

function makeRoomId(username) {
  const slug =
    String(username || 'user')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

function cleanHttpUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return '';
  } catch {
    return '';
  }
}

async function notifyRailwayRevoke(roomId, reason) {
  if (!roomId) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1800);
    await fetch(`${BACKEND_URL}/api/studio-action?room=${encodeURIComponent(roomId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'STUDIO_ACTION', action: 'REVOKE_ROOM', room: roomId, reason }),
      signal: ctrl.signal
    });
    clearTimeout(t);
  } catch {}
}

async function fetchRailwayRoomsStatus() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch(`${BACKEND_URL}/api/rooms-status`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return {};
    const d = await r.json();
    return d && d.rooms ? d.rooms : {};
  } catch {
    return {};
  }
}

module.exports = async (req, res) => {
  const s = session(req);
  if (!s || s.role !== 'admin') {
    return res.status(401).json({ error: 'Silakan login sebagai admin' });
  }
  res.setHeader('Cache-Control', 'no-store');
  try {
    const db = await readDb();
    db.members = Array.isArray(db.members) ? db.members : [];
    db.payments = Array.isArray(db.payments) ? db.payments : [];
    db.settings = db.settings || {};
    let changed = false;
    db.members.forEach(m => {
      if (!m.roomId) {
        m.roomId = makeRoomId(m.username);
        changed = true;
      }
    });
    if (changed) await writeDb(db);

    if (req.method === 'GET') {
      const roomsStatus = await fetchRailwayRoomsStatus();
      return res.status(200).json({
        serverTime: Date.now(),
        payments: db.payments.map(
          ({
            id,
            deviceId,
            device,
            amount,
            rawAmount,
            days,
            hours,
            proofImage,
            status,
            createdAt,
            approvedAt,
            rejectedAt,
            expiresAt
          }) => ({
            id,
            deviceId: deviceId || '',
            device: device || {},
            amount: Number(amount) || PRICE_PER_DAY,
            rawAmount: Number(rawAmount || amount) || PRICE_PER_DAY,
            days: Number(days) || Math.max(1, Math.floor((Number(amount) || PRICE_PER_DAY) / PRICE_PER_DAY)),
            hours: Number(hours) || Math.max(1, Math.floor((Number(amount) || PRICE_PER_DAY) / PRICE_PER_DAY)) * HOURS_PER_DAY,
            proofImage: status === 'pending' ? (proofImage || '') : '',
            status,
            createdAt,
            approvedAt: approvedAt || null,
            rejectedAt: rejectedAt || null,
            expiresAt: expiresAt || null
          })
        ),
        settings: {
          qrisImage: db.settings.qrisImage || '',
          giftVideos: db.settings.giftVideos && typeof db.settings.giftVideos === 'object' ? db.settings.giftVideos : {},
          customGifts: Array.isArray(db.settings.customGifts) ? db.settings.customGifts : [],
          giftsUpdatedAt: db.settings.giftsUpdatedAt || null
        },
        members: db.members.map(({ id, username, plainPassword, roomId, deviceId, device, active, createdAt, expiresAt, vip }) => ({
          id,
          username,
          plainPassword: plainPassword || '',
          roomId,
          deviceId: deviceId || '',
          device: device || {},
          active,
          vip: !!vip,
          expiresAt: expiresAt || null,
          createdAt,
          tiktok: roomsStatus[roomId] || null
        }))
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method tidak diizinkan' });
    }

    const body = req.body || {};
    const { action, id, username, password } = body;

    if (action === 'save_qris') {
      const image = String(body.image || '').trim();
      if (!image) {
        return res.status(400).json({ error: 'Pilih gambar QRIS terlebih dahulu.' });
      }
      let finalUrl = image;
      if (!isHttpUrl(image)) {
        finalUrl = await uploadImageToRailway('admin_qris_image', image);
      }
      db.settings.qrisImage = finalUrl;
      await writeDb(db);
      return res.status(200).json({ ok: true, qrisImage: finalUrl });
    }

    if (action === 'save_gift_videos') {
      const rawVideos = body.giftVideos && typeof body.giftVideos === 'object' ? body.giftVideos : {};
      const cleanVideos = {};
      for (const [key, val] of Object.entries(rawVideos)) {
        const cleanKey = String(key || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        if (!cleanKey) continue;
        cleanVideos[cleanKey] = cleanHttpUrl(val);
      }

      const rawCustom = Array.isArray(body.customGifts) ? body.customGifts : [];
      const cleanCustom = rawCustom
        .slice(0, 50)
        .map(g => {
          if (!g || typeof g !== 'object') return null;
          const gid = String(g.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
          const name = String(g.name || 'Gift Custom').trim().slice(0, 60) || 'Gift Custom';
          const coins = Math.max(0, Math.min(1000000, Math.floor(Number(g.coins) || 0)));
          const icon = cleanHttpUrl(g.icon);
          const video = cleanHttpUrl(g.video);
          if (!gid || !icon) return null;
          return {
            id: gid,
            name,
            coins,
            icon,
            video,
            videoEnabled: Boolean(video)
          };
        })
        .filter(Boolean);

      db.settings.giftVideos = cleanVideos;
      db.settings.customGifts = cleanCustom;
      db.settings.giftsUpdatedAt = new Date().toISOString();
      await writeDb(db);
      return res.status(200).json({
        ok: true,
        giftVideos: cleanVideos,
        customGifts: cleanCustom,
        giftsUpdatedAt: db.settings.giftsUpdatedAt
      });
    }

    if (action === 'approve_payment') {
      const pay = db.payments.find(x => x.id === id);
      if (!pay) return res.status(404).json({ error: 'Pembayaran tidak ditemukan' });
      if (pay.status !== 'pending') return res.status(409).json({ error: 'Permintaan ini sudah diproses' });
      if (!pay.deviceId) return res.status(400).json({ error: 'Data perangkat tidak ditemukan pada permintaan ini.' });

      const defaultDays =
        Number(pay.days) || Math.max(1, Math.floor((Number(pay.amount) || PRICE_PER_DAY) / PRICE_PER_DAY));
      const overrideDays = Number(body.days);
      const approvedDays =
        Number.isFinite(overrideDays) && overrideDays >= 1 && overrideDays <= 365
          ? Math.floor(overrideDays)
          : defaultDays;
      const approvedHours = approvedDays * HOURS_PER_DAY;
      const approvedAmount = approvedDays * PRICE_PER_DAY;
      const now = Date.now();

      const existing = db.members.find(m => m.deviceId === pay.deviceId && !m.vip);
      const currentExp = existing && existing.expiresAt ? Date.parse(existing.expiresAt) : 0;
      const baseMs = currentExp > now && existing?.active ? currentExp : now;
      const expiresAt = new Date(baseMs + approvedHours * 60 * 60 * 1000).toISOString();

      const member =
        existing || {
          id: crypto.randomUUID(),
          username: 'Perangkat ' + String(pay.deviceId).slice(-6).toUpperCase(),
          plainPassword: '',
          roomId: pay.roomId || makeRoomId('device'),
          deviceId: pay.deviceId,
          device: pay.device || {},
          active: true,
          vip: false,
          createdAt: new Date(now).toISOString()
        };

      member.active = true;
      member.expiresAt = expiresAt;
      member.device = pay.device || member.device || {};
      if (!existing) db.members.push(member);

      pay.status = 'approved';
      pay.days = approvedDays;
      pay.hours = approvedHours;
      pay.amount = approvedAmount;
      pay.expiresAt = expiresAt;
      pay.approvedAt = new Date(now).toISOString();
      const oldProofKey = pay.proofKey || '';
      delete pay.proofImage;
      delete pay.proofKey;

      await writeDb(db);
      if (oldProofKey) await deleteImageFromRailway(oldProofKey);
      return res.status(200).json({
        ok: true,
        expiresAt,
        days: approvedDays,
        hours: approvedHours,
        amount: approvedAmount
      });
    }

    if (action === 'reject_payment') {
      const pay = db.payments.find(x => x.id === id);
      if (!pay) return res.status(404).json({ error: 'Pembayaran tidak ditemukan' });
      pay.status = 'rejected';
      pay.rejectedAt = new Date().toISOString();
      const oldProofKey = pay.proofKey || '';
      delete pay.proofImage;
      delete pay.proofKey;
      await writeDb(db);
      if (oldProofKey) await deleteImageFromRailway(oldProofKey);
      return res.status(200).json({ ok: true });
    }

    if (action === 'add_vip' || action === 'add') {
      const u = String(username || '').trim();
      if (!/^[a-zA-Z0-9._-]{3,30}$/.test(u) || String(password || '').length < 8) {
        return res.status(400).json({ error: 'Username/password tidak valid (password minimal 8 karakter).' });
      }
      if (db.members.some(m => m.username.toLowerCase() === u.toLowerCase())) {
        return res.status(409).json({ error: 'Username sudah digunakan' });
      }
      const h = hashPassword(password);
      const roomId = makeRoomId(u);
      const member = {
        id: crypto.randomUUID(),
        username: u,
        plainPassword: String(password),
        roomId,
        active: true,
        vip: action === 'add_vip',
        createdAt: new Date().toISOString(),
        salt: h.salt,
        passwordHash: h.hash
      };
      db.members.push(member);
      await writeDb(db);
      return res.status(200).json({
        ok: true,
        roomId,
        member: { id: member.id, username: member.username, roomId, active: true, createdAt: member.createdAt }
      });
    }

    const m = db.members.find(x => x.id === id);
    if (!m) return res.status(404).json({ error: 'Member tidak ditemukan' });

    if (action === 'extend_member') {
      const addDays = Math.max(1, Math.min(365, Math.floor(Number(body.days) || 1)));
      const now = Date.now();
      const cur = m.expiresAt ? Date.parse(m.expiresAt) : 0;
      const base = cur > now && m.active ? cur : now;
      m.active = true;
      m.expiresAt = new Date(base + addDays * HOURS_PER_DAY * 60 * 60 * 1000).toISOString();
      await writeDb(db);
      return res.status(200).json({ ok: true, expiresAt: m.expiresAt, addedDays: addDays });
    }

    if (action === 'toggle') {
      m.active = !m.active;
      await writeDb(db);
      if (!m.active) await notifyRailwayRevoke(m.roomId, 'disabled');
      return res.status(200).json({ ok: true });
    }

    if (action === 'regen_room') {
      const oldRoom = m.roomId;
      m.roomId = makeRoomId(m.username);
      await writeDb(db);
      if (oldRoom) await notifyRailwayRevoke(oldRoom, 'room_regenerated');
      return res.status(200).json({ ok: true, roomId: m.roomId });
    }

    if (action === 'delete') {
      const oldRoom = m.roomId;
      db.members = db.members.filter(x => x.id !== id);
      await writeDb(db);
      if (oldRoom) await notifyRailwayRevoke(oldRoom, 'deleted');
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Aksi tidak dikenal' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
