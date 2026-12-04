/**
 * 由 CI/CD 调用，从环境变量生成 docs/_lib/config-data.node.js。
 * 本地开发：复制 docs/_lib/config-data.example.node.js 为 docs/_lib/config-data.node.js 并填入值。
 */
import { writeFileSync } from 'fs';

const admins = (process.env.ADMIN_GITHUB_USERS || '')
  .split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase());
// 成员白名单：允许用 GitHub 登录的队员（管理员自动包含在内）
const members = new Set([
  ...admins,
  ...(process.env.MEMBER_GITHUB_USERS || '').split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase()),
]);

const cfg = {
  sessionSecret: process.env.SESSION_SECRET || '',
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  importSecret: process.env.IMPORT_SECRET || '',
  github: {
    clientId: process.env.GITHUB_CLIENT_ID || '',
    clientSecret: process.env.GITHUB_CLIENT_SECRET || '',
    admins,
    members: [...members],
  },
  sessionDays: Number(process.env.SESSION_DAYS) || 30,
  adminHours: Number(process.env.ADMIN_HOURS) || 12,
};

const missing = [];
if (!cfg.sessionSecret) missing.push('SESSION_SECRET');
if (!cfg.publicUrl) missing.push('PUBLIC_URL');
if (!cfg.github.clientId) missing.push('GITHUB_CLIENT_ID');
if (!cfg.github.clientSecret) missing.push('GITHUB_CLIENT_SECRET');
if (!cfg.github.admins.length) missing.push('ADMIN_GITHUB_USERS');
if (missing.length) {
  console.warn('⚠  缺少必填配置项：', missing.join(', '));
}

const content = [
  '// 由 CI/CD 自动生成 — 请勿手动编辑，请勿提交到 git',
  `// 生成时间：${new Date().toISOString()}`,
  `module.exports = ${JSON.stringify(cfg, null, 2)};`,
  '',
].join('\n');

writeFileSync('docs/_lib/config-data.node.js', content, 'utf-8');
console.log('✓ docs/_lib/config-data.node.js 已生成');
