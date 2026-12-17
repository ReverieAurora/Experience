import { loadSite } from './core.js';

const endpoint = '/api/pitfall-reactions.node.js';
const interval = 60000;
const memory = new Map();
let prefix, ranking;
const ready = loadSite().then(site => {
  prefix = 'rfn.throws.' + encodeURIComponent(site.user?.username || site.admin?.login || 'preview') + '.';
});
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? memory.get(key); }
  catch { return memory.get(key); }
}
function write(key, value) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    if (value) memory.set(key, value); else memory.delete(key);
  }
}
function pending() {
  const keys = new Set(memory.keys());
  try { Object.keys(localStorage).forEach(k => keys.add(k)); } catch {}
  return [...keys].filter(k => k.startsWith(prefix + 'batch.')).map(read)
    .filter(b => b && Number.isInteger(b.count) && b.count > 0 && b.count <= 500);
}
const keyFor = b => prefix + 'batch.' + b.batchId;
const url = id => endpoint + '?id=' + encodeURIComponent(id);
const totals = new Map();
const subscribers = new Map();
function update(id) {
  const queued = pending().filter(b => b.id === id).reduce((n,b) => n + b.count,0);
  subscribers.get(id)?.((totals.get(id) || 0) + queued);
}
function confirmed(id, n) {
  if (!Number.isSafeInteger(n)) throw Error('计数无效');
  totals.set(id, Math.max(n,totals.get(id) || 0));
  update(id);
}
async function request(path, options) {
  const res = await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(15000),...options});
  if (!res.ok) throw Object.assign(Error('同步失败'),{status:res.status});
  return res.json();
}
export async function counts(fresh = false) {
  await ready;
  const key = prefix + 'ranking';
  const cache = read(key);
  if (fresh || !cache || Date.now() - cache.time >= interval) {
    ranking ||= request(endpoint).then(data => {
      if (!data.counts) throw Error('暂无排行');
      write(key,{time:Date.now(), values:data.counts});
      for (const id of subscribers.keys()) if (Number.isSafeInteger(data.counts[id])) confirmed(id,data.counts[id]);
      return data.counts;
    }).finally(() => { ranking = null; });
    await ranking;
  }
  const result = {...read(key)?.values};
  for (const [id,n] of totals) result[id] = Math.max(result[id] || 0,n);
  for (const b of pending()) result[b.id] = (result[b.id] || 0) + b.count;
  return result;
}

const sending = new Set();
async function send(batch) {
  const key = keyFor(batch);
  if (sending.has(key)) return;
  sending.add(key);
  async function post() {
    const b = read(key);
    if (!b || b.due > Date.now()) return;
    try {
      const data = await request(url(b.id), { method:'POST',keepalive:true,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({batchId:b.batchId,count:b.count}) });
      if (!Number.isSafeInteger(data.count)) throw Error();
      write(key,null);
      write(prefix + 'ranking',null);
      confirmed(b.id,data.count);
      subscribers.get(b.id)?.(null,'');
    } catch (error) {
      if ([400,404,409].includes(error.status)) {
        write(key,null);
        update(b.id);
        subscribers.get(b.id)?.(null,'文章或批次已失效，请刷新');
        return;
      }
      b.attempts = (b.attempts || 0) + 1;
      b.due = Date.now() + Math.min(300000, 5000 * 2 ** Math.min(6,b.attempts - 1));
      write(key,b);
      subscribers.get(b.id)?.(null,'待同步，将自动重试');
    }
  }
  try {
    if (navigator.locks && !document.hidden) await navigator.locks.request(key,post);
    else await post();
  } finally { sending.delete(key); schedule(); }
}
// Each tab owns its open batch. Other tabs may recover a batch only after its deadline.
let wake;
function schedule() {
  clearTimeout(wake);
  let next = Infinity;
  for (const b of pending()) {
    if (!sending.has(keyFor(b))) next = Math.min(next,b.due);
  }
  if (Number.isFinite(next)) wake = setTimeout(recover,Math.max(0,next-Date.now()));
}
function recover() {
  for (const b of pending()) if (b.due <= Date.now()) send(b);
  schedule();
}
ready.then(() => {
  recover();
  addEventListener('online',recover);
  addEventListener('pageshow',recover);
  addEventListener('storage',ev => {
    if (ev.key?.startsWith(prefix+'batch.') && (!ev.oldValue || !ev.newValue)) schedule();
  });
});
export async function counter(id, display, signal) {
  await ready;
  signal?.throwIfAborted();
  subscribers.set(id,display);
  function refresh() {
    request(url(id)).then(data => confirmed(id,data.count)).catch(() => display(null,'暂时无法读取次数'));
  }
  refresh();
  let active, timer;
  function flush() {
    if (!active) return;
    clearTimeout(timer);
    const b = read(keyFor(active));
    active = null;
    if (!b || b.attempts || sending.has(keyFor(b))) return;
    b.due = Date.now();
    write(keyFor(b),b);
    send(b);
  }
  signal?.addEventListener('abort', () => {
    if (subscribers.get(id) === display) subscribers.delete(id);
    flush();
  });
  addEventListener('pagehide',flush,{signal});
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); },{signal});
  addEventListener('storage',e => {
    if (e.key?.startsWith(prefix + 'batch.') && !e.newValue && JSON.parse(e.oldValue)?.id === id) refresh();
  },{signal});
  return () => {
    if (active && Date.now() >= active.due) flush();
    if (!active) {
      active = {id,batchId:crypto.randomUUID(),count:0,due:Date.now()+interval};
      timer = setTimeout(flush,interval);
    }
    active.count++;
    write(keyFor(active),active);
    update(id);
    if (active.count === 500) flush();
  };
}
