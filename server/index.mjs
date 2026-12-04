// 机你太美 · access gateway.
// Readers sign in with accounts created by an admin; admins sign in with GitHub.
// Every page, article and image is served only after sign-in.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config, checkConfig, oauthReady } from './config.mjs';
import { ADMIN_COOKIE, READER_COOKIE, clear, cookie, hit, limited, parseCookies, seal, unseal, verifyPassword, generatePassword } from './auth.mjs';
import { createUser, deleteUser, getUser, listUsers, normalizeName, touchLogin, updateUser, UserError } from './users.mjs';
import { getIndex, getSyncState, startSync, sync, verifyWebhook } from './content.mjs';
import { cmsResult, finishOAuth, githubUser, proxyApi, revokeToken, startOAuth } from './github.mjs';
import { clientIp, json, readBody, readForm, redirect, resolveFile, safeNext, sameOrigin, send, serveFile } from './http.mjs';

const problems = checkConfig();
if (problems.length) {
  for (const problem of problems) console.error(`配置错误：${problem}`);
  process.exit(1);
}

const DAY = 86_400_000;
const PUBLIC = [/^\/login(\.html)?$/, /^\/assets\/(css|fonts|img)\//, /^\/assets\/js\/(theme-init|pages\/login)\.js$/, /^\/favicon\.ico$/];
const site = JSON.parse(await readFile(join(config.docsRoot, 'site.json'), 'utf8'));

// ---------- sessions ----------
async function readerSession(req) {
  const payload = unseal(parseCookies(req.headers.cookie)[READER_COOKIE]);
  if (!payload?.u) return null;
  const user = await getUser(payload.u);
  if (!user || user.disabled || user.version !== payload.v) return null;
  return { username: user.username, name: user.name || user.username };
}

function adminSession(req) {
  const payload = unseal(parseCookies(req.headers.cookie)[ADMIN_COOKIE]);
  if (!payload?.gh || !config.github.admins.includes(payload.gh.toLowerCase())) return null;
  return { login: payload.gh, name: payload.n || payload.gh };
}

const isPage = (req, pathname) => req.method === 'GET' && (pathname.endsWith('/') || pathname.endsWith('.html') || !/\.[a-z0-9]+$/i.test(pathname));
const toLogin = (res, req) => redirect(res, `/login?next=${encodeURIComponent(safeNext(req.url))}`);

// ---------- handlers ----------
async function login(req, res) {
  if (!sameOrigin(req)) return json(res, 403, { error: '请求来源不正确。' });
  const form = await readForm(req);
  const username = normalizeName(form.username);
  const ip = clientIp(req);
  const wait = limited(`ip:${ip}`, 20, 15 * 60_000) || limited(`user:${username}`, 8, 15 * 60_000);
  if (wait) return json(res, 429, { error: `尝试次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试。` }, { 'Retry-After': String(wait) });
  const user = await getUser(username);
  const ok = await verifyPassword(form.password || '', user?.passwordHash);
  if (!ok || !user || user.disabled) {
    hit(`ip:${ip}`, 15 * 60_000);
    hit(`user:${username}`, 15 * 60_000);
    return json(res, 401, { error: user?.disabled && ok ? '这个账号已被停用，请联系管理员。' : '用户名或密码不正确。' });
  }
  clear(`user:${username}`);
  await touchLogin(user.username);
  const maxAge = config.sessionDays * DAY;
  json(res, 200, { ok: true, next: safeNext(form.next) }, {
    'Set-Cookie': cookie(READER_COOKIE, seal({ u: user.username, v: user.version, e: Date.now() + maxAge }), { maxAge: maxAge / 1000 }),
  });
}

function logout(req, res) {
  if (!sameOrigin(req)) return json(res, 403, { error: '请求来源不正确。' });
  res.setHeader('Set-Cookie', [cookie(READER_COOKIE, '', { maxAge: 0 }), cookie(ADMIN_COOKIE, '', { maxAge: 0 })]);
  json(res, 200, { ok: true });
}

async function adminCallback(req, res) {
  try {
    const { token, saved } = await finishOAuth(req, res, 'admin');
    const user = await githubUser(token);
    revokeToken(token); // only needed to learn who signed in
    if (!config.github.admins.includes(String(user.login).toLowerCase())) {
      return send(res, 403, `GitHub 账号 ${user.login} 没有管理权限。`, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    const maxAge = config.adminHours * 3600_000;
    res.setHeader('Set-Cookie', [res.getHeader('Set-Cookie'),
      cookie(ADMIN_COOKIE, seal({ gh: user.login, n: user.name || '', e: Date.now() + maxAge }), { maxAge: maxAge / 1000 })].flat().filter(Boolean));
    redirect(res, safeNext(saved.next, '/admin/'));
  } catch (error) {
    send(res, 400, String(error.message));
  }
}

async function cmsCallback(req, res) {
  try {
    const { token } = await finishOAuth(req, res, 'cms');
    cmsResult(res, { token });
  } catch (error) {
    cmsResult(res, { error: String(error.message) });
  }
}

async function adminApi(req, res, pathname) {
  if (!adminSession(req)) return json(res, 401, { error: '请先用 GitHub 管理员账号登录。' });
  if (req.method !== 'GET' && !sameOrigin(req)) return json(res, 403, { error: '请求来源不正确。' });
  const route = pathname.slice('/api/admin'.length);
  try {
    if (route === '/status' && req.method === 'GET') {
      const { index } = getIndex();
      return json(res, 200, {
        sync: getSyncState(), webhook: Boolean(config.sync.webhookSecret), oauth: oauthReady(),
        counts: index ? { experience: index.experience.length, projects: index.projects.length, resources: index.resources.length } : null,
      });
    }
    if (route === '/sync' && req.method === 'POST') { await sync('admin'); return json(res, 200, { sync: getSyncState() }); }
    if (route === '/users' && req.method === 'GET') return json(res, 200, { users: await listUsers() });
    if (route === '/users' && req.method === 'POST') {
      const body = await readForm(req);
      const password = body.password || generatePassword();
      const user = await createUser({ ...body, password });
      return json(res, 201, { user, password: body.password ? undefined : password });
    }
    const match = route.match(/^\/users\/([^/]+)$/);
    if (match) {
      const username = decodeURIComponent(match[1]);
      if (req.method === 'DELETE') { await deleteUser(username); return json(res, 200, { ok: true }); }
      if (req.method === 'PATCH') {
        const body = await readForm(req);
        const generated = body.resetPassword ? generatePassword() : undefined;
        const user = await updateUser(username, { ...body, password: generated ?? body.password });
        return json(res, 200, { user, password: generated });
      }
    }
    json(res, 404, { error: '未知接口。' });
  } catch (error) {
    if (error instanceof UserError) return json(res, error.status, { error: error.message });
    throw error;
  }
}

async function serveStatic(req, res, pathname, { reader, admin }) {
  if (pathname === '/data/index.json') {
    const { index, etag } = getIndex();
    if (!index) return send(res, 503, '内容索引正在生成，请稍后刷新。');
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
    return send(res, 200, JSON.stringify(index), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-cache', ETag: etag });
  }
  if (pathname === '/site.json') {
    return json(res, 200, {
      ...site, basePath: '/', oauth: oauthReady(), apiProxy: config.github.apiProxy,
      user: reader, admin: admin ? { login: admin.login } : null,
    }, { 'Cache-Control': 'private, no-store' });
  }
  const found = await resolveFile(config.docsRoot, pathname === '/login' ? '/login.html' : pathname);
  if (found?.redirect) return redirect(res, found.redirect);
  if (!found) return send(res, 404, '404 · 页面不存在');
  const longCache = /^\/(assets\/(fonts|vendor|img)|editor\/vendor|media)\//.test(pathname);
  serveFile(req, res, found, { maxAge: longCache ? 86_400 : 0 });
}

async function handle(req, res) {
  const url = new URL(req.url, config.publicUrl);
  const { pathname } = url;

  // Public endpoints
  if (pathname === '/healthz') return send(res, 200, 'ok');
  if (pathname === '/hooks/github' && req.method === 'POST') {
    const body = await readBody(req, 5 * 1024 * 1024);
    if (!verifyWebhook(body, req.headers['x-hub-signature-256'])) return send(res, 401, 'bad signature');
    send(res, 202, 'accepted');
    if (req.headers['x-github-event'] !== 'ping') sync('webhook');
    return;
  }
  if (pathname === '/auth/login' && req.method === 'POST') return login(req, res);
  if (pathname === '/auth/logout' && req.method === 'POST') return logout(req, res);
  if (pathname === '/oauth/admin/start') return startOAuth(res, 'admin', '', { next: safeNext(url.searchParams.get('next'), '/admin/') });
  if (pathname === '/oauth/admin/callback') return adminCallback(req, res);

  const reader = await readerSession(req);
  const admin = adminSession(req);
  const allowed = Boolean(reader || admin);

  if (pathname === '/auth/me') return json(res, 200, { user: reader, admin: admin ? { login: admin.login, name: admin.name } : null });
  if (PUBLIC.some((pattern) => pattern.test(pathname))) {
    if (allowed && /^\/login(\.html)?$/.test(pathname)) return redirect(res, safeNext(url.searchParams.get('next')));
    return serveStatic(req, res, pathname, { reader, admin });
  }

  // Admin console and its API
  if (pathname.startsWith('/api/admin/')) return adminApi(req, res, pathname);
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!admin) return redirect(res, `/oauth/admin/start?next=${encodeURIComponent(safeNext(pathname))}`);
    return serveStatic(req, res, pathname, { reader, admin });
  }

  if (!allowed) {
    if (isPage(req, pathname)) return toLogin(res, req);
    return send(res, 401, '请先登录。');
  }

  // Signed-in readers
  if (pathname === '/oauth/cms/auth') return startOAuth(res, 'cms', url.searchParams.get('scope') === 'public_repo' ? 'public_repo' : 'repo');
  if (pathname === '/oauth/cms/callback') return cmsCallback(req, res);
  if (pathname.startsWith('/gh/api/')) {
    if (!config.github.apiProxy) return send(res, 404, 'GitHub API 代理未启用。');
    return proxyApi(req, res, pathname, url.search);
  }
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method Not Allowed');
  return serveStatic(req, res, pathname, { reader, admin });
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) send(res, error.status || 500, error.status ? error.message : '服务器出错了，请稍后重试。');
    else res.destroy();
  });
});

await startSync();
server.listen(config.port, config.host, () => {
  console.log(`机你太美网关已启动：http://${config.host}:${config.port}  对外地址：${config.publicUrl}`);
  if (!oauthReady()) console.log('提示：未配置 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET，管理后台和编辑后台的 GitHub 登录暂不可用。');
  if (!config.github.admins.length) console.log('提示：ADMIN_GITHUB_USERS 为空，没有人能进入 /admin/。');
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
