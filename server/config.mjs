// Runtime configuration from environment variables, optionally loaded from an env file.
// The env file is plain KEY=VALUE lines; # starts a comment.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFile(path) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || line.trim().startsWith('#')) continue;
    let value = match[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

loadEnvFile(process.env.ENV_FILE || resolve(repoRoot, '.env'));

const env = process.env;
const list = (value) => (value || '').split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
const flag = (value, fallback) => (value == null || value === '' ? fallback : /^(1|true|yes|on)$/i.test(value));

const publicUrl = new URL(env.PUBLIC_URL || `http://127.0.0.1:${env.PORT || 8787}`);

export const config = {
  publicUrl: publicUrl.origin,
  secureCookies: publicUrl.protocol === 'https:',
  host: env.HOST || '127.0.0.1',
  port: Number(env.PORT) || 8787,
  trustProxy: flag(env.TRUST_PROXY, true),
  sessionSecret: env.SESSION_SECRET || '',
  sessionDays: Number(env.SESSION_DAYS) || 30,
  adminHours: Number(env.ADMIN_SESSION_HOURS) || 12,
  dataDir: resolve(env.DATA_DIR || resolve(repoRoot, '.data')),
  docsRoot: resolve(repoRoot, 'docs'),
  github: {
    clientId: env.GITHUB_CLIENT_ID || '',
    clientSecret: env.GITHUB_CLIENT_SECRET || '',
    admins: list(env.ADMIN_GITHUB_USERS).map((name) => name.toLowerCase()),
    apiProxy: flag(env.GITHUB_API_PROXY, false),
  },
  sync: {
    branch: env.BRANCH || 'main',
    intervalMinutes: Number(env.SYNC_INTERVAL_MINUTES ?? 5),
    webhookSecret: env.WEBHOOK_SECRET || '',
  },
  dev: flag(env.DEV, false),
};

export function checkConfig() {
  const problems = [];
  if (config.sessionSecret.length < 32) problems.push('SESSION_SECRET 至少需要 32 个字符（安装脚本会自动生成）。');
  if (!config.dev && !config.secureCookies) problems.push('PUBLIC_URL 应该是 https:// 地址。本地测试请设置 DEV=1。');
  return problems;
}

export const oauthReady = () => Boolean(config.github.clientId && config.github.clientSecret);
