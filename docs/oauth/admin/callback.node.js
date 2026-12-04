// GET /oauth/admin/callback.node.js — GitHub OAuth callback for admin login.
// Stateless: no KV lookup, state is self-contained and signed.
// Sets __Host-fn_admin (admin privileges) AND __Host-fn_session (site access).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

function safeNext(val, fallback = '/admin/') {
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
      redirect_uri: `${config.publicUrl}/oauth/admin/callback.node.js`,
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

async function main() {
  await loadConfig();

  if (req.query.error) {
    res.status(400);
    return document.write('你在 GitHub 上取消了授权。');
  }

  const saved = await unseal(String(req.query.state || ''), config.sessionSecret);
  if (!saved || saved.flow !== 'admin' || saved.exp < Date.now()) {
    res.status(400);
    return document.write('登录状态已失效或过期，请重新登录。');
  }

  const token = await exchangeToken(req.query.code);
  const ghUser = await getGithubUser(token);
  revokeToken(token);

  const ghLogin = String(ghUser.login).toLowerCase();
  if (!config.github.admins.includes(ghLogin)) {
    res.status(403);
    return document.write(`GitHub 账号 ${ghUser.login} 没有管理权限。`);
  }

  const ghName = String(ghUser.name || ghUser.login);
  const adminMaxAge = config.adminHours * 3_600_000;
  const sessionMaxAge = config.sessionDays * 86_400_000;

  const adminToken = await seal(
    { gh: ghUser.login, n: ghName, e: Date.now() + adminMaxAge },
    config.sessionSecret,
  );
  // Admin also gets a reader session so they can access site content.
  const sessionToken = await seal(
    { gh: ghUser.login, n: ghName, e: Date.now() + sessionMaxAge },
    config.sessionSecret,
  );

  setCookies([
    hostCookie('__Host-fn_admin', adminToken, adminMaxAge),
    hostCookie('__Host-fn_session', sessionToken, sessionMaxAge),
  ]);
  const dest = safeNext(saved.next);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  document.write(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${dest}"><title>跳转中…</title><p>正在跳转，请稍候…</p>`);
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(400);
  document.write(err.message || '管理员登录失败。');
});
