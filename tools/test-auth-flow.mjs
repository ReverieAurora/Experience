// Local end-to-end test of the Netlify auth functions.
// Simulates the full OAuth flow: start → (GitHub) → callback → session cookie → me.
// Run: node tools/test-auth-flow.mjs

import { getConfig, seal, unseal, parseCookies, hostCookie, safeNext, getQuery, json, htmlPage } from '../netlify/functions/_lib.js';

// Fake env for the test
process.env.SESSION_SECRET = 'test-secret-123';
process.env.ADMIN_GITHUB_USERS = 'alice';
process.env.MEMBER_GITHUB_USERS = 'alice bob';
process.env.GITHUB_CLIENT_ID = 'cid';
process.env.GITHUB_CLIENT_SECRET = 'csec';
process.env.PUBLIC_URL = 'https://example.netlify.app';
process.env.SESSION_DAYS = '30';
process.env.ADMIN_HOURS = '12';

const config = getConfig();
let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '  PASS' : '✗ FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed++;
};

// ── 1. seal/unseal round-trip ────────────────────────────────────────────────
{
  const token = await seal({ flow: 'member', next: '/exp', e: Date.now() + 60_000 }, config.sessionSecret);
  const out = await unseal(token, config.sessionSecret);
  check('seal/unseal round-trip (e field)', out?.flow === 'member' && out.next === '/exp');
}

// ── 2. unseal expired ────────────────────────────────────────────────────────
{
  const token = await seal({ flow: 'member', e: Date.now() - 1_000 }, config.sessionSecret);
  const out = await unseal(token, config.sessionSecret);
  check('unseal expired token → null', out === null);
}

// ── 3. unseal tampered ───────────────────────────────────────────────────────
{
  const token = await seal({ flow: 'member', e: Date.now() + 60_000 }, config.sessionSecret);
  const out = await unseal(token.slice(0, -4) + 'AAAA', config.sessionSecret);
  check('unseal tampered token → null', out === null);
}

// ── 4. unseal wrong secret ───────────────────────────────────────────────────
{
  const token = await seal({ flow: 'member', e: Date.now() + 60_000 }, config.sessionSecret);
  const out = await unseal(token, 'wrong-secret');
  check('unseal wrong secret → null', out === null);
}

// ── 5. member flow: start → state → callback ───────────────────────────────
{
  // Simulate what oauth-member-start does
  const state = await seal(
    { flow: 'member', next: '/experience.html', e: Date.now() + 10 * 60_000 },
    config.sessionSecret,
  );
  // Callback receives state in query
  const q = { state };
  const saved = await unseal(String(q.state), config.sessionSecret);
  check('member state survives start→callback', saved?.flow === 'member' && saved.next === '/experience.html');
}

// ── 6. session cookie set + read (the Set-Cookie bug) ──────────────────────
{
  const sessionToken = await seal(
    { gh: 'alice', n: 'Alice', e: Date.now() + config.sessionDays * 86_400_000 },
    config.sessionSecret,
  );
  const adminToken = await seal(
    { gh: 'alice', n: 'Alice', e: Date.now() + config.adminHours * 3_600_000 },
    config.sessionSecret,
  );

  // htmlPage with array Set-Cookie (what member-callback does for admins)
  const res = htmlPage('<html></html>', 200, {
    'Set-Cookie': [
      hostCookie('fn_session', sessionToken, 30 * 86_400_000),
      hostCookie('fn_admin', adminToken, 12 * 3_600_000),
    ],
  });

  const setCookies = res.headers.getSetCookie?.() ?? [...res.headers.entries()].filter(([k]) => k === 'set-cookie').map(([, v]) => v);
  check('htmlPage emits 2 Set-Cookie lines', setCookies.length === 2, `got ${setCookies.length}: ${JSON.stringify(setCookies)}`);

  // Browser would store both; simulate what /api/auth/me sees
  const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
  const req = new Request('https://example.netlify.app/api/auth/me', {
    headers: { cookie: cookieHeader },
  });
  const parsed = parseCookies(req);
  check('parseCookies finds both cookies', '__Host-fn_session' in parsed && '__Host-fn_admin' in parsed, JSON.stringify(Object.keys(parsed)));

  const session = await unseal(parsed['__Host-fn_session'] || '', config.sessionSecret);
  const admin = await unseal(parsed['__Host-fn_admin'] || '', config.sessionSecret);
  check('session cookie verifies (gh=alice)', session?.gh === 'alice');
  check('admin cookie verifies', admin?.gh === 'alice');
}

// ── 7. whitelist logic (auth-me) ─────────────────────────────────────────────
{
  // bob is member but not admin
  const bobSession = await seal({ gh: 'bob', n: 'Bob', e: Date.now() + 86_400_000 }, config.sessionSecret);
  const req = new Request('https://x.app/api/auth/me', {
    headers: { cookie: `__Host-fn_session=${bobSession}` },
  });
  const parsed = parseCookies(req);
  const payload = await unseal(parsed['__Host-fn_session'], config.sessionSecret);
  const isMember = payload && config.github.members.includes(String(payload.gh).toLowerCase());
  const isAdmin = payload && config.github.admins.includes(String(payload.gh).toLowerCase());
  check('bob: member=yes admin=no', isMember === true && isAdmin === false);

  // carol not on any list
  const carolSession = await seal({ gh: 'carol', n: 'Carol', e: Date.now() + 86_400_000 }, config.sessionSecret);
  const req2 = new Request('https://x.app/api/auth/me', {
    headers: { cookie: `__Host-fn_session=${carolSession}` },
  });
  const payload2 = await unseal(parseCookies(req2)['__Host-fn_session'], config.sessionSecret);
  const isMember2 = payload2 && config.github.members.includes(String(payload2.gh).toLowerCase());
  check('carol: member=no', isMember2 !== true);
}

// ── 8. getQuery ──────────────────────────────────────────────────────────────
{
  const req = new Request('https://x.app/api/oauth/member/start?next=%2Ffoo');
  const q = getQuery(req);
  check('getQuery parses next param', q.next === '/foo');
  // No query string
  const req2 = new Request('https://x.app/api/oauth/member/start');
  const q2 = getQuery(req2);
  check('getQuery empty query no crash', q2 && typeof q2 === 'object');
}

// ── 9. safeNext ──────────────────────────────────────────────────────────────
{
  check('safeNext valid', safeNext('/admin/', '/x') === '/admin/');
  check('safeNext open-redirect blocked', safeNext('//evil.com', '/x') === '/x');
  check('safeNext absolute blocked', safeNext('https://evil.com', '/x') === '/x');
  check('safeNext empty → fallback', safeNext('', '/x') === '/x');
}

// ── 10. logout clears cookies ────────────────────────────────────────────────
{
  const res = json({ ok: true }, 200, {
    'Set-Cookie': [hostCookie('fn_session', '', 0), hostCookie('fn_admin', '', 0)],
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const allExpired = setCookies.every((c) => c.includes('Max-Age=0'));
  check('logout: both cookies Max-Age=0', setCookies.length === 2 && allExpired, JSON.stringify(setCookies));
}

console.log(failed ? `\n${failed} test(s) FAILED` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
