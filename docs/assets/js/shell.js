import { initGlassMotion, applyGlassTheme } from './glass-motion.js';
// Header, footer, theme, search mount and ambient motion shared by every page.
import { $, $$, el, svg, icons, pageRefresh, loadSite, readPreference, reducedMotion, savePreference } from './core.js';
import { initSearch } from './search.js';

const nav = [
  ['home', '/index.html', '总览'],
  ['experience', '/experience.html', '经验分享'],
  ['projects', '/projects.html', '项目记录'],
  ['resources', '/resources.html', '资料推荐'],
];

function header(page, onRefresh) {
  const searchButton = el('button', { class: 'icon-btn', type: 'button', 'data-search': '', 'aria-label': '搜索（Ctrl K）' },
    svg(icons.search), el('kbd', {}, navigator.platform?.startsWith('Mac') ? '⌘K' : 'Ctrl K'));
  const themeButton = el('button', { class: 'icon-btn theme-btn', type: 'button', 'aria-label': '切换深浅色' });
  const write = el('a', { class: 'btn btn-sm write-btn', href: '/editor/', target: '_blank', rel: 'noopener', 'aria-label': '写作后台' }, svg(icons.pen), el('span', {}, '写作后台'));
  const adminBtn = el('a', { class: 'btn btn-sm admin-btn', href: '/admin/', 'aria-label': '管理后台', hidden: true }, '管理后台');
  loadSite().then((site) => { if (site?.admin) adminBtn.hidden = false; });
  return el('div', { class: 'wrap header-inner' },
    el('a', { class: 'brand', href: '/index.html', 'aria-label': '机你太美 · 首页' },
      el('img', { src: '/assets/img/team-logo.svg', width: 486, height: 416, alt: '' }),
      el('span', {}, el('strong', {}, '机你太美'), el('small', {}, 'Robotics Field Notes'))),
    el('nav', { class: 'site-nav', 'aria-label': '主要导航' },
      nav.map(([id, href, label]) => el('a', { href, 'aria-current': id === page || (page === 'record' && id === document.body.dataset.section) ? 'page' : null }, el('span',{class:'nav-glass','aria-hidden':'true'}),label))),
    el('div', { class: 'header-actions' }, searchButton, pageRefresh(onRefresh), themeButton, adminBtn, accountButton(), page === 'editor' ? null : write));
}

const userIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.3-3.6 4.2-5.4 7.5-5.4s6.2 1.8 7.5 5.4"/></svg>';

/** Account button: who is signed in, admin console link (for admins) and sign out. */
function accountButton() {
  const wrap = el('div', { class: 'account', hidden: true });
  const button = el('button', { class: 'icon-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': '账号' }, svg(userIcon));
  const menu = el('div', { class: 'account-menu', role: 'menu', hidden: true });
  wrap.append(button, menu);
  const close = () => { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    menu.hidden = !menu.hidden;
    button.setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', (event) => { if (!wrap.contains(event.target)) close(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  loadSite().then((site) => {
    if (!site.user && !site.admin) return; // static preview without the gateway
    const who = site.user ? (site.user.name || site.user.username) : `@${site.admin.login}`;
    const logout = el('button', { type: 'button', role: 'menuitem' }, '退出登录');
    logout.addEventListener('click', async () => {
      await fetch('/auth/logout.node.js', { method: 'POST' }).catch(() => {});
      try { sessionStorage.removeItem('rfn.auth');
        sessionStorage.removeItem('rfn.site'); } catch (e) {}
      try { localStorage.setItem('rfn.session',String(Date.now())); } catch {}
      location.href = '/login.html';
    });
    menu.append(
      el('p', {}, '已登录', el('b', {}, who)),
      ...(site.admin ? [el('a', { href: '/admin/', role: 'menuitem' }, '管理后台')] : []),
      el('a', { href: '/editor/', target: '_blank', rel: 'noopener', role: 'menuitem' }, '编辑后台'),
      logout);
    wrap.hidden = false;
  });
  return wrap;
}

function footer() {
  const repo = el('a', { href: 'https://github.com/', rel: 'noopener' }, 'GitHub 仓库 ↗');
  loadSite().then((site) => { if (site.repo) repo.href = `https://github.com/${site.repo}`; });
  return el('div', { class: 'wrap footer-inner' },
    el('span', { class: 'latin' }, 'Robotics Field Notes'),
    el('span', {}, '机你太美 · 把赛场经验，留给下一届。'),
    el('nav', { 'aria-label': '页脚' }, el('a', { href: '/editor/', target: '_blank', rel: 'noopener' }, '编辑后台'),
      el('a', { href:'https://github.com/ReverieAurora/Experience/tree/feature/retiehe-compatible/tools/glass', rel:'noopener' }, '玻璃组件源码'),
      repo));
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]')?.setAttribute('content', theme === 'night' ? '#090b0f' : '#f3f0e9');
  const button = $('.theme-btn');
  if (button) {
    applyGlassTheme(button, theme !== 'night');
    button.setAttribute('aria-pressed', String(theme === 'night'));
    button.title = theme === 'night' ? '切换到浅色' : '切换到深色';
  }
}

function initTheme() {
  const system = matchMedia('(prefers-color-scheme: dark)');
  let explicit = ['day', 'night'].includes(readPreference('robotics-field-notes.theme'));
  setTheme(document.documentElement.dataset.theme);
  system.addEventListener('change', (event) => { if (!explicit) setTheme(event.matches ? 'night' : 'day'); });
  const button = $('.theme-btn');
  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'night' ? 'day' : 'night';
    explicit = true;
    savePreference('robotics-field-notes.theme', next);
    if (!document.startViewTransition || reducedMotion.matches) { setTheme(next); return; }
    const { left, top, width, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const root = document.documentElement;
    root.style.setProperty('--theme-origin', `${x}px ${y}px`);
    root.style.setProperty('--theme-radius', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    root.classList.add('theme-switching');
    document.startViewTransition(() => setTheme(next)).finished.catch(() => {}).finally(() => root.classList.remove('theme-switching'));
  });
}

/** Fade elements in as they scroll into view. */
const revealObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' })
  : null;

export function reveal(nodes, step = 0.06) {
  [...nodes].forEach((node, i) => {
    if (!revealObserver || reducedMotion.matches || document.body.classList.contains('in-app')) return;
    node.classList.add('reveal');
    node.style.setProperty('--delay', `${Math.min(i, 8) * step}s`);
    revealObserver.observe(node);
  });
}

/** Soft spotlight that follows the pointer inside .spot elements. */
function initSpotlight() {
  if (reducedMotion.matches || !matchMedia('(pointer:fine)').matches) return;
  let frame = 0, latest;
  document.addEventListener('pointermove', event => {
    latest = event;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const target = latest.target.closest?.('.spot,.panel,.login-card,.type-link,.ed-item');
      if (!target?.isConnected) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', (latest.clientX - rect.left)+'px');
      target.style.setProperty('--my', (latest.clientY - rect.top)+'px');
    });
  }, { passive:true });
}

let refreshCurrent;
export function initShell(page, onRefresh) {
  refreshCurrent = onRefresh;
  const write = $('.site-header .write-btn');
  if (write && page !== 'experience') write.href='/editor/';
  document.body.dataset.page = page;
  if ($('.site-header .header-inner')) {
    const nav = $('.site-nav');
    const last = nav.querySelector('[aria-current]');
    const next = nav.querySelector('[href="/'+(page === 'home' ? 'index' : page)+'.html"]');
    if (next && last !== next) {
      const from = last?.getBoundingClientRect();
      last?.removeAttribute('aria-current');
      next.setAttribute('aria-current','page');
      if (from && !reducedMotion.matches) {
        const to = next.getBoundingClientRect();
        next.querySelector('.nav-glass').animate([
          {transform:'translateX('+(from.left-to.left+(from.width-to.width)/2)+'px) scaleX('+from.width/to.width+')'},
          {transform:'translateX(0) scaleX(1.12) scaleY(.94)',offset:.72},
          {transform:'none'}
        ],{duration:340,easing:'cubic-bezier(.2,.75,.24,1)'});
      }
    }
    return;
  }
  document.body.prepend(el('div', { class: 'ambient', 'aria-hidden': 'true' }));
  const headerNode = $('.site-header');
  headerNode.replaceChildren(header(page, () => refreshCurrent()));
  // Share a named title across list/detail navigation, including browser Back.
  const matchTitle = (url) => {
    document.querySelectorAll('[data-transition-title]').forEach(n => { n.style.viewTransitionName=''; delete n.dataset.transitionTitle; });
    if (!url) return;
    const target = new URL(url);
    const id = target.searchParams.get('id');
    const title = page === 'record' ? document.querySelector('.article-head h1') :
      id && document.querySelector('.entry[data-id="'+CSS.escape(id)+'"] h3');
    if (title) { title.dataset.transitionTitle=''; title.style.viewTransitionName='article-title'; }
  };
  addEventListener('pageswap',e => { if (e.viewTransition) matchTitle(e.activation?.entry.url); });
  addEventListener('pagereveal',e => {
    if (e.viewTransition) matchTitle(window.navigation?.activation?.from?.url);
  });
  $('.site-footer')?.replaceChildren(footer());
  initTheme();
  initSearch();
  initSpotlight();
  initGlassMotion();
  try {
    if (Object.keys(localStorage).some(key => key.startsWith('rfn.throws.') && key.includes('.batch.'))) {
      import('./reactions.js').catch(() => {});
    }
  } catch {}
  let settled;
  const onScroll = event => {
    headerNode.classList.toggle('is-scrolled', scrollY > 12);
    if (!event) return;
    if (!settled) headerNode.classList.add('moving');
    clearTimeout(settled);
    settled = setTimeout(() => { headerNode.classList.remove('moving'); settled = 0; },150);
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

export { $$ };

export function initFilterDrawer(signal) {
  const toggle = $('.filters-toggle');
  toggle.addEventListener('click', () => {
    const open = $('#filters').dataset.open !== 'true';
    $('#filters').dataset.open = String(open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '查看结果' : '筛选条件';
  });

  addEventListener('keydown', e => { if (e.key === 'Escape' && $('#filters').dataset.open === 'true') toggle.click(); }, {signal});
}
