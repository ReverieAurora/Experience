// GET /api/oauth/editor/callback — exchanges code for a repo-scoped token
// and postMessages it to the opener window.
import { getConfig, unseal, exchangeToken, htmlPage, getQuery } from './_lib.js';

function closeMsg(payload) {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><title>已授权</title><script>
  try { window.opener.postMessage(${json}, location.origin); } catch(e){}
  document.body.innerHTML = '<p style="font:14px sans-serif;text-align:center;padding:40px">正在关闭…</p>';
  setTimeout(function(){ window.close(); }, 100);
<\/script>`;
}

export default async function handler(event) {
  const config = getConfig();
  const q = getQuery(event);

  if (q.error) {
    return htmlPage(closeMsg({ type: 'gh_error', error: q.error_description || '授权取消' }), 200);
  }

  const saved = await unseal(String(q.state || ''), config.sessionSecret);
  if (!saved || saved.flow !== 'editor') {
    return htmlPage(closeMsg({ type: 'gh_error', error: '登录状态已失效，请重试。' }), 400);
  }

  try {
    const token = await exchangeToken(q.code, config, '/api/oauth/editor/callback');
    return htmlPage(closeMsg({ type: 'gh_token', token }), 200);
  } catch (err) {
    return htmlPage(closeMsg({ type: 'gh_error', error: err.message || '授权失败' }), 400);
  }
}

export const config = { path: '/api/oauth/editor/callback' };
