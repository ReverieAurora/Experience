import { archive, refreshIndex, checkResponse } from '../archive.js';
import {
  $, $$, el, category as findCategory, functionName, evidenceBadge, editUrl, formatDate, loadError,
  metricText, pad, rangeValues, safeHttps, reducedMotion,
} from '../core.js';
import { initShell, reveal } from '../shell.js';
import { renderMarkdown } from '../markdown.js';
import { entryRow } from '../entries.js';

export async function mount({signal, index: initial, saved}) {
let tocObserver, updateProgress, reaction;
signal.addEventListener('abort',()=>tocObserver?.disconnect());
initShell('record',async () => {
  const fresh = await refreshIndex();
  await showRecord(fresh,true);
  if (fresh.byId.get(id)?.experienceType === 'pitfall' || article.querySelector('[data-score]')) {
    const {counts} = await import('../reactions.js');
    updateScores(await counts(true));
  }
  return '档案已更新';
});
const article = $('#article');
const params = new URLSearchParams(location.search);
const id = params.get('id') || '';

function markSection(section) {
  for (const link of $$('.site-nav a')) {
    link.toggleAttribute('aria-current', link.getAttribute('href') === `/${section}.html`);
    if (link.hasAttribute('aria-current')) link.setAttribute('aria-current', 'page');
  }
}

function notFound(message = '编号不存在，或这条记录已被移除。') {
  document.title = '没有找到这条档案 · 机你太美';
  article.replaceChildren(el('div', { class: 'state', style: 'padding-top: 120px' },
    el('strong', {}, '没有找到这条档案'), message, el('br'),
    el('a', { class: 'btn btn-quiet btn-sm', href: './experience.html', style: 'margin-top: 18px' }, '浏览全部经验')));
}

async function loadBody(entry) {
  const response = await fetch(`/content.node.js?path=${encodeURIComponent(entry.path)}`, { credentials: 'include', cache: 'no-store', signal:AbortSignal.timeout(15000) });
  checkResponse(response);
  return response.json();
}

function tableOfContents(prose) {
  const headings = $$('h2, h3', prose);
  if (headings.length < 2) return null;
  const links = headings.map((heading) => el('a', { href: `#${heading.id}`, class: heading.tagName === 'H3' ? 'sub' : null }, heading.textContent));
  if ('IntersectionObserver' in window) {
    tocObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((link) => link.classList.toggle('is-active', decodeURIComponent(link.hash.slice(1)) === entry.target.id));
      }
    }, { rootMargin: '-15% 0px -70% 0px' });
    headings.forEach((heading) => tocObserver.observe(heading));
  }
  return el('div', { class: 'toc-block' }, el('h2', {}, '目录'), el('nav', { class: 'toc', 'aria-label': '文章目录' }, links));
}

function trackProgress() {
  const bar = $('.reading-progress');
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.setProperty('--progress', max > 0 ? Math.min(1, scrollY / max).toFixed(4) : 0);
  };
  addEventListener('scroll', update, { passive: true, signal });
  addEventListener('resize', update, { passive: true, signal });
  return update;
}

function copyLinkButton() {
  const button = el('button', { class: 'btn btn-quiet btn-sm', type: 'button' }, '复制链接');
  button.addEventListener('click', async () => {
    const url = new URL(location.href);
    url.searchParams.delete('back');
    try { await navigator.clipboard.writeText(url.href); button.textContent = '已复制'; }
    catch { button.textContent = '复制失败'; }
    setTimeout(() => { button.textContent = '复制链接'; }, 1600);
  });
  return button;
}

function updateScores(values) {
  article.querySelectorAll('[data-score]').forEach(node=>{ node.textContent = '💩 '+(values[node.dataset.score] || 0); });
}

function renderExperience(index, entry, data, refreshing) {
  const cat = findCategory(index, entry.category);
  const experienceType = index.taxonomy.experienceTypes?.find((item) => item.id === entry.experienceType)?.name;
  const back = new URLSearchParams(params.get('back') || '');
  if (!back.size && entry.experienceType) back.set('type', entry.experienceType);
  const backUrl = `./experience.html?${back.size ? back : new URLSearchParams({ category: entry.category })}`;
  markSection('experience');
  document.title = `${entry.title} · 机你太美`;

  const meta = [
    el('span', { class: 'latin' }, `No.${pad(entry.no)}`),
    functionName(index, entry) ? el('span', {}, `${cat.functionLabel}：${functionName(index, entry)}`) : null,
    evidenceBadge(index, entry),
    experienceType ? el('span', { class: 'badge' }, experienceType) : null,
    entry.author ? el('span', {}, `作者 ${entry.author}`) : null,
    entry.date ? el('time', { datetime: entry.date }, formatDate(entry.date)) : null,
    entry.words ? el('span', {}, `约 ${Math.max(1, Math.round(entry.words / 400))} 分钟读完`) : null,
  ];
  article.dataset.type = entry.experienceType;
  const typeQuery = 'type='+encodeURIComponent(entry.experienceType);
  const head = el('header', { class: 'article-head rise' },
    el('nav', { class: 'crumbs', 'aria-label': '位置' },
      el('a', { href: './experience.html' }, '经验分享'), el('span', { 'aria-hidden': 'true' }, '/'),
      el('a',{href:'./experience.html?'+typeQuery},experienceType),el('span',{},'/'),
      el('a', { href: `./experience.html?${typeQuery}&group=${encodeURIComponent(cat.group)}` }, cat.group), el('span', { 'aria-hidden': 'true' }, '/'),
      el('a', { href: `./experience.html?${typeQuery}&category=${encodeURIComponent(cat.id)}` }, cat.name)),
    el('h1', {}, entry.title),
    entry.summary ? el('p', { class: 'lead' }, entry.summary) : null,
    el('div', { class: 'meta-row' }, meta, ...(entry.directions || []).slice(1).map(name =>
      el('a', { class:'tag', href:'./experience.html?' + typeQuery + '&group=' + encodeURIComponent(name) }, '交叉方向 · ' + name))));

  const specs = rangeValues(index, entry)
    .map(({ tag, value }) => el('div', {}, el('dt', {}, tag.name), el('dd', {}, el('span', { class: 'num' }, metricText(value)), el('small', {}, tag.unit))));

  const prose = el('div', { class: 'prose' });
  if (data.body?.trim()) prose.append(renderMarkdown(data.body));
  else prose.append(el('p', { class: 'empty' }, '这篇经验还没有正文。'));

  const links = (data.links || []).map((link) => ({ label: link.label || link.url, href: safeHttps(link.url) })).filter((link) => link.href);
  const related = index.experience
    .filter((other) => other.id !== entry.id && (other.directionIds || [other.directionId]).some(id => (entry.directionIds || [entry.directionId]).includes(id)))
    .map((other) => ({ other, score: (other.category === entry.category ? 3 : 0) + other.tags.filter((tag) => entry.tags.includes(tag)).length + (entry.function && other.function === entry.function ? 1 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 3).map(({ other }) => entryRow(index, other, { showCategory: false }));

  const foot = el('div', { class: 'article-foot' },
    entry.tags.length ? el('div', { class: 'chips' }, entry.tags.map((tag) => el('a', { class: 'chip', href: `./experience.html?${typeQuery}&category=${encodeURIComponent(cat.id)}&tag=${encodeURIComponent(tag)}` }, `#${tag}`))) : null,
    links.length ? el('div', {}, el('h2', { class: 'kicker', style: 'margin-bottom: 12px' }, '相关链接'),
      el('div', { class: 'link-list' }, links.map((link) => el('a', { href: link.href, target: '_blank', rel: 'noopener' }, el('span', {}, link.label), el('span', { 'aria-hidden': 'true' }, '↗'))))) : null);

  const position = index.experience.indexOf(entry);
  const adjacent = el('nav',{class:'adjacent','aria-label':'相邻经验'});
  for (const [offset,label] of [[-1,'← 上一篇'],[1,'下一篇 →']]) {
    const item = index.experience[position+offset];
    if (item) adjacent.append(el('a',{href:'./record.html?'+new URLSearchParams({id:item.id,back:String(back)})},el('small',{},label),item.title));
  }
  foot.append(adjacent);
  const aside = el('aside', { class: 'article-aside', 'aria-label': '文章工具' },
    tableOfContents(prose),
    el('div', { class: 'aside-actions' },
      el('a', { class: 'btn btn-quiet btn-sm', href: backUrl }, '← 返回列表'),
      el('a', { class: 'btn btn-quiet btn-sm', href: editUrl(entry) }, '编辑这篇'),
      copyLinkButton()));

  article.replaceChildren(head, el('div', { class: 'article-wrap' },
    el('div', {}, specs.length ? el('dl', { class: 'specs' }, specs) : null, prose, foot,
      related.length ? el('section', { class: 'related' }, el('h2', {}, `更多相关经验`), el('div', { class: 'entry-list' }, related)) : null),
    aside));
  if (!refreshing) reveal([prose, foot, ...related]);
  if (!refreshing && article.querySelector('[data-score]')) {
    import('../reactions.js').then(m=>m.counts()).then(updateScores).catch(()=>{});
  }
}

function renderProject(index, entry, data) {
  markSection('projects');
  document.title = `${entry.title} · 机你太美`;
  const links = [];
  if (entry.docs) links.push(el('a', { class: 'btn btn-sm', href: entry.docs, target: '_blank', rel: 'noopener' }, '项目文档 ↗'));
  if (entry.repository) links.push(el('a', { class: 'btn btn-quiet btn-sm', href: entry.repository, target: '_blank', rel: 'noopener' }, 'GitHub 仓库 ↗'));
  const facts = [['赛季', entry.season], ['领域', entry.area], ['状态', entry.status], ['可复用', entry.reuse]]
    .filter(([, value]) => value).map(([key, value]) => el('div', {}, el('dt', {}, key), el('dd', {}, value)));
  const prose = el('div', { class: 'prose' });
  if (data.body?.trim()) prose.append(renderMarkdown(data.body));
  article.replaceChildren(
    el('header', { class: 'article-head rise' },
      el('nav', { class: 'crumbs', 'aria-label': '位置' }, el('a', { href: './projects.html' }, '项目记录')),
      el('h1', {}, entry.title),
      el('p', { class: 'lead' }, entry.summary),
      el('div', { class: 'meta-row' }, entry.sample ? el('span', { class: 'badge', 'data-level': 'sample' }, '示例') : null,
        entry.date ? el('time', { datetime: entry.date }, formatDate(entry.date)) : null, ...links)),
    el('div', { class: 'article-wrap' },
      el('div', {}, facts.length ? el('dl', { class: 'specs' }, facts) : null, prose,
        el('div', { class: 'article-foot' }, entry.tags.length ? el('div', { class: 'chips' }, entry.tags.map((tag) => el('span', { class: 'tag' }, tag))) : null)),
      el('aside', { class: 'article-aside', 'aria-label': '工具' }, tableOfContents(prose), el('div', { class: 'aside-actions' },
        el('a', { class: 'btn btn-quiet btn-sm', href: './projects.html' }, '← 返回项目'),
        el('a', { class: 'btn btn-quiet btn-sm', href: editUrl(entry) }, '编辑项目'), copyLinkButton()))));
}

async function showRecord(index, refreshing = false) {
  if (signal.aborted) return;
  const entry = index.byId.get(id);
  if (!entry) {
    tocObserver?.disconnect();
    if (reaction) (await reaction).hidden = true;
    notFound();
  }
  else {
    const data = await archive.fetchQuery({
      queryKey:['body',entry.path,entry.sha || index.generated || entry.date],
      queryFn:()=>loadBody(entry), staleTime:refreshing ? 0 : 60_000,
    });
    if (signal.aborted) return;
    tocObserver?.disconnect();
    if (entry.category) renderExperience(index, entry, data, refreshing);
    else renderProject(index, entry, data);
    if (refreshing) {
      article.querySelectorAll('.rise,.reveal').forEach(node=>node.classList.remove('rise','reveal'));
    }
    updateProgress ||= trackProgress();
    updateProgress();
    for (const image of article.querySelectorAll('.prose img')) {
      const open = () => {
        const zoom = el('dialog',{class:'image-zoom','aria-label':image.alt || '图片预览'},image.cloneNode());
        document.body.append(zoom);
        zoom.onclick = () => zoom.close();
        zoom.onclose = () => zoom.remove();
        zoom.showModal();
      };
      image.tabIndex=0; image.setAttribute('role','button'); image.onclick=open;
      image.onkeydown=ev=>{if(ev.key==='Enter') open();};
    }
    for (const pre of article.querySelectorAll('pre')) {
      const code = pre.textContent;
      const copy = el('button',{class:'code-copy',onclick:async () => {
        try { await navigator.clipboard.writeText(code); copy.textContent='已复制'; }
        catch { copy.textContent='请手动复制'; }
        setTimeout(()=>copy.textContent='复制',1600);
      }},'复制');
      pre.before(copy);
    }
    if (entry.category && entry.experienceType === 'pitfall') {
      reaction ||= import('../pitfall.js').then(({ mountReaction }) => mountReaction(article, entry.id, signal));
      reaction.then(host=>{ host.hidden = false; }).catch(error=>{
        if (signal.aborted) return;
        reaction = null;
        console.error('投掷按钮加载失败', error);
      });
    } else if (reaction) (await reaction).hidden = true;
    if (!refreshing && location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }
}

try { await showRecord(initial); } catch {
  if (!signal.aborted) throw new Error(loadError);
}

}
