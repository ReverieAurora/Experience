import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const secret = 'retiehe-local-test-secret-0123456789';
const env = { ...process.env, SESSION_SECRET: secret, PUBLIC_URL: 'https://robotics.example.org', OAUTH_CLIENT_ID: 'client-test',
  OAUTH_CLIENT_SECRET: 'oauth-test-secret', ADMIN_GITHUB_USERS: 'AdminOne', MEMBER_GITHUB_USERS: 'TeamTwo',
  RTH_CONTENT_BRANCH: 'feature/retiehe-compatible' };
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
  const context = { require, Uint8Array, DataView, TextEncoder, TextDecoder, btoa, atob, Date, JSON, Math };
  vm.createContext(context);
  vm.runInContext(code, context);
  return context;
}
test('build emits syntax-valid standalone endpoints, vendors Vditor and removes public article files', async () => {
  const all = await files(out);
  const endpoints = all.filter(p => p.endsWith('.node.js'));
  assert.equal(endpoints.length, 10);
  for (const endpoint of endpoints) {
    const check = spawnSync(process.execPath, ['--check', endpoint], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${endpoint}: ${check.stderr}`);
  }
  await assert.rejects(stat(join(out, 'content')));
  await assert.rejects(stat(join(out, 'data/index.json')));
  await stat(join(out, 'editor/vendor/vditor/dist/index.min.js'));
  await stat(join(out, 'editor/vendor/vditor/dist/js/i18n/zh_CN.js'));
  const bundle = await readFile(join(out, 'content.node.js'), 'utf8');
  assert.match(bundle, /oauth-test-secret/);
  assert.doesNotMatch(bundle, /sourceMappingURL/); // standalone bundle, no imported site tree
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

function createResponse() {
  return { statusCode: 200, headers: {}, body: '', location: '',
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; },
    json(data) { this.body = JSON.stringify(data); throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); },
    redirect(url) { this.location = url; throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); },
  };
}
async function runRoute(source, req, res, overrides = {}) {
  const config = { sessionSecret: secret, publicUrl: env.PUBLIC_URL,
    github: { clientId: env.OAUTH_CLIENT_ID, clientSecret: env.OAUTH_CLIENT_SECRET, admins: ['adminone'], members: ['adminone', 'teamtwo'] },
    sessionDays: 30, adminHours: 12, ...(overrides.config || {}) };
  config.github = { clientId: env.OAUTH_CLIENT_ID, clientSecret: env.OAUTH_CLIENT_SECRET, admins: ['adminone'], members: ['adminone', 'teamtwo'], ...overrides.config?.github };
  const context = { req, res, config, document: { write(text) { res.body = String(text); throw Object.assign(new Error('Response ended'), { name: 'RuntimeExit' }); } },
    URLSearchParams, URL, Date, JSON, Math, Uint8Array, DataView, TextEncoder, TextDecoder, btoa, atob, require,
    fetch: overrides.fetch || (async () => { throw new Error('Unexpected external fetch in local test'); }) };
  vm.createContext(context);
  try { vm.runInContext(source, context, { timeout: 5000 }); } catch (e) { if (e.name !== 'RuntimeExit') throw e; }
  await new Promise(resolve => setTimeout(resolve, 0));
  return context;
}
