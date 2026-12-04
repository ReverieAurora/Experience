// PATCH/DELETE /api/admin/users/manage.node.js?u={username} — update or delete a reader account.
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
  if (!checkOrigin()) {
    res.status(403);
    return res.json({ error: '请求来源不正确。' });
  }

  const username = String(req.query.u || '');
  if (!username) {
    res.status(400);
    return res.json({ error: '缺少参数 u（用户名）。' });
  }

  const method = String(req.method).toUpperCase();

  if (method === 'DELETE') {
    try {
      await deleteUser(username);
      return res.json({ ok: true });
    } catch (error) {
      if (error instanceof UserError) { res.status(error.status); return res.json({ error: error.message }); }
      throw error;
    }
  }

  if (method === 'PATCH') {
    const body = req.body || {};
    const generated = body.resetPassword ? generatePassword() : undefined;
    try {
      const user = await updateUser(
        username,
        { ...body, password: generated ?? body.password },
        hashPassword,
      );
      return res.json({ user, password: generated });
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
