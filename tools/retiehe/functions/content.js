serve(async () => {
  const member = await readMemberSession();
  const admin = member ? null : await readAdminSession();
  if (!member && !admin) return json({ error: 'Unauthorized' }, 401);
  if (member?.account && member.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  const path = String(req.query?.path || '');
  if (!Object.prototype.hasOwnProperty.call(CONTENT, path)) return json({ error: 'Not found' }, 404);
  return json(CONTENT[path]);
});
