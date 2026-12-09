serve(async () => {
  if (!await readMemberSession() && !await readAdminSession()) return json({ error: 'Unauthorized' }, 401);
  return json(INDEX);
});
