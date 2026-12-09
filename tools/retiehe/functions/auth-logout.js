serve(async () => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  return json({ ok: true }, 200, [hostCookie(MEMBER, '', 0), hostCookie(ADMIN, '', 0)]);
});
