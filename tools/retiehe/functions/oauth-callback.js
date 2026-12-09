serve(async () => {
  const q = req.query || {};
  const raw = String(q.state || '');
  const state = await unseal(raw, config.sessionSecret);
  if (!state || !['member', 'admin', 'editor'].includes(state.flow) || cookie(stateCookie(state.flow)) !== raw) {
    const message = '登录状态已失效或过期，请重新登录。';
    if (state?.flow === 'editor') return editorPopup({ type: 'gh_error', error: message }, 400);
    return html(`<p>${message}</p><a href="/login.html">返回登录</a>`, 400);
  }
  const cookies = [hostCookie(stateCookie(state.flow), '', 0)];
  const editor = state.flow === 'editor';
  function fail(error, status) {
    return editor ? editorPopup({ type: 'gh_error', error }, status, cookies)
      : html(`<p>${safeHtml(error)}</p><a href="/login.html">返回登录</a>`, status, cookies);
  }
  if (q.error || !q.code) return fail('GitHub 授权已取消或未完成。', 400);
  if (editor && (await readAdminSession())?.gh.toLowerCase() !== state.gh) {
    return fail('管理员会话已失效，请重新登录。', 403);
  }
  let token, ghUser;
  try {
    token = await exchangeToken(String(q.code));
    ghUser = await getGithubUser(token);
  } catch { return fail('无法完成 GitHub 授权，请检查 OAuth 配置后重试。', 400); }
  if (!editor) revokeToken(token);
  const login = ghUser.login.toLowerCase();
  const isAdmin = config.github.admins.includes(login);
  if (editor) {
    if (!isAdmin || login !== state.gh) return fail('请使用与当前管理员会话相同的 GitHub 账号授权。', 403);
    return editorPopup({ type: 'gh_token', token }, 200, cookies);
  }
  if (state.flow === 'admin' && !isAdmin) return fail('此 GitHub 账号没有管理员权限。', 403);
  if (!config.github.members.includes(login)) return fail('此 GitHub 账号不在队员名单中，请联系管理员。', 403);
  const user = { gh: login, n: String(ghUser.name || ghUser.login).slice(0, 150) };
  const make = async (aud, age) => hostCookie(aud, await seal({ ...user, aud, e: Date.now() + age }, config.sessionSecret), age);
  cookies.push(await make(MEMBER, config.sessionDays * 86_400_000));
  cookies.push(isAdmin ? await make(ADMIN, config.adminHours * 3_600_000) : hostCookie(ADMIN, '', 0));
  const next = safeNext(state.next, state.flow === 'admin' ? '/admin/' : '/');
  // Keep the existing Retiehe callback behavior: distinct cookies plus an HTML redirect.
  return html(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safeHtml(next)}"><title>跳转中…</title><p>正在登录，马上跳转…</p><a href="${safeHtml(next)}">继续</a><script>try{sessionStorage.removeItem('rfn.auth');sessionStorage.removeItem('rfn.site')}catch{}location.replace(${JSON.stringify(next).replace(/</g, '\\u003c')})</script>`, 200, cookies);
});
