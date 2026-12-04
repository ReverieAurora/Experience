// GET /api/auth/me — current session (pure cookie verification, stateless).
import { getConfig, json, unseal, parseCookies } from './_lib.js';

export default async function handler(event) {
  const config = getConfig();

  const cookies = parseCookies(event);

  const raw = cookies['__Host-fn_session'] || cookies['fn_session'] || '';
  const payload = await unseal(raw, config.sessionSecret);
  const valid = !!payload?.gh;
  const allowed = valid && config.github.members.includes(String(payload.gh).toLowerCase());

  const adminRaw = cookies['__Host-fn_admin'] || cookies['fn_admin'] || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const isAdmin = adminPayload?.gh
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase());

  return json({
    user: (valid && allowed) || isAdmin
      ? { username: payload?.gh || adminPayload?.gh, name: payload?.n || adminPayload?.n }
      : null,
    admin: isAdmin ? { login: adminPayload.gh, name: adminPayload.n || adminPayload.gh } : null,
  });
}

export const config = { path: '/api/auth/me' };
