// Shared data access and DOM helpers.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** el('a', { class: 'x', href: '…', dataset: { id } }, 'text', node) */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style') node.style.cssText = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function svg(markup) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
}

export const icons = {
  chevron: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  refresh: '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4v5h-5M4 20v-5h5"/><path d="M19.3 8a8 8 0 0 0-13.8-1.1M4.7 16a8 8 0 0 0 13.8 1.1"/></svg>',
  search: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
  moon: '<svg class="i-moon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20.5 14A8.8 8.8 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/></svg>',
  sun: '<svg class="i-sun" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5m0 15V22M2 12h2.5m15 0H22M4.9 4.9l1.8 1.8m10.6 10.6 1.8 1.8m0-14.2-1.8 1.8M6.7 17.3l-1.8 1.8"/></svg>',
  pen: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
  list: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 3.5h12M2 8h12M2 12.5h12"/></svg>',
  grid: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="4.5" height="4.5" rx="1"/><rect x="9.5" y="2" width="4.5" height="4.5" rx="1"/><rect x="2" y="9.5" width="4.5" height="4.5" rx="1"/><rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1"/></svg>',
};

export async function refreshSite() {
  const response = await fetch('/site.node.js',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('无法更新账号状态');
  return response.json();
}

export function categoryToggle(label, panel, opened, key) {
  const button = el('button', { type:'button', class:'cat-expand', 'aria-controls':panel.id || null }, svg(icons.chevron));
  function sync(open) {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', (open ? '收起' : '展开') + label);
  }
  sync(!panel.hidden);
  let motion;
  button.onclick = () => {
    const open = !opened.has(key);
    if (open) opened.add(key);
    else opened.delete(key);
    sync(open);
    const start = panel.getBoundingClientRect().height;
    motion?.cancel();
    panel.inert = !open;
    if (reducedMotion.matches || !panel.animate) { panel.hidden = !open; return; }
    panel.hidden = false;

    motion = panel.animate([
      {height:start+'px',opacity:open ? .35 : 1},
      {height:open ? panel.scrollHeight+'px' : '0px',opacity:open ? 1 : 0}
    ],{duration:open ? 260 : 180,easing:'cubic-bezier(.22,.72,.23,1)'});
    motion.onfinish = () => { if (!opened.has(key)) panel.hidden = true; };
  };
  return button;
}

export function pageRefresh(onRefresh) {
  const button = el('button',{class:'icon-btn page-refresh',type:'button',title:'刷新当前页','aria-label':'刷新当前页'},svg(icons.refresh));
  let timeout;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy','true');
    let message;
    try { sessionStorage.removeItem('rfn.site'); } catch { /* storage is optional */ }
    try {
      const [result] = await Promise.all([onRefresh(),new Promise(resolve=>setTimeout(resolve,360))]);
      message = result;
    }
    catch (err) { message = '刷新失败，' + err.message; }
    finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
    if (message) {
      clearTimeout(timeout);
      $('.refresh-status')?.remove();
      const status = el('div',{class:'refresh-status',role:'status'},message);
      document.body.append(status);
      timeout = setTimeout(()=>status.remove(),3500);
    }
  };
  return button;
}

export function readPreference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function savePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* still usable without storage */ }
}

let indexPromise;
export async function refreshIndex() {
  const fresh = await requestIndex();
  indexPromise = Promise.resolve(fresh);
  document.dispatchEvent(new Event('archive-updated'));
  return fresh;
}

export function loadIndex() {
  indexPromise ||= requestIndex(window.__rfnIndexRequest).catch(error => {
    indexPromise = null;
    throw error;
  });
  window.__rfnIndexRequest = null;
  return indexPromise;
}

function requestIndex(preload) {
  return (preload || fetch('/data/index.node.js', {
    cache:'no-store', signal:AbortSignal.timeout(15000)
  }))
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((index) => {
      if (!Array.isArray(index.experience) || !index.taxonomy) throw new TypeError('索引格式不正确');
      // Stable display numbers: order of publication, oldest = 1.
      [...index.experience].sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id))
        .forEach((entry, i) => { entry.no = i + 1; });
      index.byId = new Map([...index.experience, ...index.projects].map((entry) => [entry.id, entry]));
      return index;
    });
}

let sitePromise;
export function loadSite() {
  if (sitePromise) return sitePromise;
  if (window.__rfnSiteData) return Promise.resolve(window.__rfnSiteData);
  try {
    const workspace = ['admin','editor'].includes(document.body.dataset.page);
    const cached = !workspace && JSON.parse(sessionStorage.getItem('rfn.site') || 'null');
    if (cached?.d && (cached.d.user || cached.d.admin) && Date.now() - cached.t < 60_000) {
      window.__rfnSiteData = cached.d;
      return Promise.resolve(cached.d);
    }
  } catch { /* storage is optional */ }
  sitePromise = window.__rfnSitePromise || fetch('/site.node.js', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(12000) })
    .then((r) => (r.ok ? r.json() : {}))
    .then((site) => {
      window.__rfnSiteData = site;
      if (site.user || site.admin) {
        try { sessionStorage.setItem('rfn.site', JSON.stringify({ d: site, t: Date.now() })); } catch { /* storage is optional */ }
      }
      return site;
    }).catch((error) => ({ __error: error.name === 'TimeoutError' ? '请求超时' : error.message || '网络错误' }));
  window.__rfnSitePromise = sitePromise;
  return sitePromise;
}

export const loadError = '档案读取失败。请刷新重试；本地预览请运行 node tools/serve.mjs。';

// ---- taxonomy helpers ----
export function category(index, id) {
  return index.taxonomy.categories.find((item) => item.id === id);
}
export function groups(taxonomy) {
  const map = new Map();
  for (const item of taxonomy.categories) {
    if (!map.has(item.group)) map.set(item.group, []);
    map.get(item.group).push(item);
  }
  return [...map].map(([name, categories]) => ({ name, categories }));
}
export function functionName(index, entry) {
  return category(index, entry.category)?.functions.find((fn) => fn.id === entry.function)?.name || '';
}
export function evidenceName(index, id) {
  return index.taxonomy.evidence.find((item) => item.id === id)?.name || '未验证';
}
export function evidenceBadge(index, entry) {
  if (entry.evidence === '' && !entry.sample) return null;
  if (entry.sample) return el('span', { class: 'badge', 'data-level': 'sample', title: '演示数据，不代表实测' }, '示例');
  return el('span', { class: 'badge', 'data-level': entry.evidence }, evidenceName(index, entry.evidence));
}
export function metricText(value) {
  return Number.isInteger(value) ? String(value) : String(+value.toFixed(4));
}
/** Range-filterable tag definitions, keyed by lower-case name. */
export function rangeTagMap(index) {
  index.rangeTagMap ||= new Map((index.rangeTags || []).map((tag) => [tag.key, tag]));
  return index.rangeTagMap;
}
/** [{ tag, value }] for the numeric tags an entry has values for, in the entry's tag order. */
export function rangeValues(index, entry) {
  const map = rangeTagMap(index);
  return entry.tags.map((name) => name.toLowerCase())
    .filter((key) => typeof entry.values?.[key] === 'number' && map.has(key))
    .map((key) => ({ tag: map.get(key), value: entry.values[key] }));
}

// ---- formatting & urls ----
export function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
}
export const pad = (n) => String(n).padStart(2, '0');

export function recordUrl(id, back) {
  const params = new URLSearchParams({ id });
  if (back) params.set('back', back);
  return `/record.html?${params}`;
}
export function editUrl(entry) {
  const collection = entry.category ? `experience-${entry.category}` : 'projects';
  return `/editor/#/collections/${collection}/entries/${encodeURIComponent(entry.id)}`;
}
export function safeHttps(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

export function terms(query) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
/** Text with <mark> around each search term. */
export function highlight(text, words) {
  const fragment = document.createDocumentFragment();
  if (!words.length || !text) { fragment.append(text || ''); return fragment; }
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = String(text).split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  parts.forEach((part, i) => fragment.append(i % 2 ? el('mark', {}, part) : part));
  return fragment;
}
