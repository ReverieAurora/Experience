// Keeps the local clone of the private repository up to date and the search index in memory.
import { execFile as execFileCb } from 'node:child_process';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config, repoRoot } from './config.mjs';
import { buildIndex } from '../tools/build.mjs';

const execFile = promisify(execFileCb);
const git = (...args) => execFile('git', ['-C', repoRoot, ...args], { timeout: 120_000 });

let index = null;
let etag = '';
let lastSync = { at: null, ok: true, message: '尚未同步' };
let syncing = null;
let again = false;

export const getIndex = () => ({ index, etag });
export const getSyncState = () => ({ ...lastSync, generated: index?.generated || null });

export async function rebuild() {
  const { index: next, warnings } = await buildIndex();
  index = next;
  etag = `"${Buffer.from(next.generated).toString('base64url')}"`;
  for (const warning of warnings) console.warn(`内容警告：${warning}`);
  return warnings;
}

async function isGitRepo() {
  try { await git('rev-parse', '--is-inside-work-tree'); return true; } catch { return false; }
}

/**
 * git pull + rebuild. Concurrent calls are merged. If the pull changed the gateway's own code,
 * the process exits so systemd restarts it with the new version.
 */
export function sync(reason = 'manual') {
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    try {
      if (!config.dev && await isGitRepo()) {
        const before = (await git('rev-parse', 'HEAD')).stdout.trim();
        await git('fetch', '--quiet', 'origin', config.sync.branch);
        await git('merge', '--ff-only', '--quiet', `origin/${config.sync.branch}`);
        const after = (await git('rev-parse', 'HEAD')).stdout.trim();
        if (before !== after) {
          const changed = (await git('diff', '--name-only', before, after)).stdout.split('\n');
          console.log(`同步（${reason}）：${before.slice(0, 7)} → ${after.slice(0, 7)}，${changed.filter(Boolean).length} 个文件`);
          if (changed.some((path) => /^(server|tools)\//.test(path))) {
            console.log('网关代码已更新，重启服务以加载新版本。');
            setTimeout(() => process.exit(0), 500);
          }
        }
      }
      const warnings = await rebuild();
      lastSync = { at: new Date().toISOString(), ok: true, message: warnings.length ? `完成，${warnings.length} 条内容警告` : '完成' };
    } catch (error) {
      lastSync = { at: new Date().toISOString(), ok: false, message: String(error.stderr || error.message).trim().slice(0, 400) };
      console.error(`同步失败（${reason}）：${lastSync.message}`);
      if (!index) await rebuild().catch(() => {});
    } finally {
      syncing = null;
      if (again) { again = false; sync('queued'); }
    }
  })();
  return syncing;
}

export function startSync() {
  const minutes = config.sync.intervalMinutes;
  if (minutes > 0) setInterval(() => sync('interval'), minutes * 60_000).unref();
  return sync('startup');
}

/** GitHub webhook: verify X-Hub-Signature-256, then pull in the background. */
export function verifyWebhook(body, signature) {
  if (!config.sync.webhookSecret || typeof signature !== 'string') return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', config.sync.webhookSecret).update(body).digest('hex')}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
