import { el, svg, pageRefresh, refreshSite } from './core.js';

document.querySelector('.login-card')?.prepend(pageRefresh(async () => {
  const site = await refreshSite();
  if (site.user?.mustChangePassword) return '当前账号需要修改初始密码';
  return site.user || site.admin ? '账号已登录' : '当前未登录';
}));

const eye = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
  <path d="M2 12s3.5-6.5 10-6.5 10 6.5 10 6.5-3.5 6.5-10 6.5S2 12 2 12Z"/>
  <circle cx="12" cy="12" r="2.7"/>
  <path class="eye-slash" d="m4 4 16 16"/>
</svg>`;

for (const field of document.querySelectorAll('[data-password-field]')) {
  const input = field.querySelector('input');
  const toggle = el('button', { class: 'password-toggle', type: 'button', 'aria-controls': input.id }, svg(eye));
  const setVisible = (visible) => {
    input.type = visible ? 'text' : 'password';
    toggle.dataset.visible = String(visible);
    const label = visible ? '隐藏密码' : '显示密码';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  };
  toggle.addEventListener('click', () => setVisible(input.type === 'password'));
  input.form?.addEventListener('reset', () => setVisible(false));
  addEventListener('pagehide', () => setVisible(false));
  setVisible(false);
  field.classList.add('is-enhanced');
  field.append(toggle);
}
