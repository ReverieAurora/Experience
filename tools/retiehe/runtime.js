// Retiehe provides req/res/document; the previous implementation also used
// setHeader('Set-Cookie', string[]) and treats response termination as normal.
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
  return `${name}=${encodeURIComponent(value)}; Max-Age=${Math.floor(age / 1000)}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}
function cookie(name) { return req.cookies?.[name] || ''; }
function reply(type, status, cookies) {
  res.status(status);
  res.setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (cookies?.length) res.setHeader('Set-Cookie', cookies);
}
function json(data, status = 200, cookies) {
  reply('application/json', status, cookies);
  return res.json(data);
}
function html(body, status = 200, cookies) {
  reply('text/html', status, cookies);
  return document.write(body);
}
function serve(main) {
  return main().catch(error => {
    if (!isRuntimeExit(error)) return json({ error: '请求失败，请稍后重试。' }, 500);
  });
}
async function session(name, allowed) {
  const s = await unseal(cookie(name), config.sessionSecret);
  return s?.aud === name && allowed.includes(String(s.gh).toLowerCase()) ? s : null;
}
function readMemberSession() { return session(MEMBER, config.github.members); }
function readAdminSession() { return session(ADMIN, config.github.admins); }
async function identity() {
  const [member, administrator] = await Promise.all([readMemberSession(), readAdminSession()]);
  const user = member || administrator;
  return {
    user: user ? { username: user.gh, name: user.n } : null,
    admin: administrator ? { login: administrator.gh, name: administrator.n } : null,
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
  res.setHeader('Set-Cookie', [hostCookie(stateCookie(flow), state, STATE_AGE)]);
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
