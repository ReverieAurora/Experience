// GET /oauth/member/callback.node.js — GitHub OAuth callback for members (and admins).
// Sets __Host-fn_session for everyone; also sets __Host-fn_admin when the GitHub user is an admin.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

let _db;
function db() { _db ||= new Database('oauth-state'); return _db; }

function safeNext(val, fallback = '/') {
  const s = String(val || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : fallback;
}

async function exchangeToken(code) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: `${config.publicUrl}/oauth/member/callback.node.js`,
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

/** Find or create the reader account for a GitHub user. Returns the full user object. */
async function findOrCreateUser(ghLogin, ghName) {
  // 1. Look up by githubLogin field
  const existing = await getUserByGithub(ghLogin);
  if (existing) return existing;

  // 2. Derive a username and create an account
  const base = usernameFromGithub(ghLogin);
  let username = base;

  // Handle unlikely username collision (taken by someone without githubLogin)
  if (await getUser(username)) {
    username = base.slice(0, 28) + '-gh';
    if (await getUser(username)) {
      // Last resort: append 4 hex chars
      username = base.slice(0, 27) + bytesToB64(randomBytes(2), true).slice(0, 4).toLowerCase();
    }
  }

  await createUser(
    { username, name: ghName || ghLogin, githubLogin: ghLogin, password: null },
    null, // no password hash needed
  );
  return getUser(username);
}

async function main() {
  await loadConfig();

  if (req.query.error) {
    res.status(400);
    return document.write('你在 GitHub 上取消了授权。');
  }

  const urlState = req.query.state;
  const raw = await db().get(dbKey('state', urlState));
  if (!raw) {
    res.status(400);
    return document.write('登录状态已失效，请重新登录。');
  }
  const saved = JSON.parse(raw);
  if (saved.flow !== 'member' || saved.exp < Date.now()) {
    res.status(400);
    return document.write('登录状态已失效或过期，请重新登录。');
  }
  db().delete(dbKey('state', urlState));

  const token = await exchangeToken(req.query.code);
  const ghUser = await getGithubUser(token);
  revokeToken(token);

  const ghLogin = String(ghUser.login).toLowerCase();
  const ghName = String(ghUser.name || ghUser.login);

  // 白名单检查：只有名单里的 GitHub 账号可以登录（管理员自动在名单里）。
  const allowed = config.github.members || [];
  if (!allowed.includes(ghLogin)) {
    res.status(403);
    return document.write(`<!doctype html><meta charset="utf-8"><title>无法登录</title><p style="font:15px/1.7 sans-serif;max-width:32em;margin:3em auto;padding:0 1em">账号 <b>${ghUser.login}</b> 不在队员名单里。请让管理员在 GitHub 仓库的 MEMBER_GITHUB_USERS 变量里加上你的 GitHub 用户名后重试，或改用分配的账号密码登录。</p><p style="text-align:center"><a href="/login.html">返回登录</a></p>`);
  }

  const user = await findOrCreateUser(ghLogin, ghName);
  if (!user || user.disabled) {
    res.status(403);
    return document.write('这个账号已被停用，请联系管理员。');
  }

  await touchLogin(user.username);

  const DAY = 86_400_000;
  const maxAge = config.sessionDays * DAY;
  const sessionToken = await seal(
    { u: user.username, v: user.version, e: Date.now() + maxAge },
    config.sessionSecret,
  );

  // Also grant admin cookie if this GitHub user is an admin
  const isAdmin = config.github.admins.includes(ghLogin);
  const cookies = [hostCookie('__Host-fn_session', sessionToken, maxAge)];
  if (isAdmin) {
    const adminMaxAge = config.adminHours * 3_600_000;
    const adminToken = await seal(
      { gh: ghUser.login, n: ghName, e: Date.now() + adminMaxAge },
      config.sessionSecret,
    );
    cookies.push(hostCookie('__Host-fn_admin', adminToken, adminMaxAge));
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
  document.write(err.message || 'GitHub 登录失败。');
});
