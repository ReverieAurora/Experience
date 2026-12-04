// GET /site.node.js — site metadata + current session (stateless cookie verification).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

// Static site metadata (was docs/site.json). Update when deploying.
const site = {
  title: '机你太美',
  subtitle: 'ROBOTICS FIELD NOTES',
  repo: 'ReverieAurora/Experience',
  branch: 'main',
  basePath: '/',
};

async function main() {
  await loadConfig();

  // Reader session: signed cookie only, no user store.
  const raw = req.cookies?.['__Host-fn_session'] || req.cookies?.fn_session || '';
  const payload = await unseal(raw, config.sessionSecret);
  const members = config.github.members || [];
  const valid = payload?.gh && payload.exp > Date.now()
    && members.includes(String(payload.gh).toLowerCase());

  const adminRaw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const admin = adminPayload?.gh && adminPayload.exp > Date.now()
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase())
    ? { login: adminPayload.gh } : null;

  res.json({
    ...site,
    oauth: oauthReady(),
    user: valid ? { username: payload.gh, name: payload.n || payload.gh } : null,
    admin,
  });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: '暂时无法读取站点信息。' });
});
