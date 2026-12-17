import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildIndex } from './build.mjs';
const require = createRequire(import.meta.url);
const platformRequire = name => {
  assert.equal(name, 'crypto');
  return { getRandomValues: require('node:crypto').getRandomValues };
};
const kvStores = new Map();
class MockDatabase {
  constructor(name) {
    if (!kvStores.has(name)) kvStores.set(name, new Map());
    this.map = kvStores.get(name);
  }
  get(key) { return this.map.get(key) ?? null; }
  set(key, value) { this.map.set(key, value); }
  delete(key) { this.map.delete(key); }
  listKeys() { return [...this.map.keys()]; }
  getArray(key) { return [...(this.map.get(key) || [])]; }
  push(key, value) { this.map.set(key, [...this.getArray(key), value]); }
}

const root = fileURLToPath(new URL('../', import.meta.url));
const secret = 'retiehe-local-test-secret-0123456789';
const env = { ...process.env, SESSION_SECRET: secret, PUBLIC_URL: 'https://robotics.example.org', OAUTH_CLIENT_ID: 'client-test',
  OAUTH_CLIENT_SECRET: 'oauth-test-secret', ADMIN_GITHUB_USERS: 'AdminOne', MEMBER_GITHUB_USERS: 'TeamTwo',
  RTH_CONTENT_BRANCH: 'feature/retiehe-compatible', ADMIN_DASHBOARD_JSON: JSON.stringify({ commits: [{ commit: { message: 'snapshot commit', author: { name: 'CI', date: '2026-12-10T00:00:00Z' } }, html_url: 'https://github.com/example/commit' }], workflow_runs: [{ name: 'Deploy', conclusion: 'success', updated_at: '2026-12-10T00:00:00Z', html_url: 'https://github.com/example/run' }], errors: {} }) };
let out;
test.before(async () => {
  const temp = await mkdtemp(join(tmpdir(), 'rfn-retiehe-test-'));
  out = join(temp, 'site');
  const run = spawnSync(process.execPath, ['tools/build-retiehe.mjs', '--outdir', out], { cwd: root, env, encoding: 'utf8' });
  assert.equal(run.status, 0, `status=${run.status} error=${run.error}\n${run.stderr || run.stdout}`);
});
test.after(async () => { if (out) await rm(join(out, '..'), { recursive: true, force: true }); });

async function files(dir) {
  const result = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) result.push(...await files(path)); else result.push(path);
  }
  return result;
}
async function signingFns() {
  const source = await readFile(join(out, 'auth/me.node.js'), 'utf8');
  const code = `${source.slice(source.indexOf('const B64URL'), source.indexOf('// Runtime helpers'))}\nglobalThis.signToken=seal;globalThis.verifyToken=unseal;`;
  const context = { require, Buffer, Uint8Array, DataView, TextEncoder, TextDecoder, btoa, atob, Date, JSON, Math };
  vm.createContext(context);
  vm.runInContext(code, context);
  return context;
}
test('build emits syntax-valid standalone endpoints, vendors Vditor and removes public article files', async () => {
  const all = await files(out);
  const endpoints = all.filter(p => p.endsWith('.node.js'));
  assert.equal(endpoints.length, 21);
  for (const endpoint of endpoints) {
    const check = spawnSync(process.execPath, ['--check', endpoint], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${endpoint}: ${check.stderr}`);
  }
  await assert.rejects(stat(join(out, 'content')));
  await assert.rejects(stat(join(out, 'data/index.json')));
  for (const path of ['assets/js/reactions.js', 'assets/js/pitfall.js','assets/js/markdown.js','editor/app.js']) {
    const check = spawnSync(process.execPath,['--input-type=module','--check'],{input:await readFile(join(out,path)), encoding:'utf8'});
    assert.equal(check.status,0,path + check.stderr);
  }
  for (const [file,marker] of [['editor/app.js','alignCenter'],['assets/browse.js','rfn.throws.'],['assets/browse.js','poopBtn']]) {
    const script = await readFile(join(out,file),'utf8');
    assert.ok(script.includes(marker),file+' is missing its bundled dependency');
    assert.doesNotMatch(script,/import\s*\(\s*['"]\.\.?\//);
  }
  await stat(join(out, 'editor/vendor/vditor/dist/index.min.js'));
  await stat(join(out, 'editor/vendor/vditor/dist/js/i18n/zh_CN.js'));
  await stat(join(out, 'account/password.html'));
  const adminBundle = await readFile(join(out, 'admin/admin-bundle.node.js'), 'utf8');
  assert.match(adminBundle, /application\/javascript/);
  assert.match(adminBundle, /document\.write/);
  assert.match(adminBundle, /__rfnAdminBoot/);
  assert.match(adminBundle, /admin\/submissions\.node\.js/);
  const bundle = await readFile(join(out, 'content.node.js'), 'utf8');
  assert.match(bundle, /oauth-test-secret/);
  const { index } = await buildIndex();
  assert.deepEqual(index.taxonomy.experienceTypes.map(item => item.name), ['选型经验', '踩坑经验', '实操经验']);
  assert.ok(index.experience.every(item => ['selection', 'pitfall', 'practice'].includes(item.experienceType)));
  assert.ok(index.experience.every(item => item.directions.length > 0 && item.directions.every(name=>['机械', '控制', '硬件', '视觉'].includes(name))));
  assert.doesNotMatch(bundle, /sourceMappingURL/); // standalone bundle, no imported site tree
});

test('admin dashboard emits root-relative module assets that exist in the deploy output', async () => {
  const adminHtml = await readFile(join(out, 'admin/index.html'), 'utf8');
  assert.match(adminHtml, /href="\/admin\/admin\.css"/);
  assert.match(adminHtml, /window\.__rfnAdminBoot\s*=\s*\{/);
  assert.match(adminHtml, /后台脚本未启动，请检查 \/admin\/admin-bundle\.node\.js/);
  assert.match(adminHtml, /new URL\('\/admin\/admin-bundle\.node\.js\?rev=[0-9a-f]{7}', location\.origin\)/);
  assert.doesNotMatch(adminHtml, /src="\/admin\/admin-bundle\.node\.js"/);
  for (const path of ['admin/admin.js', 'admin/accounts.js', 'admin/admin.css', 'admin/admin-bundle.node.js']) await stat(join(out, path));
});

test('admin dashboard snapshot endpoint is admin-only and serves the CI snapshot', async () => {
  const route = await readFile(join(out, 'admin/dashboard.node.js'), 'utf8');
  const anonymous = createResponse();
  await runRoute(route, { method: 'GET', cookies: {}, headers: {} }, anonymous);
  assert.equal(anonymous.statusCode, 401);
  const sign = await signingFns();
  const adminToken = await sign.signToken({ gh: 'AdminOne', n: 'Admin', aud: '__Host-fn_admin', e: Date.now() + 60_000 }, secret);
  const authorized = createResponse();
  await runRoute(route, { method: 'GET', cookies: { '__Host-fn_admin': adminToken }, headers: {} }, authorized);
  const data = JSON.parse(authorized.body);
  assert.equal(data.commits[0].commit.message, 'snapshot commit');
  assert.equal(data.workflow_runs[0].name, 'Deploy');
});

test('review endpoints enforce owner boundaries and publish only through the docs/content GitHub Contents API', async () => {
  kvStores.clear();
  const signer = await signingFns();
  const member = await signer.signToken({ gh: 'TeamTwo', n: '队员乙', aud: '__Host-fn_session', e: Date.now() + 60_000 }, secret);
  const admin = await signer.signToken({ gh: 'AdminOne', aud: '__Host-fn_admin', e: Date.now() + 60_000 }, secret);
  const read = await readFile(join(out, 'editor/read.node.js'), 'utf8');
  const denied = createResponse();
  await runRoute(read, { method: 'GET', query: { path: 'content/experience/mechanical/E-01.json' }, cookies: { '__Host-fn_session': member }, headers: {} }, denied);
  assert.equal(denied.statusCode, 403);

  const submit = await readFile(join(out, 'editor/submissions.node.js'), 'utf8');
  const articlePath = 'content/resources/test-review-teamtwo.json';
  const entry = { title: 'Review integration test', pinned: true, url: 'https://example.org', body: '# Full body', tags: [] };
  const created = createResponse();
  await runRoute(submit, { method: 'POST', body: { path: articlePath, entry, baseSha: '' }, cookies: { '__Host-fn_session': member }, headers: { origin: env.PUBLIC_URL } }, created);
  assert.equal(created.statusCode, 201, created.body);
  const id = JSON.parse(created.body).id;
  assert.equal(id.length, 24);
  const queue = createResponse();
  const review = await readFile(join(out, 'admin/submissions.node.js'), 'utf8');
  await runRoute(review, { method: 'GET', query: {}, cookies: { '__Host-fn_admin': admin }, headers: {} }, queue);
  assert.equal(JSON.parse(queue.body).submissions[0].id, id);
  assert.equal(Object.hasOwn(JSON.parse(queue.body).submissions[0], 'content'), false);

  const encoded = Buffer.from(JSON.stringify(entry)).toString('base64');
  let publishedSha = '';
  let putPath = '';
  const fetchGithub = async (url, options = {}) => {
    url = String(url);
    if (url.endsWith('/user')) return { ok: true, status: 200, json: async () => ({ login: 'AdminOne' }) };
    if (url.includes(`/contents/docs/${articlePath}?`)) return publishedSha
      ? { ok: true, status: 200, json: async () => ({ sha: publishedSha, content: encoded }) }
      : { ok: false, status: 404, json: async () => ({}) };
    if (url.endsWith(`/contents/docs/${articlePath}`) && options.method === 'PUT') {
      putPath = url;
      const published = JSON.parse(Buffer.from(JSON.parse(options.body).content,'base64').toString());
      assert.equal(Object.hasOwn(published,'pinned'),false,'Member submissions cannot set pin status');
      assert.equal(JSON.parse(options.body).branch, 'feature/retiehe-compatible');
      publishedSha = 'blob-sha-after-publish';
      return { ok: true, status: 201, json: async () => ({ content: { sha: publishedSha } }) };
    }
    throw new Error(`Unexpected GitHub request: ${url}`);
  };
  const approved = createResponse();
  await runRoute(review, { method: 'PATCH', query: { id }, body: { status: 'approved', token: 'githubapitesttoken0123456789' }, cookies: { '__Host-fn_admin': admin }, headers: { origin: env.PUBLIC_URL } }, approved, { fetch: fetchGithub });
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(putPath, `https://api.github.com/repos/ReverieAurora/Experience/contents/docs/${articlePath}`);
  const duplicate = createResponse();
  await runRoute(review, { method: 'PATCH', query: { id }, body: { status: 'approved', token: 'githubapitesttoken0123456789' }, cookies: { '__Host-fn_admin': admin }, headers: { origin: env.PUBLIC_URL } }, duplicate, { fetch: fetchGithub });
  assert.equal(duplicate.statusCode, 200);
  assert.equal(JSON.parse(duplicate.body).submission.publishedSha, publishedSha);

  const raceArticle = createResponse();
  await runRoute(submit, { method: 'POST', body: { path: 'content/resources/test-review-race.json', entry, baseSha: '' }, cookies: { '__Host-fn_session': member }, headers: { origin: env.PUBLIC_URL } }, raceArticle);
  const raceId = JSON.parse(raceArticle.body).id;
  let releaseGithubUser;
  let signalGithubUser;
  const githubUserEntered = new Promise(resolve => { signalGithubUser = resolve; });
  const waitForGithubUser = new Promise(resolve => { releaseGithubUser = resolve; });
  const raceFetch = async (url) => {
    if (String(url).endsWith('/user')) { signalGithubUser(); await waitForGithubUser; return { ok: true, status: 200, json: async () => ({ login: 'AdminOne' }) }; }
    if (String(url).includes('/contents/docs/content/resources/test-review-race.json?')) return { ok: false, status: 404, json: async () => ({}) };
    throw new Error(`Unexpected race request: ${url}`);
  };
  const racingApprove = createResponse();
  const approvePromise = runRoute(review, { method: 'PATCH', query: { id: raceId }, body: { status: 'approved', token: 'githubapitesttoken0123456789' }, cookies: { '__Host-fn_admin': admin }, headers: { origin: env.PUBLIC_URL } }, racingApprove, { fetch: raceFetch });
  await githubUserEntered;
  const racingReject = createResponse();
  await runRoute(review, { method: 'PATCH', query: { id: raceId }, body: { status: 'rejected', note: '并发审核测试：驳回优先' }, cookies: { '__Host-fn_admin': admin }, headers: { origin: env.PUBLIC_URL } }, racingReject);
  assert.equal(racingReject.statusCode, 200);
  releaseGithubUser();
  await approvePromise;
  assert.equal(racingApprove.statusCode, 409);
  assert.equal(JSON.parse(racingReject.body).submission.status, 'rejected');
});

test('password login verifies the browser session before navigating to first-password setup', async () => {
  const login = await readFile(join(root, 'docs/login.html'), 'utf8');
  assert.match(login, /auth\/me\.node\.js/);
  assert.match(login, /identity\.user\.method !== 'password'/);
  const passwordPage = await readFile(join(root, 'docs/account/password.html'), 'utf8');
  assert.match(passwordPage, /没有检测到队员登录状态/);
});

test('protected pages render immediately while auth is checked and bound the auth request', async () => {
  const css = await readFile(join(root, 'docs/assets/css/site.css'), 'utf8');
  assert.doesNotMatch(css, /html\.auth-pending body\s*\{\s*visibility:\s*hidden/);
  for (const page of ['index.html', 'experience.html', 'projects.html', 'resources.html', 'record.html']) {
    const html = await readFile(join(root, 'docs', page), 'utf8');
    assert.match(html, /fetch\(\"\/site\.node\.js\",\{credentials:\"same-origin\",cache:\"no-store\",signal:AbortSignal\.timeout\(8000\)\}\)/, `${page} should bound auth waiting`);
  }
});

test('all pages use the complete team logo as their favicon', async () => {
  const pages = ['index.html', 'experience.html', 'projects.html', 'resources.html', 'record.html', 'login.html', 'admin/index.html', 'editor/index.html', 'account/password.html'];
  for (const page of pages) {
    const html = await readFile(join(root, 'docs', page), 'utf8');
    assert.match(html, /rel=\"icon\" href=\"[^\"]*team-logo\.svg\"/i, `${page} should use the full team logo`);
  }
  await stat(join(root, 'docs/assets/img/team-logo.svg'));
});

test('editor page uses root-relative paths for shared scripts and styles', async () => {
  const editor = await readFile(join(out, 'editor/index.html'), 'utf8');
  for (const file of ['index.html','experience.html','record.html','resources.html','projects.html','editor/index.html','admin/index.html']) {
    const markup = await readFile(join(out,file),'utf8');
    assert.doesNotMatch(markup,/rel="modulepreload"/,file);
    if (!file.includes('/')) assert.equal(markup.split('window.__rfnIndexRequest=fetch').length,2,file);
  }
  assert.match(await readFile(join(out,'assets/css/site.css'),'utf8'),/data:image\/png;base64,iVBOR/);
  for (const path of ['/assets/js/theme-init.js', '/assets/css/site.css', '/editor/editor.css', '/editor/app.js']) {
    assert.ok(editor.includes(`"${path}"`), `Expected root-relative editor resource ${path}`);
    await stat(join(out, path.slice(1)));
  }
  assert.doesNotMatch(editor, /(?:src|href)="\.\.\//);
});

test('first-load auth and module fetching are deduplicated across the site shell', async () => {
  for (const page of ['index.html', 'experience.html', 'projects.html', 'resources.html', 'record.html']) {
    const html = await readFile(join(root, 'docs', page), 'utf8');
    assert.equal((html.match(/fetch\(\"\/site\.node\.js\"/g) || []).length, 1, `${page} should start one shared site request`);
    assert.doesNotMatch(html, /fetch\(\"\/auth\/me\.node\.js\"/);
    assert.equal(html.split('src="/assets/browse.js"').length,2,page);
  }
  const core = await readFile(join(root, 'docs/assets/js/core.js'), 'utf8');
  assert.match(core, /window\.__rfnSitePromise \|\| fetch/);
  assert.match(core, /sessionStorage\.getItem\('rfn\.site'\)/);
  assert.match(await readFile(join(root, 'docs/assets/css/site.css'), 'utf8'), /auth-pending::before/);
  const admin = await readFile(join(root, 'docs/admin/index.html'), 'utf8');
  assert.match(admin, /new URL\('\/admin\/admin-bundle\.node\.js\?rev=[0-9a-f]{7}', location\.origin\)/);
  assert.doesNotMatch(admin, /modulepreload[^>]*\/admin\/(?:admin|accounts)\.js/);
});

test('OAuth start stores signed state in HttpOnly cookie and uses the legacy single callback route', async () => {
  const route = await readFile(join(out, 'oauth/member/start.node.js'), 'utf8');
  const response = createResponse();
  await runRoute(route, { query: { next: '/experience.html' }, headers: { cookie: '' }, cookies: {} }, response);
  assert.match(response.location, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  const params = new URL(response.location).searchParams;
  assert.equal(params.get('redirect_uri'), `${env.PUBLIC_URL}/oauth/member/callback.node.js`);
  assert.equal(response.headers['Set-Cookie'].length, 1);
  assert.match(response.headers['Set-Cookie'][0], /HttpOnly/);
  assert.match(response.headers['Set-Cookie'][0], /Secure/);
  const state = await (await signingFns()).verifyToken(params.get('state'), secret);
  assert.equal(state.flow, 'member');
  assert.equal(state.next, '/experience.html');
});

test('callback grants member/admin only to the right allowlist and redirects safely', async () => {
  const sign = await signingFns();
  const route = await readFile(join(out, 'oauth/member/callback.node.js'), 'utf8');
  async function callback(flow, login, admins = ['adminone'], members = ['adminone', 'teamtwo']) {
    const state = await sign.signToken({ flow, next: '/experience.html', gh: flow === 'editor' ? login : undefined, nonce: 'nonce', e: Date.now() + 60_000 }, secret);
    const response = createResponse();
    const req = { query: { state, code: 'one-time-code' }, cookies: { [`__Host-fn_oauth_${flow}`]: state }, headers: {} };
    const fetch = async (url) => url.includes('/access_token')
      ? new Response(JSON.stringify({ access_token: 'temporary-token' }), { status: 200 })
      : new Response(JSON.stringify({ login, name: 'Test User' }), { status: 200 });
    const result = await runRoute(route, req, response, { fetch, config: { github: { admins, members } } });
    return { ...result, response };
  }
  const member = await callback('member', 'TeamTwo');
  assert.equal(member.response.statusCode, 200);
  assert.equal(member.response.headers['Set-Cookie'].length, 3); // state clear + member + admin clear
  assert.match(member.response.body, /experience\.html/);
  assert.match(member.response.body, /sessionStorage.removeItem\('rfn.auth'\)/);
  const outsider = await callback('member', 'random-account');
  assert.equal(outsider.response.statusCode, 403);
  assert.match(outsider.response.body, /不在队员名单/);
  const nonAdmin = await callback('admin', 'TeamTwo');
  assert.equal(nonAdmin.response.statusCode, 403);
  const admin = await callback('admin', 'AdminOne');
  assert.equal(admin.response.statusCode, 200);
  assert.equal(admin.response.headers['Set-Cookie'].length, 3);
});

test('member endpoints deny anonymous content, serve index and enforce exact content paths', async () => {
  const indexSource = await readFile(join(out, 'data/index.node.js'), 'utf8');
  const indexAt = indexSource.indexOf('const INDEX = ');
  const index = JSON.parse(indexSource.slice(indexAt + 14, indexSource.indexOf(';\n', indexAt)));
  const contentSource = await readFile(join(out, 'content.node.js'), 'utf8');
  const contentAt = contentSource.indexOf('const CONTENT = ');
  const content = JSON.parse(contentSource.slice(contentAt + 16, contentSource.indexOf(';\nserve')));
  const anonymous = createResponse();
  await runRoute(indexSource, { query: {}, cookies: {}, headers: {} }, anonymous);
  assert.equal(anonymous.statusCode, 401);
  const token = await (await signingFns()).signToken({ gh: 'teamtwo', n: 'Member', aud: '__Host-fn_session', e: Date.now() + 60_000 }, secret);
  const memberCookies = { '__Host-fn_session': token };
  const allowed = createResponse();
  await runRoute(indexSource, { query: {}, cookies: memberCookies, headers: {} }, allowed);
  assert.equal(allowed.statusCode, 200);
  assert.deepEqual(JSON.parse(allowed.body).experience.map(x => x.id), index.experience.map(x => x.id));
  const forbidden = createResponse();
  await runRoute(contentSource, { query: { path: 'content/../.env' }, cookies: memberCookies, headers: {} }, forbidden);
  assert.equal(forbidden.statusCode, 404);
  assert.ok(Object.keys(content).length > 0);
});

test('KV password accounts: create, login, signed session, status revocation and admin-only access', async () => {
  kvStores.clear();
  const sign = await signingFns();
  const adminCookie = await sign.signToken({ gh: 'AdminOne', n: 'Admin', aud: '__Host-fn_admin', e: Date.now() + 60_000 }, secret);
  const adminCookies = { '__Host-fn_admin': adminCookie };
  const adminRoute = await readFile(join(out, 'api/admin/users.node.js'), 'utf8');
  const created = createResponse();
  await runRoute(adminRoute, { method: 'POST', body: { username: 'Member.One', name: '队员一', note: '机械组', password: 'x' }, query: {}, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, created);
  assert.equal(created.statusCode, 201);
  const createdData = JSON.parse(created.body);
  assert.equal(createdData.user.username, 'member.one');
  assert.equal('passwordHash' in createdData.user, false);
  assert.equal('ownerId' in createdData.user, false);
  const tooLong = createResponse();
  await runRoute(adminRoute, { method: 'POST', body: { username: 'Too.Long', password: 'x'.repeat(129) }, query: {}, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, tooLong);
  assert.equal(tooLong.statusCode, 400);

  const list = createResponse();
  await runRoute(adminRoute, { method: 'GET', body: {}, query: {}, cookies: adminCookies, headers: {} }, list);
  assert.equal(JSON.parse(list.body).users.length, 1);

  const loginRoute = await readFile(join(out, 'auth/login.node.js'), 'utf8');
  const failed = createResponse();
  await runRoute(loginRoute, { method: 'POST', body: { username: 'member.one', password: 'wrong-password' }, query: {}, cookies: {}, ip: '127.0.0.1', headers: { origin: env.PUBLIC_URL } }, failed);
  assert.equal(failed.statusCode, 401);
  const login = createResponse();
  await runRoute(loginRoute, { method: 'POST', body: { username: 'MEMBER.ONE', password: 'x', next: '/experience.html' }, query: {}, cookies: {}, ip: '127.0.0.1', headers: { origin: env.PUBLIC_URL } }, login);
  assert.equal(login.statusCode, 200);
  assert.equal(JSON.parse(login.body).next, '/account/password.html?next=%2Fexperience.html');
  const sessionLine = login.headers['Set-Cookie'][0];
  assert.match(sessionLine, /HttpOnly/);
  const token = decodeURIComponent(sessionLine.slice(sessionLine.indexOf('=') + 1, sessionLine.indexOf(';')));
  const memberCookies = { '__Host-fn_session': token };
  const meRoute = await readFile(join(out, 'auth/me.node.js'), 'utf8');
  const me = createResponse();
  await runRoute(meRoute, { method: 'GET', body: {}, query: {}, cookies: {}, headers: { cookie: `__Host-fn_session=${encodeURIComponent(token)}` } }, me);
  assert.equal(JSON.parse(me.body).user.username, 'member.one');
  assert.equal(JSON.parse(me.body).user.method, 'password');
  assert.equal(JSON.parse(me.body).user.mustChangePassword, true);
  assert.equal(JSON.parse(me.body).admin, null);
  const lockedIndex = createResponse();
  await runRoute(await readFile(join(out, 'data/index.node.js'), 'utf8'), { method: 'GET', body: {}, query: {}, cookies: memberCookies, headers: {} }, lockedIndex);
  assert.equal(lockedIndex.statusCode, 428);
  const lockedContent = createResponse();
  await runRoute(await readFile(join(out, 'content.node.js'), 'utf8'), { method: 'GET', body: {}, query: { path: 'content/experience/motor/E-01.json' }, cookies: memberCookies, headers: {} }, lockedContent);
  assert.equal(lockedContent.statusCode, 428);

  const manageRoute = await readFile(join(out, 'api/admin/users/manage.node.js'), 'utf8');
  const denied = createResponse();
  await runRoute(manageRoute, { method: 'PATCH', body: { disabled: true }, query: { u: 'member.one' }, cookies: memberCookies, headers: { origin: env.PUBLIC_URL } }, denied);
  assert.equal(denied.statusCode, 401);
  const disabled = createResponse();
  await runRoute(manageRoute, { method: 'PATCH', body: { disabled: true }, query: { u: 'member.one' }, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, disabled);
  assert.equal(JSON.parse(disabled.body).user.disabled, true);
  const revoked = createResponse();
  await runRoute(meRoute, { method: 'GET', body: {}, query: {}, cookies: memberCookies, headers: {} }, revoked);
  assert.equal(JSON.parse(revoked.body).user, null);

  const enabled = createResponse();
  await runRoute(manageRoute, { method: 'PATCH', body: { disabled: false }, query: { u: 'member.one' }, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, enabled);
  const relogin = createResponse();
  await runRoute(loginRoute, { method: 'POST', body: { username: 'member.one', password: 'x', next: '/experience.html' }, query: {}, cookies: {}, ip: '127.0.0.1', headers: { origin: env.PUBLIC_URL } }, relogin);
  assert.equal(JSON.parse(relogin.body).mustChangePassword, true);
  const oldTokenLine = relogin.headers['Set-Cookie'][0];
  const oldToken = decodeURIComponent(oldTokenLine.slice(oldTokenLine.indexOf('=') + 1, oldTokenLine.indexOf(';')));
  const changeRoute = await readFile(join(out, 'auth/password.node.js'), 'utf8');
  const tooLongChange = createResponse();
  await runRoute(changeRoute, { method: 'POST', body: { oldPassword: 'x', newPassword: 'y'.repeat(129), next: '/experience.html' }, query: {}, cookies: { '__Host-fn_session': oldToken }, headers: { origin: env.PUBLIC_URL } }, tooLongChange);
  assert.equal(tooLongChange.statusCode, 400);
  const changed = createResponse();
  await runRoute(changeRoute, { method: 'POST', body: { oldPassword: 'x', newPassword: 'y', next: '/experience.html' }, query: {}, cookies: {}, headers: { origin: env.PUBLIC_URL, cookie: `__Host-fn_session=${encodeURIComponent(oldToken)}` } }, changed);
  assert.equal(changed.statusCode, 200);
  const afterChange = createResponse();
  const newTokenLine = changed.headers['Set-Cookie'][0];
  const newToken = decodeURIComponent(newTokenLine.slice(newTokenLine.indexOf('=') + 1, newTokenLine.indexOf(';')));
  await runRoute(meRoute, { method: 'GET', body: {}, query: {}, cookies: { '__Host-fn_session': newToken }, headers: {} }, afterChange);
  assert.equal(JSON.parse(afterChange.body).user.mustChangePassword, false);
  const oldSession = createResponse();
  await runRoute(meRoute, { method: 'GET', body: {}, query: {}, cookies: { '__Host-fn_session': oldToken }, headers: {} }, oldSession);
  assert.equal(JSON.parse(oldSession.body).user, null);
  const deleted = createResponse();
  await runRoute(manageRoute, { method: 'DELETE', query: { u: 'member.one' }, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, deleted);
  assert.equal(deleted.statusCode, 200);
  const recreated = createResponse();
  await runRoute(adminRoute, { method: 'POST', body: { username: 'member.one', password: 'Other-Password-03' }, cookies: adminCookies, headers: { origin: env.PUBLIC_URL } }, recreated);
  assert.equal(recreated.statusCode, 201);
  const stale = createResponse();
  await runRoute(meRoute, { cookies: { '__Host-fn_session': newToken } }, stale);
  assert.equal(JSON.parse(stale.body).user, null);
});

test('CSV import generates one-time credentials and persists only password hashes', async () => {
  kvStores.clear();
  const sign = await signingFns();
  const adminToken = await sign.signToken({ gh: 'AdminOne', n: 'Admin', aud: '__Host-fn_admin', e: Date.now() + 60_000 }, secret);
  const route = await readFile(join(out, 'api/admin/users/import.node.js'), 'utf8');
  const response = createResponse();
  await runRoute(route, { method: 'POST', body: { csv: 'username,name,note,password\r\nnew.member,新队员,电控组,\r\n' }, query: {}, cookies: { '__Host-fn_admin': adminToken }, headers: { origin: env.PUBLIC_URL } }, response);
  assert.equal(response.statusCode, 200);
  const result = JSON.parse(response.body);
  assert.equal(result.users.length, 1);
  assert.equal(result.credentials.length, 1);
  assert.match(result.credentials[0].password, /^[a-z2-9]{5}-[a-z2-9]{5}-[a-z2-9]{5}$/);
  const stored = [...kvStores.get('accounts').values()].join('\n');
  assert.match(stored, /scrypt\$32768\$/);
  const [, , , , salt, digest] = JSON.parse([...kvStores.get('accounts').values()][0]).passwordHash.split('$');
  const reference = require('node:crypto').scryptSync(result.credentials[0].password, Buffer.from(salt, 'base64url'), 64, { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
  assert.equal(digest, reference.toString('base64url'));
  assert.doesNotMatch(stored, new RegExp(result.credentials[0].password));
  const duplicate = createResponse();
  await runRoute(route, { method: 'POST', body: { csv: 'username,name,note,password\nnew.member,Duplicate,,\n' }, query: {}, cookies: { '__Host-fn_admin': adminToken }, headers: { origin: env.PUBLIC_URL } }, duplicate);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(kvStores.get('accounts').size, 1);
});

test('protected pages share the site auth request, ignore negative cache, and OAuth clears site cache', async () => {
  const home = await readFile(join(root, 'docs/index.html'), 'utf8');
  const login = await readFile(join(root, 'docs/login.html'), 'utf8');
  const callback = await readFile(join(out, 'oauth/member/callback.node.js'), 'utf8');
  assert.match(home, /_AK=\"rfn\.site\"/);
  assert.match(home, /window\.__rfnSitePromise/);
  assert.match(home, /window\.__rfnSiteData=_cached\.d/);
  assert.match(home, /auth-pending/);
  assert.match(home, /_request=fetch\(\"\/site\.node\.js\"/);
  const core = await readFile(join(root, 'docs/assets/js/core.js'), 'utf8');
  assert.match(core, /if \(window\.__rfnSiteData\) return Promise\.resolve/);
  assert.match(core, /window\.__rfnSitePromise \|\| fetch/);
  assert.match(login, /sessionStorage\.removeItem\('rfn\.auth'\)/);
  assert.match(callback, /sessionStorage\.removeItem\('rfn\.auth'\)/);
  assert.match(login, /auth\/login\.node\.js/);
  assert.equal((login.match(/id="login-error"/g) || []).length, 1);
  assert.match(home, /mustChangePassword/);
});

function createResponse() {
  let finish;
  const response = { statusCode: 200, headers: {}, body: '', location: '', done: new Promise(resolve => { finish = resolve; }),
    setHeader(key, value) { this.headers[key] = value; },
    cookie(name, value, options) {
      (this.headers['Set-Cookie'] ||= []).push(`${name}=${encodeURIComponent(value)}; Max-Age=${Math.floor(options.maxAge / 1000)}; Path=${options.path}; Secure; HttpOnly; SameSite=${options.sameSite}`);
      assert.equal(options.secure, true);
      assert.equal(options.httpOnly, true);
    },
    status(code) { this.statusCode = code; },
    json(data) { this.body = JSON.stringify(data); finish(); throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); },
    redirect(url) { this.location = url; finish(); throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); },
    finish(text) { this.body = String(text); finish(); throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); },
  };
  return response;
}
async function runRoute(source, req, res, overrides = {}) {
  const config = { sessionSecret: secret, publicUrl: env.PUBLIC_URL,
    github: { clientId: env.OAUTH_CLIENT_ID, clientSecret: env.OAUTH_CLIENT_SECRET, admins: ['adminone'], members: ['adminone', 'teamtwo'] },
    sessionDays: 30, adminHours: 12, ...(overrides.config || {}) };
  config.github = { clientId: env.OAUTH_CLIENT_ID, clientSecret: env.OAUTH_CLIENT_SECRET, admins: ['adminone'], members: ['adminone', 'teamtwo'], ...overrides.config?.github };
  const context = { req, res, config, document: { write(text) { return res.finish(text); } },
    URLSearchParams, URL, Date, JSON, Math, Uint8Array, DataView, TextEncoder, TextDecoder, btoa, atob, require: platformRequire, Database: MockDatabase,
    fetch: overrides.fetch || (async () => { throw new Error('Unexpected external fetch in local test'); }) };
  vm.createContext(context);
  try { vm.runInContext(source, context, { timeout: 5000 }); } catch (e) { if (e.name !== 'RuntimeExit') throw e; }
  let timer;
  await Promise.race([res.done, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Mock cloud function timed out')), 10000); })]);
  clearTimeout(timer);
  return context;
}

test('pitfall reactions count distinct throws and restrict eligible articles', async () => {
  const source = (await readFile(join(out, 'api/pitfall-reactions.node.js'), 'utf8'))
    .replace(/const PITFALL_IDS = .*?;/, 'const PITFALL_IDS = ["P1","P2"];');
  const token = await (await signingFns()).signToken({ gh: 'teamtwo', n: 'Member', aud: '__Host-fn_session', e: Date.now() + 60000 }, secret);
  async function call(id, requestId, expected = 200, cookies = { '__Host-fn_session': token }) {
    const res = createResponse();
    await runRoute(source, { method: requestId ? 'POST' : 'GET', body: { requestId }, query: { id }, cookies, headers: { origin: env.PUBLIC_URL } }, res);
    assert.equal(res.statusCode, expected, res.body);
    return JSON.parse(res.body);
  }
  await call('P1', null, 401, {});
  await call('other', null, 404);
  await call('P1', 'bad', 400);
  assert.equal((await call('P1')).count, 0);
  const first = '12345678-1234-4234-8234-123456789abc';
  assert.equal((await call('P1', first)).count, 1);
  assert.equal((await call('P1', first)).count, 1);
  assert.equal((await call('P1', first.replace('abc', 'def'))).count, 2);
  assert.equal((await call('P2')).count, 0);
  assert.deepEqual((await call()).counts, { P1: 2 });
});


test('batch totals survive retries, preserve old throws and reject invalid sizes', async () => {
  const source = (await readFile(join(out, 'api/pitfall-reactions.node.js'), 'utf8'))
    .replace(/const PITFALL_IDS = .*?;/, 'const PITFALL_IDS = ["P3"];');
  const token = await (await signingFns()).signToken({ gh:'teamtwo', aud:'__Host-fn_session', e:Date.now()+60000 },secret);
  new MockDatabase('pitfall-reactions').push('throws_P3','legacy');
  async function post(count, status = 200) {
    const res = createResponse();
    await runRoute(source,{method:'POST', query:{id:'P3'},cookies:{'__Host-fn_session':token},
      headers:{origin:env.PUBLIC_URL},body:{batchId:'23456789-1234-4234-8234-123456789abc',count}},res);
    assert.equal(res.statusCode,status,res.body);
    return JSON.parse(res.body).count;
  }
  for (const n of [0,-1,1.2,501,'10',null]) await post(n,400);
  assert.equal(await post(500),501);
  assert.equal(await post(500),501);
  await post(1,409);
});

test('new experience submissions require a valid type and matching category', async () => {
  const source = await readFile(join(out,'editor/submissions.node.js'),'utf8');
  const token = await (await signingFns()).signToken({gh:'teamtwo',aud:'__Host-fn_session',e:Date.now()+60000},secret);
  for (const [experienceType,category,status,extraDirectionIds,directionIds] of [['missing','motor',409],['pitfall','hardware',409],['practice','motor',409,['unknown']],['practice','motor',409,'control'],['practice','motor',201,['control']],
    ['practice','motor',409,undefined,[]],['practice','motor',409,undefined,['unknown']],
    ['practice','motor',409,undefined,'control'],['practice','motor',201,undefined,['vision','hardware']]]) {
    const res = createResponse();
    await runRoute(source,{method:'POST',query:{},cookies:{'__Host-fn_session':token},headers:{origin:env.PUBLIC_URL},
      body:{path:'content/experience/motor/test-practice-'+(directionIds===undefined?'legacy':'multi')+'.json',entry:{title:'实操',experienceType,category,extraDirectionIds,directionIds,body:'测试'}}},res);
    assert.equal(res.statusCode,status,res.body);
  }
});

test('team templates validate block types and stay separate from articles', async () => {
  const route = await readFile(join(out,'editor/submissions.node.js'),'utf8');
  const token = await (await signingFns()).signToken({gh:'teamtwo',aud:'__Host-fn_session',e:Date.now()+60000},secret);
  for (const [kind,status] of [['unsupported',400],['single',201]]) {
    const res = createResponse();
    const entry = {title:'测试模板',templateType:'resource',blocks:[{kind,label:'方向',content:'控制\\n机械'}]};
    await runRoute(route,{method:'POST',query:{},cookies:{'__Host-fn_session':token},headers:{origin:env.PUBLIC_URL},
      body:{path:'content/templates/test-template.json',entry}},res);
    assert.equal(res.statusCode,status,res.body);
  }
});

test('optional metadata accepts inline choices and rejects malformed or stale IDs', async () => {
  const route = await readFile(join(out,'editor/submissions.node.js'),'utf8');
  const token = await (await signingFns()).signToken({gh:'teamtwo',aud:'__Host-fn_session',e:Date.now()+60000},secret);
  for (const [fn,evidence,status] of [['custom:','',409],['','unknown',409],['','custom: a',409],
    ['custom:载荷控制','custom:现场联调',201]]) {
    const res = createResponse();
    const entry = {title:'联调记录',category:'control',experienceType:'practice',function:fn,evidence};
    await runRoute(route,{method:'POST',query:{},cookies:{'__Host-fn_session':token},headers:{origin:env.PUBLIC_URL},
      body:{path:'content/experience/control/test-options.json',entry}},res);
    assert.equal(res.statusCode,status,res.body);
  }
});
