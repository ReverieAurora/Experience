import { $, el, groups, loadIndex, loadError, pad, reducedMotion } from '../core.js';
import { initShell, reveal } from '../shell.js?v=544ff4c';
import { entryRow } from '../entries.js';

initShell('home');

// Inline the inscription SVG so page-level CSS (deep-colour filter, etc.) applies directly.
// Falls back to the <object> already in the HTML if fetch or parse fails.
(async () => {
  const figure = document.querySelector('.hero-art');
  const object = figure?.querySelector('object');
  if (!object) return;
  try {
    const res = await fetch('./assets/img/inscription.node.js', { credentials: 'omit' });
    if (!res.ok) return;
    const txt = await res.text();
    const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || svg.querySelector('parsererror')) return;
    // Let CSS size it; intrinsic aspect ratio comes from viewBox.
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('aria-hidden', 'true'); // figure already has figcaption
    document.adoptNode(svg);
    object.replaceWith(svg);
  } catch { /* keep <object> */ }
})();

// Hero light follows the pointer with easing.
const hero = $('.hero');
if (!reducedMotion.matches && matchMedia('(pointer: fine)').matches) {
  let tx = 0.7, ty = 0.4, x = tx, y = ty, frame = 0;
  const tick = () => {
    x += (tx - x) * 0.06;
    y += (ty - y) * 0.06;
    hero.style.setProperty('--px', `${(x * 100).toFixed(2)}%`);
    hero.style.setProperty('--py', `${(y * 100).toFixed(2)}%`);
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
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 1200);
    node.textContent = Math.round(value * (1 - (1 - t) ** 4));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

try {
  const index = await loadIndex();
  const [experience, projects, resources] = [...$('#stats').querySelectorAll('b')];
  countUp(experience, index.experience.length);
  countUp(projects, index.projects.length);
  countUp(resources, index.resources.length);

  let n = 0;
  const tiles = [];
  for (const group of groups(index.taxonomy)) {
    for (const cat of group.categories) {
      const entries = index.experience.filter((entry) => entry.category === cat.id);
      const functions = cat.functions.filter((fn) => fn.id !== 'other').slice(0, 4).map((fn) => fn.name).join(' · ');
      tiles.push(el('a', { class: 'tile spot', href: `./experience.html?category=${encodeURIComponent(cat.id)}` },
        el('span', { class: 'no' }, pad(++n)),
        el('h3', {}, cat.name),
        el('p', {}, `${group.name} · ${functions}`),
        el('div', { class: 'meta' }, el('span', {}, el('b', {}, entries.length), ' 篇'), el('span', { class: 'go', 'aria-hidden': 'true' }, '↗'))));
    }
  }
  $('#tiles').replaceChildren(...tiles);
  reveal(tiles, 0.08);

  // 按最新排序（首页不做置顶优先，按时间直接展示）
  const recent = index.experience.slice(0, 5).map((entry) => entryRow(index, entry));
  $('#recent').replaceChildren(...(recent.length ? recent : [el('p', { class: 'state' }, el('strong', {}, '还没有经验'), '打开编辑后台写下第一篇。')]));
  reveal(recent);
} catch {
  $('#tiles').replaceChildren(el('p', { class: 'state' }, loadError));
  $('#recent').replaceChildren();
}

reveal(document.querySelectorAll('.section-head, .stat-row, .step, .cta-band'));
