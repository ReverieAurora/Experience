serve(async () => {
  const admin = await readAdminSession();
  if (!admin) return editorPopup({ type: 'gh_error', error: '管理员会话已失效，请刷新并重新登录。' }, 403);
  return startOAuth('editor', '/editor/', admin.gh.toLowerCase());
});
