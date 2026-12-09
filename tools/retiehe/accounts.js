// KV-backed member accounts for the Retiehe cloud-function bundle.
// One account per key; plaintext passwords are never persisted.
const ACCOUNT_RE = /^[a-z0-9][a-z0-9_.-]{1,31}$/;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
let _accountDb;
function accountDb() { _accountDb ||= new Database('accounts'); return _accountDb; }
function normalizeUsername(value) { return String(value || '').trim().toLowerCase(); }
function accountKey(username) { return 'acct_' + [...normalizeUsername(username)].map(c => c.codePointAt(0).toString(16).padStart(4, '0')).join(''); }
function accountView(user, lastLoginAt = null) {
  const { passwordHash, ...view } = user;
  return { ...view, lastLoginAt };
}
async function getAccount(username) {
  const raw = await accountDb().get(accountKey(username));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
async function listAccounts() {
  const keys = await accountDb().listKeys();
  const accountKeys = keys.filter(key => key.startsWith('acct_'));
  const rows = await Promise.all(accountKeys.map(async key => {
    const [raw, last] = await Promise.all([accountDb().get(key), accountDb().get('last_' + key.slice(5))]);
    if (!raw) return null;
    try { return accountView(JSON.parse(raw), last || null); } catch { return null; }
  }));
  return rows.filter(Boolean).sort((a, b) => a.username.localeCompare(b.username));
}
function checkAccountInput(username, password) {
  if (!ACCOUNT_RE.test(username)) throw Object.assign(new Error('用户名需为 2–32 位小写字母、数字、点、下划线或连字符，并以字母或数字开头。'), { status: 400 });
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw Object.assign(new Error('密码长度需为 12–128 位。'), { status: 400 });
  }
}
function deriveScrypt(password, salt, params = SCRYPT) {
  return new Promise((resolve, reject) => require('crypto').scrypt(String(password).normalize('NFKC'), salt, 64, params,
    (error, key) => error ? reject(error) : resolve(new Uint8Array(key))));
}
function encode64(bytes) { return Buffer.from(bytes).toString('base64url'); }
function decode64(value) { return new Uint8Array(Buffer.from(value, 'base64url')); }
async function hashPassword(password) {
  const salt = require('crypto').randomBytes(16);
  const hash = await deriveScrypt(password, salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${encode64(salt)}$${encode64(hash)}`;
}
async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  const valid = parts.length === 6 && parts[0] === 'scrypt' && parts[1] === String(SCRYPT.N)
    && parts[2] === String(SCRYPT.r) && parts[3] === String(SCRYPT.p) && parts[4].length === 22 && parts[5].length === 86;
  const actual = await deriveScrypt(password, valid ? decode64(parts[4]) : new Uint8Array(16));
  return valid && timingSafeEqual(actual, decode64(parts[5]));
}
function accountVersion() { return encode64(randomBytes(18)); }
async function ensureAccountUnchanged(user) {
  const current = await getAccount(user.username);
  if (JSON.stringify(current) !== JSON.stringify(user)) {
    throw Object.assign(new Error('账号已更新，请刷新后重试。'), { status: 409 });
  }
}
function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = require('crypto').randomBytes(15);
  const chars = [...bytes].map(byte => alphabet[byte % alphabet.length]);
  return `${chars.slice(0, 5).join('')}-${chars.slice(5, 10).join('')}-${chars.slice(10).join('')}`;
}
async function createAccount({ username, name = '', note = '', password }) {
  username = normalizeUsername(username);
  name = String(name || '').trim().slice(0, 40);
  note = String(note || '').trim().slice(0, 200);
  checkAccountInput(username, password);
  if (await getAccount(username)) throw Object.assign(new Error(`账号 ${username} 已存在。`), { status: 409 });
  const passwordHash = await hashPassword(password);
  if (await getAccount(username)) throw Object.assign(new Error(`账号 ${username} 已存在。`), { status: 409 });
  const now = new Date().toISOString();
  const user = { username, name, note, passwordHash, disabled: false, mustChangePassword: true, version: accountVersion(),
    createdAt: now, updatedAt: now };
  accountDb().set(accountKey(username), JSON.stringify(user));
  return accountView(user);
}
async function updateAccount(username, changes = {}) {
  username = normalizeUsername(username);
  const user = await getAccount(username);
  if (!user) throw Object.assign(new Error('账号不存在。'), { status: 404 });
  const original = { ...user };
  if (changes.name != null) user.name = String(changes.name).trim().slice(0, 40);
  if (changes.note != null) user.note = String(changes.note).trim().slice(0, 200);
  if (changes.disabled != null) {
    user.disabled = changes.disabled === true || changes.disabled === 'true';
    if (user.disabled) user.version = accountVersion();
  }
  if (changes.password != null) {
    checkAccountInput(username, changes.password);
    user.passwordHash = await hashPassword(changes.password);
    user.mustChangePassword = true;
    user.version = accountVersion();
  }
  if (changes.signOut) user.version = accountVersion();
  user.updatedAt = new Date().toISOString();
  await ensureAccountUnchanged(original);
  accountDb().set(accountKey(username), JSON.stringify(user));
  const login = await accountDb().get('last_' + accountKey(username).slice(5));
  return accountView(user, login || null);
}
async function deleteAccount(username) {
  username = normalizeUsername(username);
  if (!await getAccount(username)) throw Object.assign(new Error('账号不存在。'), { status: 404 });
  const key = accountKey(username);
  accountDb().delete(key);
  accountDb().delete('last_' + key.slice(5));
}
async function touchAccountLogin(username) {
  const key = accountKey(username);
  accountDb().set('last_' + key.slice(5), new Date().toISOString());
}
