// Local preview server. Zero dependencies.
// Usage: node tools/serve.mjs [port]
// Only listens on loopback. Preview edits live in memory until the process exits.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { buildIndex, docsRoot, listJson } from './build.mjs';
import { build as esbuild } from 'esbuild';

const site = JSON.parse(await readFile(join(docsRoot, 'site.json'), 'utf8'));
const base = site.basePath || '/';
const port = Number(process.argv[2] ?? 8080);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4',
};

const edits = new Map();
let user = { username: 'local-test', name: '本地预览' };
let admin = { login: user.username };
const previewAccounts = new Map();
const shaOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sendJson = (response, data, status = 200) => response.writeHead(status, {
  'content-type': types['.json'], 'cache-control': 'no-store',
}).end(JSON.stringify(data));

const previewHash = password => createHash('sha256').update(String(password)).digest('hex');
const previewPassword = () => { const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789', bytes = Array.from(crypto.getRandomValues(new Uint8Array(15)), n => alphabet[n % alphabet.length]); return `${bytes.slice(0,5).join('')}-${bytes.slice(5,10).join('')}-${bytes.slice(10).join('')}`; };
async function readJson(request) {
  let input = '';
  for await (const chunk of request) {
    input += chunk.toString('utf8');
    if (input.length > 2 * 1024 * 1024) throw Object.assign(new Error('请求过大。'), { status: 413 });
  }
  try { return input ? JSON.parse(input) : {}; } catch { throw Object.assign(new Error('JSON 格式不正确。'), { status: 400 }); }
}

async function repoPreview(request, response, path) {
  const prefix = `api/preview/repo/repos/${site.repo}/`;
  const route = path.slice(prefix.length);
  if (request.method === 'GET' && route === 'commits') return sendJson(response, []);
  if (request.method === 'GET' && route === 'actions/runs') return sendJson(response, { workflow_runs: [] });
  const match = /^contents\/docs\/((?:content\/(?:taxonomy\.json|experience\/[\p{L}\p{N}_-]+\/[\w-]+\.json|(?:projects|resources)\/[\w-]+\.json))|media\/[\w-]+\.(?:png|jpg|gif|webp|avif))$/u.exec(route);
  if (!match) return sendJson(response, { message: '未知的预览文件。' }, 404);
  const file = match[1];
  let current = edits.get(file);
  if (current === undefined) current = await readFile(join(docsRoot, file)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (request.method === 'GET') return current
    ? sendJson(response, { content: current.toString('base64'), sha: shaOf(current) })
    : sendJson(response, { message: '文件不存在。' }, 404);
  if (!['PUT', 'DELETE'].includes(request.method)) return sendJson(response, { message: '不支持的方法。' }, 405);
  if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) {
    return sendJson(response, { message: '来源不匹配。' }, 403);
  }
  let input = '';
  for await (const chunk of request) {
    input += chunk.toString('utf8');
    if (input.length > 8 * 1024 * 1024) return sendJson(response, { message: '文件过大。' }, 413);
  }
  const body = JSON.parse(input);
  if (file.startsWith('media/') && Buffer.from(body.content || '', 'base64').length > 4 * 1024 * 1024) return sendJson(response, { message: '热铁盒限制图片不超过 4 MB。' }, 413);
  if (edits.has(file)) current = edits.get(file);
  if ((current ? shaOf(current) : undefined) !== body.sha) {
    return sendJson(response, { message: '版本冲突。' }, 409);
  }
  if (request.method === 'DELETE') {
    edits.set(file, null);
    return sendJson(response, {});
  }
  if (typeof body.content !== 'string') return sendJson(response, { message: '缺少文件内容。' }, 400);
  const bytes = Buffer.from(body.content, 'base64');
  edits.set(file, bytes);
  return sendJson(response, { content: { sha: shaOf(bytes) } }, current ? 200 : 201);
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return response.writeHead(400).end(); }
  if (!path.startsWith(base)) {
    response.writeHead(302, { location: base });
    response.end();
    return;
  }
  path = path.slice(base.length);
  try {
    if (path === 'auth/login.node.js' && request.method === 'POST') {
      const body = await readJson(request), username = String(body.username || '').trim().toLowerCase(), password = String(body.password || '');
      const isPresetMember = username === 'preview-member' && password === 'preview-only';
      const isPresetAdmin = username === 'local-test' && password === 'preview-only';
      const imported = previewAccounts.get(username);
      if (!username || !(isPresetMember || isPresetAdmin || (imported && imported.passwordHash === previewHash(password) && !imported.disabled))) return sendJson(response, { error: '本地预览：账号或密码不正确。' }, 401);
      user = { username, name: imported?.name || (isPresetAdmin ? '本地管理员' : '本地预览队员'), ...(imported || isPresetMember ? { method: 'password' } : {}), mustChangePassword: Boolean(imported?.mustChangePassword) };
      admin = isPresetAdmin ? { login: 'local-test' } : null;
      const next = String(body.next || '/');
      return sendJson(response, { ok: true, next: imported?.mustChangePassword ? `/account/password.html?next=${encodeURIComponent(next)}` : next });
    }
    if (path === 'auth/password.node.js' && request.method === 'POST') {
      const body = await readJson(request), username = user?.username || '';
      const account = previewAccounts.get(username);
      if (!account || account.passwordHash !== previewHash(body.oldPassword || '')) return sendJson(response, { error: '当前密码不正确。' }, 400);
      if (typeof body.newPassword !== 'string' || body.newPassword.length < 1 || body.newPassword.length > 128) return sendJson(response, { error: '新密码最多 128 位。' }, 400);
      account.passwordHash = previewHash(body.newPassword); account.mustChangePassword = false; account.version++;
      user.mustChangePassword = false;
      return sendJson(response, { ok: true, next: String(body.next || '/') });
    }
    if (path === 'api/admin/users.node.js' || path === 'api/admin/users/import.node.js' || path === 'api/admin/users/manage.node.js') {
      if (!admin) return sendJson(response, { error: '本地预览管理员未登录。' }, 401);
      if (path === 'api/admin/users.node.js' && request.method === 'GET') return sendJson(response, { users: [...previewAccounts.values()].map(({ password, passwordHash, ...row }) => row) });
      if (path === 'api/admin/users.node.js' && request.method === 'POST') {
        const body = await readJson(request), username = String(body.username || '').trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9_.-]{1,31}$/.test(username)) return sendJson(response, { error: '用户名格式不正确。' }, 400);
        if (previewAccounts.has(username)) return sendJson(response, { error: '账号已存在。' }, 409);
        const password = body.password || previewPassword();
        const row = { username, name: String(body.name || ''), note: String(body.note || ''), disabled: false, mustChangePassword: true, version: 1, createdAt: new Date().toISOString(), lastLoginAt: null };
        previewAccounts.set(username, { ...row, passwordHash: previewHash(password) });
        return sendJson(response, { user: row, password: body.password ? null : password }, 201);
      }
      if (path === 'api/admin/users/import.node.js' && request.method === 'POST') {
        const body = await readJson(request), lines = String(body.csv || '').split(/\r?\n/).filter(line => line.trim());
        const rows = lines.slice(/^username,/i.test(lines[0] || '') ? 1 : 0).map(line => line.split(',').map(value => value.trim()));
        const names = new Set();
        for (const row of rows) { const name = (row[0] || '').toLowerCase(); if (!/^[a-z0-9][a-z0-9_.-]{1,31}$/.test(name) || names.has(name) || previewAccounts.has(name)) return sendJson(response, { error: `账号 ${name || '（空）'} 格式错误或已存在。` }, 409); names.add(name); }
        const created = [], credentials = [];
        for (const row of rows) { const [raw, display = '', note = '', given = ''] = row, username = raw.toLowerCase(), password = given || previewPassword(); const entry = { username, name: display, note, disabled: false, mustChangePassword: true, version: 1, createdAt: new Date().toISOString(), lastLoginAt: null }; previewAccounts.set(username, { ...entry, passwordHash: previewHash(password) }); created.push(entry); if (!given) credentials.push({ username, password }); }
        return sendJson(response, { users: created, credentials });
      }
      if (path === 'api/admin/users/manage.node.js') {
        const username = String(url.searchParams.get('u') || '').toLowerCase(), entry = previewAccounts.get(username);
        if (!entry) return sendJson(response, { error: '账号不存在。' }, 404);
        if (request.method === 'DELETE') { previewAccounts.delete(username); return sendJson(response, { ok: true }); }
        if (request.method === 'PATCH') { const body = await readJson(request); if (body.name != null) entry.name = String(body.name); if (body.note != null) entry.note = String(body.note); if (body.disabled != null) { entry.disabled = Boolean(body.disabled); if(entry.disabled)entry.version++; } if (body.resetPassword) { entry.password = previewPassword(); entry.passwordHash = previewHash(entry.password); entry.mustChangePassword = true; entry.version++; } const { password, passwordHash, ...view } = entry; return sendJson(response, { user: view, password: body.resetPassword ? entry.password : null }); }
      }
      return sendJson(response, { error: '本地预览不支持此操作。' }, 405);
    }
    if (['site.node.js', 'api/site'].includes(path)) return sendJson(response, { ...site, user, admin, oauth: true, platform: '本地预览', localPreview: true });
    if (['auth/me.node.js', 'api/auth/me'].includes(path)) return sendJson(response, { user, admin });
    if (['content.node.js', 'api/content'].includes(path)) {
      const key = url.searchParams.get('path') || '';
      if (!/^content\/(?:experience\/[a-z0-9_-]+\/[\w-]+\.json|projects\/[\w-]+\.json|resources\/[\w-]+\.json)$/i.test(key)) return sendJson(response, { error: 'Not found' }, 404);
      const value = edits.has(key) ? edits.get(key) : await readFile(join(docsRoot, key)).catch(() => null);
      return value ? sendJson(response, JSON.parse(value.toString('utf8'))) : sendJson(response, { error: 'Not found' }, 404);
    }
    if (['auth/logout.node.js', 'api/auth/logout'].includes(path) && request.method === 'POST') { user = null; admin = null; return sendJson(response, { ok: true }); }
    if (['assets/img/inscription.node.js', 'api/assets/img/inscription.node.js'].includes(path)) { const svg = await readFile(join(docsRoot, 'assets/img/inscription.svg')); return response.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8' }).end(svg); }
    if (path.startsWith(`api/preview/repo/repos/${site.repo}/`)) return await repoPreview(request, response, path);
    if (path === 'assets/img/inscription.node.js') { const svg = await readFile(join(docsRoot, 'assets/img/inscription.svg')); return response.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8' }).end(svg); }
    if (path === 'admin/dashboard.node.js') {
      if (!admin) return sendJson(response, { error: '本地预览管理员未登录。' }, 401);
      return sendJson(response, { commits: [], workflow_runs: [], errors: {} });
    }
    if (path === 'admin/admin-bundle.node.js') {
      const bundle = await esbuild({ entryPoints: [join(docsRoot, 'admin/admin.js')], bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020', minify: true, legalComments: 'none' });
      return response.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(bundle.outputFiles[0].text);
    }
    if (path === 'oauth/member/start.node.js') return response.writeHead(302, { location: url.searchParams.get('next') || '/' }).end();
    if (path === 'oauth/admin/start.node.js') return response.writeHead(302, { location: url.searchParams.get('next') || '/admin/' }).end();
    if (path === 'oauth/editor/start.node.js') return response.writeHead(302, { location: '/editor/' }).end();
    if (path.startsWith('media/') && edits.has(path)) {
      const bytes = edits.get(path);
      if (!bytes) return response.writeHead(404).end();
      return response.writeHead(200, { 'content-type': types[extname(path)], 'cache-control': 'no-store' }).end(bytes);
    }
    if (['data/index.json', 'data/index.node.js'].includes(path)) {
      const { index, warnings } = await buildIndex({
        async readContent(file) {
          const key = relative(docsRoot, file).split(sep).join('/');
          return JSON.parse((edits.get(key) ?? await readFile(file)).toString('utf8'));
        },
        async listContent(dir) {
          const files = new Set(await listJson(dir));
          for (const [key, value] of edits) {
            const file = join(docsRoot, key);
            if (dirname(file) !== dir) continue;
            if (value) files.add(file);
            else files.delete(file);
          }
          return [...files];
        },
      });
      for (const warning of warnings) console.log(`警告：${warning}`);
      response.writeHead(200, { 'content-type': types['.json'], 'cache-control': 'no-store' });
      response.end(JSON.stringify(index));
      return;
    }
    if (path === 'content.node.js') {
      const key = url.searchParams.get('path') || '';
      if (!/^content\/(?:experience\/[a-z0-9_-]+\/[\w-]+\.json|projects\/[\w-]+\.json|resources\/[\w-]+\.json)$/i.test(key)) return sendJson(response, { error: 'Not found' }, 404);
      const value = edits.has(key) ? edits.get(key) : await readFile(join(docsRoot, key)).catch(() => null);
      return value ? sendJson(response, JSON.parse(value.toString('utf8'))) : sendJson(response, { error: 'Not found' }, 404);
    }
    if (edits.get(path) && path.startsWith('content/')) return sendJson(response, JSON.parse(edits.get(path).toString('utf8')));
    if (edits.has(path) && path.startsWith('content/')) return response.writeHead(404).end();
    let file = normalize(join(docsRoot, path));
    if (!file.startsWith(normalize(docsRoot)) || file.split(sep).includes('..')) throw Object.assign(new Error(), { code: 'ENOENT' });
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(body);
  } catch (error) {
    const missing = error.code === 'ENOENT' || error.code === 'ENOTDIR';
    response.writeHead(missing ? 404 : 500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(missing ? '404 Not Found' : String(error));
  }
}).listen(port, '127.0.0.1', function () {
  const origin = `http://127.0.0.1:${this.address().port}${base}`;
  console.log(`本地预览：${origin}`);
  console.log(`编辑后台：${origin}editor/（模拟数据仅保存在内存）`);
});
