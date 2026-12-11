serve(async () => {
  const member = await readMemberSession();
  if (!member) return json({ error: '请先登录队员账号。' }, 401);
  if (member.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  const owner = memberOwner(member);
  if (req.method === 'GET') {
    if (req.query?.id) {
      const item = await getSubmission(req.query.id);
      if (!item || item.owner !== owner) return json({ error: '稿件不存在。' }, 404);
      return json({ submission: { ...reviewSummary(item), content: item.content } });
    }
    return json({ submissions: (await listSubmissions(owner)).slice(0, 50).map(reviewSummary),
      ownedPaths: Object.keys(CONTENT).filter(path => ownsEntry(member, CONTENT[path])) });
  }
  if (req.method !== 'POST') return json({ error: '不支持的请求方法。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const body = req.body || {};
  const path = validContentPath(body.path);
  if (!path) return json({ error: '文章路径不合法。' }, 400);
  const baseEntry = CONTENT[path] || null;
  if (baseEntry && !ownsEntry(member, baseEntry)) return json({ error: '只能修改自己发布的文章。' }, 403);
  const currentSha = CONTENT_SHA[path] || '';
  if ((body.baseSha || '') !== currentSha) return json({ error: '文章版本已变化，请刷新后重新载入。' }, 409);
  const result = await createSubmission({ user: member, path, content: body.content, baseSha: currentSha, baseEntry, index: INDEX });
  return json(result, 201);
});
