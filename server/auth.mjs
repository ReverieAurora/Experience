// Password hashing, signed session cookies and login rate limiting.
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.mjs';

const scrypt = promisify(scryptCb);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const b64 = (buffer) => Buffer.from(buffer).toString('base64url');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${b64(salt)}$${b64(hash)}`;
}

// Used when the username does not exist, so that response time does not reveal it.
const dummyHash = await hashPassword(randomBytes(12).toString('hex'));

export async function verifyPassword(password, stored) {
  const parts = (stored || dummyHash).split('$');
  if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64url'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return Boolean(stored) && timingSafeEqual(actual, expected);
}

/** Readable random password without ambiguous characters, e.g. "k7m4-qx2p-9wtr". */
export function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[bytes[i] % alphabet.length] + (i % 4 === 3 && i < 11 ? '-' : '');
  return out;
}

// ---------- signed cookies ----------
const sign = (value) => b64(createHmac('sha256', config.sessionSecret).update(value).digest());

export function seal(payload) {
  const body = b64(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

export function unseal(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(mac || '');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    return payload.e > Date.now() ? payload : null;
  } catch { return null; }
}

export function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

export function cookie(name, value, { maxAge, path = '/', sameSite = 'Lax' } = {}) {
  return [
    `${name}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', `SameSite=${sameSite}`,
    config.secureCookies ? 'Secure' : '', maxAge != null ? `Max-Age=${Math.floor(maxAge)}` : '',
  ].filter(Boolean).join('; ');
}

export const READER_COOKIE = config.secureCookies ? '__Host-fn_session' : 'fn_session';
export const ADMIN_COOKIE = config.secureCookies ? '__Host-fn_admin' : 'fn_admin';

// ---------- rate limiting ----------
// Fixed windows in memory: enough for one VPS process.
const buckets = new Map();
export function limited(key, max, windowMs) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) { bucket = { count: 0, reset: now + windowMs }; buckets.set(key, bucket); }
  return bucket.count >= max ? Math.ceil((bucket.reset - now) / 1000) : 0;
}
export function hit(key, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) buckets.set(key, { count: 1, reset: now + windowMs });
  else bucket.count++;
}
export function clear(key) { buckets.delete(key); }
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
}, 60_000).unref();
