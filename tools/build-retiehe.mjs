// Use the existing Retiehe cloud-function interface. Pack the old signing helper and
// config into each handler so execution doesn't depend on importing large site trees.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build as esbuild } from 'esbuild';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex, docsRoot } from './build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--outdir')) {
  throw new Error('Usage: node tools/build-retiehe.mjs [--outdir <a new directory>]');
}
const out = resolve(args[1] || resolve(root, '.retiehe-dist'));
const env = process.env;
const admins = names(env.ADMIN_GITHUB_USERS);
const publicUrl = (env.RTH_PUBLIC_URL || env.PUBLIC_URL || '').replace(/\/$/, '');
let origin;
try { origin = new URL(publicUrl); } catch { /* reported with missing configuration */ }
const config = {
  sessionSecret: env.SESSION_SECRET || '',
  publicUrl,
  github: {
    clientId: env.OAUTH_CLIENT_ID || '',
    clientSecret: env.OAUTH_CLIENT_SECRET || '',
    admins,
    members: [...new Set([...admins, ...names(env.MEMBER_GITHUB_USERS)])],
  },
  sessionDays: positive(env.SESSION_DAYS, 30),
  adminHours: positive(env.ADMIN_HOURS, 12),
};
const invalid = [];
if (config.sessionSecret.length < 32) invalid.push('SESSION_SECRET (32+ characters)');
if (origin?.protocol !== 'https:' || origin.origin !== publicUrl) invalid.push('PUBLIC_URL (HTTPS origin)');
if (!config.github.clientId) invalid.push('OAUTH_CLIENT_ID');
if (!config.github.clientSecret) invalid.push('OAUTH_CLIENT_SECRET');
if (!admins.length) invalid.push('ADMIN_GITHUB_USERS');
if (invalid.length) throw new Error(`Missing/invalid Retiehe settings: ${invalid.join(', ')}`);

function names(value) { return [...new Set(String(value || '').toLowerCase().split(/[\s,]+/).filter(Boolean))]; }
function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const outputs = {
  'site.node.js': 'site',
  'auth/me.node.js': 'auth-me',
  'auth/logout.node.js': 'auth-logout',
  'auth/login.node.js': 'auth-login',
  'auth/password.node.js': 'auth-password',
  'api/admin/users.node.js': 'api/admin/users.node',
  'api/admin/users/import.node.js': 'api/admin/users/import.node',
  'api/admin/users/manage.node.js': 'api/admin/users/manage.node',
  'admin/dashboard.node.js': 'admin-dashboard',
  'admin/submissions.node.js': 'admin-submissions',
  'editor/read.node.js': 'editor-read',
  'editor/submissions.node.js': 'editor-submissions',
  'oauth/member/start.node.js': 'oauth-member-start',
  'oauth/admin/start.node.js': 'oauth-admin-start',
  'oauth/editor/start.node.js': 'oauth-editor-start',
  'oauth/member/callback.node.js': 'oauth-callback',
  'data/index.node.js': 'data-index',
  'content.node.js': 'content',
  'api/pitfall-reactions.node.js': 'pitfall-reactions',
};
const read = (path) => readFile(resolve(root, path), 'utf8');
const site = JSON.parse(await read('docs/site.json'));
site.branch = env.RTH_CONTENT_BRANCH || 'feature/retiehe-compatible';
const [{ index, warnings }, crypto, accounts, accountsImport, submissions, articleOptions, kdf, runtime, inscription] = await Promise.all([
  buildIndex(), read('tools/retiehe/crypto.js'), read('tools/retiehe/accounts.js'), read('tools/retiehe/accounts-import.js'), read('tools/retiehe/submissions.js'), read('docs/assets/js/article-options.js'),
  read('tools/retiehe/vendor/scrypt.js'), read('tools/retiehe/runtime.js'), read('docs/assets/img/inscription.svg'),
]);
for (const warning of warnings) console.warn(warning);
const content = Object.create(null);
const contentShas = Object.create(null);
for (const { path } of [...index.experience, ...index.projects, ...index.resources, ...index.templates]) {
  const source = await read(`docs/${path}`);
  content[path] = JSON.parse(source);
  const canonical = source.replace(/\r\n/g, '\n');
  contentShas[path] = createHash('sha1').update(`blob ${Buffer.byteLength(canonical)}\0${canonical}`).digest('hex');
}
let adminDashboard = { commits: [], workflow_runs: [], errors: {} };
if (env.ADMIN_DASHBOARD_FILE || env.ADMIN_DASHBOARD_JSON) {
  try {
    const raw = env.ADMIN_DASHBOARD_FILE
      ? await readFile(env.ADMIN_DASHBOARD_FILE, 'utf8')
      : env.ADMIN_DASHBOARD_JSON;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.commits) && Array.isArray(parsed.workflow_runs)) adminDashboard = parsed;
    else throw new Error('expected commits and workflow_runs arrays');
  } catch (error) { throw new Error(`Cannot load admin dashboard snapshot: ${error.message}`); }
}
const setups = {
  'site': `const SITE = ${JSON.stringify(site)};`,
  'content': `const CONTENT = ${JSON.stringify(content)};`,
  'data-index': `const INDEX = ${JSON.stringify(index)};`,
  'pitfall-reactions': `const PITFALL_IDS = ${JSON.stringify(index.experience.filter(entry => entry.experienceType === 'pitfall').map(entry => entry.id))};`,
  'editor-read': `const CONTENT = ${JSON.stringify(content)};\nconst CONTENT_SHA = ${JSON.stringify(contentShas)};`,
  'editor-submissions': `const CONTENT = ${JSON.stringify(content)};\nconst CONTENT_SHA = ${JSON.stringify(contentShas)};\nconst INDEX = ${JSON.stringify({ taxonomy: index.taxonomy })};`,
  'admin-submissions': `const SITE = ${JSON.stringify(site)}; const TAXONOMY = ${JSON.stringify(index.taxonomy)};`,
  'admin-dashboard': `const ADMIN_DASHBOARD = ${JSON.stringify(adminDashboard)};`,
};
const passwordHandlers = new Set(['auth-login', 'auth-password', 'api/admin/users.node', 'api/admin/users/import.node', 'api/admin/users/manage.node']);
const reviewHandlers = new Set(['editor-read', 'editor-submissions', 'admin-submissions']);
const source = await Promise.all(Object.entries(outputs).map(async ([target, handler]) => [target,
  `// Generated for Retiehe. Contains secrets.\nconst config = ${JSON.stringify(config)};\n${crypto}\n${passwordHandlers.has(handler) ? kdf : ''}\n${accounts}\n${reviewHandlers.has(handler) ? articleOptions.replace(/^export /gm, '') + '\n' + submissions : ''}\n${handler === 'api/admin/users/import.node' ? accountsImport : ''}\n// Runtime helpers\n${runtime}\n${setups[handler] || ''}\n${await read(`tools/retiehe/functions/${handler}.js`)}`,
]));
const adminBundle = await esbuild({
  entryPoints: [resolve(root, 'docs/admin/admin.js')],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});
// Retiehe can serve each entry module from a different content-hashed CDN URL.
// Bundle the imports into that file so sibling URLs never depend on the CDN prefix.
const publicEntries = ['editor/app.js', ...['home','experience','record','collection'].map(name => 'assets/js/pages/'+name+'.js')];
for (const path of publicEntries) {
  const bundle = await esbuild({
    entryPoints:[resolve(docsRoot,path)], bundle:true, write:false, platform:'browser',
    format:'esm', target:'es2022', minify:true, legalComments:'inline',
  });
  source.push([path,bundle.outputFiles[0].text]);
}
source.push(['admin/admin-bundle.node.js', `res.setHeader('Content-Type', 'application/javascript; charset=utf-8');\nres.setHeader('Cache-Control', 'no-store');\ndocument.write(${JSON.stringify(adminBundle.outputFiles[0].text)});\n`]);
source.push(['licenses/noble-hashes.txt', await read('tools/retiehe/vendor/noble-hashes.LICENSE')]);
// Refuse to overwrite an output directory (including the source tree) or reuse stale assets.
await mkdir(out, { mode: 0o700 });
const excluded = new Set(['content', 'data', '_lib', 'oauth', 'auth', 'site.node.js', 'content.node.js', 'api', 'assets/img/inscription.svg', 'assets/img/inscription.node.js']);
await cp(docsRoot, out, { recursive: true, filter(src) {
  return !excluded.has(relative(docsRoot, src).split(sep).join('/'));
} });
source.push(['assets/img/inscription.node.js', `res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');\nres.setHeader('Cache-Control', 'public, max-age=86400');\ndocument.write(${JSON.stringify(inscription)});\n`]);
for (const [target, text] of source) {
  const file = resolve(out, target);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text, { encoding: 'utf8', mode: 0o600 });
}
// Production pages already contain all imports. Standalone module preloads
// would compete with the single CDN entry script and the first data request.
for (const file of ['index.html','experience.html','record.html','resources.html','projects.html','editor/index.html','admin/index.html']) {
  const path = resolve(out,file);
  const markup = (await readFile(path,'utf8')).replace(/^ *<link rel="modulepreload" [^>]+>\r?\n/gm,'');
  // Start the authenticated read in parallel with the CDN bundle. Attach a
  // rejection handler immediately, since the entry module may still be loading.
  const earlyIndex = '<script>window.__rfnIndexRequest=fetch("/data/index.node.js",{cache:"no-store",signal:AbortSignal.timeout(15000)});window.__rfnIndexRequest.catch(function(){});</script>';
  const html = file.includes('/') ? markup : markup.replace('</head>',earlyIndex+'\n</head>');
  await writeFile(path,html);
}
// The CDN rewrites CSS paths by hash, so embed the shared rim once.
const rim = await readFile(resolve(docsRoot,'assets/img/glass-rim.png'));
const cssPath = resolve(out,'assets/css/site.css');
await writeFile(cssPath,(await readFile(cssPath,'utf8')).replace('../img/glass-rim.png','data:image/png;base64,'+rim.toString('base64')));

console.log(`Retiehe deployment: ${out} (${index.experience.length} notes, ${index.projects.length} projects, ${index.resources.length} resources)`);
