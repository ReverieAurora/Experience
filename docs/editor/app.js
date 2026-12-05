// Custom editor — replaces Sveltia CMS.
// Reads/writes docs/content/** via GitHub REST API; auth via OAuth popup (/oauth/editor/).
import { el, $ } from '../assets/js/core.js';

// ── GitHub API ──────────────────────────────────────────────────────────────

const GH = 'https://api.github.com';
let _token = '';
let _repo = '';
let _branch = 'main';
let localPreview = false;
const repoOrigin = () => localPreview ? '/api/preview/repo' : GH;
const fileRoute = (path) => `/repos/${_repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;

const ghH = () => ({
  Authorization: `Bearer ${_token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
});

async function ghGet(path) {
  const r = await fetch(`${repoOrigin()}${path}`, { headers: ghH() });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${path}`);
  return r.json();
}

async function ghReadFile(repoPath) {
  const data = await ghGet(`${fileRoute(repoPath)}?ref=${encodeURIComponent(_branch)}`);
  const text = decodeURIComponent(escape(atob(data.content.replace(/\n/g, ''))));
  return { text, sha: data.sha };
}

async function ghWriteFile(repoPath, content, sha, message) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  const body = { message, content: btoa(binary), branch: _branch };
  if (sha) body.sha = sha;
  const r = await fetch(`${repoOrigin()}${fileRoute(repoPath)}`, {
    method: 'PUT', headers: { ...ghH(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (r.status === 409) throw new Error('文件已被他人修改，请复制你的内容后刷新页面重试。');
    throw new Error(e.message || `GitHub ${r.status}`);
  }
  return r.json();
}

async function ghDeleteFile(repoPath, sha, message) {
  const r = await fetch(`${repoOrigin()}${fileRoute(repoPath)}`, {
    method: 'DELETE', headers: { ...ghH(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sha, branch: _branch }),
  });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `GitHub ${r.status}`); }
}

async function ghTree() {
  const data = await ghGet(`/repos/${_repo}/git/trees/${_branch}?recursive=1`);
  return data.tree.filter((n) => n.type === 'blob');
}

// ── OAuth token ─────────────────────────────────────────────────────────────

const TOKEN_KEY = 'rfn.gh_token';
function loadToken() { try { _token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch { _token = ''; } }
function saveToken(t) { _token = t; try { sessionStorage.setItem(TOKEN_KEY, t); } catch {} }
function clearToken() { _token = ''; try { sessionStorage.removeItem(TOKEN_KEY); } catch {} }

function requestToken() {
  return new Promise((resolve, reject) => {
    const popup = window.open('/api/oauth/editor/start', '_blank', 'width=640,height=720');
    if (!popup) { reject(new Error('弹窗被浏览器阻止，请允许弹窗后重试。')); return; }
    const tid = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      popup.close();
      reject(new Error('登录超时，请重试。'));
    }, 120_000);
    function onMsg(e) {
      if (e.origin !== location.origin || e.source !== popup || !['gh_token', 'gh_error'].includes(e.data?.type)) return;
      clearTimeout(tid); window.removeEventListener('message', onMsg);
      if (e.data.type === 'gh_token') resolve(e.data.token);
      else reject(new Error(e.data.error || '授权失败'));
    }
    window.addEventListener('message', onMsg);
  });
}

async function ensureToken() {
  if (!localPreview && !_token) {
    const t = await requestToken();
    saveToken(t);
  }
}

// ── State ───────────────────────────────────────────────────────────────────

let state = {
  view: 'list',      // 'list' | 'edit' | 'settings'
  category: 'experience',
  taxonomy: null,
  files: [],
  entry: null,
  filePath: null,
  fileSha: null,
  dirty: false,
  adminName: '',
};

function navigate(patch) {
  if (state.saving) return;
  destroyVditor();
  Object.assign(state, { dirty: false }, patch);
  render();
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function newId() {
  const d = new Date();
  const r = Math.random().toString(36).slice(2, 6);
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${r}`;
}

function dateLocal() { return new Date().toISOString(); }

function validHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

function catById(id) {
  return state.taxonomy?.categories?.find((c) => c.id === id) ?? null;
}

function contentType(path) {
  if (path?.includes('/experience/')) return 'experience';
  if (path?.includes('/projects/')) return 'projects';
  if (path?.includes('/resources/')) return 'resource';
  return 'experience';
}


// ── Vditor (markdown editor) ─────────────────────────────────────────────────

let _vditor = null;

function destroyVditor() {
  if (_vditor) { try { _vditor.destroy(); } catch {} _vditor = null; }
}

async function mountVditor(container, fallback, reportError, onChange) {
  const BASE = '/editor/vendor/vditor';
  if (!document.getElementById('vditor-css')) {
    const lk = document.createElement('link');
    lk.id = 'vditor-css'; lk.rel = 'stylesheet';
    lk.href = `${BASE}/dist/index.css`;
    document.head.appendChild(lk);
  }
  // Vditor v3 ships as UMD — load via script tag, then use window.Vditor.
  const Vditor = await new Promise((resolve, reject) => {
    if (window.Vditor) return resolve(window.Vditor);
    const s = document.createElement('script');
    s.src = `${BASE}/dist/index.min.js`;
    s.onload = () => (window.Vditor ? resolve(window.Vditor) : reject(new Error('Vditor 未加载（window.Vditor 缺失）')));
    s.onerror = () => reject(new Error('Vditor 脚本加载失败'));
    document.head.appendChild(s);
  });
  if (!container.isConnected) return;
  let ready = false;
  const timer = setTimeout(() => { if (!ready && container.isConnected) reportError(); }, 8000);
  const editor = new Vditor(container.id, {
    value: fallback.value,
    cache: { enable: false },
    // Vditor shows its table row and column controls in WYSIWYG mode.
    mode: 'wysiwyg',
    lang: 'zh_CN',
    theme: document.documentElement.dataset.theme === 'night' ? 'dark' : 'classic',
    cdn: BASE,
    minHeight: 460,
    preview: { actions: ['desktop', 'tablet', 'mobile'] },
    toolbar: ['headings', 'bold', 'italic', 'strike', '|',
              'code', 'inline-code', '|', 'table', 'link', '|',
              'upload', '|', 'edit-mode', 'fullscreen'],
    upload: {
      handler: async (files) => {
        const errors = [];
        for (const file of files) {
          try {
            const url = await uploadImage(file);
            if (!container.isConnected) break;
            editor.insertValue(`![插图](${url})`);
            onChange(editor.getValue());
          } catch (error) { errors.push(`${file.name}：${error.message}`); }
        }
        if (errors.length) return errors.join('\n');
      },
    },
    input(value) { if (ready && container.isConnected) onChange(value); },
    after() {
      clearTimeout(timer);
      if (!container.isConnected) { editor.destroy(); return; }
      if (editor.getValue() !== fallback.value) editor.setValue(fallback.value, true);
      ready = true;
      _vditor = editor;
      fallback.hidden = true;
      container.hidden = false;
      container.style.display = '';
      reportError(false);
    },
  });
}

async function uploadImage(file) {
  const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif' };
  const ext = extensions[file.type];
  if (!ext || file.size > 5 * 1024 * 1024) throw new Error('请选择 5 MB 以内的 PNG、JPEG、GIF、WebP 或 AVIF 图片。');
  await ensureToken();
  const name = `${newId()}.${ext}`;
  await ghWriteFile(`docs/media/${name}`, new Uint8Array(await file.arrayBuffer()), null, `media: upload ${name}`);
  return `/media/${name}`;
}

// ── Tags editor ──────────────────────────────────────────────────────────────────────────────

// Unified tag editor.
// allowRange=true: tags can be "upgraded" to range tags (name + value + unit).
// Tags are stored as:
//   plain:  { type: 'tag', name }   or just the string name (legacy)
//   range:  { type: 'range', name, value, unit }
function tagsEditor(tags, onChange, { allowRange = false } = {}) {
  // Normalise incoming data
  let items = (tags || []).map((t) => typeof t === 'string' ? { type: 'tag', name: t } : { ...t, type: t.type || 'tag' });

  const wrap = el('div', { class: 'ed-tag-wrap' });

  function rebuild() {
    const chips = items.map((tag, i) => {
      const rm = el('button', { type: 'button', class: 'ed-tag-rm', 'aria-label': '\u5220\u9664\u6807\u7b7e ' + tag.name }, '\u00d7');
      rm.addEventListener('click', () => { items.splice(i, 1); commit(); rebuild(); });

      if (tag.type === 'range') {
        const valIn = el('input', { type: 'number', class: 'ed-tag-val', placeholder: '\u503c', value: tag.value ?? '', 'aria-label': '\u6570\u503c' });
        valIn.addEventListener('input', () => { tag.value = valIn.value === '' ? null : Number(valIn.value); commit(); });
        const unitIn = el('input', { class: 'ed-tag-unit', placeholder: '\u5355\u4f4d', value: tag.unit || '', 'aria-label': '\u5355\u4f4d' });
        unitIn.addEventListener('input', () => { tag.unit = unitIn.value; commit(); });
        return el('span', { class: 'ed-tag range' }, el('span', { class: 'ed-tag-name' }, tag.name), valIn, unitIn, rm);
      }

      const chip = el('span', { class: 'ed-tag' }, el('span', { class: 'ed-tag-name' }, tag.name), rm);
      if (allowRange) {
        const upgrade = el('button', { type: 'button', class: 'ed-tag-upgrade', title: '\u8f6c\u4e3a\u6570\u503c\u6807\u7b7e' }, '#');
        upgrade.addEventListener('click', () => { tag.type = 'range'; tag.value = null; tag.unit = ''; commit(); rebuild(); });
        chip.insertBefore(upgrade, rm);
      }
      return chip;
    });

    // Input row
    const inp = el('input', { class: 'ed-tag-input', placeholder: '\u8f93\u5165\u6807\u7b7e\u540d\u56de\u8f66\u6dfb\u52a0', 'aria-label': '\u65b0\u6807\u7b7e' });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const name = inp.value.trim().replace(/,$/, '');
        if (!name) return;
        if (!items.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
          items.push({ type: 'tag', name });
          commit();
        }
        inp.value = '';
        rebuild();
      } else if (e.key === 'Backspace' && !inp.value && items.length) {
        items.pop();
        commit();
        rebuild();
      }
    });
    wrap.replaceChildren(...chips, inp);
    // Auto-focus input after rebuild only if something in wrap was focused
  }

  function commit() {
    // Serialise: plain tags without value/unit as strings, range tags as objects
    onChange(items.map((t) => {
      if (t.type === 'range') return { type: 'range', name: t.name, value: t.value, unit: t.unit || '' };
      return t.name; // plain string keeps backward compat
    }));
    state.dirty = true;
  }

  rebuild();
  return wrap;
}

// Back-compat shims
function tagsEditorRich(tags, onChange) { return tagsEditor(tags, onChange, { allowRange: true }); }
function tagsEditorSimple(tags, onChange) { return tagsEditor(tags, onChange, { allowRange: false }); }

// ── Links editor ──────────────────────────────────────────────────────────────

function linksEditor(links, onChange) {
  let items = JSON.parse(JSON.stringify(links || []));
  const rebuild = () => {
    const rows = items.map((lnk, i) => {
      const lbl = el('input', { class: 'input', value: lnk.label || '', placeholder: '链接文字', style: 'flex:1' });
      lbl.addEventListener('input', () => { lnk.label = lbl.value; onChange(items); });
      const url = el('input', { class: 'input', value: lnk.url || '', placeholder: 'https://', style: 'flex:2' });
      url.addEventListener('input', () => { lnk.url = url.value; onChange(items); });
      const rm = el('button', { type: 'button', class: 'btn btn-quiet btn-sm' }, '\xd7');
      rm.addEventListener('click', () => { items.splice(i, 1); onChange(items); wrap.replaceChildren(rebuild()); });
      return el('div', { style: 'display:flex;gap:8px;align-items:center' }, lbl, url, rm);
    });
    const addBtn = el('button', { type: 'button', class: 'btn btn-quiet btn-sm' }, '\uff0b \u6dfb\u52a0\u94fe\u63a5');
    addBtn.addEventListener('click', () => { items.push({ label: '', url: '' }); onChange(items); wrap.replaceChildren(rebuild()); });
    return el('div', { style: 'display:grid;gap:8px' }, ...rows, addBtn);
  };
  const wrap = el('div', {}, rebuild());
  return wrap;
}


// ── File list ─────────────────────────────────────────────────────────────────

// Load list metadata from the built index (fast, no per-file GitHub reads).
// state.index mirrors /data/index.json: { experience: [], projects: [], resources: [] }
async function loadIndexMeta() {
  const res = await fetch('/data/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`\u7d22\u5f15\u8bfb\u53d6\u5931\u8d25 (HTTP ${res.status})`);
  const index = await res.json();
  state.index = index;
  // Derive file paths from index entries (id + path)
  const files = new Set();
  for (const section of ['experience', 'projects', 'resources']) {
    for (const item of index[section] || []) {
      if (item.path) files.add('docs/' + item.path);
    }
  }
  state.files = [...files];
  state._metaById = new Map();
  for (const section of ['experience', 'projects', 'resources']) {
    for (const item of index[section] || []) {
      state._metaById.set(item.id, item);
    }
  }
}

function viewList() {
  const cats = state.taxonomy?.categories || [];
  const idx = state.index || {};
  const expItems = idx.experience || [];
  const projItems = idx.projects || [];
  const resItems = idx.resources || [];

  const tabs = ['experience', 'projects', 'resources'];
  const tabLabels = { experience: '\u9009\u578b\u7ecf\u9a8c', projects: '\u9879\u76ee\u8bb0\u5f55', resources: '\u8d44\u6599\u63a8\u8350' };
  const tabCounts = { experience: expItems.length, projects: projItems.length, resources: resItems.length };

  const nav = el('div', { class: 'ed-nav', style: 'flex-direction:row;flex-wrap:wrap;gap:6px;margin-bottom:24px' },
    ...tabs.map((t) => {
      const a = el('a', { href: '#', class: state.category === t ? 'is-active' : '', 'aria-current': state.category === t ? 'page' : null },
        tabLabels[t], el('span', { class: 'count' }, tabCounts[t]));
      a.addEventListener('click', (e) => { e.preventDefault(); navigate({ category: t }); });
      return a;
    }));

  let content;
  if (state.category === 'experience') {
    const groups = [];
    for (const cat of cats) {
      const catItems = expItems.filter((item) => item.category === cat.id);
      const header = el('p', { style: 'margin:0 0 10px;color:var(--muted);font-size:12px;letter-spacing:.1em;text-transform:uppercase' },
        `${cat.group} \u00b7 ${cat.name}`);
      const addBtn = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top:8px' }, '\uff0b \u65b0\u5efa');
      addBtn.addEventListener('click', () => openNew(cat));
      groups.push(el('div', { style: 'margin-bottom:28px' },
        header,
        catItems.length ? el('div', { class: 'ed-list' }, ...catItems.map((item) => entryItem(item))) : el('div', { class: 'ed-empty', style: 'padding:20px;font-size:13px' }, '\u6682\u65e0\u5185\u5bb9'),
        addBtn));
    }
    content = el('div', {}, ...groups);
  } else {
    const items = state.category === 'projects' ? projItems : resItems;
    const addBtn = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top:14px' }, '\uff0b \u65b0\u5efa');
    addBtn.addEventListener('click', () => openNew(null));
    content = el('div', {},
      items.length ? el('div', { class: 'ed-list' }, ...items.map((item) => entryItem(item))) : el('div', { class: 'ed-empty' }, '\u6682\u65e0\u5185\u5bb9'),
      addBtn);
  }

  return el('div', {},
    el('div', { class: 'ed-head' },
      el('h1', {}, tabLabels[state.category]),
      el('span', { class: 'spacer' }),
      markdownImportControl((draft) => openNew(state.category === 'experience' ? cats[0] : null, draft)),
      el('button', { class: 'btn btn-sm', type: 'button', onclick() { openNew(state.category === 'experience' ? cats[0] : null); } }, '\u65b0\u5efa')),
    nav, content);
}

// List row rendered from preloaded index metadata — no network call.
function entryItem(item) {
  const path = 'docs/' + (item.path || '');
  const name = item.id || path.split('/').pop().replace('.json', '');
  const cat = catById(item.category);
  const desc = item.summary || (cat ? `${cat.name} \u00b7 ${(cat.functions || []).find((f) => f.id === item.function)?.name || ''}` : '');
  const meta = el('span', { class: 'meta' });
  if (item.pinned) meta.append(el('span', { class: 'pinned' }, '\u7f6e\u9876'));
  meta.append(el('span', {}, item.date ? item.date.slice(0, 10) : ''));
  const a = el('a', { href: '#', class: 'ed-item' },
    el('span', { class: 'no' }, String(item.no || name.slice(-3))),
    el('div', {}, el('h3', {}, item.title || name), el('p', {}, desc)),
    meta);
  a.addEventListener('click', async (event) => {
    event.preventDefault();
    if (a.getAttribute('aria-busy') === 'true') return;
    a.setAttribute('aria-busy', 'true');
    try {
      await ensureToken();
      const file = await ghReadFile(path);
      if (a.isConnected) openFile(path, file);
    } catch (error) {
      if (a.isConnected) meta.replaceChildren(el('span', { role: 'alert' }, `读取失败：${error.message}`));
    } finally { a.removeAttribute('aria-busy'); }
  });
  return a;
}

function openFile(path, { text, sha }) {
  const entry = JSON.parse(text);
  navigate({ view: 'edit', filePath: path, fileSha: sha, entry, dirty: false });
}

// Parse the common frontmatter fields supported by the publication form.
function parseMarkdownImport(source, filename) {
  const text = source.replace(/^\uFEFF/, '');
  let body = text;
  const fields = new Map();
  const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text);
  if (frontmatter?.index === 0) {
    let key;
    let recognized = true;
    for (const line of frontmatter[1].split(/\r?\n/)) {
      if (!line.trim() || /^\s*#/.test(line)) continue;
      const field = /^([a-z][\w-]*):[ \t]*(.*)$/i.exec(line);
      const item = /^\s*-\s+(.+)$/.exec(line);
      if (field && ['title', 'summary', 'description', 'date', 'tags'].includes(field[1]) && !/^[|>]/.test(field[2])) {
        key = field[1];
        fields.set(key, field[2]);
      } else if (item && key === 'tags' && (fields.get(key) === '' || Array.isArray(fields.get(key)))) {
        fields.set(key, [...(fields.get(key) || []), item[1]]);
      } else {
        recognized = false;
        break;
      }
    }
    if (recognized) body = text.slice(frontmatter[0].length);
    else fields.clear();
  }
  const unquote = (value) => (value || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const rawTags = fields.get('tags') || '';
  const tags = Array.isArray(rawTags) ? rawTags : rawTags.replace(/^\[(.*)\]$/, '$1').split(/[,，]/);
  const date = Date.parse(unquote(fields.get('date')));
  return {
    body,
    title: (unquote(fields.get('title')) || body.trimStart().match(/^#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/)?.[1] || filename.replace(/\.(?:md|markdown)$/i, '')).slice(0, 100),
    summary: unquote(fields.get('summary') || fields.get('description')),
    tags: [...new Set(tags.map(unquote).filter(Boolean))],
    ...(Number.isFinite(date) ? { date: new Date(date).toISOString() } : {}),
  };
}

function markdownImportControl(onImport, className = 'btn btn-quiet btn-sm') {
  const picker = el('input', { type: 'file', accept: '.md,.markdown', hidden: true });
  const button = el('button', { class: className, type: 'button' }, '导入 Markdown');
  const status = el('span', { class: 'ed-status', role: 'status' });
  button.addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    button.disabled = true;
    status.textContent = '';
    status.className = 'ed-status';
    try {
      if (!/\.(?:md|markdown)$/i.test(file.name)) throw new Error('请选择 .md 或 .markdown 文件。');
      const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (!source.trim()) throw new Error('这个 Markdown 文件是空的。');
      if (!button.isConnected) return;
      if (onImport(parseMarkdownImport(source, file.name)) === true && button.isConnected) {
        status.textContent = `已导入 ${file.name}`;
        status.classList.add('ok');
      }
    } catch (error) {
      status.textContent = error instanceof TypeError ? '无法读取文件，请使用 UTF-8 编码的 Markdown。' : error.message;
      status.classList.add('err');
    } finally {
      button.disabled = false;
    }
  });
  return el('span', { class: 'ed-import' }, button, picker, status);
}

// Template definitions
const TEMPLATES = {
  experience: {
    label: '\u6b63\u6587',
    desc: '\u901a\u7528 Markdown \u6b63\u6587\uff0c\u9002\u5408\u9009\u578b\u7ecf\u9a8c\u7b49\u957f\u6587\u7ae0',
    icon: '\ud83d\udcdd',
  },
  projects: {
    label: '\u9879\u76ee\u94fe\u63a5',
    desc: '\u8bb0\u5f55\u9879\u76ee\u3001\u53ef\u590d\u7528\u6a21\u5757\u548c\u76f8\u5173\u8d44\u6e90\u94fe\u63a5',
    icon: '\ud83d\udd17',
  },
  resource: {
    label: '\u5916\u90e8\u8d44\u6599',
    desc: '\u63a8\u8350\u6587\u6863\u3001\u6559\u6750\u3001\u5de5\u5177\u548c\u53c2\u8003\u94fe\u63a5',
    icon: '\ud83d\udcce',
  },
};

function openNew(cat, draft) {
  // Show template picker modal
  const overlay = el('div', { class: 'tpl-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': '\u9009\u62e9\u6a21\u677f' });
  const modal = el('div', { class: 'tpl-modal' });

  // Pre-select based on sidebar tab
  const defaultTpl = state.category === 'projects' ? 'projects' : state.category === 'resources' ? 'resource' : 'experience';

  const cards = Object.entries(TEMPLATES).map(([key, tpl]) => {
    const card = el('button', { class: 'tpl-card' + (key === defaultTpl ? ' is-active' : ''), type: 'button', 'data-tpl': key },
      el('span', { class: 'tpl-icon' }, tpl.icon),
      el('span', { class: 'tpl-label' }, tpl.label),
      el('span', { class: 'tpl-desc' }, tpl.desc));
    card.addEventListener('click', () => {
      for (const c of modal.querySelectorAll('.tpl-card')) c.classList.remove('is-active');
      card.classList.add('is-active');
    });
    return card;
  });

  const confirmBtn = el('button', { class: 'btn', type: 'button' }, draft ? '导入' : '创建');
  confirmBtn.addEventListener('click', () => {
    const active = modal.querySelector('.tpl-card.is-active');
    const tpl = active?.dataset.tpl || defaultTpl;
    overlay.remove();
    createFromTemplate(tpl, cat, draft);
  });
  const cancelBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, '\u53d6\u6d88');
  cancelBtn.addEventListener('click', () => overlay.remove());

  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.addEventListener('keydown', (event) => { if (event.key === 'Escape') overlay.remove(); });

  modal.replaceChildren(
    el('h2', { class: 'tpl-title' }, '\u9009\u62e9\u6a21\u677f'),
    el('div', { class: 'tpl-cards' }, ...cards),
    el('div', { class: 'tpl-actions' }, cancelBtn, confirmBtn));
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  modal.querySelector('.tpl-card.is-active')?.focus();
}

function createFromTemplate(tpl, cat, draft) {
  const id = newId();
  let filePath, entry;
  if (tpl === 'experience') {
    const catId = cat?.id || (state.taxonomy?.categories?.[0]?.id ?? 'other');
    filePath = `docs/content/experience/${catId}/${id}.json`;
    entry = { title: '', summary: '', category: catId, function: cat?.functions?.[0]?.id ?? '', tags: [], evidence: 'none', body: '', links: [], author: '', date: dateLocal() };
  } else if (tpl === 'projects') {
    filePath = `docs/content/projects/${id}.json`;
    entry = { title: '', summary: '', season: '', area: '', status: '\u7ef4\u62a4\u4e2d', reuse: '', tags: [], docs: '', repository: '', body: '', date: dateLocal() };
  } else {
    filePath = `docs/content/resources/${id}.json`;
    entry = { title: '', area: '', kind: '', publisher: '', summary: '', url: '', tags: [], body: '', date: dateLocal() };
  }
  if (draft) Object.assign(entry, draft);
  navigate({ view: 'edit', filePath, fileSha: null, entry, dirty: true, _tpl: tpl });
}



// ── Edit form ─────────────────────────────────────────────────────────────────

function field(label, input, hint) {
  const kids = [el('span', {}, label), input];
  if (hint) kids.push(el('span', { class: 'ed-help' }, hint));
  return el('div', { class: 'ed-field' }, ...kids);
}

function input_(attrs, val, onChange) {
  const inp = el('input', { class: 'input', value: val || '', ...attrs });
  inp.addEventListener('input', () => { onChange(inp.value); state.dirty = true; });
  return inp;
}

function textarea_(rows, val, onChange) {
  const ta = el('textarea', { class: 'input', rows: String(rows), style: 'resize:vertical' }, val || '');
  ta.addEventListener('input', () => { onChange(ta.value); state.dirty = true; });
  return ta;
}

function select_(options, val, onChange) {
  const sel = el('select', { class: 'select' },
    ...options.map(([v, lbl]) => el('option', { value: v, ...(v === val ? { selected: '' } : {}) }, lbl)));
  sel.addEventListener('change', () => { onChange(sel.value); state.dirty = true; });
  return sel;
}

function viewEdit() {
  const e = state.entry;
  if (!e) return el('div', {}, '\u65e0\u6570\u636e');
  const cat = catById(e.category || state.filePath?.split('/').slice(-2, -1)[0]);
  const isSample = !!e.sample;
  const statusEl = el('span', { class: 'ed-status', id: 'save-status' });

  function setBusy(busy) {
    state.saving = saveBtn.disabled = delBtn.disabled = busy;
    form.inert = busy;
  }

  async function doSave() {
    if (state.saving) return;
    setBusy(true);
    try {
      statusEl.textContent = '\u4fdd\u5b58\u4e2d\u2026'; statusEl.className = 'ed-status';
      if (!e.title?.trim()) throw new Error('请填写标题。');
      if (type === 'resource' && !validHttps(e.url)) throw new Error('请填写有效的 HTTPS 资料链接。');
      await ensureToken();
      e.body = _vditor ? _vditor.getValue() : fallback.value;
      const content = JSON.stringify(e, null, 2);
      const title = e.title?.slice(0, 60) || '\u65e0\u6807\u9898';
      const msg = state.fileSha ? `update: ${title}` : `add: ${title}`;
      const result = await ghWriteFile(state.filePath, content, state.fileSha, msg);
      state.fileSha = result.content.sha;
      state.dirty = false;
      statusEl.textContent = '\u5df2\u4fdd\u5b58'; statusEl.className = 'ed-status ok';
      const section = type === 'resource' ? 'resources' : type;
      const path = state.filePath.slice(5);
      const rows = state.index[section];
      const position = rows.findIndex((item) => item.path === path);
      const item = { ...rows[position], ...e, path, id: path.split('/').at(-1).slice(0, -5) };
      if (position === -1) rows.unshift(item);
      else rows[position] = item;
      if (!delBtn.isConnected) wrap.append(el('div', { class: 'ed-actions' }, delBtn));
      state.files = [...new Set([...state.files, state.filePath])];
      setTimeout(() => { if (statusEl.textContent === '\u5df2\u4fdd\u5b58') statusEl.textContent = ''; }, 3000);
    } catch (err) {
      statusEl.textContent = '\u4fdd\u5b58\u5931\u8d25\uff1a' + err.message; statusEl.className = 'ed-status err';
    }
    finally { setBusy(false); }
  }

  // Delete handler
  async function doDelete() {
    if (state.saving) return;
    if (!state.fileSha) { navigate({ view: 'list' }); return; }
    if (!confirm(`\u786e\u8ba4\u5220\u9664\u300c${e.title || state.filePath}\u300d\uff1f\u6b64\u64cd\u4f5c\u4e0d\u53ef\u64a4\u9500\u3002`)) return;
    try {
      statusEl.textContent = '\u5220\u9664\u4e2d\u2026'; statusEl.className = 'ed-status';
      setBusy(true);
      await ghDeleteFile(state.filePath, state.fileSha, `delete: ${e.title || state.filePath}`);
      const section = type === 'resource' ? 'resources' : type;
      state.index[section] = state.index[section].filter((item) => `docs/${item.path}` !== state.filePath);
      setBusy(false);
      state.files = state.files.filter((p) => p !== state.filePath);
      navigate({ view: 'list', entry: null, filePath: null, fileSha: null });
    } catch (err) {
      statusEl.textContent = '\u5220\u9664\u5931\u8d25\uff1a' + err.message; statusEl.className = 'ed-status err';
    } finally { setBusy(false); }
  }

  const saveBtn = el('button', { class: 'btn', type: 'button' }, '\u4fdd\u5b58');
  saveBtn.addEventListener('click', doSave);
  const backBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, '\u2190 \u8fd4\u56de');
  backBtn.addEventListener('click', () => {
    if (state.dirty && !confirm('\u6709\u672a\u4fdd\u5b58\u7684\u66f4\u6539\uff0c\u786e\u5b9a\u653e\u5f03\uff1f')) return;
    navigate({ view: 'list' });
  });
  const delBtn = el('button', { class: 'btn btn-quiet', type: 'button', style: 'color:#c24a3a;margin-left:auto' }, '\u5220\u9664');
  delBtn.addEventListener('click', doDelete);

  // Template override: new entries can switch template
  const effectiveTpl = (!state.fileSha && state._tpl) || contentType(state.filePath);
  const type = effectiveTpl;

  // Show template switcher for new (unsaved) entries
  let tplSwitcherEl = null;
  if (!state.fileSha) {
    const switcher = el('div', { class: 'tpl-switcher' }, '\u6a21\u677f\uff1a');
    for (const [key, tpl] of Object.entries(TEMPLATES)) {
      const btn = el('button', { class: 'tpl-sw-btn' + (key === effectiveTpl ? ' is-active' : ''), type: 'button' }, tpl.label);
      btn.addEventListener('click', () => {
        if (key === state._tpl) return;
        if (state.dirty && !confirm('\u5207\u6362\u6a21\u677f\u4f1a\u91cd\u7f6e\u5f53\u524d\u5185\u5bb9\uff0c\u786e\u5b9a\u5207\u6362\uff1f')) return;
        createFromTemplate(key, catById(state.entry?.category));
      });
      switcher.appendChild(btn);
    }
    tplSwitcherEl = el('div', { class: 'ed-panel', style: 'max-width:900px;padding:10px 16px;margin-bottom:8px' }, switcher);
  }

  const header = el('div', { class: 'ed-head' },

    backBtn,
    el('h1', {}, state.fileSha ? '\u7f16\u8f91' : '\u65b0\u5efa'),
    el('span', { class: 'spacer' }),
    statusEl,
    saveBtn,
    el('div', { class: 'hint' }, isSample ? '\u8fd9\u662f\u793a\u4f8b\u6761\u76ee\uff0c\u4fee\u6539\u540e\u53ef\u6b63\u5e38\u4fdd\u5b58\u3002' : state.filePath || ''));

  // Build form fields based on content type
  const formFields = [];

  if (type === 'experience') {
    // Category + function row
    const funcOptions = cat ? cat.functions.map((f) => [f.id, f.name]) : [['', '—']];
    const evidenceOptions = (state.taxonomy?.evidence || []).map((ev) => [ev.id, ev.name]);

    formFields.push(
      field('标题', input_({ placeholder: '经验标题', maxlength: '100' }, e.title, (v) => { e.title = v; })),
      field('摘要', textarea_(2, e.summary, (v) => { e.summary = v; }), '一两句话概括核心结论'),
      el('div', { class: 'ed-row' },
        field('分类', el('input', { class: 'input', value: cat ? `${cat.group} · ${cat.name}` : e.category || '', disabled: '', style: 'opacity:.7' })),
        field(cat?.functionLabel || '功能', select_(funcOptions, e.function, (v) => { e.function = v; }))),
      el('div', { class: 'ed-row' },
        field('验证方式', select_(evidenceOptions, e.evidence, (v) => { e.evidence = v; })),
        field('作者', input_({ placeholder: 'GitHub 用户名或姓名', maxlength: '40' }, e.author, (v) => { e.author = v; }))),
      el('div', { class: 'ed-row' },
        field('日期', input_({ type: 'date', style: 'max-width:180px' }, (e.date || '').slice(0, 10), (v) => { e.date = v ? new Date(v).toISOString() : ''; })),
        field('置顶', (() => {
          const cb = el('input', { type: 'checkbox', ...(e.pinned ? { checked: '' } : {}), style: 'width:20px;height:20px;margin-top:4px' });
          cb.addEventListener('change', () => { e.pinned = cb.checked; state.dirty = true; });
          return cb;
        })())),
      field('标签', tagsEditorRich(e.tags, (v) => { e.tags = v; state.dirty = true; })),
      field('相关链接', linksEditor(e.links, (v) => { e.links = v; state.dirty = true; })),
    );

    // Body (Vditor) — mounted after DOM insertion

  } else if (type === 'projects') {
    const statusOptions = (state.taxonomy?.projectStatus || ['维护中', '已结项', '已归档']).map((s) => [s, s]);
    formFields.push(
      field('标题', input_({ placeholder: '项目标题', maxlength: '100' }, e.title, (v) => { e.title = v; })),
      field('摘要', textarea_(2, e.summary, (v) => { e.summary = v; })),
      el('div', { class: 'ed-row' },
        field('赛季', input_({ placeholder: '如 2026', maxlength: '20' }, e.season, (v) => { e.season = v; })),
        field('领域', input_({ placeholder: '如 电控 / 固件', maxlength: '40' }, e.area, (v) => { e.area = v; }))),
      el('div', { class: 'ed-row' },
        field('状态', select_(statusOptions, e.status, (v) => { e.status = v; })),
        field('日期', input_({ type: 'date', style: 'max-width:180px' }, (e.date || '').slice(0, 10), (v) => { e.date = v ? new Date(v).toISOString() : ''; }))),
      field('可复用要点', textarea_(3, e.reuse, (v) => { e.reuse = v; })),
      field('标签', tagsEditorSimple(e.tags, (v) => { e.tags = v; state.dirty = true; })),
      el('div', { class: 'ed-row' },
        field('文档链接', input_({ placeholder: 'https://', maxlength: '400' }, e.docs, (v) => { e.docs = v; })),
        field('代码仓库', input_({ placeholder: 'https://github.com/...', maxlength: '400' }, e.repository, (v) => { e.repository = v; }))),
    );
  } else {
    // resources
    formFields.push(
      field('标题', input_({ placeholder: '资料标题', maxlength: '100' }, e.title, (v) => { e.title = v; })),
      field('摘要', textarea_(2, e.summary, (v) => { e.summary = v; })),
      el('div', { class: 'ed-row' },
        field('领域', input_({ placeholder: '如 机械', maxlength: '40' }, e.area, (v) => { e.area = v; })),
        field('类型', input_({ placeholder: '如 参考手册', maxlength: '40' }, e.kind, (v) => { e.kind = v; }))),
      el('div', { class: 'ed-row' },
        field('出版方 / 来源', input_({ maxlength: '80' }, e.publisher, (v) => { e.publisher = v; })),
        field('日期', input_({ type: 'date', style: 'max-width:180px' }, (e.date || '').slice(0, 10), (v) => { e.date = v ? new Date(v).toISOString() : ''; }))),
      field('URL', input_({ type: 'url', placeholder: 'https://', maxlength: '600' }, e.url, (v) => { e.url = v; })),
      field('标签', tagsEditorSimple(e.tags, (v) => { e.tags = v; state.dirty = true; })),
    );
  }

  const fallback = textarea_(10, e.body, (value) => { e.body = value; });
  fallback.setAttribute('aria-label', 'Markdown 正文');
  const mount = el('div', { id: 'vditor-mount', hidden: true });
  const note = el('p', { class: 'ed-help', role: 'status' });
  const reportError = (failed = true) => {
    note.textContent = failed ? '可视化编辑器加载失败，可以继续用 Markdown 文本框编辑。' : '';
  };
  const importBody = markdownImportControl(({ body }) => {
    const current = _vditor ? _vditor.getValue() : fallback.value;
    if (current.trim() && !confirm('导入会替换当前正文，确认继续？')) return false;
    if (_vditor) _vditor.setValue(body);
    fallback.value = e.body = body;
    state.dirty = true;
    return true;
  });
  formFields.push(field('正文（Markdown）', el('div', {}, importBody, fallback, mount, note),
    '点击表格中的单元格，可在工具栏增删行和列。'));
  const form = el('div', { class: 'ed-form' }, ...formFields);
  const panel = el('div', { class: 'ed-panel', style: 'max-width:900px' }, form);
  const wrap = el('div', {}, header, ...(tplSwitcherEl ? [tplSwitcherEl] : []), panel);

  if (state.fileSha) {
    const foot = el('div', { class: 'ed-actions', style: 'margin-top:16px;max-width:900px' }, delBtn);
    wrap.append(foot);
  }

  requestAnimationFrame(async () => {
    if (!mount.isConnected) return;
    try {
      await mountVditor(mount, fallback, reportError, (value) => { e.body = value; state.dirty = true; });
    } catch { reportError(); }
  });

  return wrap;
}


// ── Taxonomy (site settings) ─────────────────────────────────────────

// Generate a slug from a name (keeps Chinese, lowercases ASCII)
function toSlug(text) {
  return String(text || '').trim().toLowerCase()
    .replace(/\s+/g, '-').replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '').replace(/-+/g, '-') || 'item';
}

// Click-to-edit inline text
function inlineEdit(value, onChange, placeholder) {
  const span = el('span', { class: 'tx-edit', tabindex: '0', title: '点击编辑' }, value || placeholder || '');
  if (!value) span.classList.add('tx-placeholder');
  const activate = () => {
    const inp = el('input', { class: 'tx-edit-input', value: value || '' });
    if (placeholder) inp.placeholder = placeholder;
    const commit = () => {
      const v = inp.value.trim();
      if (v) { value = v; onChange(v); }
      span.textContent = value || placeholder || '';
      span.classList.toggle('tx-placeholder', !value);
      inp.replaceWith(span);
    };
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') inp.blur(); });
    span.replaceWith(inp);
    inp.focus(); inp.select();
  };
  span.addEventListener('click', activate);
  span.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
  return span;
}

// Render a mutable list of {id, name} objects
function idNameListEditor(items, onDirty, namePlaceholder) {
  const list = el('div', { class: 'tx-list' });
  const refresh = () => {
    list.replaceChildren(...items.map((item, i) => {
      const rm = el('button', { class: 'tx-del', type: 'button', title: '删除', onclick: () => { items.splice(i, 1); refresh(); onDirty(); } }, '×');
      return el('div', { class: 'tx-row' },
        el('span', { class: 'tx-no' }, String(i + 1)),
        inlineEdit(item.name, (v) => { item.name = v; item.id = item.id || toSlug(v); onDirty(); }, namePlaceholder || '名称'),
        el('span', { class: 'tx-id' }, item.id || '—'),
        rm);
    }));
    if (!items.length) list.appendChild(el('p', { class: 'ed-help' }, '（空列表）'));
  };
  refresh();
  list._refresh = refresh;
  return list;
}

// Render rangePresets (name / unit / hint)
function rangePresetsEditor(presets, onDirty) {
  const wrap = el('div', { class: 'tx-presets' });
  const refresh = () => {
    wrap.replaceChildren(...presets.map((p, i) =>
      el('div', { class: 'tx-preset-row' },
        inlineEdit(p.name, (v) => { p.name = v; onDirty(); }, '参数名'),
        inlineEdit(p.unit, (v) => { p.unit = v; onDirty(); }, '单位'),
        inlineEdit(p.hint, (v) => { p.hint = v; onDirty(); }, '提示（可选）'),
        el('button', { class: 'tx-del', type: 'button', onclick: () => { presets.splice(i, 1); refresh(); onDirty(); } }, '×'))));
    const addBtn = el('button', { class: 'tx-add-sm', type: 'button', onclick: () => { presets.push({ name: '', unit: '', hint: '' }); refresh(); onDirty(); } }, '+ 添加参数');
    wrap.appendChild(addBtn);
  };
  refresh();
  wrap._refresh = refresh;
  return wrap;
}

// One category card
function categoryCard(cat, onDelete, onDirty) {
  let open = false;
  const card = el('div', { class: 'tx-card' });
  const render = () => {
    const header = el('div', { class: 'tx-card-header' },
      el('button', { class: 'tx-toggle', type: 'button' }, open ? '▾' : '▸'),
      inlineEdit(cat.name, (v) => { cat.name = v; cat.id ||= toSlug(v); onDirty(); }, '分类名'),
      el('span', { class: 'tx-group-wrap' },
        el('span', { class: 'tx-label' }, '组：'),
        inlineEdit(cat.group, (v) => { cat.group = v; onDirty(); }, '组名')),
      el('span', { class: 'tx-id' }, cat.id || '—'),
      el('button', { class: 'tx-del', type: 'button', title: '删除分类', onclick: onDelete }, '×'));

    header.querySelector('.tx-toggle').addEventListener('click', () => { open = !open; render(); });

    if (!open) { card.replaceChildren(header); return; }

    const fnLabelRow = el('div', { class: 'tx-detail-row' },
      el('span', { class: 'tx-label' }, '功能标签：'),
      inlineEdit(cat.functionLabel, (v) => { cat.functionLabel = v; onDirty(); }, '如“机构功能”'));

    const fnsList = idNameListEditor(cat.functions || [], onDirty, '功能名');
    const addFnBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加功能项');
    addFnBtn.addEventListener('click', () => {
      cat.functions.push({ id: '', name: '' });
      card.replaceChildren(); render(); onDirty();
    });

    const presetsWrap = rangePresetsEditor(cat.rangePresets || [], onDirty);

    card.replaceChildren(
      header,
      fnLabelRow,
      el('div', { class: 'tx-sub-head' }, '功能项'),
      fnsList, addFnBtn,
      el('div', { class: 'tx-sub-head' }, '量化参数预设'),
      presetsWrap,
    );
  };
  render();
  return card;
}

function viewSiteSettings() {
  const taxo = structuredClone(state.taxonomy);
  let fileSha = state.taxonomySha;
  const statusEl = el('span', { class: 'ed-status' });
  const onDirty = () => { state.dirty = true; };

  const catList = el('div', { class: 'tx-cards' });
  const refreshCats = () => {
    catList.replaceChildren(...taxo.categories.map((cat, i) =>
      categoryCard(cat, () => {
        if (cat.id && state.files.some((path) => path.startsWith(`docs/content/experience/${cat.id}/`))) {
          statusEl.textContent = '这个分类仍有文章，请先处理其中的文章。';
          statusEl.className = 'ed-status err';
          return;
        }
        taxo.categories.splice(i, 1);
        refreshCats();
        onDirty();
      }, onDirty)));
  };
  refreshCats();

  const addCatBtn = el('button', { class: 'btn btn-sm', type: 'button' }, '+ 新建分类');
  addCatBtn.addEventListener('click', () => {
    taxo.categories.push({ id: '', name: '', group: '', functionLabel: '功能', functions: [{ id: 'other', name: '其他' }], rangePresets: [] });
    refreshCats(); onDirty();
  });

  const evidenceList = idNameListEditor(taxo.evidence ??= [], onDirty, '验证方式名');
  const addEvidBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加验证方式');
  addEvidBtn.addEventListener('click', () => { taxo.evidence.push({ id: '', name: '' }); evidenceList._refresh(); onDirty(); });

  const statusList = simpleStringList(taxo.projectStatus ??= [], onDirty);
  const addStatusBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加状态');
  addStatusBtn.addEventListener('click', () => { taxo.projectStatus.push(''); statusList._refresh(); onDirty(); });

  const saveBtn = el('button', { class: 'btn', type: 'button' }, '保存分类设置');
  saveBtn.addEventListener('click', async () => {
    if (state.saving) return;
    const panel = saveBtn.closest('.ed-head').nextElementSibling;
    state.saving = saveBtn.disabled = panel.inert = true;
    try {
      statusEl.textContent = '保存中…'; statusEl.className = 'ed-status';
      // Fill in any missing ids
      for (const cat of taxo.categories) { if (!cat.id) cat.id = toSlug(cat.name); for (const fn of cat.functions) { if (!fn.id) fn.id = toSlug(fn.name); } }
      for (const ev of taxo.evidence) { if (!ev.id) ev.id = toSlug(ev.name); }
      const text = JSON.stringify(taxo, null, 2);
      const result = await ghWriteFile('docs/content/taxonomy.json', text, fileSha, 'taxonomy: update categories');
      fileSha = state.taxonomySha = result.content.sha;
      state.taxonomy = JSON.parse(text);
      state.dirty = false;
      statusEl.textContent = '已保存'; statusEl.className = 'ed-status ok';
      setTimeout(() => { if (statusEl.textContent === '已保存') statusEl.textContent = ''; }, 3000);
    } catch (err) {
      statusEl.textContent = '失败：' + err.message; statusEl.className = 'ed-status err';
    } finally {
      state.saving = saveBtn.disabled = panel.inert = false;
    }
  });

  return el('div', {},
    el('div', { class: 'ed-head' },
      el('h1', {}, '分类与参数'),
      el('span', { class: 'spacer' }),
      statusEl, saveBtn,
      el('p', { class: 'hint' }, '保存后重新构建索引（约1分钟生效）')),
    el('div', { class: 'ed-panel', style: 'max-width:900px' },
      el('h2', { class: 'tx-section' }, '经验分类'),
      catList, addCatBtn,
      el('h2', { class: 'tx-section' }, '验证方式'),
      evidenceList, addEvidBtn,
      el('h2', { class: 'tx-section' }, '项目状态'),
      statusList, addStatusBtn));
}

// Render a mutable list of plain strings
function simpleStringList(items, onDirty) {
  const list = el('div', { class: 'tx-list' });
  const refresh = () => {
    list.replaceChildren(...items.map((item, i) =>
      el('div', { class: 'tx-row' },
        el('span', { class: 'tx-no' }, String(i + 1)),
        inlineEdit(item, (v) => { items[i] = v; onDirty(); }, '状态名'),
        el('button', { class: 'tx-del', type: 'button', onclick: () => { items.splice(i, 1); refresh(); onDirty(); } }, '×'))));
  };
  refresh();
  list._refresh = refresh;
  return list;
}

// ── Shell / render ────────────────────────────────────────────────────────────

function sidebar() {
  const cats = state.taxonomy?.categories || [];
  const expCount = state.files.filter((p) => p.includes('/experience/')).length;
  const projCount = state.files.filter((p) => p.includes('/projects/')).length;
  const resCount = state.files.filter((p) => p.includes('/resources/')).length;

  const navItems = [
    ['\u9009\u578b\u7ecf\u9a8c', 'list', 'experience', expCount],
    ['\u9879\u76ee\u8bb0\u5f55', 'list', 'projects', projCount],
    ['\u8d44\u6599\u63a8\u8350', 'list', 'resources', resCount],
  ];

  const nav = el('nav', { class: 'ed-nav', 'aria-label': '\u5185\u5bb9\u7c7b\u578b' },
    el('p', { class: 'ed-nav-group' }, '\u5185\u5bb9'),
    ...navItems.map(([label, view, cat, count]) => {
      const active = state.view === view && state.category === cat;
      const a = el('a', { href: '#', 'aria-current': active ? 'page' : null }, label, el('span', { class: 'count' }, count));
      a.addEventListener('click', (event) => {
        event.preventDefault();
        if (state.dirty && !confirm('有未保存的更改，确定放弃？')) return;
        navigate({ view: 'list', category: cat });
      });
      return a;
    }),
    el('p', { class: 'ed-nav-group', style: 'margin-top:12px' }, '\u8bbe\u7f6e'),
    (() => {
      const a = el('a', { href: '#', 'aria-current': state.view === 'settings' ? 'page' : null }, '\u5206\u7c7b\u4e0e\u53c2\u6570');
      a.addEventListener('click', async (event) => {
        event.preventDefault();
        if (state.view === 'settings' || state.saving || a.getAttribute('aria-busy') === 'true') return;
        if (state.dirty && !confirm('有未保存的更改，确定放弃？')) return;
        a.setAttribute('aria-busy', 'true');
        try {
          await ensureToken();
          const { text, sha } = await ghReadFile('docs/content/taxonomy.json');
          if (a.isConnected) navigate({ view: 'settings', taxonomy: JSON.parse(text), taxonomySha: sha });
        } catch (error) { if (a.isConnected) alert(`读取分类失败：${error.message}`); }
        finally { a.removeAttribute('aria-busy'); }
      });
      return a;
    })(),
  );

  const foot = el('div', { class: 'ed-side-foot' },
    state.adminName ? el('span', { class: 'who' }, `@${state.adminName}`) : null,
    el('a', { href: '/admin/' }, '\u540e\u53f0\u7ba1\u7406'),
    el('a', { href: '/index.html' }, '\u8fd4\u56de\u7f51\u7ad9'),
  );

  return el('aside', { class: 'ed-side' },
    el('a', { href: '/', class: 'ed-brand' },
      el('img', { src: '../assets/img/mark.svg', alt: '' }),
      el('div', {}, el('strong', {}, '\u673a\u4f60\u592a\u7f8e'), el('small', {}, 'Field Notes Editor'))),
    nav,
    foot);
}

function render() {
  const app = document.getElementById('app');
  app.className = 'ed-shell';
  let mainContent;
  if (state.view === 'edit') mainContent = viewEdit();
  else if (state.view === 'settings') mainContent = viewSiteSettings();
  else mainContent = viewList();
  app.replaceChildren(sidebar(), el('main', { class: 'ed-main' }, mainContent));
}

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const app = document.getElementById('app');
  try {
    // Load site config (repo info) — cached 60s in sessionStorage
    let site = null;
    try {
      const cached = JSON.parse(sessionStorage.getItem('rfn.site') || 'null');
      if (cached && Date.now() - cached.t < 60_000) site = cached.v;
    } catch {}
    if (!site) {
      site = await fetch('/api/site', { credentials: 'include' }).then((r) => r.json());
      try { sessionStorage.setItem('rfn.site', JSON.stringify({ t: Date.now(), v: site })); } catch {}
    }
    if (!site.repo) throw new Error('\u65e0\u6cd5\u8bfb\u53d6\u7ad9\u70b9\u914d\u7f6e\u3002');
    _repo = site.repo; _branch = site.branch || 'main';
    localPreview = site.localPreview === true && ['localhost', '127.0.0.1'].includes(location.hostname);

    // Check admin
    const me = await fetch('/api/auth/me', { credentials: 'include' }).then((r) => r.json());
    if (!me.admin) {
      location.href = '/api/oauth/admin/start?next=/editor/';
      return;
    }
    state.adminName = me.admin.login;

    if (!localPreview) loadToken();

    // Load index + taxonomy in parallel (index.json is static, taxonomy from same build)
    app.querySelector('.ed-load-msg').textContent = '\u6b63\u5728\u8f7d\u5165\u7d22\u5f15\u2026';
    const [indexData, taxoResult] = await Promise.all([
      fetch('/data/index.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`\u7d22\u5f15\u8bfb\u53d6\u5931\u8d25 (HTTP ${r.status})`); return r.json(); }),
      fetch('/content/taxonomy.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`\u5206\u7c7b\u914d\u7f6e\u8bfb\u53d6\u5931\u8d25 (HTTP ${r.status})`); return r.json(); }),
    ]);
    state.index = indexData;
    state.taxonomy = indexData.taxonomy || taxoResult;

    // Derive file list from index
    const files = new Set();
    for (const section of ['experience', 'projects', 'resources']) {
      for (const item of indexData[section] || []) {
        if (item.path) files.add('docs/' + item.path);
      }
    }
    state.files = [...files];

    render();
  } catch (error) {
    app.replaceChildren(el('div', { class: 'ed-empty' },
      el('p', { role: 'alert' }, error.message || '初始化失败'),
      el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, '重试')));
  }
}

init();
