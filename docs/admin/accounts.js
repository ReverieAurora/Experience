import { $, el, formatDate } from '../assets/js/core.js';

async function adminApi(route, { method = 'GET', body } = {}) {
  let url;
  if (route === '/users') url = '/api/admin/users.node.js';
  else if (route === '/users/import') url = '/api/admin/users/import.node.js';
  else url = `/api/admin/users/manage.node.js?u=${encodeURIComponent(decodeURIComponent(route.slice('/users/'.length)))}`;
  const response = await fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) { location.href = '/oauth/admin/start.node.js?next=/admin/'; throw new Error('管理员登录已过期'); }
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}
let users = [];
const usersBody = $('#accounts-list'), accountFilter = $('#account-filter'), secretDialog = $('#account-secret-dialog');
const timeLabel = value => value ? `${formatDate(value)} ${new Date(value).toTimeString().slice(0, 5)}` : '—';
function showSecret(title, description, text, downloadText = '') {
  $('#secret-title').textContent = title; $('#secret-description').textContent = description; $('#secret-value').textContent = text;
  $('#secret-copy').textContent = '复制';
  const download = $('#secret-download'); download.hidden = !downloadText;
  download.onclick = () => saveCsv(downloadText);
  $('#secret-copy').onclick = async () => { try { await navigator.clipboard.writeText(text); $('#secret-copy').textContent = '已复制'; } catch { $('#secret-copy').textContent = '请手动选择复制'; } };
  secretDialog.showModal();
}
secretDialog.addEventListener('close', () => {
  $('#secret-value').textContent = '';
  $('#secret-copy').onclick = null;
  $('#secret-download').onclick = null;
});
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
    return el('tr', { class: user.disabled ? 'is-disabled' : null }, el('td', {}, el('span', { class: 'mono' }, user.username)), el('td', {}, user.name || '—', user.note ? el('span', { class: 'sub' }, user.note) : null), el('td', {}, el('span', { class: 'account-state', 'data-disabled': String(user.disabled) }, user.disabled ? '已停用' : user.mustChangePassword ? '待修改密码' : '正常')), el('td', { class: 'time' }, timeLabel(user.lastLoginAt)), el('td', {}, el('div', { class: 'row-actions' }, ...actions)));
  }) : [el('tr', {}, el('td', { colspan: 5, class: 'empty' }, users.length ? '没有匹配的账号。' : '尚未创建队员账号。'))]));
}
accountFilter?.addEventListener('input', renderAccounts);
export async function initAccounts(refreshing = false) {
  try {
    const data = await adminApi('/users');
    users = data.users;
    renderAccounts();
  } catch (error) {
    if (refreshing) throw error;
    usersBody.replaceChildren(el('tr', {}, el('td', { colspan: 5, class: 'empty' }, error.message)));
  }
}
$('#create-account-form')?.addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget, error = $('#create-account-error'), button = form.querySelector('button[type="submit"]'); error.textContent = '';
  const body = Object.fromEntries(new FormData(form)); body.username = body.username.trim().toLowerCase(); if (!body.password) delete body.password;
  button.disabled = true;
  try { const data = await adminApi('/users', { method: 'POST', body }); users.push(data.user); renderAccounts(); form.reset(); if (data.password) showSecret('账号已创建', '初始密码只显示一次，请及时复制并安全地交给队员。', data.password); }
  catch (e) { error.textContent = e.message; } finally { button.disabled = false; }
});
const csvPicker = $('#accounts-csv-file');
const csvChooser = $('#choose-accounts-csv');
const csvName = $('#accounts-csv-name');
const csvInput = $('#accounts-csv');
const csvImport = $('#import-accounts');
csvInput.addEventListener('input', () => { csvName.textContent = ''; });
csvChooser.addEventListener('click', () => csvPicker.click());
csvPicker.addEventListener('change', async () => {
  const file = csvPicker.files[0];
  csvPicker.value = '';
  if (!file) return;
  const error = $('#import-accounts-error');
  error.textContent = '';
  csvChooser.disabled = csvImport.disabled = csvInput.readOnly = true;
  try {
    if (!/\.csv$/i.test(file.name)) throw new Error('请选择 .csv 文件。');
    csvInput.value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    csvName.textContent = file.name;
  } catch (cause) {
    error.textContent = cause instanceof TypeError ? '无法读取文件，请使用 UTF-8 编码的 CSV。' : cause.message;
  } finally {
    csvChooser.disabled = csvImport.disabled = csvInput.readOnly = false;
  }
});
$('#import-accounts')?.addEventListener('click', async event => {
  const button = event.currentTarget, error = $('#import-accounts-error'), csv = $('#accounts-csv').value; error.textContent = '';
  if (!csv.trim()) { error.textContent = '请选择或粘贴 CSV 文件内容。'; return; }
  button.disabled = csvChooser.disabled = csvInput.readOnly = true;
  button.textContent = '导入中…';
  try {
    const data = await adminApi('/users/import', { method: 'POST', body: { csv } });
    users = [...users, ...(data.users || [])].sort((a, b) => a.username.localeCompare(b.username)); renderAccounts();
    csvInput.value = '';
    csvName.textContent = '';
    if (data.credentials?.length) {
      const quote = value => `"${String(value).replaceAll('"', '""')}"`;
      const csvOut = ['username,password', ...data.credentials.map(item => `${quote(item.username)},${quote(item.password)}`)].join('\r\n');
      showSecret(`已导入 ${data.users.length} 个账号`, '以下是自动生成的初始密码，仅显示这一次。请下载并妥善保管；下载后不要把文件留在公用电脑。', csvOut, csvOut);
    } else alert(`已导入 ${data.users.length} 个账号。`);
  } catch (e) { error.textContent = e.message; } finally {
    button.disabled = csvChooser.disabled = csvInput.readOnly = false;
    button.textContent = '校验并导入';
  }
});
