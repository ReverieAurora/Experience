serve(async () => {
  const member = await readMemberSession();
  const admin = member ? null : await readAdminSession();
  if (!member && !admin) return json({ error: 'Unauthorized' }, 401);
  if (member?.account && member.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  return json(INDEX);
});
