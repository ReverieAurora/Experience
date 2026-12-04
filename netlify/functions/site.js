// GET /api/site — site metadata + current session.
import { getConfig, oauthReady, json, readSession, unseal, parseCookies } from './_lib.js';

const SITE = {
  title: '机你太美',
  subtitle: 'ROBOTICS FIELD NOTES',
  repo: 'ReverieAurora/Experience',
  branch: 'main',
  basePath: '/',
};

export default async function handler(event) {
  const config = getConfig();

  const payload = await readSession(event, config, 'fn_session');
  const members = config.github.members;
  const valid = payload?.gh && members.includes(String(payload.gh).toLowerCase());

  const cookies = parseCookies(event);
  const adminRaw = cookies['__Host-fn_admin'] || cookies['fn_admin'] || '';
  const adminPayload = await unseal(adminRaw, config.sessionSecret);
  const admin = adminPayload?.gh
    && config.github.admins.includes(String(adminPayload.gh).toLowerCase())
    ? { login: adminPayload.gh } : null;

  return json({
    ...SITE,
    oauth: oauthReady(config),
    user: valid ? { username: payload.gh, name: payload.n || payload.gh } : null,
    admin,
  });
}

export const config = { path: '/api/site' };
