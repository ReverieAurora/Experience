# Cloudflare Workers 部署说明

经验库网站部署在 GitHub Pages。后台的「使用 GitHub 登录」另有一个中转服务，部署在 Cloudflare Workers 的免费额度里。Pages 是静态托管，不能保存 GitHub App 的 Client Secret，所以密钥只放在 Worker 上。

中转服务使用上游项目 [sveltia-cms-auth](https://github.com/sveltia/sveltia-cms-auth)。网站通过 `docs/site.json` 的 `authUrl` 找到它。`authUrl` 为空时，后台只提供「使用访问令牌登录」。

## 当前状态

| 项目 | 值 |
| --- | --- |
| Cloudflare 账号 | Reverieaurora13@gmail.com's Account |
| 账号 ID | `f7345b1320d1d874f81fb6ca556211d6` |
| workers.dev 子域名 | `reverieaurora` |
| Worker 名称 | `sveltia-cms-auth` |
| Worker 地址 | https://sveltia-cms-auth.reverieaurora.workers.dev |
| 兼容日期 | `2026-11-11` |
| 普通变量 `ALLOWED_DOMAINS` | `reverieaurora.github.io` |
| 密钥 `GITHUB_CLIENT_ID` | 已写入 Worker |
| 密钥 `GITHUB_CLIENT_SECRET` | 已写入 Worker |
| `docs/site.json` 的 `authUrl` | `https://sveltia-cms-auth.reverieaurora.workers.dev` |
| 网站登录方式 | 后台已启用「使用 GitHub 登录」。能登录并保存的是有 `Experience` 写权限的 GitHub 账号 |
| 版本 ID | `cad215ce-5a02-4bdd-af21-e80ca6d2f1d1` |

Worker 已经可以访问。根路径返回 `404`，这是上游脚本的正常行为，它只处理登录相关路径。因为还没有 GitHub 密钥，打开 `/auth?provider=github&site_id=reverieaurora.github.io` 会返回错误页，不会跳转到 GitHub。

GitHub App 密钥已经写入 Worker，`authUrl` 也已发布。打开后台即可使用 GitHub 登录。能保存内容的是有 `Experience` 写权限的账号。

## 1. 登录 Wrangler

本机使用 Node.js 24 和 Wrangler 4。不需要全局安装：

```powershell
npx wrangler login
npx wrangler whoami
```

`wrangler login` 会打开浏览器，向 Cloudflare 申请 Workers 的写权限。登录成功后，凭据写在：

`%APPDATA%\xdg.config\.wrangler\config\default.toml`

这次登录看到的账号是 `Reverieaurora13@gmail.com's Account`，账号 ID 是 `f7345b1320d1d874f81fb6ca556211d6`。访问令牌大约一小时过期。过期后 `wrangler whoami` 会要求重新登录；在非交互终端里，过期令牌刷新失败时也会是同样的提示。重新执行 `wrangler login` 即可。

Worker 发布完成后，再次执行 `npx wrangler whoami` 已经提示未登录。下次写入 GitHub 密钥或重新部署前，先再执行一次 `npx wrangler login`。

部署至少需要这些权限：`account:read`、`workers:write`、`workers_scripts:write`。

## 2. 注册 workers.dev 子域名

这个账号原来没有 `workers.dev` 子域名。直接执行 `wrangler deploy` 时，Wrangler 会询问是否注册；非交互终端会拒绝并停在这里：

https://dash.cloudflare.com/f7345b1320d1d874f81fb6ca556211d6/workers/onboarding

也可以用已登录的令牌调用接口。下面的请求把子域名注册成了 `reverieaurora`：

```powershell
# 将 <TOKEN> 换成 wrangler login 得到的 OAuth 令牌，不要把令牌写进仓库
curl.exe -X PUT "https://api.cloudflare.com/client/v4/accounts/f7345b1320d1d874f81fb6ca556211d6/workers/subdomain" `
  -H "Authorization: Bearer <TOKEN>" `
  -H "Content-Type: application/json" `
  --data "{\"subdomain\":\"reverieaurora\"}"
```

子域名全局唯一，并且之后会变成 Worker 地址的一部分。已经注册成功，不要重复修改，除非准备同步更换 GitHub App 的回调地址和 `authUrl`。

## 3. 部署 Worker

在临时目录克隆上游仓库，使用它自带的 `src/index.js`。不要把 Client Secret 写进这个文件：

```powershell
git clone --depth 1 https://github.com/sveltia/sveltia-cms-auth.git
cd sveltia-cms-auth
```

`wrangler.toml` 使用下面的内容。`account_id` 用来避免 Wrangler 再询问账号：

```toml
name = "sveltia-cms-auth"
main = "src/index.js"
compatibility_date = "2026-11-11"
account_id = "f7345b1320d1d874f81fb6ca556211d6"

[vars]
ALLOWED_DOMAINS = "reverieaurora.github.io"
```

然后发布：

```powershell
npx wrangler deploy
```

成功时输出的地址是：

https://sveltia-cms-auth.reverieaurora.workers.dev

`ALLOWED_DOMAINS` 是普通变量，限制哪些网站可以向这个 Worker 要令牌。这里只允许 GitHub Pages 的正式域名。本地后台使用「使用本地仓库」，不经过这个 Worker。

## 4. 注册 GitHub App

用浏览器打开预填好的创建页面：

https://github.com/settings/apps/new?name=Experience+CMS+Auth&url=https://reverieaurora.github.io/Experience/&webhook_active=false&contents=write&pull_requests=write

确认或改成下面的值，然后点击 **Create GitHub App**：

| 字段 | 值 |
| --- | --- |
| GitHub App name | `Experience CMS Auth`。GitHub 上必须唯一，最长 34 个字符 |
| Homepage URL | `https://reverieaurora.github.io/Experience/` |
| Callback URL / Redirect URI | `https://sveltia-cms-auth.reverieaurora.workers.dev/callback` |
| Expire user authorization tokens | 勾选 |
| Request user authorization (OAuth) during installation | 不勾选 |
| Webhook Active | 不勾选 |
| Contents | Read and write |
| Pull requests | Read and write |
| Metadata | Read-only，GitHub 会自动带上 |
| Where can this GitHub App be installed | Any account。仓库以后可能换到别的个人账号或组织，选 Any account 新所有者才能安装 |

创建后页面上有 **Client ID**。再到左侧 **Credentials**，点 **New secret**，得到 **Client Secret**。Secret 只显示一次。不要把它写进 Git、说明文档或 `site.json`。

## 5. 安装到 Experience 仓库

在刚创建的 GitHub App 里打开 **Install App**。安装到**当前拥有这个仓库的账号**。现在是 `ReverieAurora`；以后仓库换了所有者，就安装到新的所有者。

1. Repository access 选 **Only select repositories**。
2. 只选择 `Experience`。
3. 确认权限是代码和 Pull requests 的读写，以及 Metadata 的只读。
4. 点击 **Install**。

有这个仓库写权限的队员，第一次登录时授权这个应用即可，不需要各自再安装一次。Any account 只表示以后可以装到别的账号，现在不要装到其他人的账号上。

## 6. 把密钥写进 Worker

在 Cloudflare 控制台打开 `sveltia-cms-auth` → **Settings** → **Variables and Secrets**：

| 名称 | 类型 | 值 |
| --- | --- | --- |
| `ALLOWED_DOMAINS` | 普通变量，第 3 步已经写入 | `reverieaurora.github.io` |
| `GITHUB_CLIENT_ID` | Secret | 第 4 步的 Client ID |
| `GITHUB_CLIENT_SECRET` | Secret | 第 4 步的 Client Secret |

命令行写法：

```powershell
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
```

每条命令都会提示输入。输入时不要把值留在 shell 历史里。保存后 Cloudflare 会发布一个新版本。

## 7. 把 Worker 地址写进网站

编辑 `docs/site.json`：

```json
"authUrl": "https://sveltia-cms-auth.reverieaurora.workers.dev"
```

`docs/admin/cms.js` 发现 `authUrl` 后，会把它作为 Sveltia CMS 的 `base_url`。没有这个字段时，后台配置是 `auth_methods: ['token']`，GitHub 登录按钮不会出现。

提交并推送到 `main`。`.github/workflows/pages.yml` 会重新生成索引，并把 `docs/` 发布到：

https://reverieaurora.github.io/Experience/

推送如果遇到 `127.0.0.1:7890` 连接失败，是本机 Git 配置了当前没有运行的 `http.proxy`。可以单次绕过：

```powershell
git -c http.proxy= -c https.proxy= push
```

## 8. 检查

密钥写入之后：

1. 打开 `https://sveltia-cms-auth.reverieaurora.workers.dev/auth?provider=github&site_id=reverieaurora.github.io`，应返回 `302`，`Location` 指向 `https://github.com/login/oauth/authorize`。
2. 用其他域名作为 `site_id`，应被拒绝。
3. 打开 https://reverieaurora.github.io/Experience/admin/ ，应能看到「使用 GitHub 登录」。
4. 用有 `Experience` 写权限的 GitHub 账号登录，保存一篇草稿，确认仓库出现新的提交。

根路径继续返回 `404` 是正常的。

## 交给下一任维护者

登录后台和改站点设置是两件事情。

同一仓库只是换人维护时，把新人加为 `Experience` 的协作者。写内容给 **Write**，还要管 Pages、协作者和仓库设置就给 **Admin**。他们用自己的 GitHub 账号登录后台，不必新建 GitHub App，也不必换 Worker。

下面这些东西现在挂在创建它们的个人账号上。人要彻底交接时，把访问权交出去，而不是把 Client Secret 写进仓库：

| 东西 | 现在在哪 | 交给下一个人 |
| --- | --- | --- |
| 仓库 | `ReverieAurora/Experience` | 加协作者，或把仓库转让给新的个人账号或组织 |
| GitHub App | 创建者的 Developer settings | 在应用的 **Advanced** 里 **Transfer ownership**。组织还可以添加 GitHub App manager |
| Cloudflare | `Reverieaurora13@gmail.com's Account` | 在账号成员里邀请下一人，并给予 Workers 编辑权限。邀请不了时，由下一人新建 Worker，再改回调地址、密钥和 `authUrl` |
| Pages | 跟随仓库所有者 | 转让仓库后，网站地址会变成 `https://<新所有者>.github.io/Experience/`，同时改 `ALLOWED_DOMAINS` |

创建应用时「Where can this GitHub App be installed」必须选 **Any account**。选 Only on this account 时，应用只能装在创建者自己的账号上，仓库以后转走就无法安装。

## 更换域名、仓库或账号时

| 变了什么 | 要一起改 |
| --- | --- |
| Pages 域名 | Worker 的 `ALLOWED_DOMAINS` |
| Worker 地址 | GitHub App 的 Callback URL，`docs/site.json` 的 `authUrl`，以及 Worker 里的两个密钥 |
| 仓库名或所有者 | `docs/site.json` 的 `repo`。在新所有者的账号上安装这个 GitHub App，并且只选择新的仓库 |
| 网站子路径 | `docs/site.json` 的 `basePath`。Worker 不使用这个路径 |

改完变量或密钥后重新部署 Worker，改完 `site.json` 后推送 `main`。

## 不要提交的内容

- Cloudflare 的 OAuth 令牌和 API Token
- GitHub App 的 Client Secret、私钥 PEM
- `%APPDATA%\xdg.config\.wrangler\config\default.toml`

Client ID 可以放在 Cloudflare 的 Secret 里，不必写进仓库。
