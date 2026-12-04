// GET /api/oauth/callback — unified GitHub OAuth callback for member / admin / editor flows.
// All three start functions redirect here; flow is encoded in the signed state token.
import {
  getConfig, unseal, seal, exchangeToken, getGithubUser, revokeToken,
  htmlPage, hostCookie, safeNext, getQuery,
} from './_lib.js';

// ── editor: postMessage the token back to the opener and close ───────────────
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

  if (q.error) return htmlPage('你在 GitHub 上取消了授权。', 400);

  const saved = await unseal(String(q.state || ''), config.sessionSecret);
  if (!saved || !saved.flow) {
    return htmlPage('登录状态已失效或过期，请重新登录。', 400);
  }

  const CALLBACK_PATH = '/api/oauth/callback';

  // ── editor flow ─────────────────────────────────────────────────────────────
  if (saved.flow === 'editor') {
    if (q.error) {
      return htmlPage(closeMsg({ type: 'gh_error', error: q.error_description || '授权取消' }), 200);
    }
    try {
      const token = await exchangeToken(q.code, config, CALLBACK_PATH);
      return htmlPage(closeMsg({ type: 'gh_token', token }), 200);
    } catch (err) {
      return htmlPage(closeMsg({ type: 'gh_error', error: err.message || '授权失败' }), 400);
    }
  }

  // ── member / admin flows — exchange code for GitHub user ────────────────────
  let token, ghUser;
  try {
    token = await exchangeToken(q.code, config, CALLBACK_PATH);
    ghUser = await getGithubUser(token);
    revokeToken(token, config);
  } catch (err) {
    return htmlPage(err.message || 'GitHub 登录失败。', 400);
  }

  const ghLogin = String(ghUser.login).toLowerCase();
  const ghName = String(ghUser.name || ghUser.login);

  // ── admin flow ───────────────────────────────────────────────────────────────
  if (saved.flow === 'admin') {
    if (!config.github.admins.includes(ghLogin)) {
      return htmlPage(`GitHub 账号 ${ghUser.login} 没有管理权限。`, 403);
    }

    const adminMaxAge = config.adminHours * 3_600_000;
    const sessionMaxAge = config.sessionDays * 86_400_000;
    const [adminToken, sessionToken] = await Promise.all([
      seal({ gh: ghUser.login, n: ghName, e: Date.now() + adminMaxAge }, config.sessionSecret),
      seal({ gh: ghUser.login, n: ghName, e: Date.now() + sessionMaxAge }, config.sessionSecret),
    ]);

    const dest = safeNext(saved.next, '/admin/');
    return htmlPage(
      `<!doctype html><meta charset="utf-8">
      <meta http-equiv="refresh" content="0;url=${dest}">
      <title>跳转中…</title><p>正在跳转，请稍候…</p>`,
      200,
      {
        'Set-Cookie': [
          hostCookie('fn_admin', adminToken, adminMaxAge),
          hostCookie('fn_session', sessionToken, sessionMaxAge),
        ],
      },
    );
  }

  // ── member flow (default) ────────────────────────────────────────────────────
  if (!config.github.members.includes(ghLogin)) {
    return htmlPage(
      `<!doctype html><meta charset="utf-8"><title>无法登录</title>
      <p style="font:15px/1.7 sans-serif;max-width:32em;margin:3em auto;padding:0 1em">
      账号 <b>${ghUser.login}</b> 不在队员名单里。请让管理员在 GitHub 仓库的
      MEMBER_GITHUB_USERS 变量里加上你的 GitHub 用户名后重试。</p>
      <p style="text-align:center"><a href="/login.html">返回登录</a></p>`,
      403,
    );
  }

  const DAY = 86_400_000;
  const maxAge = config.sessionDays * DAY;
  const sessionToken = await seal(
    { gh: ghUser.login, n: ghName, e: Date.now() + maxAge },
    config.sessionSecret,
  );

  const isAdmin = config.github.admins.includes(ghLogin);
  const setCookies = [hostCookie('fn_session', sessionToken, maxAge)];
  if (isAdmin) {
    const adminMaxAge = config.adminHours * 3_600_000;
    const adminToken = await seal(
      { gh: ghUser.login, n: ghName, e: Date.now() + adminMaxAge },
      config.sessionSecret,
    );
    setCookies.push(hostCookie('fn_admin', adminToken, adminMaxAge));
  }

  const dest = safeNext(saved.next, '/');
  return htmlPage(
    `<!doctype html><meta charset="utf-8">
    <meta http-equiv="refresh" content="0;url=${dest}">
    <title>跳转中…</title><p>正在跳转，请稍候…</p>`,
    200,
    { 'Set-Cookie': setCookies },
  );
}

export const config = { path: '/api/oauth/callback' };
