// Custom editor — replaces Sveltia CMS.
// Reads/writes docs/content/** via GitHub REST API; auth via existing OAuth popup.
import { el, $, svg, icons } from '../assets/js/core.js';
import { renderMarkdown } from '../assets/js/markdown.js';

// ── GitHub API ──────────────────────────────────────────────────────────────

const GH = 'https://api.github.com';
let _token = '';
let _repo = '';
let _branch = 'main';

function ghHeaders() {
  return { Authorization: `Bearer ${_token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
}

async function ghGet(path) {
  const r = await fetch(`${GH}${path}`, { headers: ghHeaders() });
  if (!r.ok) throw new Error(`GitHub API ${r.status}: ${path}`);
  return r.json();
}

async function ghReadFile(repoPath) {
  const data = await ghGet(`/repos/${_repo}/contents/${repoPath}?ref=${_branch}`);
  const text = decodeURIComponent(escape(atob(data.content.replace(/\n/g, ''))));
  return { text, sha: data.sha };
}

async function ghWriteFile(repoPath, content, sha, message) {
  const body = { message, content: btoa(unescape(encodeURIComponent(content))), branch: _branch };
  if (sha) body.sha = sha;
  const r = await fetch(`${GH}/repos/${_repo}/contents/${repoPath}`, {
    method: 'PUT', headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `GitHub ${r.status}`); }
  return r.json();
}

async function ghTree() {
  const data = await ghGet(`/repos/${_repo}/git/trees/${_branch}?recursive=1`);
  return data.tree.filter((n) => n.type === 'blob');
}

// ── OAuth token ─────────────────────────────────────────────────────────────

const TOKEN_KEY = 'rfn.gh_token';

function loadToken() {
  try { _token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch { _token = ''; }
}

function saveToken(t) {
  _token = t;
  try { sessionStorage.setItem(TOKEN_KEY, t); } catch {}
}

function clearToken() {
  _token = '';
  try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
}

function requestToken() {
  return new Promise((resolve, reject) => {
    const popup = window.open('/oauth/cms/auth.node.js', '_blank', 'width=600,height=700');
    if (!popup) { reject(new Error('弹窗被浏览器阻止，请允许弹窗后重试。')); return; }
    const tid = setTimeout(() => { reject(new Error('登录超时，请重试。')); }, 120_000);
    function onMsg(e) {
      if (e.origin !== location.origin) return;
      if (e.data === 'authorizing:github') { popup.postMessage('authorizing:github', location.origin); return; }
      const m = typeof e.data === 'string' && e.data.match(/^authorization:github:(success|error):(.+)$/);
      if (!m) return;
      clearTimeout(tid); window.removeEventListener('message', onMsg); popup.close();
      const payload = JSON.parse(m[2]);
      if (m[1] === 'success') resolve(payload.token);
      else reject(new Error(payload.error || '授权失败'));
    }
    window.addEventListener('message', onMsg);
  });
}

// ── State ───────────────────────────────────────────────────────────────────

let state = { view: 'list', category: 'experience', taxonomy: null, files: [], entry: null, filePath: null, fileSha: null };

function navigate(patch) { Object.assign(state, patch); render(); }

// ── Helpers ─────────────────────────────────────────────────────────────────

function slugify(s) { return s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''); }

function pad2(n) { return String(n).padStart(2, '0'); }

function newId() {
  const d = new Date(); const r = Math.random().toString(36).slice(2, 7);
  return `${d.getFullYear()}${pad2(d.getMonth()+1)}${pad2(d.getDate())}-${r}`;
}

function dateLocal() { return new Date().toISOString(); }

function catById(id) { return state.taxonomy?.categories?.find((c) => c.id === id) || null; }

// ── Markdown editor component ────────────────────────────────────────────────

function mdEditor(value, onChange) {
  const ta = el('textarea', { class: 'input', rows: 20, spellcheck: 'false' }, value || '');
  const preview = el('div', { class: 'preview' });
  const panes = el('div', { class: 'ed-md-panes' }, ta, preview);
  let debounce = 0;

  function insert(before, after = '') {
    const start = ta.selectionStart, end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);
    const replacement = before + (sel || (after ? 'text' : '')) + after;
    ta.setRangeText(replacement, start, end, 'select');
    ta.focus(); refresh();
  }

  function refresh() {
    clearTimeout(debounce);
    debounce = setTimeout(() => { preview.replaceChildren(renderMarkdown(ta.value)); }, 150);
    onChange(ta.value);
  }

  ta.addEventListener('input', refresh);
  ta.addEventListener('paste', (e) => {
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    uploadImage(file).then((url) => insert(`![图片](${url})`)).catch((err) => alert('图片上传失败：' + err.message));
  });

  const tbBtns = [
    ['H2', () => insert('\n## ', '')],
    ['H3', () => insert('\n### ', '')],
    ['sep'], ['B', () => insert('**', '**')], ['I', () => insert('*', '*')],
    ['sep'], ['代码', () => insert('`', '`')], ['代码块', () => insert('\n```\n', '\n```')],
    ['sep'], ['表格', () => insert('\n| 列 1 | 列 2 |\n|---|---|\n| ', ' | |\n')],
    ['sep'], ['链接', () => insert('[', '](https://)')],
  ];
  const toolbar = el('div', { class: 'ed-md-bar' },
    ...tbBtns.map((item) => item[0] === 'sep' ? el('span', { class: 'sep' }) : el('button', { type: 'button', onclick: item[1] }, item[0])),
    el('span', { class: 'spacer' }),
    el('span', { class: 'pill' }, '← 编辑  预览 →'));

  refresh();
  return el('div', { class: 'ed-md' }, toolbar, panes);
}

async function uploadImage(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  const content = btoa(bin);
  const ext = file.type.split('/')[1] || 'png';
  const path = `docs/media/${newId()}.${ext}`;
  await ghWriteFile(path, atob(content), null, `media: upload ${path.split('/').pop()}`);
  return `../media/${path.split('/').pop()}`;
}

// ── Tags editor component ────────────────────────────────────────────────────

function tagsEditor(tags, onChange, category) {
  let items = JSON.parse(JSON.stringify(tags || []));

  function rebuild() {
    const nameIn = el('input', { class: 'input', placeholder: '标签名', style: 'width:120px;height:28px;font-size:12px' });
    const typeIn = el('select', { class: 'select', style: 'height:28px;font-size:12px', onchange() {} },
      el('option', { value: 'tag' }, '普通'),
      el('option', { value: 'range' }, '数值'));
    const addBtn = el('button', { class: 'btn btn-sm', type: 'button', onclick() {
      const name = nameIn.value.trim(); if (!name) return;
      items.push(typeIn.value === 'range' ? { type: 'range', name, value: null, unit: '' } : { type: 'tag', name });
      onChange(items); nameIn.value = ''; nameIn.focus(); wrap.replaceChildren(renderTags());
    }}, '+');

    const chips = items.map((tag, i) => {
      const rm = el('button', { type: 'button', onclick() { items.splice(i, 1); onChange(items); wrap.replaceChildren(renderTags()); } }, '×');
      if (tag.type === 'range') {
        const val = el('input', { class: '', value: tag.value ?? '', placeholder: '值', title: '数值', oninput() { tag.value = this.value === '' ? null : Number(this.value); onChange(items); } });
        val.style.cssText = 'width:52px;height:22px;padding:0 6px;border:1px solid var(--line);border-radius:999px;background:var(--bg);font-size:12px;text-align:center';
        const unit = el('input', { class: '', value: tag.unit || '', placeholder: '单位', title: '单位', oninput() { tag.unit = this.value; onChange(items); } });
        unit.style.cssText = 'width:48px;height:22px;padding:0 6px;border:1px solid var(--line);border-radius:999px;background:var(--bg);font-size:12px;text-align:center';
        return el('span', { class: 'ed-tag range' }, tag.name, val, unit, rm);
      }
      return el('span', { class: 'ed-tag' }, tag.name, rm);
    });

    return el('div', { class: 'ed-tags' }, ...chips, el('span', { class: 'ed-tag-add' }, nameIn, typeIn, addBtn));
  }

  function renderTags() { return rebuild(); }
  const wrap = el('div', {}, renderTags());
  return wrap;
}

// ── Article list view ────────────────────────────────────────────────────────

async function loadFiles() {
  const tree = await ghTree();
  state.files = tree.filter((n) => n.path.startsWith('docs/content/')).map((n) => n.path);
}

function viewList() {
  const cats = state.taxonomy?.categories || [];
  const expFiles = state.files.filter((p) => p.startsWith('docs/content/experience/'));
  const projFiles = state.files.filter((p) => p.startsWith('docs/content/projects/'));
  const resFiles = state.files.filter((p) => p.startsWith('docs/content/resources/'));

  const tabs = ['experience', 'projects', 'resources'];
  const tabLabels = { experience: '选型经验', projects: '项目记录', resources: '资料推荐' };
  const tabCounts = { experience: expFiles.length, projects: projFiles.length, resources: resFiles.length };

  const nav = el('div', { class: 'ed-nav', style: 'flex-direction:row;flex-wrap:wrap;margin-bottom:20px' },
    ...tabs.map((t) => el('a', {
      href: '#', role: 'button',
      'aria-current': state.category === t ? 'page' : null,
      onclick(e) { e.preventDefault(); navigate({ category: t }); },
    }, tabLabels[t], el('span', { class: 'count' }, tabCounts[t]))));

  let content;
  if (state.category === 'experience') {
    const groups = [];
    for (const cat of cats) {
      const catFiles = expFiles.filter((p) => p.includes(`/experience/${cat.id}/`));
      groups.push(el('div', { style: 'margin-bottom:28px' },
        el('p', { style: 'margin:0 0 10px;color:var(--muted);font-size:13px;letter-spacing:.08em;text-transform:uppercase' }, `${cat.group} · ${cat.name}`),
        catFiles.length
          ? el('div', { class: 'ed-list' }, ...catFiles.map((p) => fileItem(p, cat)))
          : el('div', { class: 'ed-empty', style: 'padding:20px;font-size:13px' }, '暂无内容'),
        el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top:10px', onclick() { openNew(cat); } }, '＋ 新建')));
    }
    content = el('div', {}, ...groups);
  } else {
    const files = state.category === 'projects' ? projFiles : resFiles;
    content = el('div', {},
      el('div', { class: 'ed-list' }, files.length
        ? files.map((p) => fileItem(p, null))
        : [el('div', { class: 'ed-empty' }, '暂无内容')]),
      el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top:14px', onclick() { openNew(null); } }, '＋ 新建'));
  }

  return el('div', {},
    el('div', { class: 'ed-head' },
      el('h1', {}, tabLabels[state.category]),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-sm', type: 'button', onclick() { openNew(state.category === 'experience' ? cats[0] : null); } }, '新建')),
    nav, content);
}

function fileItem(path, cat) {
  const name = path.split('/').pop().replace('.json', '');
  const a = el('a', { href: '#', class: 'ed-item', onclick(e) { e.preventDefault(); openFile(path); } },
    el('span', { class: 'no' }, name.slice(-3)),
    el('div', {}, el('h3', {}, '载入中…'), el('p', {}, path.split('/').slice(-2).join(' / '))),
    el('span', { class: 'meta' }));
  // Load title asynchronously
  ghReadFile(path).then(({ text }) => {
    const data = JSON.parse(text);
    a.querySelector('h3').textContent = data.title || name;
    a.querySelector('p').textContent = data.summary || (cat ? `${cat.name} · ${data.function || ''}` : '');
    if (data.pinned) a.querySelector('.meta').append(el('span', { class: 'pinned' }, '置顶'));
    a.querySelector('.meta').append(el('span', {}, data.date ? data.date.slice(0, 10) : ''));
  }).catch(() => { a.querySelector('h3').textContent = name; });
  return a;
}
