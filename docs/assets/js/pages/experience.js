import { $, el, category as findCategory, loadIndex, loadError, evidenceName, rangeTagMap, terms, reducedMotion } from '../core.js';
import { initShell } from '../shell.js?v=544ff4c';
import { entryRow } from '../entries.js';

import { counts as loadCounts } from '../reactions.js';

initShell('experience');

const decimal = /^-?(?:\d+\.?\d*|\.\d+)$/;
// Links shared before numeric tags existed used ?kvMin=…; map them onto the tags they became.
const legacyRanges = { torque: '输出轴持续扭矩', volume: '单套体积', weight: '单套重量', kv: 'kv' };
let index;
let state;
let scopeKey = '';
let debounce;
const lower = (value) => value.toLowerCase();
const hasTag = (tag) => state.tags.some((item) => lower(item) === lower(tag));

// ---------- URL <-> state ----------
// Ranges are written as range=<tag>~<min>~<max>; either end may be empty.
function parse(search) {
  const params = new URLSearchParams(search);
  const cat = findCategory(index, params.get('category'));
  const typeId = params.get('type') || '';
  const experienceType = index.taxonomy.experienceTypes?.some((item) => item.id === typeId) ? typeId : '';
  let group = cat?.group || params.get('group') || null;
  const direction = params.get('direction');
  if (!group && direction) group = index.taxonomy.directions.find(d => d.id === direction)?.name || findCategory(index,direction)?.group || null;
  if (group && !index.taxonomy.directions.some((item) => item.name === group)) group = null;
  const tags = [...new Set(params.getAll('tag').map((tag) => tag.trim().slice(0, 64)).filter(Boolean))];
  const map = rangeTagMap(index);
  const ranges = {};
  const addRange = (key, min, max) => {
    const tag = map.get(lower(key));
    if (!tag || (!min && !max)) return;
    ranges[tag.key] = { min, max };
    if (!tags.some((item) => lower(item) === tag.key)) tags.push(tag.name);
  };
  for (const raw of params.getAll('range')) {
    const parts = raw.split('~');
    if (parts.length < 3) continue;
    const max = parts.pop().trim();
    const min = parts.pop().trim();
    addRange(parts.join('~').trim(), min, max);
  }
  for (const [legacy, key] of Object.entries(legacyRanges)) {
    addRange(key, params.get(`${legacy}Min`)?.trim() || '', params.get(`${legacy}Max`)?.trim() || '');
  }
  return {
    category: cat?.id || null,
    group,
    experienceType,
    q: params.get('q')?.slice(0, 80) || '',
    function: cat?.functions.some((fn) => fn.id === params.get('function')) ? params.get('function') : '',
    evidence: index.taxonomy.evidence.some((item) => item.id === params.get('evidence')) ? params.get('evidence') : '',
    tags,
    ranges,
  };
}

function serialize(s) {
  const params = new URLSearchParams();
  if (s.experienceType) params.set('type', s.experienceType);
  if (s.category) params.set('category', s.category);
  else if (s.group) params.set('group', s.group);
  if (s.function) params.set('function', s.function);
  for (const tag of s.tags) params.append('tag', tag);
  if (s.evidence) params.set('evidence', s.evidence);
  for (const [key, { min, max }] of Object.entries(s.ranges)) {
    if (min || max) params.append('range', `${rangeTagMap(index).get(key)?.name || key}~${min}~${max}`);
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
const scoped = () => index.experience.filter((entry) => {
  if (state.experienceType && entry.experienceType !== state.experienceType) return false;
  return state.category ? entry.category === state.category
    : !state.group || (entry.directions || [entry.direction]).includes(state.group);
});

function rangeProblem() {
  for (const [key, range] of Object.entries(state.ranges)) {
    const name = rangeTagMap(index).get(key)?.name || key;
    for (const raw of [range.min, range.max]) if (raw && !decimal.test(raw)) return `${name}请输入数字。`;
    if (range.min && range.max && Number(range.min) > Number(range.max)) return `${name}的最小值大于最大值。`;
  }
  return '';
}

const searchFields = new WeakMap();
function matches(entry, words) {
  if (state.function && entry.function !== state.function) return false;
  if (state.evidence && entry.evidence !== state.evidence) return false;
  if (state.tags.length || words.length) {
    if (!searchFields.has(entry)) {
      searchFields.set(entry,{
        tags:new Set(entry.tags.map(lower)),
        text:lower([entry.title,entry.summary,entry.author,entry.text,...(entry.directions || [entry.direction]),...entry.tags].join(' ')),
      });
    }
    const fields = searchFields.get(entry);
    if (!state.tags.every(tag => fields.tags.has(lower(tag))) || !words.every(word => fields.text.includes(word))) return false;
  }
  for (const [key, { min, max }] of Object.entries(state.ranges)) {
    const value = entry.values?.[key];
    if ((min || max) && typeof value !== 'number') return false;
    if (min && value < Number(min)) return false;
    if (max && value > Number(max)) return false;
  }
  return true;
}

// ---------- filter panel ----------
function chipGroup(title, options, isOn, toggle) {
  const buttons = options.map(({ value, label, count, unit }) => {
    const button = el('button', {
      class: unit ? 'chip chip-range' : 'chip', type: 'button', 'aria-pressed': String(isOn(value)), dataset: { value },
      title: unit ? `数值标签（${unit}）：选中后可按区间筛选` : null,
    }, label, unit ? el('span', { class: 'unit' }, unit) : null, count != null ? el('span', { class: 'count' }, count) : null);
    button.addEventListener('click', () => { toggle(value); commit(); });
    return button;
  });
  const group = el('div', { class: 'filter-group' }, el('h2', {}, title), el('div', { class: 'chips' }, buttons));
  group.sync = () => buttons.forEach((button) => button.setAttribute('aria-pressed', String(isOn(button.dataset.value))));
  return group;
}

function navigate(next) {
  state = { ...next, q: state.q, function: '', evidence: '', tags: [], ranges: {} };
  clearTimeout(debounce);
  commit(true);
}

function parentCategory(key, label, count, selected, onSelect, children) {
  const expanded = expandedExperienceNav.has(key);
  const select = el('button', { class: 'cat-parent-select', type: 'button', 'aria-pressed': String(selected) },
    el('span', {}, label), el('span', { class: 'count' }, count));
  select.addEventListener('click', onSelect);
  const panel = el('div', { id: key, class: 'cat-group-children', hidden: !expanded }, children);
  const arrow = el('button', { class: 'cat-expand', type: 'button', 'aria-controls': key });
  const update = (open) => {
    panel.hidden = !open;
    arrow.setAttribute('aria-expanded', String(open));
    arrow.setAttribute('aria-label', `${open ? '收起' : '展开'}${label}`);
    arrow.textContent = '▸';
  };
  update(expanded);
  arrow.addEventListener('click', () => {
    const open = panel.hidden;
    if (open) expandedExperienceNav.add(key);
    else expandedExperienceNav.delete(key);
    update(open);
    if (open && !reducedMotion.matches) panel.animate([{height:'0px',opacity:0},{height:panel.scrollHeight+'px',opacity:1}],{duration:250,easing:'ease-out'});
  });
  return el('div', { class: 'cat-group' }, el('div', { class: 'cat-group-summary' }, select, arrow), panel);
}

function experienceTypeNav() {
  const types = index.taxonomy.experienceTypes || [];
  const directions = index.taxonomy.directions || [];
  const allLink = el('a', {
    href: './experience.html',
    'aria-current': !state.experienceType && !state.category && !state.group ? 'page' : null,
  }, el('span', {}, '全部经验'), el('span', { class: 'count' }, index.experience.length));
  allLink.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate({ experienceType: '', category: null, group: null });
  });

  const typeNodes = types.map((type) => {
    const entries = index.experience.filter((entry) => entry.experienceType === type.id);
    const directionNodes = directions.map((direction) => {
      const categories = index.taxonomy.categories.filter((cat) => cat.direction === direction.id || (!cat.direction && cat.group === direction.name));
      const categoryLinks = categories.map((cat) => {
        const count = entries.filter((entry) => entry.category === cat.id).length;
        const params = new URLSearchParams({ type: type.id, category: cat.id });
        const link = el('a', { href: `./experience.html?${params}`,
          'aria-current': state.experienceType === type.id && state.category === cat.id ? 'page' : null,
        }, el('span', {}, cat.name), el('span', { class: 'count' }, count));
        link.addEventListener('click', (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigate({ experienceType: type.id, category: cat.id, group: null });
        });
        return link;
      });
      const count = entries.filter((entry) => (entry.directions || [entry.direction]).includes(direction.name)).length;
      return parentCategory(`direction-${type.id}-${direction.id}`, direction.name, count,
        state.experienceType === type.id && !state.category && state.group === direction.name,
        () => navigate({ experienceType: type.id, category: null, group: direction.name }), categoryLinks);
    });
    return parentCategory(`type-${type.id}`, type.name, entries.length,
      state.experienceType === type.id && !state.group && !state.category,
      () => navigate({ experienceType: type.id, category: null, group: null }), directionNodes);
  });
  return el('div', { class: 'filter-group' },
    el('h2', {}, '经验类型与方向'),
    el('small', {}, '方向可交叉，展开查看主分类'),
    el('nav', { class: 'cat-nav', 'aria-label': '经验类型与方向' }, allLink, ...typeNodes));
}

/** Range inputs, one row per selected numeric tag. Rebuilt only when that set changes so typing keeps focus. */
function rangePanel() {
  const panel = el('div', { class: 'range-panel', 'aria-live': 'polite' });
  let shown = '';
  panel.sync = () => {
    const map = rangeTagMap(index);
    const selected = state.tags.map(lower).filter((key) => map.has(key)).map((key) => map.get(key));
    const signature = selected.map((tag) => tag.key).join('|');
    if (signature === shown) return;
    shown = signature;
    if (!selected.length) { panel.replaceChildren(); return; }
    const rows = selected.map((tag) => {
      const inputs = ['min', 'max'].map((end) => {
        const input = el('input', {
          class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off',
          placeholder: end === 'min' ? '最小' : '最大', value: state.ranges[tag.key]?.[end] || '',
          'aria-label': `${tag.name}${end === 'min' ? '最小值' : '最大值'}（${tag.unit}）`, dataset: { key: tag.key, end },
        });
        input.addEventListener('input', () => {
          const range = state.ranges[tag.key] || { min: '', max: '' };
          range[end] = input.value.trim();
          if (range.min || range.max) state.ranges[tag.key] = range;
          else delete state.ranges[tag.key];
          clearTimeout(debounce);
          debounce = setTimeout(() => commit(), 220);
        });
        return input;
      });
      return el('div', { class: 'range' },
        el('div', { class: 'range-label' }, el('span', {}, tag.name), el('span', {}, tag.unit)),
        el('div', { class: 'range-inputs' }, inputs[0], el('i', { 'aria-hidden': 'true' }, '–'), inputs[1]));
    });
    panel.replaceChildren(el('h3', {}, '数值范围'), ...rows,
      el('p', { class: 'hint' }, '区间包含边界，可只填一端。填写后，没有这个数值的经验不会出现。'));
  };
  return panel;
}

let syncers = [];
const expandedExperienceNav = new Set();
function buildFilters() {
  const cat = findCategory(index, state.category);
  const body = $('#filter-body');
  const keyword = el('input', { class: 'input', type: 'search', placeholder: '型号、方法或关键词', value: state.q, 'aria-label': '在经验中搜索' });
  keyword.addEventListener('input', () => {
    state.q = keyword.value.trim();
    clearTimeout(debounce);
    debounce = setTimeout(() => commit(), 160);
  });
  const parts = [el('div', { class: 'filter-group' }, el('h2', {}, '关键词'), keyword), experienceTypeNav()];
  syncers = [];
  if (cat) {
    const fnCounts = (id) => scoped().filter((entry) => entry.function === id).length;
    const fn = chipGroup(cat.functionLabel || '功能', cat.functions.map((item) => ({ value: item.id, label: item.name, count: fnCounts(item.id) })),
      (value) => state.function === value, (value) => { state.function = state.function === value ? '' : value; });
    parts.push(fn);
    syncers.push(fn.sync);
  }
  const map = rangeTagMap(index);
  const tagCounts = new Map();
  for (const entry of scoped()) for (const tag of entry.tags) {
    const key = lower(tag);
    const item = tagCounts.get(key) || { label: map.get(key)?.name || tag, count: 0, unit: map.get(key)?.unit };
    item.count++;
    tagCounts.set(key, item);
  }
  for (const tag of state.tags) if (!tagCounts.has(lower(tag))) tagCounts.set(lower(tag), { label: tag, count: 0, unit: map.get(lower(tag))?.unit });
  const tagOptions = [...tagCounts.values()]
    .sort((a, b) => Boolean(b.unit) - Boolean(a.unit) || b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
    .map(({ label, count, unit }) => ({ value: label, label, count, unit }));
  if (tagOptions.length) {
    const tagSearch = el('input', { class: 'input tag-search', type: 'search', placeholder: '搜索标签', 'aria-label': '模糊搜索标签' });
    const tagBox = el('div', { class: 'tag-options chips' });
    const ranges = rangePanel();
    const tags = el('div', { class: 'filter-group tag-filter-group' },
      el('h2', {}, '标签（可多选）'), tagSearch, tagBox, ranges,
      el('p', { class: 'hint' }, '带单位的是数值标签，选中后可以按范围筛选。'));
    let tagQuery = '';
    const toggleTag = (value) => {
      if (hasTag(value)) {
        state.tags = state.tags.filter((tag) => lower(tag) !== lower(value));
        delete state.ranges[lower(value)];
      } else state.tags = [...state.tags, value];
      commit();
    };
    const renderTags = () => {
      const query = lower(tagQuery.trim());
      const visible = tagOptions.filter((option) => !query || lower(option.label).includes(query));
      tagBox.replaceChildren(...visible.map(({ value, label, count, unit }) => {
        const button = el('button', { class: unit ? 'chip chip-range' : 'chip', type: 'button', 'aria-pressed': String(hasTag(value)), dataset: { value } },
          label, unit ? el('span', { class: 'unit' }, `${count} · ${unit}`) : el('span', { class: 'count' }, count));
        button.addEventListener('click', () => toggleTag(value));
        return button;
      }));
    };
    tagSearch.addEventListener('input', () => { tagQuery = tagSearch.value; renderTags(); });
    tags.sync = () => {
      tagBox.querySelectorAll('button[data-value]').forEach((button) => button.setAttribute('aria-pressed', String(hasTag(button.dataset.value))));
      ranges.sync();
    };
    renderTags();
    parts.push(tags);
    syncers.push(tags.sync);
  }
  const evidence = chipGroup('验证程度', index.taxonomy.evidence.map((item) => ({ value: item.id, label: item.name })),
    (value) => state.evidence === value, (value) => { state.evidence = state.evidence === value ? '' : value; });
  parts.push(evidence);
  syncers.push(evidence.sync);
  parts.push(el('p', { class: 'filter-error', id: 'range-error', role: 'alert' }));
  body.replaceChildren(...parts);
  syncers.forEach((sync) => sync());
}

function syncRangeInputs() {
  for (const input of document.querySelectorAll('#filter-body .range input')) {
    if (input === document.activeElement) continue;
    input.value = state.ranges[input.dataset.key]?.[input.dataset.end] || '';
  }
}

// ---------- sorting ----------
let throwCounts = {};
let sortRequest = 0;
let sortFrame;
const SORT_MODES = [
  { id: 'throws', label: '兜不住了', cmp: (a, b) => (throwCounts[b.id] || 0) - (throwCounts[a.id] || 0) },
  { id: 'date-desc', label: '最新优先', cmp: (a, b) => (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id) },
  { id: 'date-asc',  label: '最早优先', cmp: (a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id) },
  { id: 'words-desc',label: '最详尽',   cmp: (a, b) => (b.words || 0) - (a.words || 0) },
  { id: 'title-asc', label: '标题 A→Z', cmp: (a, b) => a.title.localeCompare(b.title, 'zh-CN') },
];
const PINNED_FIRST = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
let sortId = 'date-desc';

function sortList(list) {
  const mode = SORT_MODES.find((m) => m.id === sortId) || SORT_MODES[0];
  return [...list].sort((a, b) => sortId === 'throws'
    ? mode.cmp(a, b) || a.id.localeCompare(b.id)
    : PINNED_FIRST(a, b) || mode.cmp(a, b));
}

function buildSortControl() {
  const wrap = el('div', { class: 'sort-control', role: 'group', 'aria-label': '排序' });
  const status = el('span', { role: 'status' });
  for (const mode of SORT_MODES) {
    if (mode.id === 'throws' && state.experienceType !== 'pitfall') continue;
    const btn = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(mode.id === sortId), dataset: { sort: mode.id } }, mode.label);
    btn.addEventListener('click', async () => {
      const request = ++sortRequest;
      status.textContent = '';
      if (mode.id === 'throws') {
        status.textContent = '正在读取次数…';
        try {
          const counts = await loadCounts();
          if (request !== sortRequest) return;
          if (!counts) throw new Error();
          throwCounts = counts;
          status.textContent = '';
        } catch {
          status.textContent = '次数读取失败，请重试';
          return;
        }
      }
      if (sortId === mode.id && mode.id !== 'throws') return;
      sortId = mode.id;
      for (const b of wrap.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sort === sortId));
      cancelAnimationFrame(sortFrame);
      sortFrame = requestAnimationFrame(() => render(true));
    });
    wrap.append(btn);
  }
  wrap.append(status);
  return wrap;
}
function activePills() {
  const cat = findCategory(index, state.category);
  const pills = [];
  const pill = (label, remove) => {
    const button = el('button', { type: 'button', 'aria-label': `移除条件：${label}` }, label);
    button.addEventListener('click', () => { remove(); commit(); syncRangeInputs(); if (remove.keyword) $('#filter-body input[type=search]').value = ''; });
    pills.push(button);
  };
  const typeName = index.taxonomy.experienceTypes?.find((item) => item.id === state.experienceType)?.name;
  if (typeName) pill(typeName, () => { state.experienceType = ''; });
  if (state.q) { const remove = () => { state.q = ''; }; remove.keyword = true; pill(`“${state.q}”`, remove); }
  if (state.function) pill(cat.functions.find((fn) => fn.id === state.function).name, () => { state.function = ''; });
  for (const tag of state.tags) {
    const key = lower(tag);
    const range = state.ranges[key];
    const def = rangeTagMap(index).get(key);
    const label = range && def ? `${def.name} ${range.min || '…'} – ${range.max || '…'} ${def.unit}` : `#${tag}`;
    pill(label, () => { state.tags = state.tags.filter((t) => t !== tag); delete state.ranges[key]; });
  }
  if (state.evidence) pill(evidenceName(index, state.evidence), () => { state.evidence = ''; });
  if (pills.length > 1) {
    const clear = el('button', { type: 'button', class: 'clear' }, '清除全部');
    clear.addEventListener('click', () => { state = { ...state, experienceType: '', q: '', function: '', evidence: '', tags: [], ranges: {} }; commit(); buildFilters(); });
    pills.push(clear);
  }
  return pills;
}

function render(reorder = false) {
  if (!reorder) cancelAnimationFrame(sortFrame);
  const cat = findCategory(index, state.category);
  const key = `${state.experienceType}|${state.category}|${state.group}`;
  if (key !== scopeKey) {
    scopeKey = key;
    ++sortRequest;
    if (state.experienceType !== 'pitfall' && sortId === 'throws') sortId = 'date-desc';
    sortHost?.replaceChildren(buildSortControl());
    const top = $('#filters').scrollTop;
    const drawerTop = $('#filter-body').scrollTop;
    buildFilters();
    $('#filters').scrollTop = top;
    $('#filter-body').scrollTop = drawerTop;
  }
  else syncers.forEach((sync) => sync());

  const typeName = index.taxonomy.experienceTypes?.find((item) => item.id === state.experienceType)?.name;
  const path = [typeName,cat?.group || state.group,cat?.name].filter(Boolean);
  const title = cat ? cat.name : (state.group || typeName || '经验分享');
  $('#page-title').textContent = title;
  $('#scope-kicker').lastChild.textContent = cat ? ` 经验分享 · ${cat.group}` : (typeName ? ` 经验分享 · ${typeName}` : ' 经验分享');
  document.title = `${title === '经验分享' ? title : `${title} · 经验分享`} · 机你太美`;
  const filters = new URLSearchParams();
  if (state.experienceType) filters.set('type', state.experienceType);
  if (cat) filters.set('category', cat.id);
  else if (state.group) filters.set('group', state.group);
  $('#write-link').href = filters.size ? './editor/?' + filters : './editor/';

  const write = $('.write-btn');
  if (write) write.href = $('#write-link').href;
  const problem = rangeProblem();
  const error = $('#range-error');
  if (error) error.textContent = problem;
  const words = terms(state.q);
  const pool = scoped();
  const list = problem ? [] : sortList(pool.filter((entry) => matches(entry, words)));
  const back = serialize(state);
  const samples = list.filter((entry) => entry.sample).length;
  $('#results-count').replaceChildren(el('b', {}, list.length), ' 篇经验', path.length ? ' · ' + path.join(' / ') : '', samples ? ` · 其中 ${samples} 篇示例` : '');
  $('#active-filters').replaceChildren(...activePills());

  const results = $('#results');
  if (list.length) {
    const existing = reorder ? new Map([...results.children].map(row => [row.dataset.id,row])) : new Map();
    const positions = new Map();
    if (!reducedMotion.matches) for (const [key,node] of existing) positions.set(key,node.getBoundingClientRect().top);
    results.replaceChildren(...list.map(entry => existing.get(entry.id) || entryRow(index,entry,{words,back,showCategory:!cat})));
    const updateScores = () => {
      results.querySelectorAll('[data-score]').forEach(node => {
        node.textContent = '💩 ' + (throwCounts[node.dataset.score] || 0);
      });
    };
    if (list.some(entry => entry.experienceType === 'pitfall')) {
      loadCounts().then(values => { throwCounts = values; updateScores(); }).catch(() => {});
    }
    if (!reducedMotion.matches && !reorder) results.animate([{opacity:.48},{opacity:1}],180);
    const moves = positions.size ? [...results.children].map(row => [row,positions.get(row.dataset.id)-row.getBoundingClientRect().top]) : [];
    for (const [row,delta] of moves) {
      if (delta) row.animate([{transform:'translateY('+delta+'px)'},{transform:'none'}],{duration:360,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
    return;
  }
  const filtered = back !== serialize({ ...state, experienceType: '', q: '', function: '', evidence: '', tags: [], ranges: {} });
  if (problem) results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, '区间无效'), problem));
  else if (filtered) {
    const reset = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', style: 'margin-top: 16px' }, '清除筛选条件');
    reset.addEventListener('click', () => { state = { ...state, experienceType: '', q: '', function: '', evidence: '', tags: [], ranges: {} }; commit(); buildFilters(); });
    results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, '没有同时满足这些条件的经验'), '试试放宽区间，或去掉部分标签。', el('br'), reset));
  } else {
    results.replaceChildren(el('div', { class: 'state' }, el('strong', {}, pool.length ? '没有经验' : '这个分类还没有经验'),
      '你可以写下第一篇。', el('br'), el('a', { class: 'btn btn-sm', href: $('#write-link').href, style: 'margin-top: 16px' }, '进入写作后台')));
  }
}

// ---------- boot ----------
const toggle = $('.filters-toggle');
toggle.addEventListener('click', () => {
  const open = $('#filters').dataset.open !== 'true';
  $('#filters').dataset.open = String(open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.textContent = open ? '查看结果' : '筛选条件';
});

addEventListener('keydown', e => { if (e.key === 'Escape' && $('#filters').dataset.open === 'true') toggle.click(); });
$('#results').addEventListener('click', e => {
  try {
    if (e.target.closest('.entry')) sessionStorage.setItem('rfn.return',JSON.stringify({back:serialize(state),top:scrollY,sortId,opened:[...expandedExperienceNav]}));
  } catch {}
});
// 排序控件挂在结果数旁边
const sortHost = $('#sort-bar');


try {
  index = await loadIndex();
  state = parse(location.search);
  let restore;
  try {
    const saved = JSON.parse(sessionStorage.getItem('rfn.return'));
    if (saved?.back === serialize(state) && document.referrer.includes('/record.html')) {
      restore = saved;
      saved.opened.forEach(k => expandedExperienceNav.add(k));
      sortId = saved.sortId;
      if (sortId === 'throws') throwCounts = await loadCounts().catch(() => ({}));
    }
    sessionStorage.removeItem('rfn.return');
  } catch {}
  history.replaceState(null, '', `./experience.html${serialize(state) ? `?${serialize(state)}` : ''}`);
  render();
  if (restore) requestAnimationFrame(() => scrollTo(0,restore.top));
  addEventListener('pageshow',ev => {
    if (ev.persisted) loadCounts().then(c => { throwCounts = c; render(); }).catch(()=>{});
  });
  addEventListener('popstate', () => { state = parse(location.search); scopeKey = ''; render(); });
} catch {
  $('#results-count').textContent = '';
  $('#results').replaceChildren(el('div', { class: 'state' }, el('strong', {}, '读取失败'), loadError));
}
