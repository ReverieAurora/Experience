// GET /oauth/admin/callback.node.js — GitHub OAuth callback for admin login.
// Sets __Host-fn_admin (admin privileges) AND __Host-fn_session (site access).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

let _db;
function db() { _db ||= new Database('oauth-state'); return _db; }

function safeNext(val, fallback = '/admin/') {
  const s = String(val || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : fallback;
}

async function exchangeToken(code, flow) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: `${config.publicUrl}/oauth/${flow}/callback.node.js`,
    }),
  }).catch(() => null);
  const data = response && await response.json().catch(() => null);
  if (!data?.access_token) throw new Error('无法从 GitHub 获取令牌，请稍后重试。');
  return data.access_token;
}

async function getGithubUser(token) {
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

function revokeToken(token) {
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

/** Find or create a reader account for the admin's GitHub identity. */
async function ensureReaderAccount(ghLogin, ghName) {
  const existing = await getUserByGithub(ghLogin);
  if (existing) return existing;
  const username = usernameFromGithub(ghLogin);
  const taken = await getUser(username);
  const finalName = taken ? `${username.slice(0, 28)}-gh` : username;
  await createUser(
    { username: finalName, name: ghName || ghLogin, githubLogin: ghLogin, password: null },
    null,
  );
  return getUser(finalName);
}

async function main() {
  await loadConfig();
  const urlState = req.query.state;
  const code = req.query.code;
  const error = req.query.error;

  if (error) {
    res.status(400);
    return document.write('你在 GitHub 上取消了授权。');
  }

  const raw = await db().get(dbKey('state', urlState));
  if (!raw) {
    res.status(400);
    return document.write('登录状态已失效，请重新登录。');
  }
  const saved = JSON.parse(raw);
  if (saved.flow !== 'admin' || saved.exp < Date.now()) {
    res.status(400);
    return document.write('登录状态已失效或过期，请重新登录。');
  }
  db().delete(dbKey('state', urlState));

  const token = await exchangeToken(code, 'admin');
  const ghUser = await getGithubUser(token);
  revokeToken(token);

  const ghLogin = String(ghUser.login).toLowerCase();
  if (!config.github.admins.includes(ghLogin)) {
    res.status(403);
    return document.write(`GitHub 账号 ${ghUser.login} 没有管理权限。`);
  }

  // Admin cookie
  const adminMaxAge = config.adminHours * 3_600_000;
  const adminToken = await seal(
    { gh: ghUser.login, n: ghUser.name || '', e: Date.now() + adminMaxAge },
    config.sessionSecret,
  );

  // Reader session cookie — admins need this to access site content
  const user = await ensureReaderAccount(ghLogin, ghUser.name || ghUser.login);
  const cookies = [hostCookie('__Host-fn_admin', adminToken, adminMaxAge)];
  if (user && !user.disabled) {
    await touchLogin(user.username);
    const sessionMaxAge = config.sessionDays * 86_400_000;
    const sessionToken = await seal(
      { u: user.username, v: user.version, e: Date.now() + sessionMaxAge },
      config.sessionSecret,
    );
    cookies.push(hostCookie('__Host-fn_session', sessionToken, sessionMaxAge));
  }
  setCookies(cookies);
  // 用 HTML meta refresh 跳转，确保 Set-Cookie 和跳转在同一个响应里一起发出。
  const dest = safeNext(saved.next);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  document.write(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${dest}"><title>跳转中…</title><p>正在跳转，请稍候…</p>`);
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(400);
  document.write(err.message || '管理员登录失败。');
});
