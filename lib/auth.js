const crypto = require('crypto');

function b64(v) {
  return Buffer.from(v).toString('base64url');
}

function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', process.env.SESSION_SECRET)
    .update(body)
    .digest('base64url');
  return body + '.' + sig;
}

function verify(token) {
  try {
    if (!process.env.SESSION_SECRET) return null;
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const want = crypto
      .createHmac('sha256', process.env.SESSION_SECRET)
      .update(body)
      .digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

function cookie(res, token, maxAgeSeconds = 2592000) {
  const age = Math.max(60, Math.min(2592000, Math.floor(Number(maxAgeSeconds) || 43200)));
  res.setHeader(
    'Set-Cookie',
    `jirun_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`
  );
}

function clearCookie(res) {
  res.setHeader(
    'Set-Cookie',
    'jirun_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
  );
}

function session(req) {
  const raw = req.headers.cookie || '';
  const m = raw.match(/(?:^|;\s*)jirun_session=([^;]+)/);
  return verify(m ? decodeURIComponent(m[1]) : '');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function checkPassword(password, salt, hash) {
  const got = crypto.scryptSync(password, salt, 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

module.exports = { sign, verify, cookie, clearCookie, session, hashPassword, checkPassword };
