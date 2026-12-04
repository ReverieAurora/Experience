// POST /auth/logout.node.js — clear session cookies.
require('_lib/config.node.js');

async function main() {
  res.cookie('__Host-fn_session', '', { maxAge: 0, httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  res.cookie('__Host-fn_admin', '', { maxAge: 0, httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  return res.json({ ok: true });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: '退出失败，请重试。' });
});
