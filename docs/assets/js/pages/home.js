import { refreshIndex } from '../archive.js';
import { $, el, loadError, pad, reducedMotion } from '../core.js';
import { initShell, reveal } from '../shell.js';
import { entryRow } from '../entries.js';

export async function mount({signal, index: initial, saved}) {
initShell('home',async () => {
  const index = await refreshIndex();
  if (!signal.aborted) renderHome(index,true);
  return '首页已更新';
});

// Hero light follows the pointer with easing.
const hero = $('.hero');
if (!reducedMotion.matches && matchMedia('(pointer: fine)').matches) {
  let tx = 0.7, ty = 0.4, x = tx, y = ty, frame = 0;
  const tick = () => {
    if (signal.aborted || document.hidden || reducedMotion.matches) { frame = 0; return; }
    hero.style.setProperty('--drift-x', ((x - .7)*14).toFixed(1)+'px');
    hero.style.setProperty('--drift-y', ((y - .4)*10).toFixed(1)+'px');
    x += (tx - x) * 0.06;
    y += (ty - y) * 0.06;
    hero.style.setProperty('--px', `${(x * innerWidth).toFixed(1)}px`);
    hero.style.setProperty('--py', `${(y * innerHeight).toFixed(1)}px`);
    frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.001 ? requestAnimationFrame(tick) : 0;
  };
  hero.addEventListener('pointermove', (event) => {
    const rect = hero.getBoundingClientRect();
    tx = (event.clientX - rect.left) / rect.width;
    ty = (event.clientY - rect.top) / rect.height;
    if (!frame) frame = requestAnimationFrame(tick);
  }, { passive: true });
}

function countUp(node, value) {
  if (reducedMotion.matches || value === 0) { node.textContent = value; return; }
  const from = Number(node.textContent) || 0;
  if (from === value) return;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 1200);
    node.textContent = Math.round(from + (value-from) * (1 - (1 - t) ** 4));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderHome(index,refreshing = false) {
  const [experience, projects, resources] = [...$('#stats').querySelectorAll('b')];
  countUp(experience, index.experience.length);
  countUp(projects, index.projects.length);
  countUp(resources, index.resources.length);

  const types = index.taxonomy.experienceTypes.map((type,i) =>
    el('a',{class:'type-link',href:'./experience.html?type='+encodeURIComponent(type.id)},
      el('span',{class:'latin'},pad(i+1)),el('strong',{},type.name),
      el('span',{},index.experience.filter(x=>x.experienceType===type.id).length+' 篇 ↗')));
  $('.type-links')?.remove();
  $('#tiles').before(el('nav',{class:'type-links','aria-label':'按经验类型浏览'},types));
  const tiles = index.taxonomy.directions.map((d,i) => {
    const categories = index.taxonomy.categories.filter(c => c.direction === d.id || index.experience.some(x => x.category === c.id && x.directionIds.includes(d.id)));
    const count = index.experience.filter(x => x.directionIds.includes(d.id)).length;
    return el('a',{class:'tile spot',href:'./experience.html?group='+encodeURIComponent(d.name)},
      el('span',{class:'no'},pad(i+1)),el('h3',{},d.name),
      el('p',{},categories.flatMap(c => c.name === d.name ? c.functions.map(fn => fn.name) : [c.name]).slice(0,4).join(' · ')),
      el('div',{class:'meta'},el('span',{},count+' 篇'),el('span',{class:'go'},'↗')));
  });
  $('#tiles').replaceChildren(...tiles);
  if (!refreshing) reveal(tiles, 0.08);

  const shelf = el('div',{class:'shelf'});
  for (const [key,title] of [['projects','项目记录'],['resources','资料推荐']]) {
    shelf.append(el('section',{},el('a',{class:'text-link',href:'./'+key+'.html'},title+' ↗'),
      index[key].slice(0,3).map(row => el('a',{href:key==='projects' ? './record.html?id='+encodeURIComponent(row.id) :
        (/^https:\/\//i.test(row.url) ? row.url : './resources.html')},row.title))));
  }
  $('.shelf')?.remove();
  $('#recent').after(shelf);
  const recent = index.experience.slice(0, 5).map((entry) => entryRow(index, entry));
  $('#recent').replaceChildren(...(recent.length ? recent : [el('p', { class: 'state' }, el('strong', {}, '还没有经验'), '打开编辑后台写下第一篇。')]));
  if (!refreshing) reveal(recent);
  if (recent.some(row => row.querySelector('[data-score]'))) {
    import('../reactions.js').then(m=>m.counts(refreshing)).then(values=>{
      if (signal.aborted) return;
      document.querySelectorAll('[data-score]').forEach(node=>{ node.textContent = '💩 '+(values[node.dataset.score] || 0); });
    }).catch(()=>{});
  }
}

try { renderHome(initial); } catch {
  $('#tiles').replaceChildren(el('p', { class: 'state' }, loadError));
  $('#recent').replaceChildren();
}

reveal(document.querySelectorAll('.section-head, .stat-row, .step, .cta-band'));

}
