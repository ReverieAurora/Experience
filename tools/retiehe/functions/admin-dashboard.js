serve(async () => {
  const admin = await readAdminSession();
  if (!admin) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  return json(ADMIN_DASHBOARD);
});
