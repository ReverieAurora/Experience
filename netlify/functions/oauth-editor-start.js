// GET /api/oauth/editor/start — start GitHub OAuth for editor write token (admin-only).
import {
  getConfig, oauthReady, seal, redirect, htmlPage, unseal, parseCookies, getQuery,
} from './_lib.js';

export default async function handler(event) {
  const config = getConfig();

  const cookies = parseCookies(event);
  const adminRaw = cookies['__Host-fn_admin'] || cookies['fn_admin'] || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const isAdmin = adminPayload?.gh
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase());
  if (!isAdmin) {
    return htmlPage(
      '需要管理员权限。请先 <a href="/api/oauth/admin/start">管理员登录</a>。',
      403,
    );
  }

  if (!oauthReady(config)) {
    return htmlPage('服务器还没有配置 GitHub OAuth。', 503);
  }

  const state = await seal(
    { flow: 'editor', exp: Date.now() + 10 * 60_000 },
    config.sessionSecret,
  );

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/api/oauth/editor/callback`,
    scope: 'repo',
    state,
    allow_signup: 'false',
  });
  return redirect(`https://github.com/login/oauth/authorize?${params}`);
}

export const config = { path: '/api/oauth/editor/start' };
