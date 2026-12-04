#!/usr/bin/env node
// 方案 B：从 accounts-seed.json 把账号导入到已部署的热铁盒站点。
// 在 CI/CD 中由 deploy.yml 调用，也可以本地手动运行：
//   SITE_URL=https://xxx.rth1.xyz IMPORT_SECRET=xxx node tools/import-accounts.mjs
//
// 账号文件格式（来自私有仓库 accounts.json）：
// [
//   { "username": "alice", "name": "Alice", "password": "初始密码", "note": "23级" },
//   ...
// ]
// 每次运行只新建不存在的账号（幂等），不会覆盖已有账号的密码。

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const seedFile = resolve(root, 'accounts-seed.json');
const siteUrl = (process.env.SITE_URL || '').replace(/\/$/, '');
const secret = process.env.IMPORT_SECRET || '';

if (!siteUrl) {
  console.error('错误：请设置环境变量 SITE_URL（如 https://jnhot.rth1.xyz）');
  process.exit(1);
}
if (!secret) {
  console.error('错误：请设置环境变量 IMPORT_SECRET');
  process.exit(1);
}

let accounts;
try {
  accounts = JSON.parse(await readFile(seedFile, 'utf8'));
} catch (err) {
  console.error(`错误：读取 accounts-seed.json 失败：${err.message}`);
  process.exit(1);
}

if (!Array.isArray(accounts) || accounts.length === 0) {
  console.log('accounts-seed.json 为空，跳过导入。');
  process.exit(0);
}

console.log(`准备导入 ${accounts.length} 个账号到 ${siteUrl}…`);

const response = await fetch(`${siteUrl}/admin/import-seed.node.js`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-import-secret': secret,
    'Origin': siteUrl,
  },
  body: JSON.stringify({ accounts }),
});

const result = await response.json().catch(() => ({}));

if (!response.ok) {
  console.error(`导入失败（HTTP ${response.status}）：${result.error || '未知错误'}`);
  process.exit(1);
}

console.log(`✓ 新建 ${result.created} 个，跳过 ${result.skipped} 个（已存在）`);
if (result.errors?.length) {
  console.warn('以下账号导入出错：');
  for (const { username, reason } of result.errors) {
    console.warn(`  - ${username}: ${reason}`);
  }
}
