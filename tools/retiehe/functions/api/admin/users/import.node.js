serve(async () => {
  if (!await readAdminSession()) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  if (req.method !== 'POST') return json({ error: '只接受 POST。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  return json(await importAccounts(req.body?.csv || ''));
});
