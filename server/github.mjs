// GitHub OAuth (admin sign-in and the editor's "Sign in with GitHub") and an optional API proxy.
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { config, oauthReady } from './config.mjs';
import { cookie, parseCookies } from './auth.mjs';
import { redirect, send } from './http.mjs';

const STATE_COOKIE = 'fn_oauth_state';
// Register the OAuth App with the callback URL  <PUBLIC_URL>/oauth/  — GitHub accepts any
// redirect_uri below it, so both flows share one app.
const callbackUrl = (flow) => `${config.publicUrl}/oauth/${flow}/callback`;

export function startOAuth(res, flow, scope, extra = {}) {
  if (!oauthReady()) {
    send(res, 503, '服务器还没有配置 GitHub OAuth（GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET）。');
    return;
  }
  const state = randomBytes(18).toString('base64url');
  const params = new URLSearchParams({ client_id: config.github.clientId, redirect_uri: callbackUrl(flow), state, allow_signup: 'false' });
  if (scope) params.set('scope', scope);
  const value = JSON.stringify({ state, flow, ...extra });
  redirect(res, `https://github.com/login/oauth/authorize?${params}`, {
    'Set-Cookie': cookie(STATE_COOKIE, value, { maxAge: 600, path: '/oauth/' }),
  });
}

/** Validate state and exchange the code. Returns { token, saved } or throws a user-facing message. */
export async function finishOAuth(req, res, flow) {
  const url = new URL(req.url, config.publicUrl);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  let saved = null;
  try { saved = JSON.parse(parseCookies(req.headers.cookie)[STATE_COOKIE] || 'null'); } catch { /* ignore */ }
  res.setHeader('Set-Cookie', cookie(STATE_COOKIE, '', { maxAge: 0, path: '/oauth/' }));
  if (url.searchParams.get('error')) throw new Error('你在 GitHub 上取消了授权。');
  if (!code || !state || !saved || saved.state !== state || saved.flow !== flow) throw new Error('登录状态已失效，请重新登录。');
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.github.clientId, client_secret: config.github.clientSecret, code, redirect_uri: callbackUrl(flow) }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = response && await response.json().catch(() => null);
  if (!data?.access_token) throw new Error(`无法从 GitHub 获取令牌${data?.error_description ? `：${data.error_description}` : '，请稍后重试。'}`);
  return { token: data.access_token, saved };
}

export async function githubUser(token) {
  const response = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'robotics-field-notes' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('无法读取 GitHub 账号信息。');
  return response.json();
}

/** Revoke a token we only needed once (the admin sign-in token). Best effort. */
export function revokeToken(token) {
  fetch(`https://api.github.com/applications/${config.github.clientId}/token`, {
    method: 'DELETE',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.github.clientId}:${config.github.clientSecret}`).toString('base64')}`,
      Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'robotics-field-notes',
    },
    body: JSON.stringify({ access_token: token }),
  }).catch(() => {});
}

/**
 * Popup page for Sveltia CMS. Same protocol as Netlify / Sveltia CMS Authenticator:
 * announce "authorizing:github", then answer the opener's handshake with the result, but only
 * to this site's own origin.
 */
export function cmsResult(res, { token, error }) {
  const content = error ? { provider: 'github', error } : { provider: 'github', token };
  const message = `authorization:github:${error ? 'error' : 'success'}:${JSON.stringify(content)}`;
  const js = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
  send(res, 200, `<!doctype html><meta charset="utf-8"><title>GitHub 登录</title><body><p>${error ? '登录失败，可以关闭此窗口。' : '登录成功，正在返回编辑后台…'}</p><script>
(() => {
  const origin = ${js(config.publicUrl)};
  const message = ${js(message)};
  window.addEventListener('message', (event) => {
    if (event.data === 'authorizing:github' && (event.origin === origin || ${config.dev ? 'true' : 'false'})) {
      window.opener && window.opener.postMessage(message, event.origin);
    }
  });
  window.opener && window.opener.postMessage('authorizing:github', ${config.dev ? "'*'" : 'origin'});
})();
</script>`, { 'Content-Type': 'text/html; charset=utf-8' });
}

// ---------- API proxy (/gh/api/v3/* and /gh/api/graphql -> api.github.com) ----------
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie', 'strict-transport-security']);
const FORWARD = ['authorization', 'accept', 'content-type', 'if-none-match', 'if-modified-since', 'x-github-api-version'];

export async function proxyApi(req, res, pathname, search) {
  const rest = pathname === '/gh/api/graphql' ? '/graphql' : pathname.slice('/gh/api/v3'.length) || '/';
  const target = `https://api.github.com${rest}${search}`;
  const headers = { 'User-Agent': 'robotics-field-notes-proxy' };
  for (const name of FORWARD) if (req.headers[name]) headers[name] = req.headers[name];
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let upstream;
  try {
    upstream = await fetch(target, {
      method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: hasBody ? 'half' : undefined,
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    send(res, 502, 'GitHub API 暂时无法访问。');
    return;
  }
  const out = {};
  upstream.headers.forEach((value, key) => { if (!HOP.has(key)) out[key] = value; });
  out['cache-control'] = 'private, no-store';
  res.writeHead(upstream.status, out);
  if (!upstream.body) { res.end(); return; }
  Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
}
