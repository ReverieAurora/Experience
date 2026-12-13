const SUBMISSION_PREFIX = 'submission_';
let _submissionDb;
function submissionDb() { return _submissionDb ||= new Database('content-submissions'); }
function submissionError(message, status) { return Object.assign(new Error(message), { status }); }
function validContentPath(value) {
  const path = String(value || '').replace(/^docs\//, '');
  return /^content\/(?:experience\/[\w-]+\/[\w-]+\.json|(?:projects|resources|templates)\/[\w-]+\.json)$/.test(path) ? path : '';
}
function memberOwner(member) {
  return member.account ? `account:${member.username}:${member.ownerId}` : `github:${member.username}`;
}
function submissionId() { return b64(randomBytes(18)); }
function ownsEntry(member, entry) { return entry?.memberOwner === memberOwner(member); }
function reviewSummary({ content, owner, ...item }) { return item; }
const reviewKey = id => `review_${id}`;
async function reviewDecision(id) {
  const values = await submissionDb().getArray(reviewKey(id));
  if (!values?.[0]) return null;
  try { return JSON.parse(values[0]); } catch { throw submissionError('审核记录格式损坏，请联系管理员检查。', 500); }
}
async function claimReview(id, decision) {
  const accepted = await reviewDecision(id);
  if (accepted) return accepted;
  // A single KV append records each decision. Concurrent requests use the first entry.
  submissionDb().push(reviewKey(id), JSON.stringify(decision));
  const first = await reviewDecision(id);
  if (!first) throw submissionError('审核状态暂未确认，请重试。', 503);
  return first;
}
async function getSubmission(id) {
  if (!/^[\w-]{24}$/.test(String(id || ''))) return null;
  const raw = await submissionDb().get(SUBMISSION_PREFIX + id);
  if (!raw) return null;
  let item;
  try { item = JSON.parse(raw); } catch { return null; }
  if (item.status !== 'pending') return item;
  const decision = await reviewDecision(id);
  if (decision?.status === 'rejected') return { ...item, ...decision };
  return decision?.status === 'approved' ? { ...item, status: 'publishing' } : item;
}
async function listSubmissions(owner = '') {
  const ids = (await submissionDb().listKeys()).filter(key => key.startsWith(SUBMISSION_PREFIX))
    .map(key => key.slice(SUBMISSION_PREFIX.length));
  const rows = [];
  for (let start = 0; start < ids.length; start += 20) {
    const batch = await Promise.all(ids.slice(start, start + 20).map(getSubmission));
    rows.push(...batch.filter(item => item && (owner ? item.owner === owner : ['pending', 'publishing'].includes(item.status))));
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function saveSubmission(item) {
  const record = JSON.stringify(item);
  if (record.length > 65_535) throw submissionError('稿件超过存储限制，请缩短内容后再提交。', 413);
  submissionDb().set(SUBMISSION_PREFIX + item.id, record);
}
async function createSubmission({ user, path, entry, baseSha, baseEntry, index }) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw submissionError('文章格式不正确。', 400);
  if (JSON.stringify(entry).length > 28_000) throw submissionError('稿件不能超过 28,000 字符。', 413);
  if (typeof entry?.title !== 'string' || !entry.title.trim() || Array.isArray(entry)) throw submissionError('请填写文章标题。', 400);
  if (entry.body != null && typeof entry.body !== 'string') throw submissionError('正文格式不正确。', 400);
  if (path.startsWith('content/templates/')) {
    const fields = ['title','templateType','summary','body','season','area','reuse','kind','publisher'];
    if (!['projects','experience','resource'].includes(entry.templateType) ||
        Object.keys(entry).some(key => key !== 'blocks' && (!fields.includes(key) || typeof entry[key] !== 'string')) ||
        (entry.blocks !== undefined && (!Array.isArray(entry.blocks) || entry.blocks.some(block =>
          !['section','text','single','multiple','checklist','table','code','markdown'].includes(block?.kind) ||
          typeof block.label !== 'string' || typeof block.content !== 'string'))) ||
        (!entry.blocks?.length && !fields.slice(2).some(key => entry[key]?.trim()))) throw submissionError('请检查模板类型和内容。',400);
  }
  if (path.startsWith('content/resources/')) {
    let url;
    try { url = new URL(entry.url); } catch { /* Report invalid links below. */ }
    if (url?.protocol !== 'https:' || url.username || url.password) throw submissionError('请填写有效的 HTTPS 资料链接。', 400);
  }
  if (path.startsWith('content/experience/')) {
    const folder = path.split('/')[2];
    const category = index.taxonomy.categories.find(item => item.id === (entry.category || folder));
    const types = index.taxonomy.experienceTypes || [];
    entry.experienceType ||= baseEntry?.experienceType || types[0]?.id || 'selection';
    if ((!baseEntry && category?.id !== folder) || !types.some(t => t.id === entry.experienceType)) {
      throw submissionError('经验类型或分类已更新，请重新选择。', 409);
    }
    if (!category || !validArticleOption(entry.function, category.functions) || !validArticleOption(entry.evidence, index.taxonomy.evidence)) {
      throw submissionError('分类、功能或验证方法已更新，请刷新编辑器后重试。', 409);
    }
    if (!validExtraDirections(entry, index.taxonomy)) throw submissionError('交叉方向已更新，请重新选择。', 409);
    entry.category = category.id;
  }
  for (const key of ['pinned', 'sample']) {
    if (baseEntry && Object.prototype.hasOwnProperty.call(baseEntry, key)) entry[key] = baseEntry[key];
    else delete entry[key];
  }
  const owner = memberOwner(user);
  entry.memberOwner = owner;
  entry.author = baseEntry?.author || user.name || user.username;
  const id = submissionId();
  const item = {
    id, status: 'pending', username: user.username, author: entry.author, owner, path,
    content: JSON.stringify(entry, null, 2), baseSha,
    title: entry.title.trim().slice(0, 160), summary: String(entry.summary || '').trim().slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  const pending = await listSubmissions();
  const existing = pending.find(row => row.path === path);
  if (existing?.owner === owner && existing.content === item.content && existing.baseSha === baseSha) return reviewSummary(existing);
  if (existing) throw submissionError('这篇文章已有稿件正在审核，请等待处理结果。', 409);
  if (pending.length >= 50) throw submissionError('审核队列已满，请稍后重试。', 429);
  if (pending.filter(row => row.owner === owner).length >= 10) {
    throw submissionError('你有 10 篇文章正在等待审核，请等管理员处理后再提交。', 429);
  }
  await saveSubmission(item);
  return reviewSummary(item);
}

function validExtraDirections({ extraDirectionIds = [] }, taxonomy) {
  return Array.isArray(extraDirectionIds) && extraDirectionIds.every(id => taxonomy.directions.some(d => d.id === id));
}
