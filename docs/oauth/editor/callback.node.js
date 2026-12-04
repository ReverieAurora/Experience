// GET /oauth/editor/callback.node.js — GitHub OAuth callback for editor write token.
// Exchanges code for a repo-scoped token and postMessages it to the opener window.
require('_lib/config.node.js');
require('_lib/crypto2.node.js');

async function exchangeToken(code) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: `${config.publicUrl}/oauth/editor/callback.node.js`,
    }),
  }).catch(() => null);
  const data = r && await r.json().catch(() => null);
  if (!data?.access_token) throw new Error('无法从 GitHub 获取令牌。');
  return data.access_token;
}

function closeMsg(type, payload) {
  const json = JSON.stringify(payload);
  return `<!doctype html><meta charset="utf-8"><title>已授权</title><script>
  try { window.opener.postMessage(${JSON.stringify(JSON.stringify({type, ...payload}))}, location.origin); } catch(e){}
  window.close();
  document.body.innerHTML = '<p style="font:14px sans-serif;text-align:center;padding:40px">授权成功，正在关闭…</p>';
<\/script>`;
}

async function main() {
  await loadConfig();

  if (req.query.error) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return document.write(closeMsg('gh_error', { error: req.query.error_description || '授权取消' }));
  }

  const saved = await unseal(String(req.query.state || ''), config.sessionSecret);
  if (!saved || saved.flow !== 'editor' || saved.exp < Date.now()) {
    res.status(400);
    return document.write('登录状态已失效，请重试。');
  }

  const token = await exchangeToken(req.query.code);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  document.write(closeMsg('gh_token', { token }));
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  document.write(closeMsg('gh_error', { error: err.message || '授权失败' }));
});
