import { includeInlineOption, validArticleOption } from '../docs/assets/js/article-options.js';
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

export async function listJson(dir) {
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

export async function buildIndex({ readContent = readJson, listContent = listJson } = {}) {
  const warnings = [];
  const warn = (file, message) => warnings.push(`${relative(docsRoot, file).split(sep).join('/')}: ${message}`);
  const taxonomy = await readContent(join(contentRoot, 'taxonomy.json'));
  taxonomy.evidence ||= [];
  const experienceTypes = new Map((taxonomy.experienceTypes || []).map((item) => [item.id, item]));
  const directions = new Map((taxonomy.directions || []).map((item) => [item.id, item]));
  const defaultExperienceType = taxonomy.experienceTypes?.[0]?.id || 'selection';
  const ids = new Map();

  // Range tags: name (case-insensitive) identifies the tag across all entries.
  // A tag becomes range-filterable once any entry gives it a value and unit.
  const rangeUses = new Map(); // key -> { names: Map(name,count), units: Map(unit,count), uses: [{file,unit,value,entry}] }
  function readTags(file, raw) {
    const tags = [];
    const seen = new Set();
    const pending = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      const tag = typeof item === 'string' ? { type: 'tag', name: item } : item || {};
      const name = text(tag.name);
      if (!name) continue;
      const key = name.toLowerCase();
      if (!seen.has(key)) { seen.add(key); tags.push(name); }
      if (tag.type !== 'range') continue;
      const unit = text(tag.unit);
      const value = tag.value;
      if (value == null || value === '') continue; // range tag without a value is just a label
      if (typeof value !== 'number' || !Number.isFinite(value)) { warn(file, `数值标签「${name}」的数值不是数字，已忽略`); continue; }
      if (!unit) { warn(file, `数值标签「${name}」缺少单位，已忽略`); continue; }
      pending.push({ key, name, unit, value });
    }
    const values = {};

    for (const use of pending) {
      const record = rangeUses.get(use.key) || { names: new Map(), units: new Map(), uses: [] };
      record.names.set(use.name, (record.names.get(use.name) || 0) + 1);
      record.units.set(use.unit, (record.units.get(use.unit) || 0) + 1);
      record.uses.push({ file, unit: use.unit, value: use.value, values, key: use.key });
      rangeUses.set(use.key, record);
    }
    return { tags, values };
  }
  const most = (map) => [...map].sort((a, b) => b[1] - a[1])[0][0];
  function finishRanges() {
    const rangeTags = [];
    for (const [key, record] of rangeUses) {
      const unit = most(record.units);
      const name = most(record.names);
      let count = 0;
      for (const use of record.uses) {
        if (use.unit !== unit) {
          warn(use.file, `数值标签「${name}」的单位是 ${use.unit}，其他经验多用 ${unit}。为避免比较不同单位，这个数值暂不参与范围筛选`);
          continue;
        }
        use.values[key] = use.value;
        count++;
      }
      rangeTags.push({ key, name, unit, count });
    }
    return rangeTags.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }

  async function load(file) {
    const id = file.split(sep).pop().replace(/\.json$/, '');
    if (!/^[\w-]+$/.test(id)) { warn(file, '文件名只能包含字母、数字、- 和 _，已跳过'); return null; }
    if (ids.has(id)) { warn(file, `编号 ${id} 与 ${ids.get(id)} 重复，已跳过`); return null; }
    let data;
    try { data = await readContent(file); }
    catch (error) { warn(file, `JSON 无法解析（${error.message}），已跳过`); return null; }
    if (!text(data.title)) { warn(file, '缺少标题，已跳过'); return null; }
    ids.set(id, relative(docsRoot, file));
    return { id, path: relative(docsRoot, file).split(sep).join('/'), data };
  }

  const experience = [];
  // Published URLs and approval ownership use the original file path even after reclassification.
  const folders = new Set(taxonomy.categories.map(c => c.id));
  for (const dir of await readdir(join(contentRoot, 'experience'), { withFileTypes: true })) {
    if (dir.isDirectory() && /^[\w-]+$/.test(dir.name)) folders.add(dir.name);
  }
  for (const folder of folders) {
    for (const file of await listContent(join(contentRoot, 'experience', folder))) {
      const entry = await load(file);
      if (!entry) continue;
      const { data } = entry;
      const category = taxonomy.categories.find(c => c.id === (data.category || folder));
      if (!category) throw new Error(file + ' 分类不存在');
      category.functions ||= [];
      includeInlineOption(category.functions, data.function);
      includeInlineOption(taxonomy.evidence, data.evidence);
      const directionId = category.direction || [...directions.values()].find(d => d.name === category.group)?.id;
      const { extraDirectionIds = [] } = data;
      if (!directions.has(directionId) || !Array.isArray(extraDirectionIds) || extraDirectionIds.some(id => !directions.has(id)))
        throw new Error(file + ' 文章方向无效');
      const directionIds = [...new Set([directionId, ...extraDirectionIds])];
      if (!validArticleOption(data.function, category.functions)) warn(file, `功能 "${data.function}" 不在「${category.name}」的分类配置中`);
      if (!validArticleOption(data.evidence, taxonomy.evidence)) warn(file, `验证程度 "${data.evidence}" 未定义`);
      const experienceType = text(data.experienceType) || defaultExperienceType;
      if (!experienceTypes.has(experienceType)) throw new Error(file + ' 经验类型未定义 ' + experienceType);
      const { tags, values } = readTags(file, data.tags);
      const body = plain(data.body);
      experience.push({
        id: entry.id,
        path: entry.path,
        category: category.id,
        direction: directions.get(directionId).name,
        directionId,
        extraDirectionIds: directionIds.slice(1),
        directionIds,
        directions: directionIds.map(id => directions.get(id).name),
        experienceType: experienceTypes.has(text(data.experienceType)) ? text(data.experienceType) : defaultExperienceType,
        title: text(data.title),
        summary: text(data.summary) || body.slice(0, 90),
        function: text(data.function),
        tags,
        evidence: data.evidence === undefined ? 'none' : text(data.evidence),
        values,
        author: text(data.author),
        date: date(data.date),
        sample: data.sample === true,
        pinned: data.pinned === true,
        words: body.length,
        text: body.slice(0, 4000),
      });
    }
  }

  const projects = [];
  for (const file of await listContent(join(contentRoot, 'projects'))) {
    const entry = await load(file);
    if (!entry) continue;
    const { data } = entry;
    const repository = https(data.repository);
    if (data.repository && !repository) warn(file, '仓库链接不是有效的 HTTPS 地址');
    const body = plain(data.body);
    projects.push({
      id: entry.id,
      path: entry.path,
      pinned: data.pinned === true,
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
  for (const file of await listContent(join(contentRoot, 'resources'))) {
    const entry = await load(file);
    if (!entry) continue;
    const { data } = entry;
    const url = https(data.url);
    if (!url) { warn(file, '缺少有效的 HTTPS 链接，已跳过'); continue; }
    resources.push({
      id: entry.id,
      path: entry.path,
      pinned: data.pinned === true,
      title: text(data.title),
      area: text(data.area),
      kind: text(data.kind),
      publisher: text(data.publisher),
      summary: text(data.summary),
      tags: list(data.tags),
      url,
      date: date(data.date),
    });
  }

  // Only metadata travels in the site index. Fetch template text when used.
  const templates = [];
  for (const file of await listContent(join(contentRoot, 'templates'))) {
    const entry = await load(file);
    if (!entry) continue;
    const { templateType, title, author } = entry.data;
    if (!['experience','projects','resource'].includes(templateType)) { warn(file,'未知模板类型'); continue; }
    templates.push({ id:entry.id, path:entry.path, templateType, title:text(title), author:text(author) });
  }

  const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id);
  const pinnedFirst = (a,b) => Number(b.pinned) - Number(a.pinned);
  experience.sort((a,b) => pinnedFirst(a,b) || newestFirst(a,b));
  projects.sort((a,b) => pinnedFirst(a,b) || newestFirst(a,b));
  resources.sort((a, b) => pinnedFirst(a,b) || a.area.localeCompare(b.area, 'zh-CN') || a.title.localeCompare(b.title));

  const rangeTags = finishRanges();
  return {
    index: { generated: new Date().toISOString(), taxonomy, rangeTags, experience, projects, resources, templates },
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
