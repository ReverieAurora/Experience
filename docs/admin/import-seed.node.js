// POST /admin/import-seed.node.js — bulk-import accounts from CI/CD (方案 B).
// Protected by config importSecret (CI/CD 生成的 config-data.node.js)，not by admin GitHub session.
// Called by CI/CD after deploy when accounts-seed.json exists.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

async function main() {
  await loadConfig();
  const IMPORT_SECRET = config.importSecret || '';
  if (String(req.method).toUpperCase() !== 'POST') {
    res.status(405);
    return res.json({ error: '只接受 POST。' });
  }

  // Authenticate with import secret
  const auth = req.headers['x-import-secret'] || '';
  if (!IMPORT_SECRET || auth !== IMPORT_SECRET) {
    res.status(401);
    return res.json({ error: '认证失败。' });
  }

  const body = req.body;
  if (!Array.isArray(body?.accounts)) {
    res.status(400);
    return res.json({ error: '请求格式错误，需要 { accounts: [...] }。' });
  }

  const results = { created: [], skipped: [], errors: [] };

  for (const account of body.accounts) {
    const { username, password, name = '', note = '' } = account;
    if (!username || !password) {
      results.errors.push({ username, reason: '缺少用户名或密码' });
      continue;
    }
    try {
      const existing = await getUser(username);
      if (existing) {
        results.skipped.push(username);
        continue;
      }
      await createUser({ username, name, note, password }, hashPassword);
      results.created.push(username);
    } catch (err) {
      results.errors.push({ username, reason: err.message });
    }
  }

  res.json({
    ok: true,
    created: results.created.length,
    skipped: results.skipped.length,
    errors: results.errors,
  });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: err.message });
});
