import { $, el, category as findCategory, groups, loadIndex, loadError, evidenceName, terms, reducedMotion } from '../core.js';
import { initShell } from '../shell.js';
import { entryRow } from '../entries.js';

initShell('experience');

const decimal = /^-?(?:\d+\.?\d*|\.\d+)$/;
let index;
let state;
let scopeKey = '';
let debounce;

// ---------- URL <-> state ----------
function parse(search) {
  const params = new URLSearchParams(search);
  const cat = findCategory(index, params.get('category'));
  let group = cat?.group || params.get('group') || null;
  if (!group && params.get('direction')) group = findCategory(index, params.get('direction'))?.group || null; // legacy links
  if (group && !index.taxonomy.categories.some((item) => item.group === group)) group = null;
  const ranges = {};
  for (const metric of cat?.metrics || []) {
    const min = params.get(`${metric.key}Min`)?.trim() || '';
    const max = params.get(`${metric.key}Max`)?.trim() || '';
    if (min || max) ranges[metric.key] = { min, max };
  }
  return {
    category: cat?.id || null,
    group,
    q: params.get('q')?.slice(0, 80) || '',
    function: cat?.functions.some((fn) => fn.id === params.get('function')) ? params.get('function') : '',
    evidence: index.taxonomy.evidence.some((item) => item.id === params.get('evidence')) ? params.get('evidence') : '',
    tags: [...new Set(params.getAll('tag').map((tag) => tag.trim().slice(0, 64)).filter(Boolean))],
    ranges,
  };
}

function serialize(s) {
  const params = new URLSearchParams();
  if (s.category) params.set('category', s.category);
  else if (s.group) params.set('group', s.group);
  if (s.function) params.set('function', s.function);
  for (const tag of s.tags) params.append('tag', tag);
  if (s.evidence) params.set('evidence', s.evidence);
  for (const [key, { min, max }] of Object.entries(s.ranges)) {
    if (min) params.set(`${key}Min`, min);
    if (max) params.set(`${key}Max`, max);
  }
  if (s.q) params.set('q', s.q);
  return params.toString();
}

function commit(push = false) {
  const query = serialize(state);
  const url = `./experience.html${query ? `?${query}` : ''}`;
  history[push ? 'pushState' : 'replaceState'](null, '', url);
  render();
}

// ---------- filtering ----------
const scoped = () => index.experience.filter((entry) => (state.category ? entry.category === state.category
  : !state.group || findCategory(index, entry.category)?.group === state.group));

function rangeProblem() {
  const cat = findCategory(index, state.category);
  for (const metric of cat?.metrics || []) {
    const range = state.ranges[metric.key];
    if (!range) continue;
    for (const raw of [range.min, range.max]) if (raw && !decimal.test(raw)) return `${metric.name}请输入数字。`;
    if (range.min && range.max && Number(range.min) > Number(range.max)) return `${metric.name}的最小值大于最大值。`;
  }
  return '';
}

function matches(entry, words) {
  if (state.function && entry.function !== state.function) return false;
  if (state.evidence && entry.evidence !== state.evidence) return false;
  const tags = entry.tags.map((tag) => tag.toLowerCase());
  if (!state.tags.every((tag) => tags.includes(tag.toLowerCase()))) return false;
  for (const [key, { min, max }] of Object.entries(state.ranges)) {
    const value = entry.metrics?.[key];
    if ((min || max) && typeof value !== 'number') return false;
    if (min && value < Number(min)) return false;
    if (max && value > Number(max)) return false;
  }
  if (words.length) {
    const hay = [entry.title, entry.summary, entry.author, entry.text, ...entry.tags].join(' ').toLowerCase();
    if (!words.every((word) => hay.includes(word))) return false;
  }
  return true;
}

// ---------- filter panel ----------
function chipGroup(title, options, isOn, toggle) {
  const buttons = options.map(({ value, label, count }) => {
    const button = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(isOn(value)), dataset: { value } },
      label, count != null ? el('span', { class: 'count' }, count) : null);
    button.addEventListener('click', () => { toggle(value); commit(); });
    return button;
  });
  const group = el('div', { class: 'filter-group' }, el('h2', {}, title), el('div', { class: 'chips' }, buttons));
  group.sync = () => buttons.forEach((button) => button.setAttribute('aria-pressed', String(isOn(button.dataset.value))));
  return group;
}

function navigate(next) {
  state = { ...next, q: state.q, function: '', evidence: '', tags: [], ranges: {} };
  const update = () => { commit(true); scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }); };
  if (document.startViewTransition && !reducedMotion.matches) document.startViewTransition(update);
  else update();
}

function categoryNav() {
  const counts = (predicate) => index.experience.filter(predicate).length;
  const link = (label, target, count, current) => {
    const params = target.category ? `category=${encodeURIComponent(target.category)}` : (target.group ? `group=${encodeURIComponent(target.group)}` : '');
    const a = el('a', { href: `./experience.html${params ? `?${params}` : ''}`, 'aria-current': current ? 'page' : null }, el('span', {}, label), el('span', { class: 'count' }, count));
    a.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      navigate({ category: target.category || null, group: target.group || null });
    });
    return a;
  };
  const items = [link('全部经验', {}, index.experience.length, !state.category && !state.group)];
  for (const group of groups(index.taxonomy)) {
    items.push(el('p', { class: 'group-label' }, group.name));
    if (group.categories.length > 1) {
      items.push(link(`全部${group.name}`, { group: group.name }, counts((e) => findCategory(index, e.category)?.group === group.name), !state.category && state.group === group.name));
    }
    for (const cat of group.categories) items.push(link(cat.name, { category: cat.id }, counts((e) => e.category === cat.id), state.category === cat.id));
  }
  return el('div', { class: 'filter-group' }, el('h2', {}, '分类'), el('nav', { class: 'cat-nav', 'aria-label': '经验分类' }, items));
}

function rangeGroup(cat) {
  const rows = cat.metrics.map((metric) => {
    const inputs = ['min', 'max'].map((end) => {
      const input = el('input', {
        class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off',
        placeholder: end === 'min' ? '最小' : '最大', value: state.ranges[metric.key]?.[end] || '',
        'aria-label': `${metric.name}${end === 'min' ? '最小值' : '最大值'}（${metric.unit}）`, dataset: { key: metric.key, end },
      });
      input.addEventListener('input', () => {
        const range = state.ranges[metric.key] || { min: '', max: '' };
        range[end] = input.value.trim();
        if (range.min || range.max) state.ranges[metric.key] = range;
        else delete state.ranges[metric.key];
        clearTimeout(debounce);
        debounce = setTimeout(() => commit(), 220);
      });
      return input;
    });
    return el('div', { class: 'range' },
      el('div', { class: 'range-label' }, el('span', {}, metric.name), el('span', {}, metric.unit)),
      el('div', { class: 'range-inputs' }, inputs[0], el('i', { 'aria-hidden': 'true' }, '–'), inputs[1]));
  });
  return el('div', { class: 'filter-group' }, el('h2', {}, '数值区间'), ...rows,
    el('p', { class: 'hint' }, '区间包含边界，可只填一端。启用后，没有填写该数值的经验不会出现。'),
    el('p', { class: 'filter-error', id: 'range-error', role: 'alert' }));
}

let syncers = [];
function buildFilters() {
  const cat = findCategory(index, state.category);
  const body = $('#filter-body');
  const keyword = el('input', { class: 'input', type: 'search', placeholder: '型号、方法或关键词', value: state.q, 'aria-label': '在经验中搜索' });
  keyword.addEventListener('input', () => {
    state.q = keyword.value.trim();
    clearTimeout(debounce);
    debounce = setTimeout(() => commit(), 160);
  });
  const parts = [el('div', { class: 'filter-group' }, el('h2', {}, '关键词'), keyword), categoryNav()];
  syncers = [];
  if (cat) {
    const fnCounts = (id) => scoped().filter((entry) => entry.function === id).length;
    const fn = chipGroup(cat.functionLabel || '功能', cat.functions.map((item) => ({ value: item.id, label: item.name, count: fnCounts(item.id) })),
      (value) => state.function === value, (value) => { state.function = state.function === value ? '' : value; });
    parts.push(fn);
    syncers.push(fn.sync);
  }
  const tagCounts = new Map();
  for (const entry of scoped()) for (const tag of entry.tags) {
    const key = tag.toLowerCase();
    const item = tagCounts.get(key) || { label: tag, count: 0 };
    item.count++;
    tagCounts.set(key, item);
  }
  for (const tag of state.tags) if (!tagCounts.has(tag.toLowerCase())) tagCounts.set(tag.toLowerCase(), { label: tag, count: 0 });
  const tagOptions = [...tagCounts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN')).slice(0, 30)
    .map(({ label, count }) => ({ value: label, label, count }));
  if (tagOptions.length) {
    const lower = (value) => value.toLowerCase();
    const tags = chipGroup('标签（可多选）', tagOptions, (value) => state.tags.some((tag) => lower(tag) === lower(value)), (value) => {
      state.tags = state.tags.some((tag) => lower(tag) === lower(value)) ? state.tags.filter((tag) => lower(tag) !== lower(value)) : [...state.tags, value];
    });
    parts.push(tags);
    syncers.push(tags.sync);
  }
  const evidence = chipGroup('验证程度', index.taxonomy.evidence.map((item) => ({ value: item.id, label: item.name })),
    (value) => state.evidence === value, (value) => { state.evidence = state.evidence === value ? '' : value; });
  parts.push(evidence);
  syncers.push(evidence.sync);
  if (cat?.metrics?.length) parts.push(rangeGroup(cat));
  body.replaceChildren(...parts);
}

function syncRangeInputs() {
  for (const input of document.querySelectorAll('#filter-body .range input')) {
    if (input === document.activeElement) continue;
    input.value = state.ranges[input.dataset.key]?.[input.dataset.end] || '';
  }
}

// ---------- results ----------
function activePills() {
  const cat = findCategory(index, state.category);
  const pills = [];
  const pill = (label, remove) => {
    const button = el('button', { type: 'button', 'aria-label': `移除条件：${label}` }, label);
    button.addEventListener('click', () => { remove(); commit(); syncRangeInputs(); if (remove.keyword) $('#filter-body input[type=search]').value = ''; });
    pills.push(button);
  };
  if (state.q) { const remove = () => { state.q = ''; }; remove.keyword = true; pill(`“${state.q}”`, remove); }
  if (state.function) pill(cat.functions.find((fn) => fn.id === state.function).name, () => { state.function = ''; });
  for (const tag of state.tags) pill(`#${tag}`, () => { state.tags = state.tags.filter((t) => t !== tag); });
  if (state.evidence) pill(evidenceName(index, state.evidence), () => { state.evidence = ''; });
  for (const [key, { min, max }] of Object.entries(state.ranges)) {
    const metric = cat?.metrics.find((m) => m.key === key);
    if (metric) pill(`${metric.name} ${min || '…'} – ${max || '…'} ${metric.unit}`, () => { delete state.ranges[key]; });
  }
  if (pills.length > 1) {
    const clear = el('button', { type: 'button', class: 'clear' }, '清除全部');
    clear.addEventListener('click', () => { state = { ...state, q: '', function: '', evidence: '', tags: [], ranges: {} }; commit(); buildFilters(); });
    pills.push(clear);
  }
  return pills;
}

function render() {
  const cat = findCategory(index, state.category);
  const key = `${state.category}|${state.group}`;
  if (key !== scopeKey) { scopeKey = key; buildFilters(); }
  else syncers.forEach((sync) => sync());

  const title = cat ? cat.name : (state.group || '选型经验');
  $('#page-title').textContent = title;
  $('#scope-kicker').lastChild.textContent = cat ? ` 选型经验 · ${cat.group}` : ' 选型经验';
  document.title = `${title === '选型经验' ? title : `${title} · 选型经验`} · 机你太美`;
  $('#write-link').href = cat ? `./admin/#/collections/experience-${cat.id}/new` : './admin/';

  const problem = rangeProblem();
  const error = $('#range-error');
  if (error) error.textContent = problem;
  const words = terms(state.q);
  const pool = scoped();
  const list = problem ? [] : pool.filter((entry) => matches(entry, words));
  const back = serialize(state);
  const samples = list.filter((entry) => entry.sample).length;
  $('#results-count').replaceChildren(el('b', {}, list.length), ' 篇经验', samples ? ` · 其中 ${samples} 篇示例` : '');
  $('#active-filters').replaceChildren(...activePills());

  const results = $('#results');
  if (list.length) {
    results.replaceChildren(...list.map((entry) => entryRow(index, entry, { words, back, showCategory: !cat })));
    return;
  }
  const filtered = back !== serialize({ ...state, q: '', function: '', evidence: '', tags: [], ranges: {} });
  if (problem) results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, '区间无效'), problem));
  else if (filtered) {
    const reset = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top: 16px' }, '清除筛选条件');
    reset.addEventListener('click', () => { state = { ...state, q: '', function: '', evidence: '', tags: [], ranges: {} }; commit(); buildFilters(); });
    results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, '没有同时满足这些条件的经验'), '试试放宽区间，或去掉部分标签。', el('br'), reset));
  } else {
    results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, pool.length ? '没有经验' : '这个分类还没有经验'),
      '你可以写下第一篇。', el('br'), el('a', { class: 'btn btn-sm', href: $('#write-link').href, style: 'margin-top: 16px' }, '写一篇经验')));
  }
}

// ---------- boot ----------
const toggle = $('.filters-toggle');
toggle.addEventListener('click', () => {
  const open = $('#filters').dataset.open !== 'true';
  $('#filters').dataset.open = String(open);
  toggle.setAttribute('aria-expanded', String(open));
});

try {
  index = await loadIndex();
  state = parse(location.search);
  history.replaceState(null, '', `./experience.html${serialize(state) ? `?${serialize(state)}` : ''}`);
  render();
  addEventListener('popstate', () => { state = parse(location.search); scopeKey = ''; render(); });
} catch {
  $('#results-count').textContent = '';
  $('#results').replaceChildren(el('div', { class: 'state' }, el('strong', {}, '读取失败'), loadError));
}
