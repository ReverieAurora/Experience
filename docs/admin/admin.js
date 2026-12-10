import { $, el, loadSite } from '/assets/js/core.js';
import { initShell } from '/assets/js/shell.js';
import { initAccounts } from '/admin/accounts.js';

window.__rfnAdminBoot?.started();
initShell('admin');

let _repo = '';
let _indexPromise;
let _branch = 'main';
let apiOrigin = 'https://api.github.com';

// ── GitHub API helpers (read-only, no token needed for public repo) ───────────
async function ghApi(path) {
  const r = await fetch(`${apiOrigin}/repos/${_repo}${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  return r.json();
}

// ── 1. Site status panel ──────────────────────────────────────────────────────
async function loadStatus(data) {
  const rows = [
    ['平台', data.platform || (data.localPreview ? '本地预览' : 'Netlify Functions')],
    ['GitHub 登录', data.oauth ? '已配置' : '未配置 OAuth App', !data.oauth],
  ];
  $('#status').replaceChildren(
    ...rows.map(([key, value, bad]) =>
      el('div', {}, el('dt', {}, key), el('dd', { class: bad ? 'bad' : '' }, value))),
  );
}

$('#sync-now').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true; btn.textContent = '刷新中…';
  try {
    const data = await fetch('/site.node.js', { credentials: 'include' }).then((r) => r.json());
    await loadStatus(data);
    btn.textContent = '刷新状态';
  } catch { btn.textContent = '刷新失败'; }
  finally { btn.disabled = false; }
});

// ── 2. Content stats panel ────────────────────────────────────────────────────
function loadAdminIndex() {
  _indexPromise ||= fetch('/data/index.node.js', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(12000) }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }).catch((error) => {
    _indexPromise = null;
    throw error;
  });
  return _indexPromise;
}

async function loadStats() {
  const panel = $('#stats-panel');
  if (!panel) return;
  try {
    const index = await loadAdminIndex();

    const expCount = index.experience.length;
    const projCount = index.projects.length;
    const resCount = index.resources.length;

    // Per-author contribution
    const authors = new Map();
    for (const e of index.experience) {
      const a = e.author || '（未署名）';
      authors.set(a, (authors.get(a) || 0) + 1);
    }
    const authorRows = [...authors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

    // This week
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const newThisWeek = index.experience.filter((e) => e.date > weekAgo).length;

    panel.replaceChildren(
      el('h2', {}, '内容统计'),
      el('dl', { class: 'status-list' },
        el('div', {}, el('dt', {}, '选型经验'), el('dd', {}, expCount + ' 篇')),
        el('div', {}, el('dt', {}, '项目记录'), el('dd', {}, projCount + ' 个')),
        el('div', {}, el('dt', {}, '资料推荐'), el('dd', {}, resCount + ' 条')),
        el('div', {}, el('dt', {}, '本周新增'), el('dd', {}, newThisWeek + ' 篇')),
      ),
      el('h3', { class: 'panel-sub' }, '贡献排名（经验篇数）'),
      el('dl', { class: 'status-list' },
        ...authorRows.map(([author, count]) =>
          el('div', {}, el('dt', {}, author), el('dd', {}, count + ' 篇')))),
    );
  } catch (err) {
    panel.replaceChildren(el('h2', {}, '内容统计'), el('p', { class: 'panel-desc' }, '读取失败：' + err.message));
  }
}

// ── 3. Recent commits panel ───────────────────────────────────────────────────
async function loadCommits() {
  const panel = $('#commits-panel');
  if (!panel) return;
  try {
    const commits = await ghApi(`/commits?sha=${encodeURIComponent(_branch)}&per_page=10`);
    const rows = commits.map((c) => {
      const msg = c.commit.message.split('\n')[0].slice(0, 72);
      const author = c.commit.author.name || c.author?.login || '—';
      const date = new Date(c.commit.author.date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return el('div', { class: 'commit-row' },
        el('a', { class: 'commit-msg', href: c.html_url, target: '_blank', rel: 'noopener' }, msg),
        el('span', { class: 'commit-meta' }, author + ' · ' + date));
    });
    panel.replaceChildren(el('h2', {}, '最近改动'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, '暂无改动记录')]));
  } catch (err) {
    panel.replaceChildren(el('h2', {}, '最近改动'), el('p', { class: 'panel-desc' }, '读取失败：' + err.message));
  }
}

// ── 4. Deploy status panel ────────────────────────────────────────────────────
async function loadDeploy() {
  const panel = $('#deploy-panel');
  if (!panel) return;
  try {
    const runs = await ghApi(`/actions/runs?branch=${encodeURIComponent(_branch)}&per_page=5`);
    const rows = (runs.workflow_runs || []).map((run) => {
      const icon = run.conclusion === 'success' ? '✓' : run.conclusion === 'failure' ? '✗' : '⋯';
      const level = run.conclusion === 'success' ? 'ok' : run.conclusion === 'failure' ? 'bad' : '';
      const date = new Date(run.updated_at).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return el('div', { class: 'commit-row' },
        el('span', { class: level }, icon + ' ' + run.name),
        el('a', { class: 'commit-meta', href: run.html_url, target: '_blank', rel: 'noopener' }, date + ' ↗'));
    });
    panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, '暂无构建记录')]));
  } catch (err) {
    panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), el('p', { class: 'panel-desc' }, '读取失败：' + err.message));
  }
}

// ── 5. Taxonomy panel ─────────────────────────────────────────────────────────
async function loadTaxonomy() {
  const container = $('#taxonomy-list');
  if (!container) return;
  try {
    const { taxonomy } = await loadAdminIndex();
    const groups = Object.create(null);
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
  } catch (error) {
    container.textContent = `读取分类失败：${error.message || '请求异常'}`;
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────
(async () => {
  try {
    const siteData = await loadSite();
    if (siteData.__error) throw new Error(`站点信息读取失败：${siteData.__error}`);
    if (!siteData.admin) { location.href = '/oauth/admin/start.node.js?next=/admin/'; return; }
    $('#admin-who').textContent = `当前管理员：@${siteData.admin.login}`;
    _repo = siteData.repo || '';
    _branch = siteData.branch || 'main';
    if (siteData.localPreview && ['localhost', '127.0.0.1'].includes(location.hostname)) {
      apiOrigin = '/api/preview/repo';
    }

    await Promise.all([
      loadStatus(siteData),
      loadTaxonomy(),
      loadStats(),
      loadCommits(),
      loadDeploy(),
      initAccounts(),
    ]);
  } catch (error) {
    if (error.message) $('#admin-who').textContent = `错误：${error.message}`;
    window.__rfnAdminBoot?.fail(`后台初始化失败：${error.message || '请求异常'}`, error);
    document.querySelectorAll('[data-admin-loading]').forEach((node) => {
      node.removeAttribute('data-admin-loading');
      node.textContent = `读取失败：${error.message || '请求异常'}`;
      node.classList.add('panel-load-error');
    });
  }
})();
