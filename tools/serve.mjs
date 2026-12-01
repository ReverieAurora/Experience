// Local preview server. Zero dependencies.
// Usage: node tools/serve.mjs [port]
// Serves docs/ under the same base path as GitHub Pages (site.json basePath) so that
// uploaded image paths written by the CMS work locally too. The index is rebuilt on every
// request for data/index.json, so edits made with the CMS's local-repository mode show up
// after a page reload.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { buildIndex, docsRoot } from './build.mjs';

const site = JSON.parse(await readFile(join(docsRoot, 'site.json'), 'utf8'));
const base = site.basePath || '/';
const port = Number(process.argv[2]) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4',
};

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  let path = decodeURIComponent(url.pathname);
  if (!path.startsWith(base)) {
    response.writeHead(302, { location: base });
    response.end();
    return;
  }
  path = path.slice(base.length);
  try {
    if (path === 'data/index.json') {
      const { index, warnings } = await buildIndex();
      for (const warning of warnings) console.log(`警告：${warning}`);
      response.writeHead(200, { 'content-type': types['.json'], 'cache-control': 'no-store' });
      response.end(JSON.stringify(index));
      return;
    }
    let file = normalize(join(docsRoot, path));
    if (!file.startsWith(normalize(docsRoot)) || file.split(sep).includes('..')) throw Object.assign(new Error(), { code: 'ENOENT' });
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(body);
  } catch (error) {
    const missing = error.code === 'ENOENT' || error.code === 'ENOTDIR';
    response.writeHead(missing ? 404 : 500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(missing ? '404 Not Found' : String(error));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`本地预览：http://127.0.0.1:${port}${base}`);
  console.log(`编辑后台：http://127.0.0.1:${port}${base}admin/  （本地模式选择「使用本地仓库」）`);
});
