// KV-backed rate limiting. Buckets are fixed windows stored in Database('ratelimit').

let _rateDb;
function rateDb() {
  // eslint-disable-next-line no-undef -- Database is injected by 热铁盒 at runtime
  _rateDb ||= new Database('ratelimit');
  return _rateDb;
}

async function limited(key, max, windowMs) {
  const now = Date.now();
  const raw = await rateDb().get(dbKey('rate', key));
  if (!raw) return 0;
  const bucket = JSON.parse(raw);
  if (bucket.reset <= now) return 0;
  return bucket.count >= max ? Math.ceil((bucket.reset - now) / 1000) : 0;
}

async function hit(key, windowMs) {
  const now = Date.now();
  const raw = await rateDb().get(dbKey('rate', key));
  const bucket = raw ? JSON.parse(raw) : null;
  if (!bucket || bucket.reset <= now) {
    rateDb().set(dbKey('rate', key), JSON.stringify({ count: 1, reset: now + windowMs }));
  } else {
    rateDb().set(dbKey('rate', key), JSON.stringify({ count: bucket.count + 1, reset: bucket.reset }));
  }
}

function clear(key) {
  rateDb().delete(dbKey('rate', key));
}

module.exports = { limited, hit, clear };
