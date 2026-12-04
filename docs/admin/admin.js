import { $, el, formatDate } from '/assets/js/core.js';
import { initShell } from '/assets/js/shell.js';

initShell('admin');

const tbody = $('#users');
const filter = $('#user-filter');
const dialog = $('#secret-dialog');
let users = [];

async function api(path, { method = 'GET', body } = {}) {
  // Map legacy paths to new .node.js cloud function endpoints.
  // /users/:username  → /users/manage.node.js?u=:username
  // /users or /status → /users.node.js or /status.node.js
  let url;
  const userMatch = path.match(/^\/users\/([^/]+)$/);
  if (userMatch) {
    url = `/api/admin/users/manage.node.js?u=${encodeURIComponent(decodeURIComponent(userMatch[1]))}`;
  } else {
    url = `/api/admin${path}.node.js`;
  }
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) { location.href = '/oauth/admin/start.node.js?next=/admin/'; throw new Error('登录已过期'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

const time = (iso) => (iso ? `${formatDate(iso)} ${new Date(iso).toTimeString().slice(0, 5)}` : '—');

function showSecret(title, text, password) {
  $('#secret-title').textContent = title;
  $('#secret-text').textContent = text;
  $('#secret-value').textContent = password;
  $('#secret-copy').textContent = '复制';
  dialog.showModal();
}
$('#secret-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#secret-value').textContent); $('#secret-copy').textContent = '已复制'; }
  catch { $('#secret-copy').textContent = '请手动复制'; }
});

function action(label, handler, className) {
  const button = el('button', { type: 'button', class: className }, label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await handler(); } catch (error) { alert(error.message); } finally { button.disabled = false; }
  });
  return button;
}

function row(user) {
  const replace = (next) => { users = users.map((item) => (item.username === next.username ? next : item)); render(); };
  return el('tr', { class: user.disabled ? 'is-disabled' : null },
    el('td', {}, el('span', { class: 'mono' }, user.username)),
    el('td', {}, user.name || '—', user.note ? el('span', { class: 'sub' }, user.note) : null),
    el('td', {}, el('span', { class: 'badge', 'data-level': user.disabled ? '' : 'bench' }, user.disabled ? '已停用' : '正常')),
    el('td', { class: 'time' }, time(user.lastLoginAt)),
    el('td', { class: 'time' }, formatDate(user.createdAt)),
    el('td', {}, el('div', { class: 'row-actions' },
      action('重置密码', async () => {
        if (!confirm(`为 ${user.username} 生成新密码？原密码和已有登录会立即失效。`)) return;
        const data = await api(`/users/${encodeURIComponent(user.username)}`, { method: 'PATCH', body: { resetPassword: true } });
        replace(data.user);
        showSecret('新密码', `请把新密码发给 ${user.name || user.username}。关闭后将无法再次查看。`, data.password);
      }),
      action('强制下线', async () => {
        const data = await api(`/users/${encodeURIComponent(user.username)}`, { method: 'PATCH', body: { signOut: true } });
        replace(data.user);
      }),
      action(user.disabled ? '启用' : '停用', async () => {
        const data = await api(`/users/${encodeURIComponent(user.username)}`, { method: 'PATCH', body: { disabled: !user.disabled } });
        replace(data.user);
      }),
      action('删除', async () => {
        if (!confirm(`删除账号 ${user.username}？此操作不能撤销。`)) return;
        await api(`/users/${encodeURIComponent(user.username)}`, { method: 'DELETE' });
        users = users.filter((item) => item.username !== user.username);
        render();
      }, 'danger'))));
}

function render() {
  const words = filter.value.trim().toLowerCase();
  const list = users.filter((user) => !words || [user.username, user.name, user.note].join(' ').toLowerCase().includes(words));
  $('#user-count').textContent = users.length;
  tbody.replaceChildren(...(list.length ? list.map(row)
    : [el('tr', {}, el('td', { colspan: 6, class: 'empty' }, users.length ? '没有匹配的账号。' : '还没有账号。在上方新建第一个。'))]));
}
filter.addEventListener('input', render);

$('#create-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = $('#create-error');
  const body = Object.fromEntries(new FormData(form));
  body.username = body.username.trim().toLowerCase();
  if (!body.password) delete body.password;
  error.textContent = '';
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const data = await api('/users', { method: 'POST', body });
    users = [...users, data.user].sort((a, b) => a.username.localeCompare(b.username));
    render();
    form.reset();
    if (data.password) showSecret('账号已创建', `用户名 ${data.user.username}。请把这个初始密码发给对方，关闭后将无法再次查看。`, data.password);
  } catch (err) {
    error.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

async function loadStatus() {
  const data = await api('/status');
  const rows = [
    ['平台', '热铁盒 Serverless'],
    ['GitHub 登录', data.oauth ? '已配置' : '未配置 OAuth App', !data.oauth],
  ];
  $('#status').replaceChildren(...rows.map(([key, value, bad]) => el('div', {}, el('dt', {}, key), el('dd', { class: bad ? 'bad' : null }, value))));
}

$('#sync-now').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = '此平台无需手动同步';
  try { await loadStatus(); }
  finally { button.disabled = false; button.textContent = '刷新状态'; }
});

try {
  const [{ users: list }] = await Promise.all([api('/users'), loadStatus()]);
  users = list;
  render();
  const me = await fetch('/auth/me.node.js').then((r) => r.json());
  if (me.admin) $('#admin-who').textContent = `当前管理员：@${me.admin.login}。为队员分配登录账号；停用或重置密码后，对方已有的登录会立即失效。`;
} catch (error) {
  tbody.replaceChildren(el('tr', {}, el('td', { colspan: 6, class: 'empty' }, error.message)));
}

// Load taxonomy categories
(async () => {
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
})();