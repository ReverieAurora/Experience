// GET/POST /api/admin/users.node.js — list and create reader accounts.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

async function isAdmin() {
  const raw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const payload = await unseal(raw, config.sessionSecret);
  return Boolean(payload?.gh && config.github.admins.includes(String(payload.gh).toLowerCase()));
}

function checkOrigin() {
  const origin = req.headers.origin;
  return !origin || origin === config.publicUrl;
}

async function main() {
  await loadConfig();
  if (!(await isAdmin())) {
    res.status(401);
    return res.json({ error: '请先用 GitHub 管理员账号登录。' });
  }

  const method = String(req.method).toUpperCase();

  if (method === 'GET') {
    const users = await listUsers();
    return res.json({ users });
  }

  if (method === 'POST') {
    if (!checkOrigin()) {
      res.status(403);
      return res.json({ error: '请求来源不正确。' });
    }
    const body = req.body || {};
    const plainPassword = body.password || generatePassword();
    try {
      const user = await createUser({ ...body, password: plainPassword }, hashPassword);
      return res.status(201).json({ user, password: body.password ? undefined : plainPassword });
    } catch (error) {
      if (error instanceof UserError) { res.status(error.status); return res.json({ error: error.message }); }
      throw error;
    }
  }

  res.status(405);
  return res.json({ error: '不支持的请求方法。' });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(err.status || 500);
  res.json({ error: err.status ? err.message : '操作失败，请稍后重试。' });
});
