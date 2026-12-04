// GET /oauth/admin/start.node.js — start GitHub OAuth for admin login.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

function safeNext(val, fallback = '/admin/') {
  const s = String(val || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : fallback;
}

let _db;
function db() { _db ||= new Database('oauth-state'); return _db; }

async function main() {
  await loadConfig();
  if (!oauthReady()) {
    res.status(503);
    return document.write('服务器还没有配置 GitHub OAuth（GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET）。');
  }
  const next = safeNext(req.query.next, '/admin/');
  const state = bytesToB64(randomBytes(18), true);
  const exp = Date.now() + 10 * 60_000;
  db().set(dbKey('state', state), JSON.stringify({ flow: 'admin', next, exp }));

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/oauth/admin/callback.node.js`,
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
