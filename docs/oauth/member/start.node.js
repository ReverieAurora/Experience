// GET /oauth/member/start.node.js — start GitHub OAuth for any member (admin or reader).
// State is self-contained (sealed, tamper-proof), so no KV store is needed.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

function safeNext(val, fallback = '/') {
  const s = String(val || '');
  return s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\') ? s : fallback;
}

async function main() {
  await loadConfig();
  if (!oauthReady()) {
    res.status(503);
    return document.write('服务器还没有配置 GitHub OAuth。');
  }
  const next = safeNext(req.query.next, '/');
  // Self-contained state: sealed with the session secret, expires in 10 minutes.
  const state = await seal(
    { flow: 'member', next, exp: Date.now() + 10 * 60_000 },
    config.sessionSecret,
  );

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/oauth/member/callback.node.js`,
    state,
    allow_signup: 'false',
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  document.write('GitHub 登录启动失败：' + err.message);
});
