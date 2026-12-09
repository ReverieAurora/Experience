serve(async () => {
  if (!await readAdminSession()) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const username = normalizeUsername(req.query?.u);
  if (!username) return json({ error: '缺少用户名。' }, 400);
  if (req.method === 'DELETE') { await deleteAccount(username); return json({ ok: true }); }
  if (req.method !== 'PATCH') return json({ error: '不支持的请求方法。' }, 405);
  const body = req.body || {};
  const password = body.resetPassword ? generatePassword() : body.password;
  const user = await updateAccount(username, { ...body, ...(password ? { password } : {}) });
  return json({ user, password: body.resetPassword ? password : null });
});
