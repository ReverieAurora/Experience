function githubContentUrl(path) {
  const repoPath = `docs/${path}`.split('/').map(encodeURIComponent).join('/');
  return `https://api.github.com/repos/${SITE.repo}/contents/${repoPath}`;
}
async function currentArticle(url, headers) {
  const response = await fetch(`${url}?ref=${encodeURIComponent(SITE.branch)}`, { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw submissionError(`读取仓库文章失败（GitHub ${response.status}）。`, 502);
  const data = await response.json();
  if (!data.sha || typeof data.content !== 'string') throw submissionError('GitHub 返回了无效的文章版本。', 502);
  return { sha: data.sha, content: data.content.replace(/\s/g, '') };
}
async function finishReview(item, admin, status, details) {
  const result = { ...item, ...details, status, reviewer: admin.gh, reviewedAt: new Date().toISOString() };
  await saveSubmission(result);
  return result;
}
async function approveSubmission(item, admin, token) {
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_]{20,255}$/.test(token)) {
    throw submissionError('请重新授权 GitHub 后再批准。', 401);
  }
  let github;
  try { github = await getGithubUser(token); } catch { throw submissionError('GitHub 授权校验失败，请重新授权后重试。', 401); }
  if (github.login.toLowerCase() !== admin.gh.toLowerCase()) throw submissionError('GitHub 授权账号与管理员会话不一致。', 401);
  const path = validContentPath(item.path);
  if (!path || path !== item.path) throw submissionError('稿件路径已失效，不能发布。', 400);
  if (path.startsWith('content/experience/')) {
    const entry = JSON.parse(item.content);
    const category = TAXONOMY.categories.find(c => c.id === (entry.category || path.split('/')[2]));
    if (!category || !validExtraDirections(entry, TAXONOMY) || !validArticleOption(entry.function, category.functions) ||
        !validArticleOption(entry.evidence, TAXONOMY.evidence) ||
        (entry.experienceType && !TAXONOMY.experienceTypes.some(t => t.id === entry.experienceType))) {
      throw submissionError('稿件分类已变更，请驳回并重新选择。', 409);
    }
  }
  const url = githubContentUrl(path);
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'robotics-field-notes' };
  const content = utf8ToB64(item.content);
  const current = await currentArticle(url, headers);
  const latest = await getSubmission(item.id);
  if (latest.status === 'approved') return latest;
  if (latest.status === 'rejected' || latest.status === 'conflict') throw submissionError('稿件已处理，请刷新。', 409);
  const alreadyWritten = current?.content === content;
  if (!alreadyWritten && (current?.sha || '') !== item.baseSha && latest.status === 'pending') {
    throw submissionError('文章版本已变化，请驳回稿件并请队员重新提交。', 409);
  }
  const decision = await claimReview(item.id, { status: 'approved' });
  if (decision.status !== 'approved') throw submissionError('稿件已被选择驳回，请刷新。', 409);
  if (alreadyWritten) return finishReview(item, admin, 'approved', { publishedSha: current.sha });
  if ((current?.sha || '') !== item.baseSha) {
    return finishReview(item, admin, 'conflict', { reviewNote: '目标文章已被其他提交占用或修改，请基于新版本重新提交。' });
  }
  let response;
  try {
    response = await fetch(url, {
      method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `publish: ${item.title} (review ${item.id})`, branch: SITE.branch,
        content, ...(item.baseSha ? { sha: item.baseSha } : {}) }),
    });
  } catch { throw submissionError('GitHub 写入结果待确认，请点击「重试发布」核对仓库版本。', 502); }
  if (response.ok) {
    const { content: written } = await response.json();
    if (written?.sha) return finishReview(item, admin, 'approved', { publishedSha: written.sha });
  } else if ([409, 422].includes(response.status)) {
    const after = await currentArticle(url, headers);
    if (after?.content === content) return finishReview(item, admin, 'approved', { publishedSha: after.sha });
    if ((after?.sha || '') !== item.baseSha) {
      return finishReview(item, admin, 'conflict', { reviewNote: '目标文章已被其他提交占用或修改，请基于新版本重新提交。' });
    }
  } else if ([401, 403, 404].includes(response.status)) {
    throw submissionError(`GitHub 拒绝写入（${response.status}），请使用有仓库写入权限的管理员账号重试。`, 403);
  }
  throw submissionError('GitHub 写入结果待确认，请点击「重试发布」核对仓库版本。', 502);
}

serve(async () => {
  const admin = await readAdminSession();
  if (!admin) return json({ error: '请先用 GitHub 管理员账号登录。' }, 401);
  if (req.method === 'GET') {
    if (req.query?.id) {
      const item = await getSubmission(req.query.id);
      if (!item) return json({ error: '稿件不存在。' }, 404);
      return json({ submission: { ...reviewSummary(item), content: item.content } });
    }
    return json({ submissions: (await listSubmissions()).slice(0, 50).map(reviewSummary) });
  }
  if (req.method !== 'PATCH') return json({ error: '不支持的请求方法。' }, 405);
  if (req.headers?.origin && req.headers.origin !== config.publicUrl) return json({ error: '请求来源不正确。' }, 403);
  const { status, note, token } = req.body || {};
  const item = await getSubmission(req.query?.id);
  if (!item) return json({ error: '稿件不存在。' }, 404);
  if (['approved', 'rejected'].includes(status) && item.status === status) return json({ submission: reviewSummary(item) });
  if (status === 'approved' && ['pending', 'publishing'].includes(item.status)) {
    return json({ submission: reviewSummary(await approveSubmission(item, admin, token)) });
  }
  if (status === 'rejected' && item.status === 'pending') {
    const reviewNote = typeof note === 'string' ? note.trim() : '';
    if (!reviewNote || reviewNote.length > 500) return json({ error: '请填写驳回原因（最多 500 字）。' }, 400);
    const decision = await claimReview(item.id, { status, reviewNote, reviewer: admin.gh, reviewedAt: new Date().toISOString() });
    if (decision.status !== 'rejected') return json({ error: '稿件正在发布，请刷新查看。' }, 409);
    return json({ submission: reviewSummary({ ...item, ...decision }) });
  }
  return json({ error: '审核状态已变化，刷新后可查看处理结果。' }, 409);
});
