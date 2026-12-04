// Custom editor — replaces Sveltia CMS.
// Reads/writes docs/content/** via GitHub REST API; auth via OAuth popup (/oauth/editor/).
import { el, $ } from '../assets/js/core.js';

// ── GitHub API ──────────────────────────────────────────────────────────────

const GH = 'https://api.github.com';
let _token = '';
let _repo = '';
let _branch = 'main';

const ghH = () => ({
  Authorization: `Bearer ${_token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'rfn-editor',
});

async function ghGet(path) {
  const r = await fetch(`${GH}${path}`, { headers: ghH() });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${path}`);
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
  const r = await fetch(`${GH}/repos/${_repo}/contents/${repoPath}`, {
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
    const tid = setTimeout(() => { reject(new Error('登录超时，请重试。')); }, 120_000);
    function onMsg(e) {
      if (e.origin !== location.origin || typeof e.data !== 'object') return;
      clearTimeout(tid); window.removeEventListener('message', onMsg);
      if (e.data.type === 'gh_token') resolve(e.data.token);
      else reject(new Error(e.data.error || '授权失败'));
    }
    window.addEventListener('message', onMsg);
  });
}

async function ensureToken() {
  if (!_token) {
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
  destroyVditor();
  Object.assign(state, patch);
  render();
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function newId() {
  const d = new Date();
  const r = Math.random().toString(36).slice(2, 6);
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${r}`;
}

function dateLocal() { return new Date().toISOString(); }

function catById(id) {
  return state.taxonomy?.categories?.find((c) => c.id === id) ?? null;
}

function contentType(path) {
  if (path?.includes('/experience/')) return 'experience';
  if (path?.includes('/projects/')) return 'projects';
  if (path?.includes('/resources/')) return 'resources';
  return 'experience';
}


// ── Vditor (markdown editor) ─────────────────────────────────────────────────

let _vditor = null;

function destroyVditor() {
  if (_vditor) { try { _vditor.destroy(); } catch {} _vditor = null; }
}

async function mountVditor(containerId, value, onChange) {
  const BASE = '/editor/vendor/vditor';
  if (!document.getElementById('vditor-css')) {
    const lk = document.createElement('link');
    lk.id = 'vditor-css'; lk.rel = 'stylesheet';
    lk.href = `${BASE}/index.css`;
    document.head.appendChild(lk);
  }
  // Vditor v3 ships as UMD — load via script tag, then use window.Vditor.
  const Vditor = await new Promise((resolve, reject) => {
    if (window.Vditor) return resolve(window.Vditor);
    const s = document.createElement('script');
    s.src = `${BASE}/index.min.js`;
    s.onload = () => (window.Vditor ? resolve(window.Vditor) : reject(new Error('Vditor 未加载（window.Vditor 缺失）')));
    s.onerror = () => reject(new Error('Vditor 脚本加载失败'));
    document.head.appendChild(s);
  });
  _vditor = new Vditor(containerId, {
    value: value || '',
    mode: 'ir',
    lang: 'zh_CN',
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'classic',
    cdn: BASE,
    minHeight: 460,
    toolbar: ['headings', 'bold', 'italic', 'strike', '|',
              'code', 'inline-code', '|', 'table', 'link', '|',
              'upload', '|', 'both', 'fullscreen'],
    upload: {
      handler: async (files) => {
        const succMap = {};
        for (const f of files) {
          try { succMap[f.name] = await uploadImage(f); }
          catch (err) { console.error('upload failed:', err); }
        }
        return JSON.stringify({ msg: '', code: 0, data: { succMap } });
      },
    },
    input: (val) => { if (state.entry) state.entry.body = val; state.dirty = true; },
  });
}

async function uploadImage(file) {
  const buf = await file.arrayBuffer();
  let bin = ''; new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
  const ext = file.name.split('.').pop() || file.type.split('/')[1] || 'png';
  const path = `docs/media/${newId()}.${ext}`;
  await ghWriteFile(path, btoa(bin), null, `media: upload ${path.split('/').pop()}`);
  return `../media/${path.split('/').pop()}`;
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
  a.addEventListener('click', (e) => { e.preventDefault(); openFile(path); });
  return a;
}

async function openFile(path) {
  const { text, sha } = await ghReadFile(path);
  const entry = JSON.parse(text);
  navigate({ view: 'edit', filePath: path, fileSha: sha, entry, dirty: false });
}

// Template definitions
const TEMPLATES = {
  experience: {
    label: '\u9009\u578b\u7ecf\u9a8c',
    desc: '\u8bb0\u5f55\u5668\u4ef6\u3001\u65b9\u6848\u9009\u578b\u7684\u5bfc\u56e0\u548c\u9a8c\u8bc1\u7ed3\u679c',
    icon: '\ud83d\udcdd',
  },
  projects: {
    label: '\u9879\u76ee\u8bb0\u5f55',
    desc: '\u8bb0\u5f55\u8d5b\u5b63\u3001\u9886\u57df\u3001\u53ef\u590d\u7528\u6a21\u5757\u548c\u5173\u8054\u8d44\u6e90',
    icon: '\ud83d\udce6',
  },
  resource: {
    label: '\u8d44\u6599\u63a8\u8350',
    desc: '\u63a8\u8350\u6587\u6863\u3001\u6559\u6750\u3001\u5de5\u5177\u548c\u53c2\u8003\u94fe\u63a5',
    icon: '\ud83d\udcce',
  },
};

function openNew(cat) {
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

  const confirmBtn = el('button', { class: 'btn', type: 'button' }, '\u521b\u5efa');
  confirmBtn.addEventListener('click', () => {
    const active = modal.querySelector('.tpl-card.is-active');
    const tpl = active?.dataset.tpl || defaultTpl;
    document.body.removeChild(overlay);
    createFromTemplate(tpl, cat);
  });
  const cancelBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, '\u53d6\u6d88');
  cancelBtn.addEventListener('click', () => document.body.removeChild(overlay));

  overlay.addEventListener('click', (e) => { if (e.target === overlay) document.body.removeChild(overlay); });
  document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { document.body.removeChild(overlay); document.removeEventListener('keydown', esc); } }, { once: true });

  modal.replaceChildren(
    el('h2', { class: 'tpl-title' }, '\u9009\u62e9\u6a21\u677f'),
    el('div', { class: 'tpl-cards' }, ...cards),
    el('div', { class: 'tpl-actions' }, cancelBtn, confirmBtn));
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  modal.querySelector('.tpl-card.is-active')?.focus();
}

function createFromTemplate(tpl, cat) {
  const id = newId();
  let filePath, entry;
  if (tpl === 'experience') {
    const catId = cat?.id || (state.taxonomy?.categories?.[0]?.id ?? 'other');
    filePath = `docs/content/experience/${catId}/${id}.json`;
    entry = { title: '', summary: '', category: catId, function: cat?.functions?.[0]?.id ?? '', tags: [], evidence: 'none', body: '', links: [], author: '', date: dateLocal() };
  } else if (tpl === 'projects') {
    filePath = `docs/content/projects/${id}.json`;
    entry = { title: '', summary: '', season: '', area: '', status: '\u7ef4\u62a4\u4e2d', reuse: '', tags: [], docs: '', repository: '', date: dateLocal() };
  } else {
    filePath = `docs/content/resources/${id}.json`;
    entry = { title: '', area: '', kind: '', publisher: '', summary: '', url: '', tags: [], date: dateLocal() };
  }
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

  // Save handler
  async function doSave() {
    try {
      statusEl.textContent = '\u4fdd\u5b58\u4e2d\u2026'; statusEl.className = 'ed-status';
      if (_vditor) e.body = _vditor.getValue();
      const content = JSON.stringify(e, null, 2);
      const title = e.title?.slice(0, 60) || '\u65e0\u6807\u9898';
      const msg = state.fileSha ? `update: ${title}` : `add: ${title}`;
      const result = await ghWriteFile(state.filePath, content, state.fileSha, msg);
      state.fileSha = result.content.sha;
      state.dirty = false;
      statusEl.textContent = '\u5df2\u4fdd\u5b58'; statusEl.className = 'ed-status ok';
      // Refresh file list
      state.files = [...new Set([...state.files, state.filePath])];
      setTimeout(() => { if (statusEl.textContent === '\u5df2\u4fdd\u5b58') statusEl.textContent = ''; }, 3000);
    } catch (err) {
      statusEl.textContent = '\u4fdd\u5b58\u5931\u8d25\uff1a' + err.message; statusEl.className = 'ed-status err';
    }
  }

  // Delete handler
  async function doDelete() {
    if (!state.fileSha) { navigate({ view: 'list' }); return; }
    if (!confirm(`\u786e\u8ba4\u5220\u9664\u300c${e.title || state.filePath}\u300d\uff1f\u6b64\u64cd\u4f5c\u4e0d\u53ef\u64a4\u9500\u3002`)) return;
    try {
      statusEl.textContent = '\u5220\u9664\u4e2d\u2026'; statusEl.className = 'ed-status';
      await ghDeleteFile(state.filePath, state.fileSha, `delete: ${e.title || state.filePath}`);
      state.files = state.files.filter((p) => p !== state.filePath);
      navigate({ view: 'list', entry: null, filePath: null, fileSha: null });
    } catch (err) {
      statusEl.textContent = '\u5220\u9664\u5931\u8d25\uff1a' + err.message; statusEl.className = 'ed-status err';
    }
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
  const effectiveTpl = state._tpl || contentType(state.filePath);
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
    const vditorContainer = el('div', { id: 'vditor-mount', style: 'margin-top:4px' });
    formFields.push(el('div', { class: 'ed-field' }, el('span', {}, '正文（Markdown）'), vditorContainer));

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

  const form = el('div', { class: 'ed-form' }, ...formFields);
  const panel = el('div', { class: 'ed-panel', style: 'max-width:900px' }, form);
  const wrap = el('div', {}, header, ...(tplSwitcherEl ? [tplSwitcherEl] : []), panel);

  if (state.fileSha) {
    const foot = el('div', { class: 'ed-actions', style: 'margin-top:16px;max-width:900px' }, delBtn);
    wrap.append(foot);
  }

  // After render, mount Vditor (experience only)
  if (type === 'experience') {
    requestAnimationFrame(async () => {
      const container = document.getElementById('vditor-mount');
      if (container) {
        try { await mountVditor('vditor-mount', e.body || '', (val) => { e.body = val; state.dirty = true; }); }
        catch (err) { container.textContent = '编辑器加载失败：' + err.message; }
      }
    });
  }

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
      const row = el('div', { class: 'tx-row' },
        el('span', { class: 'tx-no' }, String(i + 1)),
        inlineEdit(item.name, (v) => { item.name = v; item.id = item.id || toSlug(v); onDirty(); }, namePlaceholder || '名称'),
        el('span', { class: 'tx-id' }, item.id || '—'),
        el('button', { class: 'tx-del', type: 'button', title: '删除' }, '×'));
      row.querySelector('.tx-del').addEventListener('click', () => { items.splice(i, 1); refresh(); onDirty(); });
      return row;
    }));
    if (!items.length) list.appendChild(el('p', { class: 'ed-help' }, '（空列表）'));
  };
  refresh();
  return list;
}

// Render rangePresets (name / unit / hint)
function rangePresetsEditor(presets, onDirty) {
  const wrap = el('div', { class: 'tx-presets' });
  const refresh = () => {
    wrap.replaceChildren(...presets.map((p, i) => {
      const row = el('div', { class: 'tx-preset-row' },
        inlineEdit(p.name, (v) => { p.name = v; onDirty(); }, '参数名'),
        inlineEdit(p.unit, (v) => { p.unit = v; onDirty(); }, '单位'),
        inlineEdit(p.hint, (v) => { p.hint = v; onDirty(); }, '提示（可选）'),
        el('button', { class: 'tx-del', type: 'button' }, '×'));
      row.querySelector('.tx-del').addEventListener('click', () => { presets.splice(i, 1); refresh(); onDirty(); });
      return row;
    }));
    const addBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加参数');
    addBtn.addEventListener('click', () => { presets.push({ name: '', unit: '', hint: '' }); refresh(); onDirty(); });
    wrap.appendChild(addBtn);
  };
  refresh();
  return wrap;
}

// One category card
function categoryCard(cat, onDelete, onDirty) {
  let open = false;
  const card = el('div', { class: 'tx-card' });
  const render = () => {
    const header = el('div', { class: 'tx-card-header' },
      el('button', { class: 'tx-toggle', type: 'button' }, open ? '▾' : '▸'),
      inlineEdit(cat.name, (v) => { cat.name = v; cat.id = cat.id && cat.id !== toSlug(cat.name) ? cat.id : toSlug(v); onDirty(); }, '分类名'),
      el('span', { class: 'tx-group-wrap' },
        el('span', { class: 'tx-label' }, '组：'),
        inlineEdit(cat.group, (v) => { cat.group = v; onDirty(); }, '组名')),
      el('span', { class: 'tx-id' }, cat.id || '—'),
      el('button', { class: 'tx-del', type: 'button', title: '删除分类' }, '×'));

    header.querySelector('.tx-toggle').addEventListener('click', () => { open = !open; render(); });
    header.querySelector('.tx-del').addEventListener('click', onDelete);

    if (!open) { card.replaceChildren(header); return; }

    const fnLabelRow = el('div', { class: 'tx-detail-row' },
      el('span', { class: 'tx-label' }, '功能标签：'),
      inlineEdit(cat.functionLabel, (v) => { cat.functionLabel = v; onDirty(); }, '如“机构功能”'));

    const fnsList = idNameListEditor(cat.functions, onDirty, '功能名');
    const addFnBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加功能项');
    addFnBtn.addEventListener('click', () => {
      cat.functions.push({ id: '', name: '' });
      card.replaceChildren(); render(); onDirty();
    });

    const presetsWrap = rangePresetsEditor(cat.rangePresets, onDirty);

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
  const taxo = JSON.parse(JSON.stringify(state.taxonomy || { categories: [], evidence: [], projectStatus: [] }));
  const statusEl = el('span', { class: 'ed-status' });
  let dirty = false;
  const onDirty = () => { dirty = true; };

  const catList = el('div', { class: 'tx-cards' });
  const refreshCats = () => {
    catList.replaceChildren(...taxo.categories.map((cat, i) =>
      categoryCard(cat, () => { taxo.categories.splice(i, 1); refreshCats(); onDirty(); }, onDirty)));
  };
  refreshCats();

  const addCatBtn = el('button', { class: 'btn btn-sm', type: 'button' }, '+ 新建分类');
  addCatBtn.addEventListener('click', () => {
    taxo.categories.push({ id: '', name: '', group: '', functionLabel: '功能', functions: [{ id: 'other', name: '其他' }], rangePresets: [] });
    refreshCats(); onDirty();
  });

  const evidenceList = idNameListEditor(taxo.evidence, onDirty, '验证方式名');
  const addEvidBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加验证方式');
  addEvidBtn.addEventListener('click', () => { taxo.evidence.push({ id: '', name: '' }); refreshEvidence(); onDirty(); });
  const refreshEvidence = () => {
    evidenceList.replaceChildren(...idNameListEditor(taxo.evidence, onDirty, '验证方式名').childNodes);
  };

  const statusList = simpleStringList(taxo.projectStatus, onDirty);
  const refreshStatus = () => {
    statusList.replaceChildren(...simpleStringList(taxo.projectStatus, onDirty).childNodes);
  };
  const addStatusBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加状态');
  addStatusBtn.addEventListener('click', () => { taxo.projectStatus.push(''); refreshStatus(); onDirty(); });

  const saveBtn = el('button', { class: 'btn', type: 'button' }, '保存分类设置');
  saveBtn.addEventListener('click', async () => {
    try {
      statusEl.textContent = '保存中…'; statusEl.className = 'ed-status';
      // Fill in any missing ids
      for (const cat of taxo.categories) { if (!cat.id) cat.id = toSlug(cat.name); for (const fn of cat.functions) { if (!fn.id) fn.id = toSlug(fn.name); } }
      for (const ev of taxo.evidence) { if (!ev.id) ev.id = toSlug(ev.name); }
      const text = JSON.stringify(taxo, null, 2);
      const { sha } = await ghReadFile('docs/content/taxonomy.json').catch(() => ({ sha: null }));
      await ghWriteFile('docs/content/taxonomy.json', text, sha, 'taxonomy: update categories');
      state.taxonomy = JSON.parse(text);
      dirty = false;
      statusEl.textContent = '已保存'; statusEl.className = 'ed-status ok';
      setTimeout(() => { if (statusEl.textContent === '已保存') statusEl.textContent = ''; }, 3000);
    } catch (err) {
      statusEl.textContent = '失败：' + err.message; statusEl.className = 'ed-status err';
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
    list.replaceChildren(...items.map((item, i) => {
      const row = el('div', { class: 'tx-row' },
        el('span', { class: 'tx-no' }, String(i + 1)),
        inlineEdit(item, (v) => { items[i] = v; onDirty(); }, '状态名'),
        el('button', { class: 'tx-del', type: 'button' }, '×'));
      row.querySelector('.tx-del').addEventListener('click', () => { items.splice(i, 1); refresh(); onDirty(); });
      return row;
    }));
  };
  refresh();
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
      a.addEventListener('click', (e) => { e.preventDefault(); navigate({ view: 'list', category: cat }); });
      return a;
    }),
    el('p', { class: 'ed-nav-group', style: 'margin-top:12px' }, '\u8bbe\u7f6e'),
    (() => {
      const a = el('a', { href: '#', 'aria-current': state.view === 'settings' ? 'page' : null }, '\u5206\u7c7b\u4e0e\u53c2\u6570');
      a.addEventListener('click', (e) => { e.preventDefault(); navigate({ view: 'settings' }); });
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

    // Check admin
    const me = await fetch('/api/auth/me', { credentials: 'include' }).then((r) => r.json());
    if (!me.admin) {
      location.href = '/api/oauth/admin/start?next=/editor/';
      return;
    }
    state.adminName = me.admin.login;

    // Ensure GitHub write token (skip if already in sessionStorage)
    loadToken();
    if (_token) {
      // Quick validity check in background; don't block render
      ensureToken().catch(() => {});
    } else {
      await ensureToken();
    }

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
  } catch (err) {
    if (err.message?.includes('\u5f39\u7a97') || err.message?.includes('token')) {
      clearToken();
      app.innerHTML = `<div style="display:grid;place-items:center;min-height:60vh;text-align:center;padding:40px"><p style="color:var(--muted)">\u6388\u6743\u5931\u8d25\uff1a${err.message}</p><button class="btn" onclick="location.reload()">\u91cd\u8bd5</button></div>`;
    } else {
      app.innerHTML = `<div style="display:grid;place-items:center;min-height:60vh;text-align:center;padding:40px"><p style="color:var(--muted)">${err.message || '\u521d\u59cb\u5316\u5931\u8d25'}</p><button class="btn" onclick="location.reload()">\u91cd\u8bd5</button></div>`;
    }
  }
}

init();
