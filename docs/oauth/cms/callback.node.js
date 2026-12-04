// GET /oauth/cms/callback.node.js — GitHub OAuth callback for Sveltia CMS.
require('_lib/config.node.js');

let _db;
function db() { _db ||= new Database('oauth-state'); return _db; }

async function exchangeToken(code) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: `${config.publicUrl}/oauth/cms/callback.node.js`,
    }),
  }).catch(() => null);
  const data = r && await r.json().catch(() => null);
  if (!data?.access_token) throw new Error('无法从 GitHub 获取令牌。');
  return data.access_token;
}

function popupResult(token, error) {
  const origin = JSON.stringify(config.publicUrl);
  const content = error ? { provider: 'github', error } : { provider: 'github', token };
  const msg = `authorization:github:${error ? 'error' : 'success'}:${JSON.stringify(content)}`;
  const msgJson = JSON.stringify(msg).replace(/</g, '\\u003c');
  document.write(`<!doctype html><meta charset="utf-8"><title>GitHub 登录</title><body>
<p>${error ? '登录失败，可以关闭此窗口。' : '登录成功，正在返回编辑后台…'}</p>
<script>
(function(){
  const origin=${origin};
  const message=${msgJson};
  window.addEventListener('message',function(e){
    if(e.data==='authorizing:github'&&e.origin===origin){
      window.opener&&window.opener.postMessage(message,e.origin);
    }
  });
  window.opener&&window.opener.postMessage('authorizing:github',origin);
})();
</script>`);
}

async function main() {
  await loadConfig();
  if (req.query.error) return popupResult(null, '你在 GitHub 上取消了授权。');

  const urlState = req.query.state;
  const raw = await db().get(dbKey('state', urlState));
  if (!raw) return popupResult(null, '登录状态已失效，请重新登录。');
  const saved = JSON.parse(raw);
  if (saved.flow !== 'cms' || saved.exp < Date.now()) return popupResult(null, '登录状态已过期，请重新登录。');
  db().delete(dbKey('state', urlState));

  try {
    const token = await exchangeToken(req.query.code);
    popupResult(token, null);
  } catch (err) {
    popupResult(null, err.message);
  }
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  popupResult(null, err.message);
});
