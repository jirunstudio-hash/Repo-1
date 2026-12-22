// lib/db.js — penyimpanan di Upstash Redis (REST), pengganti JSONStorage.
const KEY = 'jirun:db';

let writeChain = Promise.resolve();

// Menerima nama persis maupun berawalan, mis. STORAGE_KV_REST_API_URL.
function findEnv(...names) {
  for (const name of names) {
    const key = Object.keys(process.env).find(k => k === name || k.endsWith(`_${name}`));
    const value = key && String(process.env[key]).trim().replace(/^["']|["']$/g, '');
    if (value) return value;
  }
  return '';
}

async function redis(command) {
  const base = findEnv('UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL');
  const token = findEnv('UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN');
  const missing = [!base && 'URL', !token && 'TOKEN'].filter(Boolean);
  if (missing.length) {
    throw new Error(`Environment Upstash Redis belum lengkap: ${missing.join(' dan ')} tidak ditemukan`);
  }
  const r = await fetch(base, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store'
  });
  if (!r.ok) throw new Error(`Redis ${command[0]} gagal (${r.status})`);
  return (await r.json()).result;
}

// Dipakai sekali saja: salin data lama dari JSONStorage saat Redis masih kosong.
async function migrate() {
  const { JSONSTORAGE_USER_ID: u, JSONSTORAGE_ITEM_ID: i, JSONSTORAGE_API_KEY: k } = process.env;
  if (!u || !i || !k) throw new Error('Database Redis kosong dan environment JSONStorage tidak ada');
  const r = await fetch(
    `https://api.jsonstorage.net/v1/json/${encodeURIComponent(u)}/${encodeURIComponent(i)}?apiKey=${encodeURIComponent(k)}`,
    { cache: 'no-store' }
  );
  if (!r.ok) throw new Error(`Migrasi dari JSONStorage gagal (${r.status})`);
  const data = await r.json();
  await redis(['SET', KEY, JSON.stringify(data), 'NX']);
}

async function readDb() {
  let raw = await redis(['GET', KEY]);
  if (raw === null) {
    await migrate();
    raw = await redis(['GET', KEY]);
  }
  return JSON.parse(raw);
}

function writeDb(data) {
  const payload = JSON.stringify(data);
  const run = async () => {
    await redis(['SET', KEY, payload]);
    return JSON.parse(payload);
  };
  const next = writeChain.then(run, run);
  writeChain = next.catch(() => {});
  return next;
}

function invalidateCache() {}

module.exports = { readDb, writeDb, invalidateCache };
