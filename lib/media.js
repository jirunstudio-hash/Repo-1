const BACKEND_URL = 'https://jirun-backend-production.up.railway.app';
const ASSET_ROOM = 'system_assets';

function parseDataUrl(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length) return null;
  return { mime, buf };
}

function sanitizeKey(key) {
  return String(key || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

async function uploadImageToRailway(key, dataUrl) {
  const cleanKey = sanitizeKey(key);
  if (!cleanKey) throw new Error('Key gambar tidak valid.');
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) throw new Error('Format gambar tidak valid. Gunakan JPG, PNG, atau WEBP.');
  if (parsed.buf.length > 2 * 1024 * 1024) {
    throw new Error('Ukuran gambar terlalu besar (maksimal 2MB).');
  }

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(
      `${BACKEND_URL}/api/media/${encodeURIComponent(cleanKey)}?room=${encodeURIComponent(ASSET_ROOM)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': parsed.mime },
        body: parsed.buf,
        signal: ctrl.signal
      }
    );
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch {}
      throw new Error(`Upload ke server media gagal (${res.status})${detail ? ': ' + detail : ''}`);
    }
    const v = Date.now();
    return `${BACKEND_URL}/media/${encodeURIComponent(cleanKey)}?room=${encodeURIComponent(ASSET_ROOM)}&v=${v}`;
  } finally {
    clearTimeout(t);
  }
}

async function deleteImageFromRailway(key) {
  const cleanKey = sanitizeKey(key);
  if (!cleanKey) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(
      `${BACKEND_URL}/api/media/${encodeURIComponent(cleanKey)}?room=${encodeURIComponent(ASSET_ROOM)}`,
      { method: 'DELETE', signal: ctrl.signal }
    );
    clearTimeout(t);
  } catch {}
}

async function notifyPaymentRealtime(payload) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(`${BACKEND_URL}/api/payment-notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: ctrl.signal
    });
    clearTimeout(t);
  } catch {}
}

async function notifyGiftsRealtime(updatedAt) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(`${BACKEND_URL}/api/gifts-notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updatedAt: updatedAt || new Date().toISOString() }),
      signal: ctrl.signal
    });
    clearTimeout(t);
  } catch {}
}

module.exports = {
  BACKEND_URL,
  ASSET_ROOM,
  uploadImageToRailway,
  deleteImageFromRailway,
  notifyPaymentRealtime,
  notifyGiftsRealtime,
  isHttpUrl: v => /^https?:\/\//i.test(String(v || '').trim())
};
