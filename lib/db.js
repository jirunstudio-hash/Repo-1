const API = 'https://api.jsonstorage.net/v1/json';

const CACHE_TTL_MS = Math.max(1000, Number(process.env.JSONSTORAGE_CACHE_TTL_MS) || 15000);
const MAX_RETRIES = Math.max(0, Number(process.env.JSONSTORAGE_MAX_RETRIES) || 2);
const BASE_RETRY_MS = 800;

let cachedData = null;
let cacheTime = 0;
let inflightRead = null;
let writeChain = Promise.resolve();

function url() {
  const { JSONSTORAGE_USER_ID: u, JSONSTORAGE_ITEM_ID: i, JSONSTORAGE_API_KEY: k } = process.env;
  if (!u || !i || !k) throw new Error('Environment JSONStorage belum lengkap');
  return `${API}/${encodeURIComponent(u)}/${encodeURIComponent(i)}?apiKey=${encodeURIComponent(k)}`;
}

function clone(data) {
  if (data === undefined || data === null) return data;
  if (typeof structuredClone === 'function') return structuredClone(data);
  return JSON.parse(JSON.stringify(data));
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelayMs(res, attempt) {
  const retryAfter = res?.headers?.get?.('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 5000);
    }
    const dateMs = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateMs) && dateMs > 0) {
      return Math.min(dateMs, 5000);
    }
  }
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(BASE_RETRY_MS * Math.pow(2, attempt) + jitter, 5000);
}

function isRetryableStatus(status) {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function invalidateCache() {
  cacheTime = 0;
}

async function fetchJsonWithRetry() {
  let lastErr = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const r = await fetch(url(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store' }
      });
      if (r.ok) {
        return await r.json();
      }
      lastErr = new Error(`JSONStorage GET gagal (${r.status})`);
      lastErr.status = r.status;
      if (isRetryableStatus(r.status) && attempt < MAX_RETRIES) {
        await sleep(getRetryDelayMs(r, attempt));
        continue;
      }
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await sleep(BASE_RETRY_MS * Math.pow(2, attempt));
        continue;
      }
    }
  }
  throw lastErr || new Error('JSONStorage GET gagal');
}

async function readDb(options = {}) {
  const force = Boolean(options && options.force);
  const now = Date.now();

  if (!force && cachedData !== null && (now - cacheTime) < CACHE_TTL_MS) {
    return clone(cachedData);
  }

  if (inflightRead) {
    try {
      const data = await inflightRead;
      return clone(data);
    } catch (err) {
      if (cachedData !== null) return clone(cachedData);
      throw err;
    }
  }

  inflightRead = (async () => {
    try {
      const fresh = await fetchJsonWithRetry();
      cachedData = clone(fresh);
      cacheTime = Date.now();
      return cachedData;
    } finally {
      inflightRead = null;
    }
  })();

  try {
    const data = await inflightRead;
    return clone(data);
  } catch (err) {
    if (cachedData !== null && (err?.status === 429 || err?.status >= 500 || !err?.status)) {
      console.warn(`[db] Menggunakan cache sementara karena gagal GET: ${err.message}`);
      return clone(cachedData);
    }
    throw err;
  }
}

async function putJsonWithRetry(data) {
  const payload = JSON.stringify(data);
  let lastErr = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const r = await fetch(url(), {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      });
      if (r.ok) {
        return;
      }
      let detail = '';
      try { detail = (await r.text()).slice(0, 500); } catch {}
      lastErr = new Error(`JSONStorage PUT gagal (${r.status})${detail ? ': ' + detail : ''}`);
      lastErr.status = r.status;
      if (isRetryableStatus(r.status) && attempt < MAX_RETRIES) {
        await sleep(getRetryDelayMs(r, attempt));
        continue;
      }
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await sleep(BASE_RETRY_MS * Math.pow(2, attempt));
        continue;
      }
    }
  }
  throw lastErr || new Error('JSONStorage PUT gagal');
}

function writeDb(data) {
  const snapshot = clone(data);
  const run = async () => {
    await putJsonWithRetry(snapshot);
    cachedData = clone(snapshot);
    cacheTime = Date.now();
    return clone(snapshot);
  };
  const next = writeChain.then(run, run);
  writeChain = next.catch(() => {});
  return next;
}

module.exports = { readDb, writeDb, invalidateCache };
