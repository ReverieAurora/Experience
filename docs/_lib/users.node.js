// KV-backed user accounts. Each user is stored as acct_<hex> in Database('users').
// Password hashing functions are passed in by the caller to avoid circular imports.

const USERNAME = /^[a-z0-9][a-z0-9_.-]{1,31}$/;
const normalizeName = (name) => String(name || '').trim().toLowerCase();

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

let _usersDb;
function usersDb() {
  // eslint-disable-next-line no-undef -- Database is injected by 热铁盒 at runtime
  _usersDb ||= new Database('users');
  return _usersDb;
}

function userView(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

async function getUser(username) {
  const data = await usersDb().get(dbKey('acct', normalizeName(username)));
  return data ? JSON.parse(data) : null;
}

async function listUsers() {
  const keys = await usersDb().listKeys();
  const rows = await Promise.all(
    keys.filter((k) => k.startsWith('acct_')).map(async (k) => {
      const v = await usersDb().get(k);
      return v ? JSON.parse(v) : null;
    }),
  );
  return rows
    .filter(Boolean)
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(userView);
}

/** Look up a user by their GitHub login. Scans all users — fine for small teams. */
async function getUserByGithub(login) {
  const normalLogin = String(login).toLowerCase();
  // Fast path: GitHub login often matches the system username
  const direct = await getUser(normalLogin);
  if (direct && direct.githubLogin === normalLogin) return direct;
  // Full scan
  const keys = await usersDb().listKeys();
  for (const k of keys.filter((k) => k.startsWith('acct_'))) {
    const v = await usersDb().get(k);
    if (!v) continue;
    const user = JSON.parse(v);
    if (user.githubLogin === normalLogin) return user;
  }
  return null;
}

/**
 * Derive a valid system username from a GitHub login.
 * GitHub usernames are [a-zA-Z0-9-], 1–39 chars. We normalise and clamp to fit our regex.
 */
function usernameFromGithub(login) {
  const base = String(login).toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const trimmed = base.replace(/^[^a-z0-9]+/, ''); // must start with letter or digit
  const padded = trimmed.length < 2 ? `gh${trimmed}` : trimmed;
  return padded.slice(0, 32);
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new UserError('密码长度需为 8–128 位。');
  }
}

/**
 * Create a new user account.
 * password is optional when githubLogin is provided (GitHub-only account).
 */
async function createUser({ username, name = '', note = '', password, githubLogin }, hashFn) {
  const key = normalizeName(username);
  if (!USERNAME.test(key)) {
    throw new UserError('用户名需为 2–32 位小写字母、数字、点、下划线或连字符，并以字母或数字开头。');
  }
  if (await getUser(key)) throw new UserError(`用户名 ${key} 已存在。`);
  if (password != null) checkPassword(password);
  const now = new Date().toISOString();
  const user = {
    username: key,
    name: String(name).trim().slice(0, 40),
    note: String(note).trim().slice(0, 200),
    passwordHash: password != null ? await hashFn(password) : null,
    githubLogin: githubLogin ? String(githubLogin).toLowerCase() : undefined,
    disabled: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  usersDb().set(dbKey('acct', key), JSON.stringify(user));
  return userView(user);
}

async function updateUser(username, changes, hashFn) {
  const user = await getUser(username);
  if (!user) throw new UserError('账号不存在。', 404);
  if (changes.name != null) user.name = String(changes.name).trim().slice(0, 40);
  if (changes.note != null) user.note = String(changes.note).trim().slice(0, 200);
  if (changes.disabled != null) {
    const val = changes.disabled;
    user.disabled = val === 'true' || val === true;
    if (user.disabled) user.version++;
  }
  if (changes.password != null) {
    checkPassword(changes.password);
    user.passwordHash = await hashFn(changes.password);
    user.version++;
  }
  if ('githubLogin' in changes) {
    user.githubLogin = changes.githubLogin ? String(changes.githubLogin).toLowerCase() : undefined;
  }
  if (changes.signOut) user.version++;
  user.updatedAt = new Date().toISOString();
  usersDb().set(dbKey('acct', user.username), JSON.stringify(user));
  return userView(user);
}

async function deleteUser(username) {
  const user = await getUser(username);
  if (!user) throw new UserError('账号不存在。', 404);
  usersDb().delete(dbKey('acct', user.username));
}

async function touchLogin(username) {
  const user = await getUser(username);
  if (!user) return;
  user.lastLoginAt = new Date().toISOString();
  usersDb().set(dbKey('acct', user.username), JSON.stringify(user));
}

module.exports = {
  USERNAME, normalizeName, UserError, userView,
  getUser, getUserByGithub, usernameFromGithub, listUsers,
  createUser, updateUser, deleteUser, touchLogin,
};
