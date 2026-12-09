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

普通队员可使用 GitHub 白名单登录或管理员分配的用户名/密码登录。账号逐条保存在热铁盒 `Database("accounts")` KV 中，密码使用 Node `crypto.scrypt` 哈希；首次密码登录需改密。管理员需使用 GitHub 管理员身份进入后台，可单建、CSV 批量导入（最多 25 个）、修改资料、重置密码、停用/删除账号。自动生成的初始密码仅返回一次，不可从后台再次查看。禁用、重置密码后，账号版本递增，旧会话随即失效。登录限速状态在热铁盒 KV 中。

写作后台继续使用本地 vendored Vditor 与 GitHub OAuth `repo` 授权，不依赖 Netlify Functions。内容读接口要求有效队员会话；文章文件只存在于云函数打包数据中。写入由 GitHub Contents API 的 SHA 乐观锁处理并发冲突。每次内容更改会触发本分支重新部署。

本地预览使用 `npm run preview`：演示账号为 `local-test / preview-only`（管理员）和 `preview-member / preview-only`（队员）。后台创建/CSV 导入账号、登录和账号管理在本地内存中模拟，退出进程即清除；不会连接真实 KV、GitHub OAuth 或修改远端仓库。适合检查 UI 和本地编辑流程，不等同于热铁盒真实运行环境验证。

本地先验证：

```sh
npm run build
npm run test:retiehe
npm run preview -- 8099
```

最后命令后访问 `http://127.0.0.1:8099/editor/`。真实热铁盒部署仍须由该平台账户具备对应的 Node 云函数和 CLI 部署权限；本地测试不会代替线上平台权限确认。
