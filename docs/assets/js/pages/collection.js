import { refreshIndex } from '../archive.js';
import { initLayout } from '../../../../frontend/controls';
// Projects and resources: filterable card collections.
import { $, el, loadError, recordUrl, safeHttps } from '../core.js';
import { initShell, initFilterDrawer, reveal } from '../shell.js';

export async function mount({signal, index: initial, saved}) {
const kind = document.body.dataset.collection;
initShell(kind,async () => {
  const fresh = await refreshIndex();
  if (!signal.aborted) renderCollection(fresh,true);
  return kind === 'projects' ? '项目记录已更新' : '资料推荐已更新';
});
initFilterDrawer(signal);

const cards = $('#cards');
cards.id = kind === 'projects' ? 'project-list' : 'resource-list';
initLayout(cards);

function projectCard(project) {
  const links = [];
  if (safeHttps(project.docs)) links.push(el('a', { class: 'btn btn-quiet btn-sm', href: project.docs, target: '_blank', rel: 'noopener' }, '项目文档 ↗'));
  if (safeHttps(project.repository)) links.push(el('a', { class: 'btn btn-quiet btn-sm', href: project.repository, target: '_blank', rel: 'noopener' }, 'GitHub 仓库 ↗'));
  if (!links.length) links.push(el('span', { class: 'muted' }, project.sample ? '示例卡片 · 未绑定项目资料' : '暂未提供公开资料链接'));
  return el('article', { class: 'card spot' },
    el('div', { class: 'card-top' },
      el('span', {}, [project.season, project.area,project.date?.slice(0,10)].filter(Boolean).join(' · ') || '项目'),
      el('span', { class: 'chips' },
        project.sample ? el('span', { class: 'badge', 'data-level': 'sample' }, '示例') : null,
        project.status ? el('span', { class: 'badge', 'data-level': project.status === '可接手' ? 'bench' : '' }, project.status) : null)),
    el('h3', {}, el('a', { href: recordUrl(project.id) }, project.title)),
    el('p', { class: 'summary' }, project.summary),
    project.reuse ? el('p', { class: 'note' }, el('b', {}, '可复用：'), project.reuse) : null,
    (project.tags || []).length ? el('div', { class: 'chips' }, (project.tags || []).map((tag) => el('span', { class: 'tag' }, tag))) : null,
    el('div', { class: 'card-links' }, links));
}

function resourceCard(resource) {
  return el('article', { class: 'card spot' },
    el('div', { class: 'card-top' }, el('span', {}, resource.area), el('span', { class: 'badge' }, resource.kind)),
    el('h3', {}, el('a', { href: resource.url, target: '_blank', rel: 'noopener' }, resource.title)),
    resource.publisher ? el('p', { class: 'note' }, resource.publisher) : null,
    el('p', { class: 'summary' }, resource.summary),
    (resource.tags || []).length ? el('div', { class: 'chips' }, (resource.tags || []).map((tag) => el('span', { class: 'tag' }, tag))) : null,
    el('div', { class: 'card-links' }, el('span', { class: 'muted' }, `${new URL(resource.url).hostname} ↗`)));
}

const lower = (s) => String(s || '').toLowerCase();

function renderCollection(index,refreshing = false) {
  const items = index[kind];

  // ── Facet (status for projects, area for resources) ──────────────────────
  const facet = kind === 'projects' ? (item) => item.status : (item) => item.area.split('/')[0].trim();
  const facetValues = [...new Set(items.map(facet).filter(Boolean))];
  const params = new URLSearchParams(location.search);
  const keyword = $('#keyword');
  keyword.value = params.get('q') || '';
  let order = ['title','oldest'].includes(params.get('order')) ? params.get('order') : 'recent';
  keyword.oninput = () => { pushUrl(); draw(); };
  $('#order').replaceChildren();
  for (const [id,label] of [['recent','最新优先'],['oldest','最早优先'],['title','标题 A–Z']]) {
    $('#order').append(el('button',{class:'chip','aria-pressed':String(order === id),onclick:event=>{
      order = id;
      for (const button of $('#order').children) button.setAttribute('aria-pressed',String(button === event.currentTarget));
      pushUrl();
      draw();
    }},label));
  }
  let activeFacet = facetValues.includes(params.get('filter')) ? params.get('filter') : '';

  // ── Tag filter ────────────────────────────────────────────────────────────
  // Collect all tags that appear in the current facet scope
  const allTags = () => {
    const scoped = activeFacet ? items.filter((item) => facet(item) === activeFacet) : items;
    const counts = new Map();
    for (const item of scoped) for (const tag of (item.tags || [])) {
      const k = lower(tag);
      counts.set(k, { label: tag, count: (counts.get(k)?.count || 0) + 1 });
    }
    return [...counts.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
  };

  let activeTags = new Set(
    params.getAll('tag').map(lower).filter(Boolean),
  );

  const facetsEl = $('#facets');
  const tagsEl = document.getElementById('tag-facets');

  function pushUrl() {
    const p = new URLSearchParams();
    if (keyword.value.trim()) p.set('q',keyword.value.trim());
    if (order !== 'recent') p.set('order',order);
    if (activeFacet) p.set('filter', activeFacet);
    for (const t of activeTags) p.append('tag', t);
    history.replaceState(history.state, '', p.size ? '?'+p : location.pathname);
    saved.search=location.search;
  }

  function renderFacets() {
    const chips = [['', '全部'], ...facetValues.map((v) => [v, v])].map(([value, label]) => {
      const count = value ? items.filter((item) => facet(item) === value).length : items.length;
      const chip = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(activeFacet === value) }, label, el('span', { class: 'count' }, count));
      chip.addEventListener('click', () => {
        activeFacet = value;
        activeTags.clear();
        pushUrl();
        renderFacets();
        renderTagFacets();
        draw();
      });
      return chip;
    });
    facetsEl.replaceChildren(...chips);
  }

  function renderTagFacets() {
    if (!tagsEl) return;
    const tags = allTags();
    tagsEl.parentElement.hidden = !tags.length;
    if (!tags.length) { tagsEl.replaceChildren(); return; }
    const chips = tags.map(([key, { label, count }]) => {
      const active = activeTags.has(key);
      const chip = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(active) },
        label, el('span', { class: 'count' }, count));
      chip.addEventListener('click', () => {
        if (activeTags.has(key)) activeTags.delete(key); else activeTags.add(key);
        pushUrl();
        renderTagFacets();
        draw();
      });
      return chip;
    });
    tagsEl.replaceChildren(...chips);
  }

  function draw() {
    let list = activeFacet ? items.filter((item) => facet(item) === activeFacet) : items;
    if (activeTags.size) {
      list = list.filter((item) =>
        [...activeTags].every((tag) => (item.tags || []).some((t) => lower(t) === tag)));
    }
    const words = lower(keyword.value).trim().split(/\s+/);
    list = list.filter(item => {
      const text = lower([item.title,item.summary,item.area,item.season,item.publisher,item.kind,item.reuse,...item.tags].join(' '));
      return words.every(word => text.includes(word));
    }).sort((a,b) => Number(b.pinned) - Number(a.pinned) || (order === 'title'
      ? a.title.localeCompare(b.title,'zh-CN') : (order === 'recent' ? -1 : 1) * a.date.localeCompare(b.date)));
    $('#results-count').replaceChildren(el('b',{},list.length),kind === 'projects' ? ' 个项目' : ' 份资料');
    const nodes = list.map(item => {
      const card = kind === 'projects' ? projectCard(item) : resourceCard(item);
      if (item.pinned) card.querySelector('h3').prepend(el('span',{class:'pin-badge'},'置顶'));
      return card;
    });
    const empty = kind === 'projects' ? '还没有项目记录' : '还没有推荐资料';
    cards.replaceChildren(...(nodes.length ? nodes : [el('p', { class: 'state' }, el('strong', {}, items.length ? '没有匹配的结果' : empty), items.length ? el('a',{href:location.pathname},'清除筛选') : '可以在编辑后台添加。')]));
    if (!refreshing) reveal(nodes, 0.05);
  }

  renderFacets();
  renderTagFacets();
  draw();
  refreshing = false;
}

try { renderCollection(initial); } catch {
  cards.replaceChildren(el('p', { class: 'state' }, loadError));
}

}
