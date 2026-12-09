serve(async () => {
  if (req.method !== 'POST') return json({ error: '只接受 POST。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const payload = await unseal(cookie(MEMBER), config.sessionSecret);
  if (payload?.typ !== 'account' || payload.aud !== MEMBER) return json({ error: '请先使用队员账号登录。' }, 401);
  const user = await getAccount(payload.u);
  if (!user || user.disabled || user.version !== payload.v) return json({ error: '登录已失效，请重新登录。' }, 401);
  const body = req.body || {};
  const oldPassword = typeof body.oldPassword === 'string' ? body.oldPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (!oldPassword || oldPassword.length > 128 || !await verifyPassword(oldPassword, user.passwordHash)) return json({ error: '当前密码不正确。' }, 400);
  checkAccountInput(user.username, newPassword);
  if (oldPassword.normalize('NFKC') === newPassword.normalize('NFKC')) return json({ error: '新密码不能与当前密码相同。' }, 400);
  const passwordHash = await hashPassword(newPassword);
  await ensureAccountUnchanged(user);
  user.passwordHash = passwordHash;
  user.mustChangePassword = false;
  user.version = accountVersion();
  user.updatedAt = new Date().toISOString();
  accountDb().set(accountKey(user.username), JSON.stringify(user));
  const age = Math.max(0, payload.e - Date.now());
  const token = await seal({ typ: 'account', u: user.username, v: user.version, n: user.name || user.username,
    aud: MEMBER, e: payload.e }, config.sessionSecret);
  const next = safeNext(body.next, '/');
  return json({ ok: true, next, mustChangePassword: false }, 200, [hostCookie(MEMBER, token, age)]);
});
