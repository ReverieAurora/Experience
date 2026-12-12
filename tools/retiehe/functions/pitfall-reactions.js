serve(async () => {
  const member = await readMemberSession();
  const admin = member ? null : await readAdminSession();
  if (!member && !admin) return json({ error: '请先登录。' }, 401);
  if (member?.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  if (!['GET', 'POST'].includes(req.method)) return json({ error: '不支持的请求方法。' }, 405);
  const id = req.query?.id;
  if ((id != null || req.method === 'POST') && !PITFALL_IDS.includes(id)) return json({ error: '这篇踩坑经验不存在。' }, 404);
  const db = new Database('pitfall-reactions');
  const throws = async (articleId) => new Set(await db.getArray(`throws_${articleId}`));
  if (req.method === 'GET') {
    if (id != null) return json({ count: (await throws(id)).size });
    const counts = {};
    const existing = new Set(await db.listKeys());
    const votedIds = PITFALL_IDS.filter(articleId => existing.has(`throws_${articleId}`));
    for (let i = 0; i < votedIds.length; i += 16) {
      await Promise.all(votedIds.slice(i, i + 16).map(async articleId => { counts[articleId] = (await throws(articleId)).size; }));
    }
    return json({ counts });
  }
  if (req.headers?.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const requestId = req.body?.requestId;
  if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/.test(requestId)) return json({ error: '投掷编号不正确。' }, 400);
  const previous = await throws(id);
  if (previous.has(requestId)) return json({ count: previous.size });
  db.push(`throws_${id}`, requestId);
  return json({ count: (await throws(id)).size });
});
