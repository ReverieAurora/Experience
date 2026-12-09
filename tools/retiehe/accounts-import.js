// CSV: username,name,note,password. A missing password is generated once and returned to admin.
function parseAccountCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  if (typeof text !== 'string' || text.length > 32000) throw Object.assign(new Error('CSV 文件过大或格式不正确。'), { status: 400 });
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  if (quoted) throw Object.assign(new Error('CSV 中有未闭合的引号。'), { status: 400 });
  row.push(field);
  if (row.some(value => value.trim())) rows.push(row);
  if (!rows.length) throw Object.assign(new Error('CSV 中没有账号数据。'), { status: 400 });
  let headers = ['username', 'name', 'note', 'password'];
  if (String(rows[0][0] || '').trim().toLowerCase() === 'username') {
    headers = rows.shift().map(value => String(value || '').trim().toLowerCase());
    if (!headers.includes('username')) throw Object.assign(new Error('CSV 必须包含 username 列。'), { status: 400 });
  }
  if (!rows.length) throw Object.assign(new Error('CSV 中没有账号数据。'), { status: 400 });
  if (rows.length > 25) throw Object.assign(new Error('为保证热铁盒函数在限制时间内完成，单次最多导入 25 个账号。'), { status: 400 });
  const parsed = rows.map((values, index) => {
    if (values.length > headers.length) throw Object.assign(new Error(`第 ${index + 1} 条数据的列数超过表头。`), { status: 400 });
    const item = Object.fromEntries(headers.map((header, i) => [header, values[i] || '']));
    const username = normalizeUsername(item.username);
    if (!item.username) throw Object.assign(new Error(`第 ${index + 1} 条数据缺少用户名。`), { status: 400 });
    return { username, name: item.name || '', note: item.note || '', password: item.password || '' };
  });
  const seen = new Set();
  for (const item of parsed) {
    if (!ACCOUNT_RE.test(item.username)) throw Object.assign(new Error(`用户名 ${item.username || '（空）'} 格式不正确。`), { status: 400 });
    if (seen.has(item.username)) throw Object.assign(new Error(`CSV 中用户名 ${item.username} 重复。`), { status: 400 });
    seen.add(item.username);
    if (item.password && (item.password.length < 12 || item.password.length > 128)) {
      throw Object.assign(new Error(`账号 ${item.username} 的密码需为 12–128 位。`), { status: 400 });
    }
  }
  return parsed;
}
async function importAccounts(csv) {
  const rows = parseAccountCsv(csv);
  for (const item of rows) if (await getAccount(item.username)) {
    throw Object.assign(new Error(`账号 ${item.username} 已存在；本批次未导入。`), { status: 409 });
  }
  const created = [], credentials = [], now = new Date().toISOString();
  for (const item of rows) {
    const password = item.password || generatePassword();
    const user = { username: item.username, name: String(item.name || '').trim().slice(0, 40), note: String(item.note || '').trim().slice(0, 200),
      passwordHash: await hashPassword(password), disabled: false, mustChangePassword: true, version: accountVersion(), createdAt: now, updatedAt: now };
    created.push(user);
    if (!item.password) credentials.push({ username: item.username, password });
  }
  for (const user of created) if (await getAccount(user.username)) {
    throw Object.assign(new Error(`账号 ${user.username} 已存在；本批次未导入。`), { status: 409 });
  }
  for (const user of created) accountDb().set(accountKey(user.username), JSON.stringify(user));
  return { users: created.map(user => accountView(user)), credentials };
}
