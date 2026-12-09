serve(async () => {
  const admin = await readAdminSession();
  if (!admin) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  if (req.method === 'GET' && req.query?.check === 'runtime') {
    const crypto = require('crypto');
    const caps = { randomBytes: typeof crypto.randomBytes, scrypt: typeof crypto.scrypt, scryptSync: typeof crypto.scryptSync, pbkdf2: typeof crypto.pbkdf2, pbkdf2Sync: typeof crypto.pbkdf2Sync, subtle: typeof (crypto.webcrypto?.subtle || crypto.subtle || globalThis.crypto?.subtle), buffer: typeof Buffer, kv: false, derive: false, rate: false };
    try { await accountDb().get('runtime-check'); caps.kv = true; } catch {}
    try { await limitWait('runtime-check', 1); caps.rate = true; } catch {}
    try { await deriveScrypt('runtime-check', new Uint8Array(16)); caps.derive = true; } catch (error) { caps.deriveError = String(error.message).slice(0, 100); }
    return json(caps);
  }
  if (req.method === 'GET') return json({ users: await listAccounts() });
  if (req.method !== 'POST') return json({ error: '不支持的请求方法。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const body = req.body || {};
  const password = body.password || generatePassword();
  const user = await createAccount({ ...body, password });
  return json({ user, password: body.password ? null : password }, 201);
});
