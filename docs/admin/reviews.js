import { contentChanged } from '../assets/js/archive.js';
import { loadIndex } from '../assets/js/archive.js';
import { inlineOptionName } from '../assets/js/article-options.js';
import { $, el } from '../assets/js/core.js';

const TOKEN_KEY = 'rfn.gh_token';
let _token = '';
let _localPreview = false;

function readToken() {
  try { _token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch { _token = ''; }
  return _token;
}

function requestToken() {
  return new Promise((resolve, reject) => {
    const popup = window.open('/oauth/editor/start.node.js', '_blank', 'width=640,height=720');
    if (!popup) { reject(new Error('弹窗被浏览器阻止，请允许弹窗后重试。')); return; }
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      popup.close();
      reject(new Error('GitHub 授权超时，请重试。'));
    }, 120_000);
    function onMessage(event) {
      if (event.origin !== location.origin || event.source !== popup || !['gh_token', 'gh_error'].includes(event.data?.type)) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (event.data.type === 'gh_error') reject(new Error(event.data.error || 'GitHub 授权失败。'));
      else {
        _token = event.data.token;
        try { sessionStorage.setItem(TOKEN_KEY, _token); } catch {}
        resolve(_token);
      }
    }
    window.addEventListener('message', onMessage);
  });
}

const reviewUrl = (id) => `/admin/submissions.node.js?id=${encodeURIComponent(id)}`;

async function reviewRequest(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(25000), ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { status: response.status });
  return data;
}

async function resolveItem(item, status, details) {
  return reviewRequest(reviewUrl(item.id), {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, ...details }),
  });
}

export let refreshReviews;
export function initReviews({ localPreview = false }) {
  _localPreview = localPreview;
  const container = $('#reviews-list');
  const count = $('#review-count');
  const refresh = $('#reviews-refresh');

  async function load(inPlace = false) {
    if (refresh.disabled) return;
    refresh.disabled = true;
    if (!inPlace) container.replaceChildren(el('span', { class: 'panel-loading' }, el('span', { class: 'loading-spinner', 'aria-hidden': 'true' }), '读取待审核文章…'));
    try {
      const data = await reviewRequest('/admin/submissions.node.js');
      const submissions = data.submissions || [];
      if (inPlace && [...container.querySelectorAll('.review-item')].some(card =>
        card.querySelector('textarea')?.value.trim() && !submissions.some(item=>item.id+'-'+item.status === card.dataset.review)))
        throw new Error('有稿件状态已变化，请先保留已填写的驳回原因');
      count.textContent = String(submissions.length);
      if (!submissions.length) {
        container.replaceChildren(el('p', { class: 'panel-desc' }, '目前没有待审核文章。'));
        return;
      }
      const list = el('div', { class: 'review-list' });
      const existing = new Map([...container.querySelectorAll('.review-item')].map(card=>[card.dataset.review,card]));
      for (const item of submissions) list.append(existing.get(item.id+'-'+item.status) || renderItem(item));
      container.replaceChildren(list);
    } catch (error) {
      if (inPlace) throw error;
      container.replaceChildren(el('p', { class: 'review-error' }, `待审核文章读取失败：${error.message}`));
    } finally { refresh.disabled = false; }
  }

  function renderItem(item) {
    const error = el('p', { class: 'review-error', role: 'alert' });
    const approve = el('button', { class: 'btn btn-sm', type: 'button' }, item.status === 'publishing' ? '重试发布' : '批准并发布');
    const note = el('textarea', { class: 'input', rows: '2', maxlength: '500', 'aria-label': '驳回原因', placeholder: '填写驳回原因' });
    const reject = el('button', { class: 'btn btn-quiet btn-sm', type: 'button' }, '驳回');
    const rejection = el('details', { class: 'review-preview' }, el('summary', {}, '驳回稿件'), note, reject);
    const preview = el('details', { class: 'review-preview' }, el('summary', {}, '查看完整稿件'));
    const body = el('div', { class: 'review-body' });
    preview.append(body);
    let loaded = false;
    preview.addEventListener('toggle', async () => {
      if (!preview.open || loaded) return;
      loaded = true;
      body.textContent = '正在读取稿件…';
      try {
        const { submission } = await reviewRequest(reviewUrl(item.id));
        const entry = JSON.parse(submission.content);
        const { body: markdown, memberOwner, ...fields } = entry;
        if (fields.category) {
          const {taxonomy,experience} = await loadIndex();
          const cat = taxonomy.categories.find(c => c.id === fields.category);
          const old = experience.find(i => i.path === submission.path);
          const describe = article => {
            const primary = taxonomy.categories.find(c => c.id === article.category);
            const extras = (article.extraDirectionIds || []).map(id => taxonomy.directions.find(d => d.id === id)?.name || id);
            return [taxonomy.experienceTypes.find(t => t.id === article.experienceType)?.name || article.experienceType,
              primary?.group, primary?.name, extras.length ? '交叉方向 · ' + extras.join('、') : ''].filter(Boolean).join(' / ');
          };
          const optionName = (list,id) => list?.find(item=>item.id === id)?.name || inlineOptionName(id) || id || '不显示';
          fields.function = optionName(cat?.functions,fields.function);
          fields.evidence = optionName(taxonomy.evidence,fields.evidence);
          fields.classification = describe(fields);
          if (old && describe(old) !== fields.classification) fields.classification = describe(old) + ' → ' + fields.classification;
        }
        if (fields.templateType) {
          fields.templateType = {experience:'经验分享',resource:'资料推荐',projects:'项目记录'}[fields.templateType];
          fields.blocks = (fields.blocks || []).map(b=>[b.kind,b.label,b.content].filter(Boolean).join(' · ')).join('\n\n');
        }
        const labels = { templateType:'模板类型', blocks:'正文区块', summary:'摘要', classification:'文章归属', function: '功能', tags: '标签', evidence: '验证方法', links: '相关链接',
          season: '赛季', area: '领域', status: '状态', reuse: '复用说明', docs: '项目文档', repository: '仓库',
          kind: '类型', publisher: '来源', url: '资料链接', author: '作者', date: '日期' };
        const rows = Object.entries(labels).filter(([key]) => fields[key] != null && fields[key] !== '');
        body.replaceChildren(el('p', {}, '正文'), el('pre', {}, markdown || '（正文为空）'),
          el('dl', {}, ...rows.flatMap(([key, label]) => [el('dt', {}, label), el('dd', {},
            typeof fields[key] === 'string' ? fields[key] : JSON.stringify(fields[key]))])));
      } catch (cause) {
        loaded = false;
        body.textContent = `稿件读取失败：${cause.message}。可收起后重试。`;
      }
    });
    const card = el('article', { class: 'review-item', dataset:{review:item.id+'-'+item.status} },
      el('h3', { class: 'review-title' }, (item.path.startsWith('content/templates/') ? '团队模板 · ' : '') + (item.title || '无标题')),
      el('p', { class: 'review-meta' }, `${item.author || item.username} · ${item.baseSha ? '修改已发布文章' : '新文章'} · ${new Date(item.createdAt).toLocaleString('zh-CN')}`),
      item.summary ? el('p', { class: 'review-summary' }, item.summary) : null,
      preview, error, el('div', { class: 'review-actions' }, approve), item.status === 'pending' ? rejection : null);
    async function handle(status, getDetails) {
      approve.disabled = reject.disabled = true;
      error.textContent = '';
      try {
        const result = await resolveItem(item, status, await getDetails());
        if (result.submission?.status === 'approved') contentChanged();
        await load();
        if (result.submission?.status === 'conflict') {
          container.prepend(el('p', { class: 'review-error', role: 'status' }, result.submission.reviewNote));
        }
      } catch (cause) {
        if (status === 'approved' && cause.status === 401) {
          try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
        }
        error.textContent = cause.message;
      } finally { approve.disabled = reject.disabled = false; }
    }
    approve.addEventListener('click', () => handle('approved', async () => ({
      token: _localPreview ? 'local_preview_publish' : readToken() || await requestToken(),
    })));
    reject.addEventListener('click', () => {
      if (!note.value.trim()) { note.focus(); error.textContent = '请填写驳回原因。'; return; }
      return handle('rejected', () => ({ note: note.value.trim() }));
    });
    return card;
  }

  refreshReviews = async () => {
    if (refresh.disabled) throw new Error('审核列表正在更新');
    await load(true);
  };
  refresh.addEventListener('click', () => refreshReviews().catch(error=>alert(error.message)));
  return load();
}
