// Run after deploy against the configured Retiehe site. The disposable account
// can only read content and is removed after the test, even on a failed assertion.
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';

const origin = new URL(process.env.SITE_ORIGIN).origin;
const admin = process.env.ADMIN_GITHUB_USERS.toLowerCase().split(/[\s,]+/).find(Boolean);
const sessionSecret = process.env.SESSION_SECRET;
assert.ok(admin && sessionSecret, 'Deployment verification requires the existing GitHub admin configuration.');
const body = Buffer.from(JSON.stringify({ gh: admin, aud: '__Host-fn_admin', e: Date.now() + 120_000 })).toString('base64url');
const signature = createHmac('sha256', sessionSecret).update(body).digest('base64url');
const adminCookie = `__Host-fn_admin=${body}.${signature}`;
const username = `deploy-check-${randomBytes(6).toString('hex')}`;
const manage = `/api/admin/users/manage.node.js?u=${username}`;

async function request(path, status, { method = 'GET', cookie, data } = {}) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' };
  if (cookie) headers.Cookie = cookie;
  if (method !== 'GET') headers.Origin = origin;
  if (data) headers['Content-Type'] = 'application/json';
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(new URL(path, origin), {
      method, headers, body: data && JSON.stringify(data), redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if ((response.status === 429 || (method === 'GET' && [502, 503, 504].includes(response.status))) && attempt < 4) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(10_000, retryAfter * 1000)
        : Math.min(6_000, 750 * (attempt + 1) ** 2);
      await new Promise(resolve => setTimeout(resolve, delayMs));
      continue;
    }
    const expected = [status].flat();
    if (!expected.includes(response.status)) {
      const detail = response.status >= 400 ? (await response.json().catch(() => ({}))).error : '';
      assert.fail(`${method} ${path.split('?')[0]} returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ''}`);
    }
    return response;
  }
}

function memberCookie(response) {
  const cookie = response.headers.getSetCookie().find(line => line.startsWith('__Host-fn_session='));
  assert.ok(cookie && /;\s*Secure\b/i.test(cookie) && /;\s*HttpOnly\b/i.test(cookie), 'Missing secure member session cookie');
  return cookie.split(';')[0];
}

// Check the URLs emitted by the deployed HTML, not the original source paths:
// Retiehe can rewrite script/style URLs to its CDN before serving the page.
const editorPage = new URL('/editor/', origin);
const editorMarkup = await (await request(editorPage.pathname, 200)).text();
for (const [file, contentType, marker] of [
  ['theme-init.js', /(?:java|ecma)script/i, 'robotics-field-notes.theme'],
  ['site.css', /text\/css/i, '.site-header'],
  ['editor.css', /text\/css/i, '.editor-workspace'],
  ['app.js', /(?:java|ecma)script/i, '/editor/submissions.node.js'],
]) {
  const src = [...editorMarkup.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(match => new URL(match[1], editorPage))
    .find(url => url.pathname.endsWith('/' + file));
  assert.ok(src, `Missing ${file} in the deployed editor page`);
  const response = await fetch(src, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' },
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.ok, `Deployed ${file} returned HTTP ${response.status}`);
  assert.match(response.headers.get('content-type') || '', contentType, `Unexpected content type for ${file}`);
  const script = await response.text();
  assert.ok(script.includes(marker), 'Unexpected file served for ' + file);
  if (file === 'app.js') {
    for (const feature of ['experience-dialog','VditorI18n','alignCenter','uploadError']) {
      assert.ok(script.includes(feature), 'Deployed editor is missing ' + feature);
    }
  }
  if (file === 'site.css') assert.ok(script.includes('.type-links'));
  if (file === 'editor.css') assert.ok(script.includes('.writing-head'));
}
const editorSite = await (await request('/site.node.js', 200, { cookie: adminCookie })).json();
assert.equal(editorSite.admin?.login, admin, 'Writing desk site response does not recognize the administrator');
assert.ok(editorSite.repo, 'Writing desk site response is missing the content repository');
const adminPage = new URL('/admin/', origin);
const adminMarkup = await (await request(adminPage.pathname, 200, { cookie: adminCookie })).text();
assert.ok(adminMarkup.includes('/admin/admin-bundle.node.js'), 'Admin page is missing the source-origin bundle loader');
for (const [file, contentType, marker, src] of [
  ['admin.css', /text\/css/i, '.console-grid', new URL('/admin/admin.css', origin)],
  ['admin-bundle.node.js', /(?:java|ecma)script/i, '__rfnAdminBoot', new URL(`/admin/admin-bundle.node.js?check=${Date.now()}`, origin)],
]) {
  const response = await fetch(src, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' },
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.ok, `Deployed admin ${file} returned HTTP ${response.status}`);
  assert.match(response.headers.get('content-type') || '', contentType, `Unexpected content type for admin ${file}`);
  assert.ok((await response.text()).includes(marker), `Unexpected file served for admin ${file}`);
}
const dashboardSite = await (await request('/site.node.js', 200, { cookie: adminCookie })).json();
assert.equal(dashboardSite.admin?.login, admin, 'Admin dashboard site endpoint did not recognize the administrator');
const dashboardIndex = await (await request('/data/index.node.js', 200, { cookie: adminCookie })).json();
assert.ok(Array.isArray(dashboardIndex.experience) && Array.isArray(dashboardIndex.projects) && Array.isArray(dashboardIndex.resources), 'Admin dashboard index is missing content arrays');
const dashboardAccounts = await (await request('/api/admin/users.node.js', 200, { cookie: adminCookie })).json();
assert.ok(Array.isArray(dashboardAccounts.users), 'Admin dashboard account endpoint did not return a users array');
const dashboardSnapshot = await (await request('/admin/dashboard.node.js', 200, { cookie: adminCookie })).json();
assert.ok(Array.isArray(dashboardSnapshot.commits) && Array.isArray(dashboardSnapshot.workflow_runs), 'Admin dashboard snapshot endpoint returned malformed data');
console.log('Deployed admin dashboard assets, identity, stats index, and accounts endpoint passed.');

console.log('Deployed writing desk scripts, styles and administrator identity passed.');

let cleanup = false;
try {
  cleanup = true;
  const response = await request('/api/admin/users/import.node.js', [200, 409], {
    method: 'POST', cookie: adminCookie, data: { csv: `username,name,note,password\n${username},Deployment check,,` },
  });
  if (response.status === 409) cleanup = false;
  assert.equal(response.status, 200, 'Could not create a disposable account');
  const imported = await response.json();
  assert.equal(imported.users[0]?.username, username);
  const password = imported.credentials[0]?.password;
  assert.ok(password, 'Missing generated password');

  const signedIn = await request('/auth/login.node.js', 200, { method: 'POST', data: { username, password, next: '/experience.html' } });
  const firstSession = memberCookie(signedIn);
  assert.equal((await signedIn.json()).next, '/account/password.html?next=%2Fexperience.html');
  await request('/data/index.node.js', 428, { cookie: firstSession });
  const changed = await request('/auth/password.node.js', 200, {
    method: 'POST', cookie: firstSession,
    data: { oldPassword: password, newPassword: randomBytes(18).toString('base64url') },
  });
  const newSession = memberCookie(changed);
  await request('/data/index.node.js', 401, { cookie: firstSession });
  const identity = await (await request('/auth/me.node.js', 200, { cookie: newSession })).json();
  assert.equal(identity.user?.username, username);
  assert.equal(identity.admin, null);
  const memberIndex = await (await request('/data/index.node.js', 200, { cookie: newSession })).json();
  const existingPath = [...memberIndex.experience, ...memberIndex.projects, ...memberIndex.resources][0]?.path;
  if (existingPath) await request(`/editor/read.node.js?path=${encodeURIComponent(existingPath)}`, 403, { cookie: newSession });
  const submissionPath = `content/resources/deploy-check-${username}.json`;
  const submitted = await request('/editor/submissions.node.js', 201, {
    method: 'POST', cookie: newSession,
    data: { path: submissionPath, baseSha: '', entry: { title: 'Deployment review check', summary: 'Temporary moderation smoke test', area: 'test', kind: 'test', publisher: 'CI', url: 'https://example.org', tags: [], body: '', date: new Date().toISOString() } },
  });
  const submission = await submitted.json();
  assert.ok(submission.id, 'Member editor did not queue a review submission');
  const queue = await (await request('/admin/submissions.node.js', 200, { cookie: adminCookie })).json();
  assert.ok(queue.submissions.some(item => item.id === submission.id), 'Admin review queue did not show the member submission');
  await request(`/admin/submissions.node.js?id=${encodeURIComponent(submission.id)}`, 200, {
    method: 'PATCH', cookie: adminCookie, data: { status: 'rejected', note: 'Deployment smoke test cleanup' },
  });
  const ownResult = await (await request(`/editor/submissions.node.js?id=${encodeURIComponent(submission.id)}`, 200, { cookie: newSession })).json();
  assert.equal(ownResult.submission.status, 'rejected');
  assert.equal(ownResult.submission.reviewNote, 'Deployment smoke test cleanup');
  await request(manage, 200, { method: 'PATCH', cookie: adminCookie, data: { disabled: true } });
  await request('/data/index.node.js', 401, { cookie: newSession });
  console.log('Deployed KV account import, password sign-in, first password change, and session revocation passed.');
} finally {
  if (cleanup) await request(manage, [200, 404], { method: 'DELETE', cookie: adminCookie });
}
