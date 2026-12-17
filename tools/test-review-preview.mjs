import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const child = spawn(process.execPath, ['tools/serve.mjs', '0'], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'inherit'] });
let output = '';
const origin = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('preview server did not start')), 30000);
  child.stdout.on('data', chunk => {
    output += chunk;
    const match = output.match(/本地预览：http:\/\/127\.0\.0\.1:(\d+)/);
    if (match) { clearTimeout(timer); resolve(`http://127.0.0.1:${match[1]}`); }
  });
  child.once('exit', code => reject(new Error(`preview exited ${code}`)));
});
async function request(path, data, method = 'POST') {
  const response = await fetch(origin + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  return [response.status, await response.json()];
}
try {
  process.env.SITE_ORIGIN = origin;
  await import('./check-public-assets.mjs');
  assert.equal((await request('/auth/login.node.js', { username: 'preview-member', password: 'preview-only' }))[0], 200);
  const article = { title: '本地审核流程验证', summary: 'preview', url: 'https://example.org', area: 'test', kind: 'guide', publisher: 'test', body: '# 正文', tags: [] };
  const [queuedStatus, queued] = await request('/editor/submissions.node.js', { path: 'content/resources/local-review-flow.json', entry: article, baseSha: '' });
  assert.equal(queuedStatus, 201, JSON.stringify(queued));
  const ownPending = await (await fetch(origin + '/editor/submissions.node.js')).json();
  assert.equal(ownPending.submissions[0].status, 'pending');
  const pendingArticle = await fetch(origin + '/content.node.js?path=content/resources/local-review-flow.json');
  assert.equal(pendingArticle.status, 404, 'pending articles are not published');
  assert.equal((await request('/auth/login.node.js', { username: 'local-test', password: 'preview-only' }))[0], 200);
  const queue = await (await fetch(origin + '/admin/submissions.node.js')).json();
  assert.ok(queue.submissions.some(item => item.id === queued.id));
  const [approvedStatus, approved] = await request(`/admin/submissions.node.js?id=${queued.id}`, { status: 'approved', token: 'local_preview_publish' }, 'PATCH');
  assert.equal(approvedStatus, 200, JSON.stringify(approved));
  assert.equal(approved.submission.status, 'approved');
  const index = await (await fetch(origin + '/data/index.node.js')).json();
  assert.ok(index.resources.some(item => item.path === 'content/resources/local-review-flow.json'));
  assert.equal((await fetch(origin + '/content.node.js?path=content/resources/local-review-flow.json')).status, 200);
  assert.equal((await request(`/admin/submissions.node.js?id=${queued.id}`, { status: 'approved' }, 'PATCH'))[0], 200, 'approve retry is idempotent');
  await request('/auth/login.node.js', { username: 'preview-member', password: 'preview-only' });
  const [, second] = await request('/editor/submissions.node.js', { path: 'content/resources/local-review-rejected.json', entry: { ...article, title: '驳回测试稿' }, baseSha: '' });
  await request('/auth/login.node.js', { username: 'local-test', password: 'preview-only' });
  const [rejectStatus, rejected] = await request(`/admin/submissions.node.js?id=${second.id}`, { status: 'rejected', note: '请补充资料来源。' }, 'PATCH');
  assert.equal(rejectStatus, 200, JSON.stringify(rejected));
  await request('/auth/login.node.js', { username: 'preview-member', password: 'preview-only' });
  const ownRejected = await (await fetch(origin + `/editor/submissions.node.js?id=${second.id}`)).json();
  assert.equal(ownRejected.submission.status, 'rejected');
  assert.equal(ownRejected.submission.reviewNote, '请补充资料来源。');
  const path = 'content/experience/motor/flow-pitfall.json';
  const draft = { title:'投掷流程', category:'motor', function:'custom:同步驱动', evidence:'custom:实地复测', extraDirectionIds:['control','hardware','control'], experienceType:'pitfall', tags:[], body:'## 排查过程' };
  const [,pit] = await request('/editor/submissions.node.js',{path,entry:draft,baseSha:''});
  async function publish(id) {
    await request('/auth/login.node.js',{username:'local-test',password:'preview-only'});
    assert.equal((await request('/admin/submissions.node.js?id='+id,{status:'approved',token:'local_preview_publish'},'PATCH'))[0],200);
    return (await (await fetch(origin+'/data/index.node.js')).json()).experience.find(item=>item.path===path);
  }
  const first = await publish(pit.id);
  assert.equal(first.experienceType,'pitfall');
  const {taxonomy} = await (await fetch(origin+'/data/index.node.js')).json();
  assert.equal(first.function,'custom:同步驱动');
  assert.equal(first.evidence,'custom:实地复测');
  assert.ok(taxonomy.evidence.some(o=>o.id === first.evidence && o.name === '实地复测'));
  assert.deepEqual(taxonomy.categories.filter(c=>c.functions.some(o=>o.id === first.function)).map(c=>c.id),['motor']);
  assert.deepEqual(first.directionIds,['mechanical','control','hardware']);
  assert.deepEqual(first.directions,['机械','控制','硬件']);
  assert.equal(first.extraDirectionIds,undefined);
  await request('/auth/login.node.js',{username:'preview-member',password:'preview-only'});
  const current = await (await fetch(origin+'/editor/read.node.js?path='+encodeURIComponent(path))).json();
  const [movedStatus,moved] = await request('/editor/submissions.node.js',{path,baseSha:current.sha,entry:{...draft,category:'control',directionIds:['vision','hardware','vision'],experienceType:'practice',function:'',evidence:''}});
  assert.equal(movedStatus,201,JSON.stringify(moved));
  const revised = await publish(moved.id);
  assert.equal(revised.id,first.id);
  assert.equal(revised.function,'');
  assert.equal(revised.evidence,'');
  assert.equal(revised.directionId,undefined);
  assert.deepEqual(revised.directionIds,['hardware','vision']);
  assert.equal(revised.experienceType,'practice');
  await request('/auth/login.node.js',{username:'preview-member',password:'preview-only'});
  const templatePath = 'content/templates/flow-template.json';
  const block = {kind:'single',label:'环境',content:'室内\n室外'};
  const [status,template] = await request('/editor/submissions.node.js',{path:templatePath,baseSha:'',
    entry:{title:'环境记录',templateType:'projects',blocks:[block]}});
  assert.equal(status,201);
  const getIndex = async () => (await fetch(origin+'/data/index.node.js')).json();
  const before = await getIndex();
  assert.ok(!before.templates.some(t=>t.path === templatePath));
  await publish(template.id);
  const after = await getIndex();
  assert.equal(after.projects.length,before.projects.length);
  const meta = after.templates.find(t=>t.path === templatePath);
  assert.equal(meta.templateType,'projects');
  assert.ok(!Object.hasOwn(meta,'blocks'));
  const shared = await (await fetch(origin+'/content.node.js?path='+encodeURIComponent(templatePath))).json();
  assert.deepEqual(shared.blocks,[block]);
  console.log('Local preview end-to-end passed: queue, unpublished draft, approval publication, idempotent retry, rejection reason.');
} finally { child.kill(); }
