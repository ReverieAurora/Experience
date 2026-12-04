// Downloads Sveltia CMS into docs/editor/vendor/ so the editor loads from our own server
// instead of unpkg (slow or unreachable in mainland China).
// Usage: node tools/vendor-cms.mjs [version]     (default: latest)
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../docs/editor/vendor/sveltia/', import.meta.url));
const requested = process.argv[2] || 'latest';
const base = 'https://unpkg.com/@sveltia/cms';
const locales = ['zh-CN', 'zh-TW', 'en-US'];

async function get(url, type = 'text') {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return type === 'json' ? response.json() : response.text();
    } catch (error) {
      if (attempt >= 3) throw new Error(`${url}: ${error.message}`);
    }
  }
}

const pkg = await get(`${base}@${requested}/package.json`, 'json');
const version = pkg.version;
const meta = await get(`${base}@${version}/?meta`, 'json');
const files = meta.files.map((file) => file.path)
  .filter((path) => path === '/dist/sveltia-cms.js' || (path.startsWith('/dist/chunks/') && path.endsWith('.js'))
    || locales.some((locale) => path === `/locales/${locale}.json`) || path === '/LICENSE.txt');

await rm(root, { recursive: true, force: true });
for (const path of files) {
  let text = await get(`${base}@${version}${path}`);
  if (path === '/dist/sveltia-cms.js') {
    // Locale files are fetched from a hard-coded unpkg URL; point it at our copy.
    const from = `https://unpkg.com/@sveltia/cms@${version}/locales`;
    if (!text.includes(from)) console.warn('警告：没找到语言文件地址，界面语言可能仍从 unpkg 加载。');
    text = text.replaceAll(from, '/editor/vendor/sveltia/locales');
  }
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text);
}
await writeFile(join(root, 'VERSION'), `${version}\n`);
console.log(`Sveltia CMS ${version}：已下载 ${files.length} 个文件到 docs/editor/vendor/sveltia/`);
