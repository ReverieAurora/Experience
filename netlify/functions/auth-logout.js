// POST /api/auth/logout — clear session cookies.
import { json, hostCookie } from './_lib.js';

export default async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }
  const clear = [
    hostCookie('fn_session', '', 0),
    hostCookie('fn_admin', '', 0),
  ];
  return json({ ok: true }, 200, { 'Set-Cookie': clear });
}

export const config = { path: '/api/auth/logout' };
