// 本地开发模板。复制此文件为 config-data.node.js 并填入实际值。
// config-data.node.js 已加入 .gitignore，不会提交到仓库。
// 生产环境由 CI/CD 通过 tools/gen-config.mjs 自动生成。
module.exports = {
  // 用于签名 Cookie 的随机密钥，生产环境请生成 32 字节以上的随机字符串
  sessionSecret: 'dev-secret-replace-in-production',
  // 网站完整公开地址（不含末尾斜杠）
  publicUrl: 'http://localhost:3000',
  // 账号导入密钥（CI/CD 方案 B 用）
  importSecret: '',
  github: {
    clientId: '',
    clientSecret: '',
    // 拥有管理员权限的 GitHub 用户名（小写）
    admins: [],
    // 允许用 GitHub 登录的所有队员（小写，管理员自动包含）
    members: [],
  },
  sessionDays: 30,
  adminHours: 12,
};
