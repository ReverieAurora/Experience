热铁盒兼容分支（`feature/retiehe-compatible`）
===============================================

此分支沿用项目原来的热铁盒部署方式：GitHub Actions 构建静态文件与原生 `.node.js` 云函数，再通过官方 CLI 发布。不会在热铁盒重新安装 Netlify/Node 服务，不会把文章源文件以静态 JSON 暴露。

配置仓库 Actions → Secrets and variables：

- Secrets：`RTH_API_KEY`、`SESSION_SECRET`（至少 32 个字符）、`OAUTH_CLIENT_ID`、`OAUTH_CLIENT_SECRET`
- Variables：`RTH_SITE`、`RTH_PUBLIC_URL`（精确的 HTTPS 根域名）、`ADMIN_GITHUB_USERS`、`MEMBER_GITHUB_USERS`
- 可选变量：`SESSION_DAYS`、`ADMIN_HOURS`

在 GitHub OAuth App 中登记此分支的热铁盒回调地址：

`https://你的热铁盒域名/oauth/member/callback.node.js`

上传 `feature/retiehe-compatible` 后，工作流先运行本地热铁盒函数模拟测试并生成到忽略目录 `.retiehe-dist/`，检查成功后才调用现有 CLI。输出包含密钥，已 gitignore；不可提交或对外分享。部署配置从 GitHub Actions Secrets 读取，仓库不需要 `.env` 文件。

普通队员可使用 GitHub 白名单登录或管理员分配的用户名/密码登录。账号逐条保存在热铁盒 `Database("accounts")` KV 中，密码使用构建时打包的 `@noble/hashes` scrypt 哈希；首次密码登录需改密。管理员需使用 GitHub 管理员身份进入后台，可单建、CSV 批量导入（最多 25 个）、修改资料、重置密码、停用/删除账号。自动生成的初始密码仅返回一次，不可从后台再次查看。禁用、重置密码后，会话版本重新生成，旧会话随即失效。登录限速状态在热铁盒 KV 中。

队员用账号密码登录并完成首次改密后，可以在写作后台使用 Vditor 写作并提交稿件，在「我的投稿」查看审核结果或修改被驳回的稿件。已发布的文章按投稿账号归属开放修订。稿件暂存在热铁盒 `content-submissions` KV，管理员在「待审核文章」中查看全文、填写驳回原因或批准发布。管理员批准时沿用现有 GitHub OAuth 授权，由云函数验证身份、用 GitHub Contents API 写入 `docs/content/`，写入成功会触发本分支重新部署。队员只需要站点账号。

本地预览使用 `npm run preview`：演示账号为 `local-test / preview-only`（管理员）和 `preview-member / preview-only`（队员）。后台创建/CSV 导入账号、登录和账号管理在本地内存中模拟，退出进程即清除；不会连接真实 KV、GitHub OAuth 或修改远端仓库。适合检查 UI 和本地编辑流程，不等同于热铁盒真实运行环境验证。

本地先验证：

```sh
npm run build
npm run test:retiehe
npm run preview -- 8099
```

最后命令后访问 `http://127.0.0.1:8099/editor/`。真实热铁盒部署仍须由该平台账户具备对应的 Node 云函数和 CLI 部署权限；本地测试不会代替线上平台权限确认。
