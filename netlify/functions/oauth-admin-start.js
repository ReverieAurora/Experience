// GET /api/oauth/admin/start — start GitHub OAuth for admin login.
import { getConfig, oauthReady, seal, redirect, htmlPage, safeNext, getQuery } from './_lib.js';

export default async function handler(event) {
  const config = getConfig();
  if (!oauthReady(config)) {
    return htmlPage('服务器还没有配置 GitHub OAuth。', 503);
  }
  const q = getQuery(event);
  const next = safeNext(q.next, '/admin/');
  const state = await seal(
    { flow: 'admin', next, exp: Date.now() + 10 * 60_000 },
    config.sessionSecret,
  );

  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: `${config.publicUrl}/api/oauth/admin/callback`,
    state,
    allow_signup: 'false',
  });
  return redirect(`https://github.com/login/oauth/authorize?${params}`);
}

export const config = { path: '/api/oauth/admin/start' };
