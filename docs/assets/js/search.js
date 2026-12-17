import { loadIndex } from './archive.js';
// Ctrl/⌘ K command palette over experience, projects and resources.
import { $, el, svg, icons, loadError, category, recordUrl, safeHttps, terms, highlight } from './core.js';

let dialog;
let input;
let results;
let items = [];
let selected = 0;

function buildItems(index) {
  return [
    ...index.experience.map((entry) => {
      const cat = category(index, entry.category);
      const type = index.taxonomy.experienceTypes.find(t => t.id === entry.experienceType)?.name;
      return {
        title: entry.title, detail: entry.summary, kind: cat ? type + " · " + `${(entry.directions || [cat.group]).join('、')} · ${cat.name}` : '经验',
        href: recordUrl(entry.id), hay: [type, entry.title, entry.summary, cat?.name, ...(entry.directions || [cat?.group]), ...entry.tags, entry.author, entry.text].join(' ').toLowerCase(),
        weight: entry.title.toLowerCase(),
      };
    }),
    ...index.projects.map((entry) => ({
      title: entry.title, detail: entry.summary, kind: '项目',
      href: recordUrl(entry.id), hay: [entry.title, entry.summary, entry.area, entry.season, entry.reuse, entry.status, ...entry.tags, entry.text].join(' ').toLowerCase(),
      weight: entry.title.toLowerCase(),
    })),
    ...index.resources.map((entry) => ({
      title: entry.title, detail: entry.summary, kind: `资料 · ${entry.kind}`, external: true,
      href: safeHttps(entry.url), hay: [entry.title, entry.summary, entry.area, entry.kind, entry.publisher].join(' ').toLowerCase(),
      weight: entry.title.toLowerCase(),
    })).filter((item) => item.href),
  ];
}

function select(next) {
  const hits = [...results.querySelectorAll('.search-hit')];
  if (!hits.length) return;
  selected = (next + hits.length) % hits.length;
  hits.forEach((hit, i) => hit.setAttribute('aria-selected', String(i === selected)));
  hits[selected].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', hits[selected].id);
}

function render() {
  const words = terms(input.value);
  const matches = items
    .filter((item) => words.every((word) => item.hay.includes(word)))
    .map((item) => ({ item, score: words.filter((word) => item.weight.includes(word)).length }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map(({ item }) => item);
  const hint = words.length
    ? (matches.length ? `${matches.length} 条结果` : '没有匹配的记录。试试型号、器件名或更短的关键词。')
    : '输入型号、功能、标签或关键词。↑↓ 选择，Enter 打开。';
  results.replaceChildren(el('p', { class: 'hint' }, hint), ...matches.map((item, i) => el('a', {
    class: 'search-hit', id: `hit-${i}`, role: 'option', href: item.href,
    target: item.external ? '_blank' : null, rel: item.external ? 'noopener' : null,
  }, el('strong', {}, highlight(item.title, words)), el('span', {}, item.detail), el('small', {}, item.external ? `${item.kind} ↗` : item.kind))));
  selected = 0;
  input.removeAttribute('aria-activedescendant');
  if (matches.length && words.length) select(0);
}

function open() {
  if (dialog.open) return;
  dialog.showModal();
  input.select();
  if (!items.length) results.replaceChildren(el('p', { class: 'hint' }, '正在读取档案…'));
  else render();
  loadIndex().then((index) => { items = buildItems(index); render(); })
    .catch(() => results.replaceChildren(el('p', { class: 'hint' }, loadError)));
}

export function initSearch() {
  document.addEventListener('archive-updated', () => {
    items = [];
    if (dialog.open) loadIndex().then(index => { items = buildItems(index); render(); });
  });
  input = el('input', { type: 'search', placeholder: '搜索经验、项目和资料', autocomplete: 'off', 'aria-label': '搜索', role: 'combobox', 'aria-controls': 'search-results', 'aria-expanded': 'true' });
  results = el('div', { class: 'search-results', id: 'search-results', role: 'listbox', 'aria-label': '搜索结果' });
  dialog = el('dialog', { class: 'search-dialog', 'aria-label': '搜索' },
    el('div', { class: 'search-field' }, svg(icons.search), input, el('kbd', {}, 'Esc')), results);
  document.body.append(dialog);
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      select(selected + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter') {
      const hit = results.querySelectorAll('.search-hit')[selected];
      if (hit) { event.preventDefault(); hit.click(); }
    }
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  $('[data-search]')?.addEventListener('click', open);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
    else if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName) && !dialog.open) { event.preventDefault(); open(); }
  });
}
