// Reader accounts, stored as JSON in DATA_DIR/users.json (outside the repository).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.mjs';
import { hashPassword } from './auth.mjs';

const file = join(config.dataDir, 'users.json');
let users = null;
let writing = Promise.resolve();

export const USERNAME = /^[a-z0-9][a-z0-9_.-]{1,31}$/;
export const normalizeName = (name) => String(name || '').trim().toLowerCase();

async function load() {
  if (users) return users;
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    users = new Map((data.users || []).map((user) => [user.username, user]));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    users = new Map();
  }
  return users;
}

function save() {
  writing = writing.then(async () => {
    await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify({ users: [...users.values()] }, null, 2)}\n`, { mode: 0o600 });
    await rename(tmp, file);
  });
  return writing;
}

/** Public view of an account (never includes the hash). */
export function view(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

export async function getUser(username) {
  return (await load()).get(normalizeName(username)) || null;
}

export async function listUsers() {
  return [...(await load()).values()].sort((a, b) => a.username.localeCompare(b.username)).map(view);
}

export async function createUser({ username, name = '', note = '', password }) {
  const key = normalizeName(username);
  if (!USERNAME.test(key)) throw new UserError('用户名需为 2–32 位小写字母、数字、点、下划线或连字符，并以字母或数字开头。');
  const map = await load();
  if (map.has(key)) throw new UserError(`用户名 ${key} 已存在。`);
  checkPassword(password);
  const now = new Date().toISOString();
  const user = {
    username: key, name: String(name).trim().slice(0, 40), note: String(note).trim().slice(0, 200),
    passwordHash: await hashPassword(password), disabled: false, version: 1,
    createdAt: now, updatedAt: now, lastLoginAt: null,
  };
  map.set(key, user);
  await save();
  return view(user);
}

export async function updateUser(username, changes) {
  const map = await load();
  const user = map.get(normalizeName(username));
  if (!user) throw new UserError('账号不存在。', 404);
  if (changes.name != null) user.name = String(changes.name).trim().slice(0, 40);
  if (changes.note != null) user.note = String(changes.note).trim().slice(0, 200);
  if (changes.disabled != null) {
    user.disabled = Boolean(changes.disabled);
    if (user.disabled) user.version++; // sign out everywhere
  }
  if (changes.password != null) {
    checkPassword(changes.password);
    user.passwordHash = await hashPassword(changes.password);
    user.version++; // old sessions stop working
  }
  if (changes.signOut) user.version++;
  user.updatedAt = new Date().toISOString();
  await save();
  return view(user);
}

export async function deleteUser(username) {
  const map = await load();
  if (!map.delete(normalizeName(username))) throw new UserError('账号不存在。', 404);
  await save();
}

export async function touchLogin(username) {
  const user = (await load()).get(username);
  if (!user) return;
  user.lastLoginAt = new Date().toISOString();
  await save();
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new UserError('密码长度需为 8–128 位。');
  }
}

export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
