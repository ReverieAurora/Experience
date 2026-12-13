import { $, el, loadSite, refreshSite, loadIndex, refreshIndex } from '../assets/js/core.js';
import { initShell } from '../assets/js/shell.js?v=544ff4c';
import { initAccounts } from './accounts.js';
import { initReviews, refreshReviews } from './reviews.js';

window.__rfnAdminBoot?.started();
initShell('admin',async () => {
  const site = await refreshSite();
  if (!site.admin || site.admin.login !== (await loadSite()).admin?.login) {
    location.replace('/oauth/admin/start.node.js?next=/admin/');
    return;
  }
  const panel = location.hash.slice(1);
  if (panel === 'reviews') {
    await refreshReviews();
  } else if (panel === 'members') {
    await initAccounts(true);
  } else if (panel === 'sync') {
    await loadStatus(site);
  } else if (panel === 'content') {
    await refreshIndex();
    await loadTaxonomy();
  } else {
    _dashboardPromise = null;
    await Promise.all([refreshIndex(),loadAdminDashboard()]);
    await Promise.all([loadStats(),loadCommits(),loadDeploy()]);
  }
  return '当前栏目已更新';
});

let _dashboardPromise;

async function loadAdminDashboard() {
  _dashboardPromise ||= fetch('/admin/dashboard.node.js', {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(12000),
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }).catch((error) => {
    _dashboardPromise = null;
    throw error;
  });
  return _dashboardPromise;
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
async function loadStats() {
  const panel = $('#stats-panel');
  if (!panel) return;
  try {
    const index = await loadIndex();

    const expCount = index.experience.length;
    const typeCounts = new Map((index.taxonomy?.experienceTypes || []).map((item) => [item.name, 0]));
    for (const e of index.experience) { const type = index.taxonomy?.experienceTypes?.find((item) => item.id === e.experienceType)?.name; if (type) typeCounts.set(type, (typeCounts.get(type) || 0) + 1); }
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
        el('div', {}, el('dt', {}, '经验分享'), el('dd', {}, expCount + ' 篇')),
        el('div', {}, el('dt', {}, '项目记录'), el('dd', {}, projCount + ' 个')),
        el('div', {}, el('dt', {}, '资料推荐'), el('dd', {}, resCount + ' 条')),
        el('div', {}, el('dt', {}, '本周新增'), el('dd', {}, newThisWeek + ' 篇')),
      ),
      el('h3', { class: 'panel-sub' }, '经验类型分布'),
      el('dl', { class: 'status-list' }, ...[...typeCounts.entries()].map(([name, count]) => el('div', {}, el('dt', {}, name), el('dd', {}, count + ' 篇')))),
      el('h3',{class:'panel-sub'},'经验方向分布（含交叉方向）'),
      el('dl',{class:'status-list'},index.taxonomy.directions.map(dir => el('div',{},
        el('dt',{},dir.name),el('dd',{},index.experience.filter(e => (e.directionIds || [e.directionId]).includes(dir.id)).length+' 篇')))),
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
    const snapshot = await loadAdminDashboard();
    const commits = snapshot.commits || [];
    const rows = commits.map((c) => {
      const msg = c.commit.message.split('\n')[0].slice(0, 72);
      const author = c.commit.author.name || c.author?.login || '—';
      const date = new Date(c.commit.author.date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return el('div', { class: 'commit-row' },
        el('a', { class: 'commit-msg', href: c.html_url, target: '_blank', rel: 'noopener' }, msg),
        el('span', { class: 'commit-meta' }, author + ' · ' + date));
    });
    const error = snapshot.errors?.commits;
    panel.replaceChildren(el('h2', {}, '最近改动'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, error || '暂无改动记录')]),
      ...(error && rows.length ? [el('p', { class: 'panel-desc' }, error)] : []));
  } catch (err) {
    panel.replaceChildren(el('h2', {}, '最近改动'), el('p', { class: 'panel-desc' }, '读取失败：' + err.message));
  }
}

// ── 4. Deploy status panel ────────────────────────────────────────────────────
async function loadDeploy() {
  const panel = $('#deploy-panel');
  if (!panel) return;
  try {
    const snapshot = await loadAdminDashboard();
    const runs = snapshot.workflow_runs || [];
    const rows = runs.map((run) => {
      const icon = run.conclusion === 'success' ? '✓' : run.conclusion === 'failure' ? '✗' : '⋯';
      const level = run.conclusion === 'success' ? 'ok' : run.conclusion === 'failure' ? 'bad' : '';
      const date = new Date(run.updated_at).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return el('div', { class: 'commit-row' },
        el('span', { class: level }, icon + ' ' + run.name),
        el('a', { class: 'commit-meta', href: run.html_url, target: '_blank', rel: 'noopener' }, date + ' ↗'));
    });
    const error = snapshot.errors?.workflow_runs;
    panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), ...(rows.length ? rows : [el('p', { class: 'panel-desc' }, error || '暂无构建记录')]),
      ...(error && rows.length ? [el('p', { class: 'panel-desc' }, error)] : []));
  } catch (err) {
    panel.replaceChildren(el('h2', {}, 'GitHub Actions 构建'), el('p', { class: 'panel-desc' }, '读取失败：' + err.message));
  }
}

// ── 5. Taxonomy panel ─────────────────────────────────────────────────────────
async function loadTaxonomy() {
  const container = $('#taxonomy-list');
  if (!container) return;
  try {
    const { taxonomy } = await loadIndex();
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
    await Promise.all([
      loadStatus(siteData),
      loadTaxonomy(),
      loadStats(),
      loadCommits(),
      loadDeploy(),
      initAccounts(),
      initReviews({ localPreview: siteData.localPreview === true }),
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


// Keep forms mounted when changing panels so edits and upload selections survive.
const sections = [
  ['overview','数据概览','.console-grid-3'],
  ['reviews','投稿审核','.review-panel'],
  ['content','分类与参数','[aria-labelledby="taxonomy-title"]'],
  ['members','成员管理','.account-tools,.account-panel'],
  ['sync','站点同步','.console-grid-single'],
];
const nav = el('nav',{class:'console-nav','aria-label':'后台工作区'});
const panels = el('div',{class:'console-panels'});
const workspace = el('div',{class:'console-workspace'},nav,panels);
for (const [id,label,selector] of sections) {
  nav.append(el('a',{href:'#'+id},label));
  const section = el('div',{id},...document.querySelectorAll('#main > '+selector));
  panels.append(section);
}
const reviewLink = nav.querySelector('[href="#reviews"]');
const reviewCount = panels.querySelector('#review-count');
const syncReviewCount = () => {
  const n = Number(reviewCount.textContent);
  reviewLink.textContent = n ? '投稿审核 · '+n : '投稿审核';
};
new MutationObserver(syncReviewCount).observe(reviewCount,{childList:true,subtree:true,characterData:true});
syncReviewCount();
nav.append(el('a',{href:'/editor/'},'内容管理 ↗'));
$('#main').append(workspace);
function showPanel() {
  const current = sections.find(([id]) => '#'+id === location.hash)?.[0] || 'overview';
  for (const panel of panels.children) panel.hidden = panel.id !== current;
  for (const link of nav.children) {
    if (link.hash === '#'+current) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
showPanel();
addEventListener('hashchange',showPanel);
