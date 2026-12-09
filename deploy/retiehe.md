热铁盒兼容分支（`feature/retiehe-compatible`）
===============================================

此分支沿用项目原来的热铁盒部署方式：GitHub Actions 构建静态文件与原生 `.node.js` 云函数，再通过官方 CLI 发布。不会在热铁盒重新安装 Netlify/Node 服务，不会把文章源文件以静态 JSON 暴露。

配置仓库 Actions → Secrets and variables：

- Secrets：`RTH_API_KEY`、`SESSION_SECRET`（至少 32 个字符）、`OAUTH_CLIENT_ID`、`OAUTH_CLIENT_SECRET`
- Variables：`RTH_SITE`、`RTH_PUBLIC_URL`（精确的 HTTPS 根域名）、`ADMIN_GITHUB_USERS`、`MEMBER_GITHUB_USERS`
- 可选变量：`SESSION_DAYS`、`ADMIN_HOURS`

GitHub OAuth App 的唯一 Callback URL 必须与这条分支部署的热铁盒域名相符：

`https://你的热铁盒域名/oauth/member/callback.node.js`

上传 `feature/retiehe-compatible` 后，工作流先运行本地热铁盒函数模拟测试并生成到忽略目录 `.retiehe-dist/`，检查成功后才调用现有 CLI。输出包含密钥，已 gitignore；不可提交或对外分享。部署配置从 GitHub Actions Secrets 读取，仓库不需要 `.env` 文件。

写作后台继续使用本地 vendored Vditor 与 GitHub OAuth `repo` 授权，不依赖 Netlify Functions。内容读接口要求有效队员会话；文章文件只存在于云函数打包数据中。写入由 GitHub Contents API 的 SHA 乐观锁处理并发冲突。每次内容更改会触发本分支重新部署。

本地预览使用 `npm run preview`：登录身份、云函数读取和 GitHub 写接口都是本地模拟；写入仅存在当前预览进程内存，**不会登录 GitHub，也不会修改远端仓库**。适合检查页面、编辑流程和冲突提示，不等同于真实热铁盒线上 OAuth/运行环境验证。

本地先验证：

```sh
npm run build
npm run test:retiehe
npm run preview -- 8099
```

最后命令后访问 `http://127.0.0.1:8099/editor/`。真实热铁盒部署仍须由该平台账户具备对应的 Node 云函数和 CLI 部署权限；本地测试不会代替线上平台权限确认。
