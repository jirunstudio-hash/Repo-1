const crypto = require('crypto');
const { readDb, writeDb } = require('../lib/db');
const { uploadImageToRailway, notifyPaymentRealtime } = require('../lib/media');

const MAX_HISTORY = 12;

function getPricing(settings) {
  const p = settings && typeof settings.pricing === 'object' ? settings.pricing : {};
  const price = Math.max(1000, Math.round(Number(p.price) || 50000));
  const durationValue = Math.max(1, Math.min(365, Math.floor(Number(p.durationValue) || 24)));
  const durationUnit = p.durationUnit === 'days' ? 'days' : 'hours';
  const hoursPerPack = durationUnit === 'days' ? durationValue * 24 : durationValue;
  return { price, durationValue, durationUnit, hoursPerPack };
}

function cleanDeviceId(v) {
  return String(v || '').trim().slice(0, 160);
}

function makeRoomId() {
  return 'device_' + crypto.randomBytes(6).toString('hex');
}

function calcPack(amount, pricing) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < pricing.price) return null;
  const packs = Math.floor(num / pricing.price);
  if (packs < 1 || packs > 1000) return null;
  const hours = packs * pricing.hoursPerPack;
  const days = Math.round((hours / 24) * 100) / 100;
  return {
    packs,
    amount: packs * pricing.price,
    rawAmount: Math.round(num),
    hours,
    days
  };
}

function pruneOldPayments(payments) {
  const pending = payments.filter(p => p && p.status === 'pending');
  const others = payments
    .filter(p => p && p.status !== 'pending')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, MAX_HISTORY)
    .map(p => {
      const copy = { ...p };
      delete copy.proofImage;
      delete copy.proofKey;
      return copy;
    });
  return [...pending, ...others];
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const db = await readDb();
    db.payments = Array.isArray(db.payments) ? db.payments : [];
    db.members = Array.isArray(db.members) ? db.members : [];
    db.settings = db.settings || {};
    const pricing = getPricing(db.settings);
    const now = Date.now();

    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const deviceId = cleanDeviceId(url.searchParams.get('deviceId'));
      const existingMember = deviceId
        ? db.members.find(m => m.deviceId === deviceId && !m.vip)
        : null;
      const active =
        existingMember &&
        existingMember.active &&
        existingMember.expiresAt &&
        Date.parse(existingMember.expiresAt) > now
          ? existingMember
          : null;
      const wasExpired = Boolean(
        existingMember &&
          (!existingMember.active ||
            !existingMember.expiresAt ||
            Date.parse(existingMember.expiresAt) <= now)
      );
      const p = deviceId
        ? db.payments
            .filter(x => x.deviceId === deviceId)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0]
        : null;

      let status = 'none';
      if (active) status = 'approved';
      else if (p && p.status === 'pending') status = 'pending';
      else if (p && p.status === 'rejected') status = 'rejected';
      else if (wasExpired) status = 'expired';

      return res.status(200).json({
        ok: true,
        pricing,
        pricePerDay: pricing.price,
        hoursPerDay: pricing.hoursPerPack,
        qrisImage: typeof db.settings.qrisImage === 'string' ? db.settings.qrisImage : '',
        status,
        expiresAt: active ? active.expiresAt : (existingMember?.expiresAt || p?.expiresAt || null),
        pendingAmount: p && p.status === 'pending' ? p.amount : null,
        pendingHours: p && p.status === 'pending' ? (p.hours || pricing.hoursPerPack) : null,
        pendingDays: p && p.status === 'pending' ? (p.days || 1) : null,
        serverTime: now
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method tidak diizinkan' });
    }

    const body = req.body || {};
    const { action } = body;

    if (action === 'request') {
      const deviceId = cleanDeviceId(body.deviceId);
      if (deviceId.length < 12) {
        return res.status(400).json({ error: 'Identitas perangkat tidak valid. Muat ulang halaman.' });
      }
      const active = db.members.find(
        m => m.deviceId === deviceId && m.active && !m.vip && m.expiresAt && Date.parse(m.expiresAt) > now
      );
      if (active) {
        return res.status(409).json({ error: 'Perangkat ini masih memiliki akses aktif.' });
      }
      const pending = db.payments.find(p => p.deviceId === deviceId && p.status === 'pending');
      if (pending) {
        return res.status(409).json({ error: 'Bukti transfer Anda masih menunggu pemeriksaan admin.' });
      }

      const pack = calcPack(body.amount, pricing);
      if (!pack) {
        const unitLabel = pricing.durationUnit === 'days'
          ? `${pricing.durationValue} hari`
          : `${pricing.durationValue} jam`;
        return res.status(400).json({
          error: `Minimal transfer Rp${pricing.price.toLocaleString('id-ID')} (${unitLabel}).`
        });
      }

      const rawProof = String(body.proofImage || '').trim();
      if (!rawProof) {
        return res.status(400).json({ error: 'Wajib upload foto bukti transfer terlebih dahulu.' });
      }
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawProof)) {
        return res.status(400).json({
          error: 'Format foto bukti transfer tidak valid. Gunakan JPG, PNG, atau WEBP.'
        });
      }

      const paymentId = crypto.randomUUID();
      const proofKey = 'proof_' + paymentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
      const proofImage = await uploadImageToRailway(proofKey, rawProof);

      const info = body.device && typeof body.device === 'object' ? body.device : {};
      const existingMember = db.members.find(m => m.deviceId === deviceId && !m.vip);

      const p = {
        id: paymentId,
        proofKey,
        deviceId,
        device: {
          model: String(info.model || 'Perangkat').slice(0, 100),
          os: String(info.os || '-').slice(0, 100),
          screen: String(info.screen || '').slice(0, 40),
          userAgent: String(info.userAgent || '').slice(0, 300)
        },
        roomId: existingMember?.roomId || makeRoomId(),
        amount: pack.amount,
        rawAmount: pack.rawAmount,
        hours: pack.hours,
        days: pack.days,
        proofImage,
        status: 'pending',
        createdAt: new Date(now).toISOString()
      };

      db.payments.push(p);
      db.payments = pruneOldPayments(db.payments);
      await writeDb(db);

      // Push realtime 0 detik ke dashboard admin!
      await notifyPaymentRealtime({
        event: 'new_payment',
        deviceId,
        status: 'pending',
        amount: p.amount,
        durationHours: p.hours
      });

      return res.status(200).json({
        ok: true,
        paymentId: p.id,
        amount: p.amount,
        hours: p.hours,
        days: p.days,
        message: `Bukti transfer Rp${p.amount.toLocaleString('id-ID')} (${p.hours} jam) terkirim.`
      });
    }

    if (action === 'status') {
      const deviceId = cleanDeviceId(body.deviceId);
      const existingMember = db.members.find(m => m.deviceId === deviceId && !m.vip);
      const active =
        existingMember &&
        existingMember.active &&
        existingMember.expiresAt &&
        Date.parse(existingMember.expiresAt) > now
          ? existingMember
          : null;
      const p = db.payments
        .filter(x => x.deviceId === deviceId)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
      let status = 'none';
      if (active) status = 'approved';
      else if (p && p.status === 'pending') status = 'pending';
      else if (p && p.status === 'rejected') status = 'rejected';
      else if (existingMember) status = 'expired';
      return res.status(200).json({
        status,
        pricing,
        expiresAt: active ? active.expiresAt : (existingMember?.expiresAt || p?.expiresAt || null),
        serverTime: now
      });
    }

    return res.status(400).json({ error: 'Aksi tidak dikenal' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
