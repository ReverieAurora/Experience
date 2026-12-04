// GET /oauth/editor/start.node.js — start GitHub OAuth for editor write access.
// Admin-only: requires valid admin session, then redirects to GitHub with repo scope.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

async function main() {
  await loadConfig();

  const adminRaw = req.cookies?.['__Host-fn_admin'] || req.cookies?.fn_admin || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const isAdmin = adminPayload?.gh && adminPayload.exp > Date.now()
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase());
  if (!isAdmin) {
    res.status(403);
    return document.write('需要管理员权限。请先 <a href="/oauth/admin/start.node.js">管理员登录</a>。');
  }

  if (!oauthReady()) {
    res.status(503);
    return document.write('服务器还没有配置 GitHub OAuth。');
  }

  const state = await seal(
    { flow: 'editor', exp: Date.now() + 10 * 60_000 },
    config.sessionSecret,
  );

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/oauth/editor/callback.node.js`,
    scope: 'repo',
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
