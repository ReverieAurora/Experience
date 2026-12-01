// Projects and resources: filterable card collections.
import { $, el, loadIndex, loadError, recordUrl, safeHttps } from '../core.js';
import { initShell, layoutToggle, reveal } from '../shell.js';

const kind = document.body.dataset.collection;
initShell(kind);

const cards = $('#cards');
cards.id = kind === 'projects' ? 'project-list' : 'resource-list'; // keeps the saved layout key from the old site
$('#layout').replaceChildren(layoutToggle(cards));

function projectCard(project) {
  const links = [];
  if (safeHttps(project.docs)) links.push(el('a', { class: 'btn btn-quiet btn-sm', href: project.docs, target: '_blank', rel: 'noopener' }, '项目文档 ↗'));
  if (safeHttps(project.repository)) links.push(el('a', { class: 'btn btn-quiet btn-sm', href: project.repository, target: '_blank', rel: 'noopener' }, 'GitHub 仓库 ↗'));
  if (!links.length) links.push(el('span', { class: 'muted' }, project.sample ? '示例卡片 · 未绑定项目资料' : '暂未提供公开资料链接'));
  return el('article', { class: 'card spot' },
    el('div', { class: 'card-top' },
      el('span', {}, [project.season, project.area].filter(Boolean).join(' · ') || '项目'),
      el('span', { class: 'chips' }, project.sample ? el('span', { class: 'badge', 'data-level': 'sample' }, '示例') : null,
        project.status ? el('span', { class: 'badge', 'data-level': project.status === '可接手' ? 'bench' : '' }, project.status) : null)),
    el('h3', {}, el('a', { href: recordUrl(project.id) }, project.title)),
    el('p', { class: 'summary' }, project.summary),
    project.reuse ? el('p', { class: 'note' }, el('b', {}, '可复用：'), project.reuse) : null,
    project.tags.length ? el('div', { class: 'chips' }, project.tags.map((tag) => el('span', { class: 'tag' }, tag))) : null,
    el('div', { class: 'card-links' }, links));
}

function resourceCard(resource) {
  return el('article', { class: 'card spot' },
    el('div', { class: 'card-top' }, el('span', {}, resource.area), el('span', { class: 'badge' }, resource.kind)),
    el('h3', {}, el('a', { href: resource.url, target: '_blank', rel: 'noopener' }, resource.title)),
    resource.publisher ? el('p', { class: 'note' }, resource.publisher) : null,
    el('p', { class: 'summary' }, resource.summary),
    el('div', { class: 'card-links' }, el('span', { class: 'muted' }, `${new URL(resource.url).hostname} ↗`)));
}

try {
  const index = await loadIndex();
  const items = index[kind];
  const facet = kind === 'projects' ? (item) => item.status : (item) => item.area.split('/')[0].trim();
  const values = [...new Set(items.map(facet).filter(Boolean))];
  const params = new URLSearchParams(location.search);
  let active = values.includes(params.get('filter')) ? params.get('filter') : '';

  const chips = [['', '全部'], ...values.map((value) => [value, value])].map(([value, label]) => {
    const count = value ? items.filter((item) => facet(item) === value).length : items.length;
    const chip = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(active === value) }, label, el('span', { class: 'count' }, count));
    chip.addEventListener('click', () => {
      active = value;
      for (const other of $('#facets').children) other.setAttribute('aria-pressed', String(other === chip));
      history.replaceState(null, '', value ? `?filter=${encodeURIComponent(value)}` : location.pathname);
      draw();
    });
    return chip;
  });
  if (values.length > 1) $('#facets').replaceChildren(...chips);

  function draw() {
    const list = items.filter((item) => !active || facet(item) === active);
    const nodes = list.map(kind === 'projects' ? projectCard : resourceCard);
    cards.replaceChildren(...(nodes.length ? nodes : [el('p', { class: 'state' }, el('strong', {}, kind === 'projects' ? '还没有项目记录' : '还没有推荐资料'), '可以在编辑后台添加。')]));
    reveal(nodes, 0.05);
  }
  draw();
} catch {
  cards.replaceChildren(el('p', { class: 'state' }, loadError));
}
