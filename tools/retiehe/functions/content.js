serve(async () => {
  if (!await readMemberSession() && !await readAdminSession()) return json({ error: 'Unauthorized' }, 401);
  const path = String(req.query?.path || '');
  if (!Object.prototype.hasOwnProperty.call(CONTENT, path)) return json({ error: 'Not found' }, 404);
  return json(CONTENT[path]);
});
