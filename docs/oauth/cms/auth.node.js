// GET /oauth/cms/auth.node.js — start GitHub OAuth for Sveltia CMS editor.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

let _db;
function db() { _db ||= new Database('oauth-state'); return _db; }

async function main() {
  await loadConfig();
  if (!oauthReady()) {
    res.status(503);
    return document.write('服务器还没有配置 GitHub OAuth。');
  }
  const scope = req.query.scope === 'public_repo' ? 'public_repo' : 'repo';
  const state = bytesToB64(randomBytes(18), true);
  db().set(dbKey('state', state), JSON.stringify({ flow: 'cms', exp: Date.now() + 10 * 60_000 }));

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/oauth/cms/callback.node.js`,
    scope,
    state,
    allow_signup: 'false',
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  document.write('OAuth 启动失败：' + err.message);
});
