// 配置由 CI/CD 生成的 config-data.node.js 提供。
// 本地开发：将 config-data.example.node.js 复制为 config-data.node.js 并填入值。
const config = require('_lib/config-data.node.js');

// GitHub OAuth 是否已配置
function oauthReady() {
  return Boolean(config.github && config.github.clientId && config.github.clientSecret);
}

// 热铁盒：res.json / res.redirect / res.end 会抛出异常来终止脚本执行。
// 在 .catch() 里用此函数区分「正常退出」和「真正的错误」。
function isRuntimeExit(err) {
  return Boolean(err && (err.name === 'RuntimeExit' || String(err.message || '').includes('Response ended')));
}

// 数据库键名只能是 ASCII 字母、数字、下划线、连字符。
// 对任意字符串做十六进制编码后再加前缀，保证合法且不冲突。
function dbKey(prefix, value) {
  let hex = '';
  const text = String(value);
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `${prefix}_${hex}`;
}

// 保持向后兼容：之前是异步读 KV，现在直接返回（await 一个非 Promise 值是合法的）。
function loadConfig() { return config; }

module.exports = { config, oauthReady, isRuntimeExit, dbKey, loadConfig };
