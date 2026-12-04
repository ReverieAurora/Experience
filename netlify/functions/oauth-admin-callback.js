// GET /api/oauth/admin/callback — GitHub OAuth callback for admin login.
import {
  getConfig, unseal, seal, exchangeToken, getGithubUser, revokeToken,
  htmlPage, hostCookie, safeNext, getQuery,
} from './_lib.js';

export default async function handler(event) {
  const config = getConfig();
  const q = getQuery(event);

  if (q.error) return htmlPage('你在 GitHub 上取消了授权。', 400);

  const saved = await unseal(String(q.state || ''), config.sessionSecret);
  if (!saved || saved.flow !== 'admin') {
    return htmlPage('登录状态已失效或过期，请重新登录。', 400);
  }

  let token, ghUser;
  try {
    token = await exchangeToken(q.code, config, '/api/oauth/admin/callback');
    ghUser = await getGithubUser(token);
    revokeToken(token, config);
  } catch (err) {
    return htmlPage(err.message || '管理员登录失败。', 400);
  }

  const ghLogin = String(ghUser.login).toLowerCase();
  if (!config.github.admins.includes(ghLogin)) {
    return htmlPage(`GitHub 账号 ${ghUser.login} 没有管理权限。`, 403);
  }

  const ghName = String(ghUser.name || ghUser.login);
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

export const config = { path: '/api/oauth/admin/callback' };
