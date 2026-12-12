serve(async () => {
  const member = await readMemberSession();
  const admin = member ? null : await readAdminSession();
  if (!member && !admin) return json({ error: '请先登录。' }, 401);
  if (member?.mustChangePassword) return json({ error: '请先修改初始密码。' }, 428);
  if (!['GET', 'POST'].includes(req.method)) return json({ error: '不支持的请求方法。' }, 405);
  const id = req.query?.id;
  if ((id != null || req.method === 'POST') && !PITFALL_IDS.includes(id)) return json({ error: '这篇踩坑经验不存在。' }, 404);
  const db = new Database('pitfall-reactions');
  // Legacy records are single UUIDs. New records encode one immutable batch.
  async function ledger(articleId) {
    const batches = new Map();
    for (const value of await db.getArray('throws_' + articleId)) {
      const [key, units] = value.split(':');
      if (!batches.has(key)) batches.set(key, Number(units || 1));
    }
    let total = 0;
    for (const units of batches.values()) total += units;
    return { batches, total };
  }
  if (req.method === 'GET') {
    if (id != null) return json({ count: (await ledger(id)).total });
    const counts = {};
    const existing = new Set(await db.listKeys());
    const votedIds = PITFALL_IDS.filter(articleId => existing.has(`throws_${articleId}`));
    for (let i = 0; i < votedIds.length; i += 16) {
      await Promise.all(votedIds.slice(i, i + 16).map(async articleId => { counts[articleId] = (await ledger(articleId)).total; }));
    }
    return json({ counts });
  }
  if (req.headers?.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const key = req.body?.batchId ?? req.body?.requestId;
  const units = req.body?.batchId ? req.body.count : 1;
  if (typeof key !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key) ||
      !Number.isInteger(units) || units < 1 || units > 500) return json({ error: '无效批次。' }, 400);
  const previous = await ledger(id);
  if (previous.batches.has(key)) {
    if (previous.batches.get(key) !== units) return json({ error: '批次数量不一致。' }, 409);
    return json({ count: previous.total });
  }
  const limits = new Database('pitfall-rate');
  const actor = Array.from(sha256(utf8Bytes(member?.username || admin.gh))).join('_').slice(0, 48);
  const minute = Math.floor(Date.now() / 60000);
  const [windowId, used] = String(await limits.get(actor) || '').split(':').map(Number);
  const requests = windowId === minute ? used : 0;
  if (requests >= 30) return json({ error: '稍后再试。' }, 429);
  limits.set(actor, minute + ':' + (requests + 1));
  db.push('throws_' + id, key + ':' + units);
  return json({ count: (await ledger(id)).total });
});
