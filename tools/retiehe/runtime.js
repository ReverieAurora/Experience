// Retiehe provides req/res/document. res.cookie accepts maxAge in milliseconds.
const CALLBACK = '/oauth/member/callback.node.js';
const MEMBER = '__Host-fn_session';
const ADMIN = '__Host-fn_admin';
const STATE_AGE = 600_000;

function isRuntimeExit(error) {
  return error?.name === 'RuntimeExit' || String(error?.message || '').includes('Response ended');
}
function safeNext(value, fallback = '/') {
  const s = String(value || '');
  return /^\/(?![\/\\])[^\\\u0000-\u001f\u007f]*$/.test(s) || s === '/' ? s : fallback;
}
function safeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function hostCookie(name, value, age) {
  return { name, value, options: { maxAge: age, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' } };
}
function cookie(name) {
  const header = req.headers?.cookie || req.headers?.Cookie || req.headers?.get?.('cookie') || '';
  for (const part of String(header).split(';')) {
    const at = part.indexOf('=');
    if (at < 0 || part.slice(0, at).trim() !== name) continue;
    const value = part.slice(at + 1).trim();
    try { return decodeURIComponent(value); } catch { return value; }
  }
  const parsed = req.cookies?.[name];
  return typeof parsed === 'string' ? parsed : '';
}
function setCookies(cookies = []) {
  for (const { name, value, options } of cookies) res.cookie(name, value, options);
}
function reply(type, status, cookies, extra = {}) {
  res.status(status);
  res.setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  setCookies(cookies || []);
  for (const [key, value] of Object.entries(extra)) res.setHeader(key, value);
}
function json(data, status = 200, cookies, extra) {
  reply('application/json', status, cookies, extra);
  return res.json(data);
}
function html(body, status = 200, cookies) {
  reply('text/html', status, cookies);
  return document.write(body);
}
async function serve(main) {
  try { await main(); }
  catch (error) {
    if (isRuntimeExit(error)) return;
    try { json({ error: error.status ? String(error.message) : '请求失败，请稍后重试。' }, error.status || 500); }
    catch (exit) { if (!isRuntimeExit(exit)) throw exit; }
  }
}
async function session(name, allowed) {
  const s = await unseal(cookie(name), config.sessionSecret);
  return s?.aud === name && allowed.includes(String(s.gh).toLowerCase()) ? s : null;
}
async function readMemberSession() {
  const payload = await unseal(cookie(MEMBER), config.sessionSecret);
  if (payload?.aud !== MEMBER) return null;
  if (payload.typ === 'account') {
    const account = await getAccount(payload.u);
    if (!account || account.disabled || account.version !== payload.v) return null;
    return { username: account.username, name: account.name || account.username, account: true, ownerId: account.ownerId || account.createdAt, mustChangePassword: Boolean(account.mustChangePassword) };
  }
  return payload?.gh && config.github.members.includes(String(payload.gh).toLowerCase())
    ? { ...payload, username: String(payload.gh).toLowerCase(), name: payload.n || payload.gh } : null;
}
function readAdminSession() { return session(ADMIN, config.github.admins); }
async function identity() {
  const [member, administrator] = await Promise.all([readMemberSession(), readAdminSession()]);
  const user = member || administrator;
  return {
    user: user ? { username: user.username || user.gh, name: user.name || user.n || user.username || user.gh, ...(user.account ? { method: 'password', mustChangePassword: user.mustChangePassword } : {}) } : null,
    admin: administrator ? { login: administrator.gh, name: administrator.n || administrator.gh } : null,
  };
}
const stateCookie = flow => `__Host-fn_oauth_${flow}`;
async function startOAuth(flow, next, gh) {
  const nonce = bytesToB64(require('crypto').getRandomValues(new Uint8Array(18)), true);
  const state = await seal({ flow, next, gh, nonce, e: Date.now() + STATE_AGE }, config.sessionSecret);
  const params = new URLSearchParams({
    client_id: config.github.clientId, redirect_uri: config.publicUrl + CALLBACK,
    state, allow_signup: 'false',
  });
  if (flow === 'editor') params.set('scope', 'repo');
  res.setHeader('Cache-Control', 'no-store');
  setCookies([hostCookie(stateCookie(flow), state, STATE_AGE)]);
  return res.redirect('https://github.com/login/oauth/authorize?' + params);
}
async function exchangeToken(code) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.github.clientId, client_secret: config.github.clientSecret,
      code, redirect_uri: config.publicUrl + CALLBACK }),
  });
  const data = await r.json();
  if (!r.ok || typeof data.access_token !== 'string' || !data.access_token) throw new Error('OAuth token exchange failed');
  return data.access_token;
}
async function getGithubUser(token) {
  const r = await fetch('https://api.github.com/user', { headers: {
    Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'robotics-field-notes',
  } });
  if (!r.ok) throw new Error('GitHub user lookup failed');
  const user = await r.json();
  if (typeof user.login !== 'string' || !user.login) throw new Error('GitHub returned no login');
  return user;
}
function revokeToken(token) {
  fetch(`https://api.github.com/applications/${config.github.clientId}/token`, {
    method: 'DELETE', headers: {
      Authorization: `Basic ${utf8ToB64(`${config.github.clientId}:${config.github.clientSecret}`)}`,
      Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'robotics-field-notes',
    }, body: JSON.stringify({ access_token: token }),
  }).catch(() => {});
}
function editorPopup(payload, status = 200, cookies) {
  const origin = JSON.stringify(config.publicUrl);
  const message = JSON.stringify(payload).replace(/</g, '\\u003c');
  return html(`<!doctype html><meta charset="utf-8"><title>编辑器授权</title><p>${safeHtml(payload.error || '授权完成，可以关闭窗口。')}</p><script>if(window.opener){window.opener.postMessage(${message},${origin});window.close();}</script>`, status, cookies);
}

const rateDb = () => { globalThis.__rfnRateDb ||= new Database('login-rate'); return globalThis.__rfnRateDb; };
function dbKey(prefix, value) { return prefix + '_' + [...String(value)].map(c => c.codePointAt(0).toString(16).padStart(4, '0')).join(''); }
function limitKey(scope, value) { return dbKey(scope, String(value).toLowerCase()); }
async function limitWait(key, max) {
  const raw = await rateDb().get(key);
  if (!raw) return 0;
  let bucket;
  try { bucket = JSON.parse(raw); } catch { rateDb().delete(key); return 0; }
  if (bucket.reset <= Date.now()) { rateDb().delete(key); return 0; }
  return bucket.count >= max ? Math.ceil((bucket.reset - Date.now()) / 1000) : 0;
}
async function recordFailure(key) {
  const db = rateDb(), now = Date.now();
  const raw = await db.get(key);
  let bucket;
  try { bucket = raw ? JSON.parse(raw) : null; } catch { bucket = null; }
  if (!bucket || bucket.reset <= now) bucket = { count: 0, reset: now + 15 * 60_000 };
  bucket.count++;
  db.set(key, JSON.stringify(bucket));
}
function clearFailure(key) { rateDb().delete(key); }

function passwordPageUrl(next) { return '/account/password.html?next=' + encodeURIComponent(safeNext(next, '/')); }
