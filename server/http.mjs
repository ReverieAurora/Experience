// Small HTTP helpers and the static file server.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { config } from './config.mjs';

export const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.map': 'application/json; charset=utf-8',
};

const baseHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function send(res, status, body = '', headers = {}) {
  if (res.headersSent) return;
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...baseHeaders,
    'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'text/plain; charset=utf-8' : types['.json'],
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

export const json = (res, status, data, headers) => send(res, status, data, headers);
export const redirect = (res, location, headers = {}) => send(res, 302, '', { Location: location, ...headers });

export function clientIp(req) {
  if (config.trustProxy) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (forwarded.length) return forwarded.at(-1);
  }
  return req.socket.remoteAddress || 'unknown';
}

export async function readBody(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('请求内容过大'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readForm(req) {
  const raw = (await readBody(req)).toString('utf8');
  const type = String(req.headers['content-type'] || '');
  if (type.includes('application/json')) {
    try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('JSON 格式不正确'), { status: 400 }); }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

/** Same-origin check for state-changing requests. */
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (origin) return origin === config.publicUrl || (config.dev && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin));
  const site = req.headers['sec-fetch-site'];
  return !site || site === 'same-origin';
}

/** Only allow redirects to a path on this site. */
export function safeNext(value, fallback = '/') {
  const next = String(value || '');
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback;
}

/** Resolve a URL path to a file under root, or null. Directories map to index.html. */
export async function resolveFile(root, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const file = normalize(join(root, decoded));
  if (file !== root && !file.startsWith(root + sep)) return null;
  if (file.split(sep).some((part) => part.startsWith('.') && part !== '.')) return null; // no dotfiles
  try {
    const info = await stat(file);
    if (info.isDirectory()) {
      if (!pathname.endsWith('/')) return { redirect: `${pathname}/` };
      const indexFile = join(file, 'index.html');
      return { file: indexFile, info: await stat(indexFile) };
    }
    return { file, info };
  } catch { return null; }
}

export function serveFile(req, res, { file, info }, { maxAge = 0 } = {}) {
  const tag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers = {
    ...baseHeaders,
    'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': maxAge ? `private, max-age=${maxAge}` : 'private, no-cache',
    ETag: tag,
  };
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': info.size });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
