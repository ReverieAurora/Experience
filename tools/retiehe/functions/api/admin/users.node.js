serve(async () => {
  const admin = await readAdminSession();
  if (!admin) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  if (req.method === 'GET') return json({ users: await listAccounts() });
  if (req.method !== 'POST') return json({ error: '不支持的请求方法。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const body = req.body || {};
  const password = body.password || generatePassword();
  const user = await createAccount({ ...body, password });
  return json({ user, password: body.password ? null : password }, 201);
});
