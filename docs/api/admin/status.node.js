// GET /api/admin/status.node.js — admin-only status endpoint.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

async function isAdmin() {
  const raw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const payload = await unseal(raw, config.sessionSecret);
  return Boolean(
    payload?.gh && config.github.admins.includes(String(payload.gh).toLowerCase()),
  );
}

async function main() {
  await loadConfig();
  if (!(await isAdmin())) {
    res.status(401);
    return res.json({ error: '请先用 GitHub 管理员账号登录。' });
  }
  return res.json({
    oauth: oauthReady(),
    platform: 'retiehe',
    sync: null,
    webhook: false,
  });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: '读取状态失败。' });
});
