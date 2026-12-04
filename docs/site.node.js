// GET /site.node.js — site metadata + current session (replaces dynamic /site.json).
require('_lib/config.node.js');
require('_lib/crypto2.node.js');
require('_lib/users.node.js');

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
  const reader = await readSession('__Host-fn_session');
  const admin = await readAdmin();

  res.json({
    ...site,
    oauth: oauthReady(),
    user: reader,
    admin,
  });
}

async function readSession(cookieName) {
  const raw = req.cookies?.[cookieName] || req.cookies?.fn_session || '';
  const payload = await unseal(raw, config.sessionSecret);
  if (!payload?.u) return null;
  const user = await getUser(payload.u);
  if (!user || user.disabled || user.version !== payload.v) return null;
  return { username: user.username, name: user.name || user.username };
}

async function readAdmin() {
  const raw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const payload = await unseal(raw, config.sessionSecret);
  if (!payload?.gh) return null;
  if (!config.github.admins.includes(String(payload.gh).toLowerCase())) return null;
  return { login: payload.gh };
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: '暂时无法读取站点信息。' });
});
