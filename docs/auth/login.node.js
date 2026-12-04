// POST /auth/login.node.js — username/password sign-in.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');
require('_lib/ratelimit.node.js');

const DAY = 86_400_000;

async function main() {
  await loadConfig();
  if (String(req.method).toUpperCase() !== 'POST') {
    res.status(405);
    return res.json({ error: '只接受 POST。' });
  }

  // Same-origin check (CSRF)
  const origin = req.headers.origin;
  if (origin && origin !== config.publicUrl) {
    res.status(403);
    return res.json({ error: '请求来源不正确。' });
  }

  const form = req.body || {};
  const username = normalizeName(form.username);
  const ip = req.ip || 'unknown';

  const waitIp = await limited(`ip:${ip}`, 20, 15 * 60_000);
  const waitUser = await limited(`user:${username}`, 8, 15 * 60_000);
  if (waitIp || waitUser) {
    const wait = Math.ceil((waitIp || waitUser) / 60);
    res.status(429).setHeader('Retry-After', String(waitIp || waitUser));
    return res.json({ error: `尝试次数过多，请 ${wait} 分钟后再试。` });
  }

  const user = await getUser(username);
  const ok = await verifyPassword(form.password || '', user?.passwordHash);
  if (!ok || !user || user.disabled) {
    await hit(`ip:${ip}`, 15 * 60_000);
    await hit(`user:${username}`, 15 * 60_000);
    res.status(401);
    return res.json({
      error: (user?.disabled && ok) ? '这个账号已被停用，请联系管理员。' : '用户名或密码不正确。',
    });
  }

  await clear(`user:${username}`);
  await touchLogin(user.username);

  const maxAge = config.sessionDays * DAY;
  const token = await seal(
    { u: user.username, v: user.version, e: Date.now() + maxAge },
    config.sessionSecret,
  );
  // maxAge in ms (Express/热铁盒 convention)
  res.cookie('__Host-fn_session', token, {
    maxAge: maxAge,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });

  // Safe redirect: only same-site paths
  let next = String(form.next || '/');
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) next = '/';
  return res.json({ ok: true, next });
}

main().catch((error) => {
  if (isRuntimeExit(error)) return;
  res.status(error.status || 500);
  res.json({ error: error.status ? error.message : '登录失败，请稍后重试。' });
});
