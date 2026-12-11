serve(async () => {
  const member = await readMemberSession();
  const admin = await readAdminSession();
  if (!member && !admin) return json({ error: '请先登录。' }, 401);
  if (!admin && member.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  const path = validContentPath(req.query?.path);
  const entry = CONTENT[path];
  if (!entry) return json({ error: '文章不存在。' }, 404);
  if (!admin && !ownsEntry(member, entry)) return json({ error: '只能修改自己发布的文章。' }, 403);
  return json({ entry, sha: CONTENT_SHA[path] || '' });
});
