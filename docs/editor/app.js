// Custom editor — replaces Sveltia CMS.
// Reads/writes docs/content/** via GitHub REST API; auth via OAuth popup (/oauth/editor/).
import { el, $, loadSite, safeHttps, svg } from '../assets/js/core.js';
import { initShell } from '../assets/js/shell.js?v=544ff4c';

// ── GitHub API ──────────────────────────────────────────────────────────────

const GH = 'https://api.github.com';
const TOKEN_KEY = 'rfn.gh_token';
let _token = '';
let _repo = '';
let _branch = 'main';
let localPreview = false;
let editorIsAdmin = false;
let editorUser = null;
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

function loadToken() { try { _token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch { _token = ''; } }
function saveToken(t) { _token = t; try { sessionStorage.setItem(TOKEN_KEY, t); } catch {} }
function clearToken() { _token = ''; try { sessionStorage.removeItem(TOKEN_KEY); } catch {} }

function requestToken() {
  return new Promise((resolve, reject) => {
    const popup = window.open('/oauth/editor/start.node.js', '_blank', 'width=640,height=720');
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
  view: 'list',
  submissions: [],
  ownedPaths: new Set(),
  category: 'experience',
  taxonomy: null,
  files: [],
  entry: null,
  filePath: null,
  fileSha: null,
  isNew: false,
  dirty: false,
};

function navigate(patch) {
  if (state.saving) return;
  destroyVditor();
  Object.assign(state, { dirty: false, submitted: false, readonly: false, returnView: 'list' }, patch);
  render();
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function newId() {
  const d = new Date();
  const r = Array.from(crypto.getRandomValues(new Uint32Array(2)), value => value.toString(36).padStart(7, '0')).join('').slice(0, 10);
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
const isNight = () => document.documentElement.dataset.theme === 'night';
const themeObserver = new MutationObserver(() => {
  _vditor?.setTheme(isNight() ? 'dark' : 'classic', isNight() ? 'dark' : 'light');
});
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

function destroyVditor() {
  if (_vditor) { try { _vditor.destroy(); } catch {} _vditor = null; }
}

async function mountVditor(container, fallback, reportError, onChange, allowUpload = true) {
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
    theme: isNight() ? 'dark' : 'classic',
    cdn: BASE,
    minHeight: 460,
    preview: { actions: ['desktop', 'tablet', 'mobile'], theme: { current: isNight() ? 'dark' : 'light' } },
    toolbar: ['headings', 'bold', 'italic', 'strike', '|',
              'code', 'inline-code', '|', 'table', 'link', '|',
              ...(allowUpload ? ['upload', '|'] : []), 'edit-mode', 'fullscreen'],
    upload: allowUpload ? {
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
    } : {},
    input(value) { if (ready && container.isConnected) onChange(value); },
    after() {
      clearTimeout(timer);
      if (!container.isConnected) { editor.destroy(); return; }
      if (editor.getValue() !== fallback.value) editor.setValue(fallback.value, true);
      ready = true;
      _vditor = editor;
      editor.setTheme(isNight() ? 'dark' : 'classic', isNight() ? 'dark' : 'light');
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

  let draggedIndex = null;
  let dropTarget;
  function clearDropTarget() {
    dropTarget?.removeAttribute('data-tag-drop');
    dropTarget = null;
  }

  function enableReordering(chip, handle, index) {
    handle.addEventListener('dragstart', (event) => {
      draggedIndex = index;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', items[index].name);
      chip.classList.add('is-dragging');
    });
    handle.addEventListener('dragend', () => {
      draggedIndex = null;
      clearDropTarget();
      chip.classList.remove('is-dragging');
    });
    const side = (event) => {
      const rect = chip.getBoundingClientRect();
      return event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    };
    chip.addEventListener('dragover', (event) => {
      if (draggedIndex === null || draggedIndex === index) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (dropTarget !== chip) clearDropTarget();
      dropTarget = chip;
      chip.dataset.tagDrop = side(event);
    });
    chip.addEventListener('dragleave', (event) => {
      if (dropTarget === chip && !chip.contains(event.relatedTarget)) clearDropTarget();
    });
    chip.addEventListener('drop', (event) => {
      if (draggedIndex === null || draggedIndex === index) return;
      event.preventDefault();
      const from = draggedIndex;
      const target = index + (side(event) === 'after' ? 1 : 0);
      const to = target > from ? target - 1 : target;
      draggedIndex = null;
      clearDropTarget();
      if (from === to) return;
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      commit();
      rebuild();
    });
  }

  function rebuild() {
    const chips = items.map((tag, i) => {
      const rm = el('button', { type: 'button', class: 'ed-tag-rm', 'aria-label': '\u5220\u9664\u6807\u7b7e ' + tag.name }, '\u00d7');
      rm.addEventListener('click', () => { items.splice(i, 1); commit(); rebuild(); });

      const handle = el('span', { class: 'ed-tag-name', draggable: items.length > 1 ? 'true' : 'false', title: '拖动调整标签顺序' }, tag.name);
      if (tag.type === 'range') {
        const valIn = el('input', { type: 'number', class: 'ed-tag-val', placeholder: '\u503c', value: tag.value ?? '', 'aria-label': '\u6570\u503c' });
        valIn.addEventListener('input', () => { tag.value = valIn.value === '' ? null : Number(valIn.value); commit(); });
        const unitIn = el('input', { class: 'ed-tag-unit', placeholder: '\u5355\u4f4d', value: tag.unit || '', 'aria-label': '\u5355\u4f4d' });
        unitIn.addEventListener('input', () => { tag.unit = unitIn.value; commit(); });
        const chip = el('span', { class: 'ed-tag range' }, handle, valIn, unitIn, rm);
        enableReordering(chip, handle, i);
        return chip;
      }

      const chip = el('span', { class: 'ed-tag' }, handle, rm);
      enableReordering(chip, handle, i);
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
async function fetchSubmissions(options = {}, id = '') {
  const query = id ? `?id=${encodeURIComponent(id)}` : '';
  const response = await fetch('/editor/submissions.node.js' + query, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000), ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function setSubmissions({ submissions, ownedPaths }) {
  state.submissions = submissions;
  state.ownedPaths = new Set(ownedPaths);
}

function refreshButton(label) {
  return el('button', { class: 'icon-btn ed-refresh', type: 'button', 'aria-label': label },
    svg('<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4v5h-5M4 20v-5h5"/><path d="M19.3 8a8 8 0 0 0-13.8-1.1M4.7 16a8 8 0 0 0 13.8 1.1"/></svg>'));
}

function viewSubmissions() {
  const panel = el('div', {});
  const refresh = refreshButton('刷新我的投稿');
  const list = el('div', { class: 'ed-list' });
  const labels = { pending: '待审核', publishing: '发布中', approved: '已批准', rejected: '已驳回', conflict: '版本冲突' };
  async function refreshList() {
    refresh.disabled = true;
    list.textContent = '正在读取稿件…';
    try {
      const data = await fetchSubmissions();
      if (!list.isConnected) return;
      setSubmissions(data);
      const rows = state.submissions.map(item => {
        const status = el('p', {}, `${labels[item.status] || item.status} · ${item.createdAt.slice(0, 10)}`);
        const open = el('button', { type: 'button', class: 'btn btn-sm btn-quiet' },
          item.status === 'rejected' || item.status === 'conflict' ? '打开并修改' : '查看稿件');
        open.addEventListener('click', async () => {
          open.disabled = true;
          try {
            const { submission } = await fetchSubmissions({}, item.id);
            if (!open.isConnected) return;
            const path = 'docs/' + item.path;
            const entry = JSON.parse(submission.content);
            const editable = ['rejected', 'conflict'].includes(submission.status);
            let sha = item.baseSha;
            let targetPath = path;
            if (editable) {
              const response = await fetch(`/editor/read.node.js?path=${encodeURIComponent(item.path)}`, { cache: 'no-store' });
              const data = await response.json().catch(() => ({}));
              if (response.ok) {
                if (sha !== data.sha && !confirm('这份稿件基于旧版本。是否载入稿件，并在核对新版本后重新提交？')) return;
                sha = data.sha;
              } else if (response.status === 403 && !sha) {
                const id = newId();
                targetPath = item.path.startsWith('content/experience/')
                  ? `docs/content/experience/${item.path.split('/')[2]}/${id}.json`
                  : `docs/${item.path.split('/').slice(0, -1).join('/')}/${id}.json`;
                sha = '';
              } else if (response.status !== 404) throw new Error(data.error || `HTTP ${response.status}`);
            }
            if (open.isConnected) navigate({ view: 'edit', filePath: targetPath, fileSha: sha, isNew: !sha, entry,
              _tpl: null, readonly: !editable, dirty: editable, returnView: 'submissions' });
          } catch (error) { status.textContent = `稿件读取失败：${error.message}`; }
          finally { open.disabled = false; }
        });
        return el('div', { class: 'ed-item ed-submission' }, el('div', {}, el('h3', {}, item.title), status,
          item.reviewNote ? el('p', {}, item.reviewNote) : null), open);
      });
      list.replaceChildren(...(rows.length ? rows : [el('p', { class: 'ed-empty' }, '暂无投稿记录。')]));
    } catch (error) { list.textContent = `稿件读取失败：${error.message}`; }
    finally { refresh.disabled = false; }
  }
  refresh.addEventListener('click', refreshList);
  panel.append(el('div', { class: 'ed-head' }, el('h2', {}, '我的投稿'), el('span', { class: 'spacer' }), refresh), list);
  refreshList();
  return panel;
}

function viewList() {
  const cats = state.taxonomy?.categories || [];
  const idx = state.index || {};
  const { experience: expItems, projects: projItems, resources: resItems } = idx;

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

  const refresh = refreshButton('刷新文章列表');
  const refreshError = el('p', { class: 'ed-status err', role: 'alert', hidden: true });
  refresh.addEventListener('click', async () => {
    refresh.disabled = true;
    refreshError.hidden = true;
    try {
      const [indexData, memberData] = await Promise.all([
        fetchEditorIndex(),
        editorIsAdmin ? null : fetchSubmissions(),
      ]);
      if (!refresh.isConnected) return;
      setEditorIndex(indexData);
      if (memberData) setSubmissions(memberData);
      render();
      $('.ed-refresh')?.focus({ preventScroll: true });
    } catch (error) {
      refreshError.textContent = `刷新失败：${error.message}`;
      refreshError.hidden = false;
    } finally { refresh.disabled = false; }
  });

  return el('div', {},
    el('div', { class: 'ed-head' },
      el('h2', {}, CONTENT_SECTIONS[state.category]),
      el('span', { class: 'spacer' }),
      refresh,
      markdownImportControl((draft) => openNew(state.category === 'experience' ? cats[0] : null, draft)),
      el('button', { class: 'btn btn-sm', type: 'button', onclick() { openNew(state.category === 'experience' ? cats[0] : null); } }, '\u65b0\u5efa')),
    refreshError, content);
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
  const editable = editorIsAdmin || state.ownedPaths.has(item.path);
  const errorMessage = el('span', { class: 'ed-status err', role: 'alert' });
  const a = el('a', { href: '#', class: 'ed-item' },
    el('span', { class: 'no' }, String(item.no || name.slice(-3))),
    el('div', {}, el('h3', {}, item.title || name), el('p', {}, desc), errorMessage),
    meta);
  a.addEventListener('click', async (event) => {
    event.preventDefault();
    if (a.getAttribute('aria-busy') === 'true') return;
    a.setAttribute('aria-busy', 'true');
    errorMessage.textContent = '';
    try {
      let entry, sha;
      if (editorIsAdmin) {
        await ensureToken();
        const file = await ghReadFile(path);
        entry = JSON.parse(file.text);
        sha = file.sha;
      } else {
        const endpoint = editable ? '/editor/read.node.js' : '/content.node.js';
        const response = await fetch(`${endpoint}?path=${encodeURIComponent(item.path)}`, {
          credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
        entry = editable ? data.entry : data;
        sha = editable ? data.sha : null;
      }
      if (a.isConnected) navigate({ view: 'edit', filePath: path, fileSha: sha, isNew: false, entry, readonly: !editable });
    } catch (error) {
      if (a.isConnected) errorMessage.textContent = `读取失败：${error.message}`;
    } finally { a.removeAttribute('aria-busy'); }
  });
  return a;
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
  return el('span', { class: 'file-control ed-import' }, button, picker, status);
}

// Template definitions
const TEMPLATES = {
  experience: {
    label: '\u7ecf\u9a8c\u5206\u4eab',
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
    entry = { title: '', summary: '', category: catId, experienceType: 'selection', function: cat?.functions?.[0]?.id ?? '', tags: [], evidence: 'none', body: '', links: [], author: '', date: dateLocal() };
  } else if (tpl === 'projects') {
    filePath = `docs/content/projects/${id}.json`;
    entry = { title: '', summary: '', season: '', area: '', status: '\u7ef4\u62a4\u4e2d', reuse: '', tags: [], docs: '', repository: '', body: '', date: dateLocal() };
  } else {
    filePath = `docs/content/resources/${id}.json`;
    entry = { title: '', area: '', kind: '', publisher: '', summary: '', url: '', tags: [], body: '', date: dateLocal() };
  }
  if (draft) Object.assign(entry, draft);
  if (!editorIsAdmin) entry.author = editorUser.name || editorUser.username;
  navigate({ view: 'edit', filePath, fileSha: null, isNew: true, entry, dirty: true, _tpl: tpl });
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
  if (state.readonly) {
    const links = [['资料链接', e.url], ['项目文档', e.docs], ['代码仓库', e.repository],
      ...(Array.isArray(e.links) ? e.links.map(link => [link?.label || '相关链接', link?.url]) : [])];
    const actions = links.flatMap(([label, value]) => {
      const href = safeHttps(value);
      return href ? [el('a', { class: 'btn btn-quiet btn-sm', href, target: '_blank', rel: 'noopener' }, label)] : [];
    });
    return el('div', {}, el('div', { class: 'ed-head' },
      el('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => navigate({ view: state.returnView }) },
        state.returnView === 'submissions' ? '返回我的投稿' : '← 返回'),
      el('h2', {}, e.title)), el('div', { class: 'ed-panel' }, e.summary ? el('p', {}, e.summary) : null,
      e.body ? el('pre', { class: 'ed-submission-body' }, e.body) : null,
      actions.length ? el('div', { class: 'ed-actions' }, actions) : null));
  }
  const cat = catById(e.category || state.filePath?.split('/').slice(-2, -1)[0]);
  const isSample = !!e.sample;
  const statusEl = el('span', { class: 'ed-status', id: 'save-status' });

  function setBusy(busy) {
    state.saving = saveBtn.disabled = delBtn.disabled = busy;
    form.inert = busy;
  }

  async function doSave() {
    if (state.saving || state.submitted) return;
    setBusy(true);
    try {
      statusEl.textContent = '\u4fdd\u5b58\u4e2d\u2026'; statusEl.className = 'ed-status';
      if (!e.title?.trim()) throw new Error('请填写标题。');
      if (type === 'resource' && !validHttps(e.url)) throw new Error('请填写有效的 HTTPS 资料链接。');
      e.body = _vditor ? _vditor.getValue() : fallback.value;
      const content = JSON.stringify(e, null, 2);
      const title = e.title?.slice(0, 60) || '\u65e0\u6807\u9898';
      if (editorIsAdmin) {
        await ensureToken();
        const msg = state.fileSha ? `update: ${title}` : `add: ${title}`;
        const result = await ghWriteFile(state.filePath, content, state.fileSha, msg);
        state.fileSha = result.content.sha;
        state.isNew = false;
        state.dirty = false;
        statusEl.textContent = '\u5df2\u4fdd\u5b58'; statusEl.className = 'ed-status ok';
      } else {
        await fetchSubmissions({ method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: state.filePath.slice(5), entry: e, baseSha: state.isNew ? '' : state.fileSha }) });
        state.dirty = false;
        state.submitted = true;
        statusEl.textContent = '已提交，请在「我的投稿」查看审核进度。'; statusEl.className = 'ed-status ok';
        saveBtn.disabled = true;
      }
      if (editorIsAdmin) {
        const section = type === 'resource' ? 'resources' : type;
        const path = state.filePath.slice(5);
        const rows = state.index[section];
        const position = rows.findIndex((item) => item.path === path);
        const item = { ...rows[position], ...e, path, id: path.split('/').at(-1).slice(0, -5) };
        if (position === -1) rows.unshift(item);
        else rows[position] = item;
        if (!delBtn.isConnected && !state.isNew) wrap.append(el('div', { class: 'ed-actions' }, delBtn));
        state.files = [...new Set([...state.files, state.filePath])];
        setTimeout(() => { if (statusEl.textContent === '\u5df2\u4fdd\u5b58') statusEl.textContent = ''; }, 3000);
      }
    } catch (err) {
      statusEl.textContent = '\u4fdd\u5b58\u5931\u8d25\uff1a' + err.message; statusEl.className = 'ed-status err';
    }
    finally {
      setBusy(false);
      if (state.submitted) saveBtn.disabled = form.inert = true;
    }
  }

  // Delete handler
  async function doDelete() {
    if (state.saving) return;
    if (!editorIsAdmin) return;
    if (state.isNew) { navigate({ view: state.returnView }); return; }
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

  const saveBtn = el('button', { class: 'btn', type: 'button' }, editorIsAdmin ? '\u4fdd\u5b58' : '\u63d0\u4ea4\u5ba1\u6838');
  saveBtn.addEventListener('click', doSave);
  const backBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, '\u2190 \u8fd4\u56de');
  backBtn.addEventListener('click', () => {
    if (state.dirty && !confirm('\u6709\u672a\u4fdd\u5b58\u7684\u66f4\u6539\uff0c\u786e\u5b9a\u653e\u5f03\uff1f')) return;
    navigate({ view: state.returnView });
  });
  const delBtn = el('button', { class: 'btn btn-quiet', type: 'button', style: 'color:#c24a3a;margin-left:auto' }, '\u5220\u9664');
  delBtn.addEventListener('click', doDelete);

  // Template override: new entries can switch template
  const effectiveTpl = (state.isNew && state._tpl) || contentType(state.filePath);
  const type = effectiveTpl;

  // Show template switcher for new (unsaved) entries
  let tplSwitcherEl = null;
  if (state.isNew) {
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
    el('h2', {}, state.isNew ? '\u65b0\u5efa' : '\u7f16\u8f91'),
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

    const dateFields = [field('日期', input_({ type: 'date', style: 'max-width:180px' }, (e.date || '').slice(0, 10), (v) => { e.date = v ? new Date(v).toISOString() : ''; }))];
    if (editorIsAdmin) dateFields.push(field('置顶', (() => {
      const cb = el('input', { type: 'checkbox', ...(e.pinned ? { checked: '' } : {}), style: 'width:20px;height:20px;margin-top:4px' });
      cb.addEventListener('change', () => { e.pinned = cb.checked; state.dirty = true; });
      return cb;
    })()));
    formFields.push(
      field('标题', input_({ placeholder: '经验标题', maxlength: '100' }, e.title, (v) => { e.title = v; })),
      field('摘要', textarea_(2, e.summary, (v) => { e.summary = v; }), '一两句话概括核心结论'),
      field('经验类型', select_((state.taxonomy?.experienceTypes || []).map((item) => [item.id, item.name]), e.experienceType || 'selection', (v) => { e.experienceType = v; })),
      el('div', { class: 'ed-row' },
        field('分类', el('input', { class: 'input', value: cat ? `${cat.group} · ${cat.name}` : e.category || '', disabled: '', style: 'opacity:.7' })),
        field(cat?.functionLabel || '功能', select_(funcOptions, e.function, (v) => { e.function = v; }))),
      el('div', { class: 'ed-row' },
        field('验证方式', select_(evidenceOptions, e.evidence, (v) => { e.evidence = v; })),
        field('作者', input_({ placeholder: 'GitHub 用户名或姓名', maxlength: '40', ...(editorIsAdmin ? {} : { disabled: '' }) }, e.author, (v) => { e.author = v; }))),
      el('div', { class: 'ed-row' }, ...dateFields),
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

  if (editorIsAdmin && !state.isNew) {
    const foot = el('div', { class: 'ed-actions', style: 'margin-top:16px;max-width:900px' }, delBtn);
    wrap.append(foot);
  }

  requestAnimationFrame(async () => {
    if (!mount.isConnected) return;
    try {
      await mountVditor(mount, fallback, reportError, (value) => { e.body = value; state.dirty = true; }, editorIsAdmin);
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
function categoryCard(cat, onDelete, onDirty, directionOptions) {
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

    const directionSelect = el('select', { class: 'select' },
      ...directionOptions.map((item) => el('option', { value: item.id, ...(item.name === cat.group || item.id === cat.group ? { selected: '' } : {}) }, item.name)));
    directionSelect.addEventListener('change', () => {
      const direction = directionOptions.find((item) => item.id === directionSelect.value);
      cat.group = direction?.name || directionSelect.value;
      cat.direction = directionSelect.value;
      onDirty();
    });
    const directionRow = el('div', { class: 'tx-detail-row' },
      el('span', { class: 'tx-label' }, '经验方向：'), directionSelect);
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
      directionRow,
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

  const directions = idNameListEditor(taxo.directions ??= [], onDirty, '经验方向名');
  const addDirectionBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加经验方向');
  addDirectionBtn.addEventListener('click', () => { taxo.directions.push({ id: '', name: '' }); directions._refresh(); onDirty(); });

  const experienceTypes = idNameListEditor(taxo.experienceTypes ??= [], onDirty, '经验类型名');
  const addExperienceTypeBtn = el('button', { class: 'tx-add-sm', type: 'button' }, '+ 添加经验类型');
  addExperienceTypeBtn.addEventListener('click', () => { taxo.experienceTypes.push({ id: '', name: '' }); experienceTypes._refresh(); onDirty(); });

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
      }, onDirty, taxo.directions || [
        { id: 'mechanical', name: '机械' }, { id: 'control', name: '控制' },
        { id: 'hardware', name: '硬件' }, { id: 'vision', name: '视觉' },
      ])));
  };
  refreshCats();

  const addCatBtn = el('button', { class: 'btn btn-sm', type: 'button' }, '+ 新建分类');
  addCatBtn.addEventListener('click', () => {
    taxo.categories.push({ id: '', name: '', group: '机械', direction: 'mechanical', functionLabel: '功能', functions: [{ id: 'other', name: '其他' }], rangePresets: [] });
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
      for (const type of taxo.experienceTypes) { if (!type.id) type.id = toSlug(type.name); }
      for (const cat of taxo.categories) { if (!cat.direction) cat.direction = taxo.directions?.find((item) => item.name === cat.group)?.id || cat.group; }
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
      el('h2', {}, '分类与参数'),
      el('span', { class: 'spacer' }),
      statusEl, saveBtn,
      el('p', { class: 'hint' }, '保存后重新构建索引（约1分钟生效）')),
    el('div', { class: 'ed-panel', style: 'max-width:900px' },
      el('h3', { class: 'tx-section' }, '经验方向'),
      directions, addDirectionBtn,
      el('h3', { class: 'tx-section' }, '经验类型'),
      experienceTypes, addExperienceTypeBtn,
      el('h3', { class: 'tx-section' }, '机构分类'),
      catList, addCatBtn,
      el('h3', { class: 'tx-section' }, '验证方式'),
      evidenceList, addEvidBtn,
      el('h3', { class: 'tx-section' }, '项目状态'),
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

const CONTENT_SECTIONS = { experience: '经验分享', projects: '项目记录', resources: '资料推荐' };

function workspaceNav() {
  const sections = Object.entries(CONTENT_SECTIONS).map(([category, label]) =>
    el('button', { class: 'chip', type: 'button', 'aria-pressed': String(['list', 'edit'].includes(state.view) && state.category === category), onclick() {
      if (state.view === 'list' && state.category === category) return;
      if (state.dirty && !confirm('有未保存的更改，确定放弃？')) return;
      navigate({ view: 'list', category });
    } }, label, el('span', { class: 'count' }, state.index[category].length)));
  const settings = editorIsAdmin ? el('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.view === 'settings') }, '分类与参数') : null;
  settings?.addEventListener('click', async () => {
    if (state.view === 'settings' || state.saving) return;
    if (state.dirty && !confirm('有未保存的更改，确定放弃？')) return;
    settings.disabled = true;
    try {
      await ensureToken();
      const { text, sha } = await ghReadFile('docs/content/taxonomy.json');
      if (settings.isConnected) navigate({ view: 'settings', taxonomy: JSON.parse(text), taxonomySha: sha });
    } catch (error) {
      if (settings.isConnected) alert(`读取分类失败：${error.message}`);
    } finally {
      settings.disabled = false;
    }
  });
  const submissions = editorIsAdmin ? null : el('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.view === 'submissions'), onclick() {
    if (state.view === 'submissions' || (state.dirty && !confirm('有未保存的更改，确定放弃？'))) return;
    navigate({ view: 'submissions' });
  } }, '我的投稿');
  return el('nav', { class: 'chips ed-nav', 'aria-label': '写作后台导航' }, sections, settings, submissions);
}

function render() {
  const app = document.getElementById('app');
  app.className = 'ed-shell';
  let mainContent;
  if (state.view === 'edit') mainContent = viewEdit();
  else if (state.view === 'submissions') mainContent = viewSubmissions();
  else if (state.view === 'settings') mainContent = viewSiteSettings();
  else mainContent = viewList();
  app.replaceChildren(workspaceNav(), mainContent);
}

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const app = document.getElementById('app');
  try {
    initShell('editor');
    // Use the same fresh site response that supplies the shared header. Editor
    // permissions must never come from cached identity or failed JSON requests.
    const site = await loadSite();
    if (!site.repo || typeof site.oauth !== 'boolean') {
      throw new Error('无法读取站点配置，请稍后重试。');
    }
    if (!site.admin && !site.user) {
      location.href = '/login.html?next=%2Feditor%2F';
      return;
    }
    editorIsAdmin = Boolean(site.admin);
    $('.editor-admin-link').hidden = !editorIsAdmin;
    if (!editorIsAdmin && site.user.mustChangePassword) {
      location.replace('/account/password.html?next=%2Feditor%2F');
      return;
    }
    editorUser = site.user || { username: site.admin.login, name: site.admin.name || site.admin.login };
    _repo = site.repo;
    _branch = site.branch || 'main';
    localPreview = site.localPreview === true && ['localhost', '127.0.0.1'].includes(location.hostname);
    if (editorIsAdmin && !localPreview) loadToken();

    app.querySelector('.ed-load-msg').textContent = '正在载入索引…';
    const [indexData, memberData] = await Promise.all([
      fetchEditorIndex(),
      editorIsAdmin ? null : fetchSubmissions(),
    ]);
    setEditorIndex(indexData);
    if (memberData) setSubmissions(memberData);
    render();
  } catch (error) {
    app.replaceChildren(el('div', { class: 'ed-empty' },
      el('p', { role: 'alert' }, error.message || '初始化失败'),
      el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, '重试')));
  }
}

async function fetchEditorIndex() {
  const response = await fetch('/data/index.node.js', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    const message = response.status === 401 ? '登录已失效，请重新登录。' :
      `索引读取失败（HTTP ${response.status}），请稍后重试。`;
    throw new Error(message);
  }
  const indexData = await response.json();
  if (!indexData.taxonomy || !['experience', 'projects', 'resources'].every(section => Array.isArray(indexData[section]))) {
    throw new Error('索引格式不正确，请稍后重试。');
  }
  return indexData;
}

function setEditorIndex(indexData) {
  state.index = indexData;
  state.taxonomy = indexData.taxonomy;

  state.files = ['experience', 'projects', 'resources'].flatMap(section => indexData[section].map(item => 'docs/' + item.path));
}

init();
