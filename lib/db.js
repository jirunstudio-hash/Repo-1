const API = 'https://api.jsonstorage.net/v1/json';

function url() {
  const { JSONSTORAGE_USER_ID: u, JSONSTORAGE_ITEM_ID: i, JSONSTORAGE_API_KEY: k } = process.env;
  if (!u || !i || !k) throw new Error('Environment JSONStorage belum lengkap');
  return `${API}/${encodeURIComponent(u)}/${encodeURIComponent(i)}?apiKey=${encodeURIComponent(k)}`;
}

async function readDb() {
  const r = await fetch(url(), {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache, no-store' }
  });
  if (!r.ok) throw new Error(`JSONStorage GET gagal (${r.status})`);
  return await r.json();
}

async function writeDb(data) {
  const r = await fetch(url(), {
    method: 'PUT',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!r.ok) {
    let detail = '';
    try { detail = (await r.text()).slice(0, 500); } catch {}
    throw new Error(`JSONStorage PUT gagal (${r.status})${detail ? ': ' + detail : ''}`);
  }
  return data;
}

module.exports = { readDb, writeDb };
