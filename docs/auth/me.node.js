// GET /auth/me.node.js — current session (pure cookie verification, stateless).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

async function main() {
  await loadConfig();

  // Reader session
  const raw = req.cookies?.['__Host-fn_session'] || req.cookies?.fn_session || '';
  const payload = await unseal(raw, config.sessionSecret);
  const valid = payload?.gh && payload.exp > Date.now();
  const allowed = valid && (config.github.members || []).includes(String(payload.gh).toLowerCase());

  // Admin session (admins are always in the members whitelist, but check explicitly)
  const adminRaw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const isAdmin = adminPayload?.gh && adminPayload.exp > Date.now()
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase());

  res.json({
    user: (valid && allowed) || isAdmin
      ? { username: payload?.gh || adminPayload?.gh, name: payload?.n || adminPayload?.n }
      : null,
    admin: isAdmin ? { login: adminPayload.gh, name: adminPayload.n || adminPayload.gh } : null,
  });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ user: null, admin: null });
});
