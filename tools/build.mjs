// Builds docs/data/index.json from docs/content/**. Zero dependencies.
// Usage: node tools/build.mjs
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const docsRoot = fileURLToPath(new URL('../docs/', import.meta.url));
const contentRoot = join(docsRoot, 'content');

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function listJson(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => join(dir, entry.name));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
const https = (value) => {
  try {
    const url = new URL(text(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};

// Markdown -> plain text, good enough for search and excerpts.
export function plain(markdown) {
  return text(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[#>\-*+\s|]+|[*_`~|]/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function date(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

export async function buildIndex() {
  const warnings = [];
  const warn = (file, message) => warnings.push(`${relative(docsRoot, file).split(sep).join('/')}: ${message}`);
  const taxonomy = await readJson(join(contentRoot, 'taxonomy.json'));
  const evidenceIds = new Set((taxonomy.evidence || []).map((item) => item.id));
  const ids = new Map();

  async function load(file) {
    const id = file.split(sep).pop().replace(/\.json$/, '');
    if (!/^[\w-]+$/.test(id)) { warn(file, '文件名只能包含字母、数字、- 和 _，已跳过'); return null; }
    if (ids.has(id)) { warn(file, `编号 ${id} 与 ${ids.get(id)} 重复，已跳过`); return null; }
    let data;
    try { data = await readJson(file); }
    catch (error) { warn(file, `JSON 无法解析（${error.message}），已跳过`); return null; }
    if (!text(data.title)) { warn(file, '缺少标题，已跳过'); return null; }
    ids.set(id, relative(docsRoot, file));
    return { id, path: relative(docsRoot, file).split(sep).join('/'), data };
  }

  const experience = [];
  for (const category of taxonomy.categories || []) {
    const functions = new Set((category.functions || []).map((item) => item.id));
    for (const file of await listJson(join(contentRoot, 'experience', category.id))) {
      const entry = await load(file);
      if (!entry) continue;
      const { data } = entry;
      if (data.function && !functions.has(data.function)) warn(file, `功能 "${data.function}" 不在「${category.name}」的分类配置中`);
      if (data.evidence && !evidenceIds.has(data.evidence)) warn(file, `验证程度 "${data.evidence}" 未定义`);
      const metrics = {};
      for (const field of category.metrics || []) {
        const value = data.metrics?.[field.key];
        if (typeof value === 'number' && Number.isFinite(value)) metrics[field.key] = value;
        else if (value != null && value !== '') warn(file, `${field.name} 不是数字，已忽略`);
      }
      const body = plain(data.body);
      experience.push({
        id: entry.id,
        path: entry.path,
        category: category.id,
        title: text(data.title),
        summary: text(data.summary) || body.slice(0, 90),
        function: text(data.function),
        tags: list(data.tags),
        evidence: text(data.evidence) || 'none',
        metrics,
        author: text(data.author),
        date: date(data.date),
        sample: data.sample === true,
        words: body.length,
        text: body.slice(0, 4000),
      });
    }
  }

  const projects = [];
  for (const file of await listJson(join(contentRoot, 'projects'))) {
    const entry = await load(file);
    if (!entry) continue;
    const { data } = entry;
    const repository = https(data.repository);
    if (data.repository && !repository) warn(file, '仓库链接不是有效的 HTTPS 地址');
    const body = plain(data.body);
    projects.push({
      id: entry.id,
      path: entry.path,
      title: text(data.title),
      summary: text(data.summary),
      season: text(data.season),
      area: text(data.area),
      status: text(data.status),
      reuse: text(data.reuse),
      tags: list(data.tags),
      docs: https(data.docs),
      repository,
      hasBody: body.length > 0,
      date: date(data.date),
      sample: data.sample === true,
      text: body.slice(0, 4000),
    });
  }

  const resources = [];
  for (const file of await listJson(join(contentRoot, 'resources'))) {
    const entry = await load(file);
    if (!entry) continue;
    const { data } = entry;
    const url = https(data.url);
    if (!url) { warn(file, '缺少有效的 HTTPS 链接，已跳过'); continue; }
    resources.push({
      id: entry.id,
      title: text(data.title),
      area: text(data.area),
      kind: text(data.kind),
      publisher: text(data.publisher),
      summary: text(data.summary),
      url,
      date: date(data.date),
    });
  }

  const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id);
  experience.sort(newestFirst);
  projects.sort(newestFirst);
  resources.sort((a, b) => a.area.localeCompare(b.area, 'zh-CN') || a.title.localeCompare(b.title));

  return {
    index: { generated: new Date().toISOString(), taxonomy, experience, projects, resources },
    warnings,
  };
}

export async function writeIndex() {
  const { index, warnings } = await buildIndex();
  await mkdir(join(docsRoot, 'data'), { recursive: true });
  await writeFile(join(docsRoot, 'data', 'index.json'), JSON.stringify(index));
  return { index, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { index, warnings } = await writeIndex();
  const annotate = process.env.GITHUB_ACTIONS ? '::warning::' : '警告：';
  for (const warning of warnings) console.log(annotate + warning);
  console.log(`docs/data/index.json：${index.experience.length} 条经验，${index.projects.length} 个项目，${index.resources.length} 条资料。`);
}
