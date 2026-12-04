import { $, el } from '/assets/js/core.js';
import { initShell } from '/assets/js/shell.js';

initShell('admin');

async function loadStatus() {
  const data = await fetch('/api/admin/status.node.js', { credentials: 'include' })
    .then((r) => {
      if (r.status === 401) { location.href = '/oauth/admin/start.node.js?next=/admin/'; throw new Error(); }
      return r.json();
    });
  const rows = [
    ['平台', data.platform || '热铁盒 Serverless'],
    ['GitHub 登录', data.oauth ? '已配置' : '未配置 OAuth App', !data.oauth],
  ];
  $('#status').replaceChildren(
    ...rows.map(([key, value, bad]) =>
      el('div', {}, el('dt', {}, key), el('dd', { class: bad ? 'bad' : null }, value))),
  );
}

$('#sync-now').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = '刷新中…';
  try { await loadStatus(); button.textContent = '刷新状态'; }
  catch { button.textContent = '刷新失败'; }
  finally { button.disabled = false; }
});

async function loadTaxonomy() {
  const container = $('#taxonomy-list');
  try {
    const res = await fetch('/content/taxonomy.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const taxonomy = await res.json();
    const groups = {};
    for (const cat of taxonomy.categories || []) {
      (groups[cat.group] = groups[cat.group] || []).push(cat);
    }
    const chips = Object.entries(groups).map(([group, cats]) =>
      el('div', { class: 'taxonomy-group' },
        el('span', { class: 'taxonomy-group-name' }, group),
        el('div', { class: 'taxonomy-chips' },
          ...cats.map((cat) =>
            el('span', { class: 'taxonomy-chip', title: `${cat.functions.length} 个功能` }, cat.name)))));
    container.replaceChildren(...chips);
  } catch {
    container.textContent = '读取失败，请刷新重试。';
  }
}

(async () => {
  try {
    const me = await fetch('/auth/me.node.js', { credentials: 'include' }).then((r) => r.json());
    if (!me.admin) { location.href = '/oauth/admin/start.node.js?next=/admin/'; return; }
    $('#admin-who').textContent = `当前管理员：@${me.admin.login}`;
    await Promise.all([loadStatus(), loadTaxonomy()]);
  } catch (error) {
    if (error.message) $('#admin-who').textContent = `错误：${error.message}`;
  }
})();
