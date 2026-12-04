// Shared helpers for Netlify Functions (ESM).
// Config comes from env vars (set in Netlify UI, not in the repo).

export function getConfig() {
  const admins = (env('ADMIN_GITHUB_USERS', '')).split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase());
  const members = new Set([
    ...admins,
    ...(env('MEMBER_GITHUB_USERS', '')).split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase()),
  ]);
  return {
    sessionSecret: env('SESSION_SECRET', ''),
    publicUrl: (env('PUBLIC_URL', '') || (env('URL', '') || '')).replace(/\/$/, ''),
    github: {
      clientId: env('GITHUB_CLIENT_ID', ''),
      clientSecret: env('GITHUB_CLIENT_SECRET', ''),
      admins,
      members: [...members],
    },
    sessionDays: Number(env('SESSION_DAYS', '')) || 30,
    adminHours: Number(env('ADMIN_HOURS', '')) || 12,
  };
}

function env(name, fallback) {
  const v = process.env[name];
  return (v === undefined || v === '') ? fallback : v;
}

export function oauthReady(config) {
  return Boolean(config.github.clientId && config.github.clientSecret);
}

// ── Response helpers ─────────────────────────────────────────────────────────

function applyHeaders(response, extraHeaders = {}) {
  const res = new Response(response.body, response);
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (key.toLowerCase() === 'set-cookie') {
      const vals = Array.isArray(value) ? value : [value];
      for (const v of vals) res.headers.append('Set-Cookie', v);
    } else {
      res.headers.set(key, value);
    }
  }
  return res;
}

export function htmlPage(body, status = 200, headers = {}) {
  const base = new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  return applyHeaders(base, headers);
}

export function json(data, status = 200, headers = {}) {
  const base = new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  return applyHeaders(base, headers);
}

export function redirect(location, headers = {}) {
  const base = new Response(null, { status: 302, headers: { Location: location } });
  return applyHeaders(base, headers);
}

// ── Cookie helpers ──────────────────────────────────────────────────────────

export function hostCookie(name, value, maxAgeMs, prefix = true) {
  const n = prefix ? `__Host-${name}` : name;
  const maxAge = Math.max(0, Math.floor(maxAgeMs / 1000));
  return `${n}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

export function parseCookies(event) {
  const header = event.headers.get('cookie') || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      try { cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim()); }
      catch { /* ignore malformed */ }
    }
  }
  return cookies;
}

// ── Request helpers ─────────────────────────────────────────────────────────

export function getQuery(event) {
  const url = event.rawUrl || event.url || event.request?.url || '';
  try { return Object.fromEntries(new URL(url).searchParams); } catch { return {}; }
}

export async function getJsonBody(event) {
  try { return await event.request.json(); } catch { return {}; }
}

// ── HMAC seal/unseal (same payload format as the old crypto2.node.js) ───────

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

function sha256(bytes) {
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(offset + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i]);
  return out;
}

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function hmacSha256(keyBytes, messageBytes) {
  const block = 64;
  const key = keyBytes.length > block ? sha256(keyBytes) : keyBytes;
  const ipad = new Uint8Array(block);
  const opad = new Uint8Array(block);
  ipad.set(key);
  opad.set(key);
  for (let i = 0; i < block; i++) { ipad[i] ^= 0x36; opad[i] ^= 0x5c; }
  return sha256(concat(opad, sha256(concat(ipad, messageBytes))));
}

function utf8Bytes(text) {
  const out = [];
  const source = String(text);
  for (let i = 0; i < source.length; i++) {
    let code = source.charCodeAt(i);
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < source.length) {
      const next = source.charCodeAt(i + 1);
      if (next >= 0xDC00 && next <= 0xDFFF) {
        code = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00);
        i++;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
    else if (code < 0x10000) out.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
    else out.push(0xF0 | (code >> 18), 0x80 | ((code >> 12) & 0x3F), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
  }
  return new Uint8Array(out);
}

function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const code = bytes[i];
    if (code < 0x80) out += String.fromCharCode(code);
    else if (code < 0xE0) out += String.fromCharCode(((code & 0x1F) << 6) | (bytes[++i] & 0x3F));
    else if (code < 0xF0) out += String.fromCharCode(((code & 0x0F) << 12) | ((bytes[++i] & 0x3F) << 6) | (bytes[++i] & 0x3F));
    else {
      let point = ((code & 0x07) << 18) | ((bytes[++i] & 0x3F) << 12) | ((bytes[++i] & 0x3F) << 6) | (bytes[++i] & 0x3F);
      point -= 0x10000;
      out += String.fromCharCode(0xD800 + (point >> 10), 0xDC00 + (point & 0x3FF));
    }
  }
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function bytesToB64(bytes, url) {
  const table = url ? B64URL : B64;
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < arr.length; i += 3) {
    const a = arr[i];
    const b = i + 1 < arr.length ? arr[i + 1] : 0;
    const c = i + 2 < arr.length ? arr[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += table[(triple >> 18) & 63];
    out += table[(triple >> 12) & 63];
    if (i + 1 < arr.length) out += table[(triple >> 6) & 63];
    if (i + 2 < arr.length) out += table[triple & 63];
  }
  if (!url) while ((out.length % 4) !== 0) out += '=';
  return out;
}

function b64ToBytes(text) {
  const normalized = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const out = [];
  for (let i = 0; i < padded.length; i += 4) {
    const n = (B64.indexOf(padded[i]) << 18)
      | (B64.indexOf(padded[i + 1]) << 12)
      | ((padded[i + 2] === '=' ? 0 : B64.indexOf(padded[i + 2])) << 6)
      | (padded[i + 3] === '=' ? 0 : B64.indexOf(padded[i + 3]));
    out.push((n >> 16) & 255);
    if (padded[i + 2] !== '=') out.push((n >> 8) & 255);
    if (padded[i + 3] !== '=') out.push(n & 255);
  }
  return new Uint8Array(out);
}

const b64url = (bytes) => bytesToB64(bytes, true);

export function utf8ToB64(text) {
  return bytesToB64(utf8Bytes(String(text)), false);
}

async function hmacSign(secret, body) {
  return b64url(hmacSha256(utf8Bytes(String(secret)), utf8Bytes(body)));
}

export async function seal(payload, secret) {
  const body = b64url(utf8Bytes(JSON.stringify(payload)));
  return `${body}.${await hmacSign(secret, body)}`;
}

export async function unseal(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const dot = token.lastIndexOf('.');
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expected = b64ToBytes(await hmacSign(secret, body));
  const given = b64ToBytes(mac || '');
  if (!timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(utf8String(b64ToBytes(body)));
    return payload.e > Date.now() ? payload : null;
  } catch { return null; }
}

// ── Session helpers ──────────────────────────────────────────────────────────

export async function readSession(event, config, name = 'fn_session') {
  const cookies = parseCookies(event);
  const raw = cookies[`__Host-${name}`] || cookies[name] || '';
  return unseal(raw, config.sessionSecret);
}

export function safeNext(val, fallback) {
  const s = String(val || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : fallback;
}

// ── GitHub OAuth helpers ─────────────────────────────────────────────────────

export async function exchangeToken(code, config, callbackPath) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: `${config.publicUrl}${callbackPath}`,
    }),
  }).catch(() => null);
  const data = r && await r.json().catch(() => null);
  if (!data?.access_token) throw new Error('无法从 GitHub 获取令牌，请稍后重试。');
  return data.access_token;
}

export async function getGithubUser(token) {
  const r = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'robotics-field-notes',
    },
  });
  if (!r.ok) throw new Error('无法读取 GitHub 账号信息。');
  return r.json();
}

export function revokeToken(token, config) {
  fetch(`https://api.github.com/applications/${config.github.clientId}/token`, {
    method: 'DELETE',
    headers: {
      Authorization: `Basic ${utf8ToB64(`${config.github.clientId}:${config.github.clientSecret}`)}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'robotics-field-notes',
    },
    body: JSON.stringify({ access_token: token }),
  }).catch(() => {});
}
