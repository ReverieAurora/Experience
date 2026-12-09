serve(async () => {
  if (req.method !== 'POST') return json({ error: '只接受 POST。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const body = req.body || {};
  const username = normalizeUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password || username.length > 32 || password.length > 128) {
    await verifyPassword('', null);
    return json({ error: '用户名或密码不正确。' }, 401);
  }
  const ip = String(req.ip || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim().slice(0, 100);
  const ipKey = limitKey('ip', ip), userKey = limitKey('user', username);
  const [ipWait, userWait] = await Promise.all([limitWait(ipKey, 20), limitWait(userKey, 8)]);
  if (ipWait || userWait) return json({ error: '尝试次数过多，请稍后再试。' }, 429, null, { 'Retry-After': String(Math.max(ipWait, userWait)) });
  const user = await getAccount(username);
  const valid = await verifyPassword(password, user?.passwordHash);
  if (!user || user.disabled || !valid) {
    await Promise.all([recordFailure(ipKey), recordFailure(userKey)]);
    return json({ error: '用户名或密码不正确。' }, 401);
  }
  await clearFailure(userKey);
  await touchAccountLogin(username);
  const age = config.sessionDays * 86_400_000;
  const token = await seal({ typ: 'account', u: username, v: user.version, n: user.name || username,
    aud: MEMBER, e: Date.now() + age }, config.sessionSecret);
  const next = safeNext(body.next, '/');
  const destination = user.mustChangePassword ? passwordPageUrl(next) : next;
  return json({ ok: true, next: destination, mustChangePassword: Boolean(user.mustChangePassword) }, 200,
    [hostCookie(MEMBER, token, age)]);
});
