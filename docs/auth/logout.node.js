// POST /auth/logout.node.js — clear session cookies.
require('_lib/config.node.js');

async function main() {
  setCookies([
    hostCookie('__Host-fn_session', '', 0),
    hostCookie('__Host-fn_admin', '', 0),
  ]);
  return res.json({ ok: true });
}

main().catch((err) => {
  if (isRuntimeExit(err)) return;
  res.status(500);
  res.json({ error: '退出失败，请重试。' });
});
