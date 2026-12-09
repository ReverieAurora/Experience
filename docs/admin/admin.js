import { $, el, formatDate } from '/assets/js/core.js';
import { initShell } from '/assets/js/shell.js';
initShell('admin');
let _repo = '', _branch = 'main', apiOrigin = 'https://api.github.com', users = [];
async function ghApi(path) {
  const response = await fetch(`${apiOrigin}/repos/${_repo}${path}`, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);
  return response.json();
}
async function loadStatus(data) {
  const rows = [['平台', data.platform || '热铁盒'], ['GitHub 登录', data.oauth ? '已配置' : '未配置 OAuth App', !data.oauth]];
  $('#status').replaceChildren(...rows.map(([key, value, bad]) => el('div', {}, el('dt', {}, key), el('dd', { class: bad ? 'bad' : '' }, value))));
}
$('#sync-now').addEventListener('click', async e => {
  const button = e.currentTarget; button.disabled = true; button.textContent = '刷新中…';
  try { await loadStatus(await fetch('/site.node.js', { credentials: 'include' }).then(r => r.json())); button.textContent = '刷新状态'; }
  catch { button.textContent = '刷新失败'; } finally { button.disabled = false; }
});
async function loadStats() {
  const panel = $('#stats-panel'); if (!panel) return;
  try {
    const response = await fetch('/data/index.node.js', { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const index = await response.json(), authors = new Map();
    for (const entry of index.experience || []) authors.set(entry.author || '（未署名）', (authors.get(entry.author || '（未署名）') || 0) + 1);
    const week = new Date(Date.now() - 7 * 86400000).toISOString();
    const dl = el('dl', { class: 'status-list' });
    for (const [label, value] of [['选型经验', `${index.experience.length} 篇`], ['项目记录', `${index.projects.length} 个`], ['资料推荐', `${index.resources.length} 条`], ['本周新增', `${index.experience.filter(x => x.date > week).length} 篇`]]) dl.append(el('div', {}, el('dt', {}, label), el('dd', {}, value)));
    const rank = [...authors].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const ranking = el('dl', { class: 'status-list' }, ...rank.map(([name, count]) =>
      el('div', {}, el('dt', {}, name), el('dd', {}, `${count} 篇`))));
    panel.replaceChildren(el('h2', {}, '内容统计'), dl, el('h3', { class: 'panel-sub' }, '贡献排名（经验篇数）'), ranking);
  } catch (error) { panel.replaceChildren(el('h2', {}, '内容统计'), el('p', { class: 'panel-desc' }, `读取失败：${error.message}`)); }
}
async function loadCommits() {
  const panel = $('#commits-panel'); if (!panel) return;
  try {
    const commits = await ghApi(`/commits?sha=${encodeURIComponent(_branch)}&per_page=10`);
    const rows = commits.map(commit => el('div', { class: 'commit-row' }, el('a', { class: 'commit-msg', href: commit.html_url, target: '_blank', rel: 'noopener' }, commit.commit.message.split('\n')[0].slice(0, 72)), el('span', { class: 'commit-meta' }, `${commit.commit.author.name || commit.author?.login || '—'} · ${new Date(commit.commit.author.date).toLocaleDateString('zh-CN')}`)));
    panel.replaceChildren(el('h2', {}, '最近改动'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, '暂无改动记录')]));
  } catch (error) { panel.replaceChildren(el('h2', {}, '最近改动'), el('p', { class: 'panel-desc' }, `读取失败：${error.message}`)); }
}
async function loadDeploy() {
  const panel = $('#deploy-panel'); if (!panel) return;
  try {
    const data = await ghApi(`/actions/runs?branch=${encodeURIComponent(_branch)}&per_page=5`);
    const rows = (data.workflow_runs || []).map(run => el('div', { class: 'commit-row' }, el('span', { class: run.conclusion === 'success' ? 'ok' : run.conclusion === 'failure' ? 'bad' : '' }, `${run.conclusion === 'success' ? '✓' : run.conclusion === 'failure' ? '✗' : '⋯'} ${run.name}`), el('a', { class: 'commit-meta', href: run.html_url, target: '_blank', rel: 'noopener' }, `${new Date(run.updated_at).toLocaleDateString('zh-CN')} ↗`)));
    panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, '暂无构建记录')]));
  } catch (error) { panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), el('p', { class: 'panel-desc' }, `读取失败：${error.message}`)); }
}
async function loadTaxonomy() {
  const container = $('#taxonomy-list'); if (!container) return;
  try {
    const response = await fetch('/data/index.node.js', { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { taxonomy } = await response.json(), groups = Object.create(null);
    for (const category of taxonomy.categories || []) (groups[category.group] ||= []).push(category);
    const chips = Object.entries(groups).map(([group, categories]) =>
      el('div', { class: 'taxonomy-group' },
        el('span', { class: 'taxonomy-group-name' }, group),
        el('div', { class: 'taxonomy-chips' }, ...categories.map(category =>
          el('span', { class: 'taxonomy-chip', title: `${category.functions.length} 个功能` }, category.name)))));
    container.replaceChildren(...chips);
  } catch { container.textContent = '读取失败，请刷新重试。'; }
}

async function adminApi(route, { method = 'GET', body } = {}) {
  let url;
  if (route === '/users') url = '/api/admin/users.node.js';
  else if (route === '/users/import') url = '/api/admin/users/import.node.js';
  else url = `/api/admin/users/manage.node.js?u=${encodeURIComponent(decodeURIComponent(route.slice('/users/'.length)))}`;
  const response = await fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) { location.href = '/oauth/admin/start.node.js?next=/admin/'; throw new Error('管理员登录已过期'); }
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}
const usersBody = $('#accounts-list'), accountFilter = $('#account-filter'), secretDialog = $('#account-secret-dialog');
const timeLabel = value => value ? `${formatDate(value)} ${new Date(value).toTimeString().slice(0, 5)}` : '—';
function showSecret(title, description, text, downloadText = '') {
  $('#secret-title').textContent = title; $('#secret-description').textContent = description; $('#secret-value').textContent = text;
  const download = $('#secret-download'); download.hidden = !downloadText;
  download.onclick = () => saveCsv(downloadText);
  $('#secret-copy').onclick = async () => { try { await navigator.clipboard.writeText(text); $('#secret-copy').textContent = '已复制'; } catch { $('#secret-copy').textContent = '请手动选择复制'; } };
  secretDialog.showModal();
}
function saveCsv(text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const a = el('a', { href: url, download: 'team-account-initial-passwords.csv' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function action(label, handler, danger = false) {
  const button = el('button', { type: 'button', class: danger ? 'danger' : null }, label);
  button.addEventListener('click', async () => { button.disabled = true; try { await handler(); } catch (error) { alert(error.message); } finally { button.disabled = false; } });
  return button;
}
function renderAccounts() {
  if (!usersBody) return;
  const needle = accountFilter.value.trim().toLowerCase();
  const matches = users.filter(user => !needle || [user.username, user.name, user.note].join(' ').toLowerCase().includes(needle));
  $('#account-count').textContent = String(users.length);
  usersBody.replaceChildren(...(matches.length ? matches.map(user => {
    const patch = async changes => { const result = await adminApi(`/users/${encodeURIComponent(user.username)}`, { method: 'PATCH', body: changes }); users = users.map(item => item.username === user.username ? result.user : item); renderAccounts(); return result; };
    const actions = [
      action('编辑信息', async () => { const name = prompt('显示名称', user.name || ''); if (name === null) return; const note = prompt('备注', user.note || ''); if (note === null) return; await patch({ name, note }); }),
      action('重置密码', async () => { if (!confirm(`重置 ${user.username} 的密码？旧密码和会话会失效。`)) return; const result = await patch({ resetPassword: true }); showSecret('密码已重置', '请及时复制并安全地交给队员。关闭后无法再次查看。', result.password); }),
      action(user.disabled ? '启用' : '停用', async () => { await patch({ disabled: !user.disabled }); }),
      action('删除', async () => { if (!confirm(`永久删除账号 ${user.username}？`)) return; await adminApi(`/users/${encodeURIComponent(user.username)}`, { method: 'DELETE' }); users = users.filter(item => item.username !== user.username); renderAccounts(); }, true),
    ];
    return el('tr', { class: user.disabled ? 'is-disabled' : null }, el('td', {}, el('span', { class: 'mono' }, user.username)), el('td', {}, user.name || '—', user.note ? el('span', { class: 'sub' }, user.note) : null), el('td', {}, el('span', { class: 'account-state', 'data-disabled': user.disabled }, user.disabled ? '已停用' : '正常')), el('td', { class: 'time' }, timeLabel(user.lastLoginAt)), el('td', {}, el('div', { class: 'row-actions' }, ...actions)));
  }) : [el('tr', {}, el('td', { colspan: 5, class: 'empty' }, users.length ? '没有匹配的账号。' : '尚未创建队员账号。'))]));
}
accountFilter?.addEventListener('input', renderAccounts);
async function refreshAccounts() { const data = await adminApi('/users'); users = data.users || []; renderAccounts(); }
$('#create-account-form')?.addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget, error = $('#create-account-error'), button = form.querySelector('button[type="submit"]'); error.textContent = '';
  const body = Object.fromEntries(new FormData(form)); body.username = body.username.trim().toLowerCase(); if (!body.password) delete body.password;
  button.disabled = true;
  try { const data = await adminApi('/users', { method: 'POST', body }); users.push(data.user); renderAccounts(); form.reset(); if (data.password) showSecret('账号已创建', '初始密码只显示一次，请及时复制并安全地交给队员。', data.password); }
  catch (e) { error.textContent = e.message; } finally { button.disabled = false; }
});
$('#accounts-csv-file')?.addEventListener('change', async event => { const file = event.currentTarget.files[0]; if (file) $('#accounts-csv').value = await file.text(); });
$('#import-accounts')?.addEventListener('click', async event => {
  const button = event.currentTarget, error = $('#import-accounts-error'), csv = $('#accounts-csv').value; error.textContent = '';
  if (!csv.trim()) { error.textContent = '请选择或粘贴 CSV 文件内容。'; return; }
  button.disabled = true; button.textContent = '导入中…';
  try {
    const data = await adminApi('/users/import', { method: 'POST', body: { csv } });
    users = [...users, ...(data.users || [])].sort((a, b) => a.username.localeCompare(b.username)); renderAccounts();
    $('#accounts-csv').value = ''; $('#accounts-csv-file').value = '';
    if (data.credentials?.length) {
      const quote = value => `"${String(value).replaceAll('"', '""')}"`;
      const csvOut = ['username,password', ...data.credentials.map(item => `${quote(item.username)},${quote(item.password)}`)].join('\r\n');
      showSecret(`已导入 ${data.users.length} 个账号`, '以下是自动生成的初始密码，仅显示这一次。请下载并妥善保管；下载后不要把文件留在公用电脑。', csvOut, csvOut);
    } else alert(`已导入 ${data.users.length} 个账号。`);
  } catch (e) { error.textContent = e.message; } finally { button.disabled = false; button.textContent = '校验并导入'; }
});

(async () => {
  try {
    const [me, siteData] = await Promise.all([fetch('/auth/me.node.js', { credentials: 'include', cache: 'no-store' }).then(r => r.json()), fetch('/site.node.js', { credentials: 'include', cache: 'no-store' }).then(r => r.json())]);
    if (!me.admin) { location.href = '/oauth/admin/start.node.js?next=/admin/'; return; }
    $('#admin-who').textContent = `当前管理员：@${me.admin.login}。可在下方管理队员账号密码。`;
    _repo = siteData.repo || ''; _branch = siteData.branch || 'main';
    if (siteData.localPreview && ['localhost', '127.0.0.1'].includes(location.hostname)) apiOrigin = '/api/preview/repo';
    await Promise.all([loadStatus(siteData), loadTaxonomy(), loadStats(), loadCommits(), loadDeploy(), refreshAccounts()]);
  } catch (error) { if ($('#admin-who') && error.message) $('#admin-who').textContent = `错误：${error.message}`; }
})();
