// GET /auth/me.node.js — current reader session (from cookie).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

async function main() {
  await loadConfig();
  const raw = req.cookies?.['__Host-fn_session'] || req.cookies?.fn_session || '';
  const payload = await unseal(raw, config.sessionSecret);
  if (!payload?.u) return res.json({ user: null, admin: null });

  const user = await getUser(payload.u);
  if (!user || user.disabled || user.version !== payload.v) {
    return res.json({ user: null, admin: null });
  }

  // Admin session
  const adminRaw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const isAdmin = adminPayload?.gh
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase());

  res.json({
    user: { username: user.username, name: user.name || user.username },
    admin: isAdmin ? { login: adminPayload.gh, name: adminPayload.n || adminPayload.gh } : null,
  });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ user: null, admin: null });
});
