# 机你太美 · 经验库网关 v2

> 把赛场经验，留给下一届。

**机你太美**是一个为机器人战队设计的经验库系统。队员通过 Web 编辑后台撰写和发布经验文章，访客在登录后即可浏览、搜索和筛选。

## 核心特性

- **编辑便捷**：Sveltia CMS 托管后台，改分类只需改 JSON 配置
- **访问控制**：密码账号 + GitHub 登录，灵活的权限管理
- **数据安全**：经验库存储在私有 Git 仓库，所有改动有版本历史
- **数据标签**：支持普通标签和「数值标签（支持范围筛选）」
- **深浅主题**：cinematic 风格界面，原生 CSS、JS，无前端构建
- **部署简单**：一键安装脚本，自动申请 HTTPS 证书

## 架构

```
docs/                      前端：首页、浏览、编辑后台、admin 控制台（ES Modules）
├── data/index.json        内容索引（构建时生成）
├── content/               经验库 JSON 文件
├── editor/                Sveltia CMS 编辑后台（本地化部署）
├── admin/                 账号管理控制台
├── login.html             登录页
└── assets/

server/                    网关：认证、授权、API（Node.js）
├── index.mjs              HTTP 服务器入口
├── config.mjs             配置加载与校验
├── auth.mjs               密码、Cookie、速率限制
├── users.mjs              账号数据库
├── content.mjs            Git 同步、索引更新
├── github.mjs             OAuth、API 代理
├── http.mjs               HTTP 工具函数
└── cli.mjs                命令行账号管理

deploy/                    一键部署
├── install.sh             Debian/Ubuntu 安装脚本
├── fieldnotes.service     systemd 服务文件
├── Caddyfile              反向代理配置
└── env.example            配置模板
```

## 快速开始

### 本地开发（无需 VPS）

适合在本地验证功能、开发新特性。

```bash
# 1. 安装依赖
npm install

# 2. 预览静态网站
npm run preview

# 3. 在另一个终端启动开发网关
DEV=1 SESSION_SECRET=dev-only-secret npm run dev:gateway
```

此时访问 `http://localhost:8080` 即可预览整个网站（无需登录）。

### VPS 部署

```bash
# 1. SSH 登录 VPS（Debian 11+ / Ubuntu 20.04+）
ssh root@your-vps-ip

# 2. 一键安装（会自动生成配置、拉取代码、启动服务）
bash <(curl -fsSL https://raw.githubusercontent.com/ReverieAurora/Experience/main/deploy/install.sh) notes.example.com

# 3. 配置 GitHub OAuth App 和 Webhook（按脚本提示操作）

# 4. 打开 https://notes.example.com/admin/ 创建队员账号
```

**详见** [`deploy/README.md`](deploy/README.md)

## 访问控制

| 身份 | 访问 | 登录方式 |
|------|------|--------|
| 未认证访客 | 仅 `/login`、`/assets` | — |
| 队员（读者） | 整个网站 | 密码（由管理员分配） |
| 管理员 | `/admin/`、所有队员权限 | GitHub（在允许名单中） |

**队员登录** → 浏览经验、打开编辑后台（需要 GitHub Push 权限）

**管理员登录** → 创建账号、重置密码、停用账号、同步内容

## 配置

所有配置都在 `/etc/fieldnotes.env`（VPS）或 `.env`（本地开发）。

| 变量 | 说明 | 必填 |
|------|------|------|
| `PUBLIC_URL` | 网站对外地址（https://…） | ✓ |
| `SESSION_SECRET` | 会话签名密钥，≥32 字符 | ✓ |
| `ADMIN_GITHUB_USERS` | 管理员 GitHub 用户名（逗号分隔） | ✓ |
| `GITHUB_CLIENT_ID` | GitHub OAuth App Client ID | （可选） |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App Client Secret | （可选） |
| `WEBHOOK_SECRET` | GitHub Webhook 验证密钥 | （可选） |
| `SESSION_DAYS` | 队员登录保持天数（默认 30） | |
| `ADMIN_SESSION_HOURS` | 管理员登录保持小时数（默认 12） | |
| `DATA_DIR` | 账号、访问名单存储目录 | |
| `SYNC_INTERVAL_MINUTES` | 定时同步间隔（0 = 仅靠 Webhook） | |
| `GITHUB_API_PROXY` | 是否代理 api.github.com（1 = 是） | |

## 账号管理

### 命令行

```bash
# 本地开发
ENV_FILE=.env node server/cli.mjs add zhangsan 张三

# VPS（以 fieldnotes 用户）
cd /opt/fieldnotes/repo
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs [command]
```

命令：

- `list` — 列出全部账号
- `add <用户名> [名称]` — 新建账号（打印自动生成的密码）
- `reset <用户名>` — 重置密码（原有登录立即失效）
- `disable|enable <用户名>` — 停用 / 启用账号
- `delete <用户名>` — 删除账号
- `secret` — 生成一个新的 SESSION_SECRET

### Web 控制台

访问 `/admin/` 创建、管理账号。管理员可以：

- 新建账号（手动设密码或自动生成）
- 重置密码
- 停用 / 启用账号
- 删除账号
- 查看同步状态、立即同步

## 编辑工作流

1. 队员登录 → 点「写经验」或「编辑后台」
2. Sveltia CMS 加载，可选「使用 GitHub 登录」（需要 Push 权限到仓库）
3. 编辑条目、上传图片、设定标签和参数
4. 保存后自动推送到 GitHub
5. 网关检测到 Push → 拉取最新代码、重建索引
6. 网站立即显示新内容（无需重启）

## 安全性

- **密码** — scrypt 哈希（N=32768）+ 时间安全比较，防时序攻击
- **会话 Cookie** — HMAC-SHA256 签名，HttpOnly + Secure
- **路径穿越** — 文件请求规范化，拒绝 `..`、`..//`、`%2e%2e` 等编码形式
- **跨站请求** — CSRF 保护（检查 Origin / Sec-Fetch-Site）
- **速率限制** — 失败登录限流（15 分钟内 8 次失败后暂停）
- **权限隔离** — systemd 沙箱（NoNewPrivileges、ProtectSystem、ProtectHome）
- **GitHub 令牌** — Sveltia CMS 获取后即时撤销（仅用于验证身份）

## 监控与维护

```bash
# 查看实时日志
journalctl -u fieldnotes -f

# 检查服务状态
systemctl status fieldnotes

# 重启服务（配置更改后）
systemctl restart fieldnotes

# 手动同步内容
curl -X POST http://127.0.0.1:8787/api/admin/sync
```

## 故障排查

### 登录失败

1. 检查数据目录权限：`ls -la /var/lib/fieldnotes/`
2. 确认账号存在：`sudo -u fieldnotes cat /var/lib/fieldnotes/users.json | jq '.users'`
3. 查看日志：`journalctl -u fieldnotes -n 50 -e`

### 编辑后台无法推送

1. 检查 GitHub SSH Deploy Key 是否允许 Push（需要勾选 Allow write access）
2. 检查仓库访问权限：`cd /opt/fieldnotes/repo && sudo -u fieldnotes git remote -v`

### 内容不更新

1. 检查 Webhook 是否配置正确（仓库 Settings → Webhooks，查看 Recent Deliveries）
2. 如果 Webhook 不可用，检查定时同步是否启用：`grep SYNC_INTERVAL_MINUTES /etc/fieldnotes.env`
3. 手动同步：`cd /opt/fieldnotes/repo && sudo -u fieldnotes git pull && npm run build`

### 国内编辑者无法连接 GitHub API

1. 在 `/etc/fieldnotes.env` 中设置 `GITHUB_API_PROXY=1`
2. 重启服务：`systemctl restart fieldnotes`
3. 编辑后台会通过网关访问 GitHub API，速度可能仍较慢

## 开发者指南

### 添加新的筛选维度

编辑 `docs/content/taxonomy.json`，在对应集合的 `filters` 中新增字段。支持两种类型：

```json
{
  "id": "power",
  "label": "功率段",
  "type": "range",
  "min": 0,
  "max": 500,
  "unit": "W"
}
```

### 修改登录页面

登录页在 `docs/login.html` 和 `docs/assets/js/pages/login.js`。修改后访问 `/login` 即可预览。

### 自定义主题色

编辑 `docs/assets/css/variables.css` 中的 CSS 变量。支持深浅两种模式（`data-theme="day|night"`）。

## 许可证

MIT

## 技术栈

- **前端** — 原生 HTML/CSS/JS（ES Modules），无构建、无依赖
- **编辑后台** — Sveltia CMS 5.x（本地化部署）
- **网关** — Node.js 22+（无框架，原生 HTTP）
- **数据存储** — Git 仓库 + JSON 文件
- **部署** — systemd + Caddy + Debian/Ubuntu

## 热铁盒分支的经验分享工作流

在 feature/retiehe-compatible 上使用 Node.js 20 以上版本。运行 npm ci、npm run build、npm run test:retiehe，再用 npm run preview 检查页面。本地预览的投稿、修改和投掷次数仅保存在进程内。推送此分支会触发热铁盒部署。

- 前台点类型或方向文字筛选，点箭头展开。点「写一篇经验」会继承当前类型、方向和分类。选择空白文章可以跳过默认提纲。
- 写作后台支持 Markdown 导入、正文预览和本机草稿恢复。每个浏览器账号保留最近一份编辑草稿，保存或确认放弃后清除。请避免在多个标签同时编辑不同草稿。
- 管理员可直接保存。成员通过「我的投稿」查看进度。管理员从「投稿审核」确认文章归属，遇到分类变化先核对原分类和新分类。
- 经验类型保存在 experienceType，方向由 category 关联到 taxonomy 中的 direction。新稿按具体分类存放。已发布文章改分类时保留原文件路径、文章编号和归属，构建索引优先读取文章里的 category。旧文章缺少类型时使用默认类型。
- 踩坑文章按首次点击起 60 秒或累计 500 次分批提交，页面隐藏时尝试补交。批次编号用于重试去重。浏览器清理站点数据会丢失尚未提交的点击。排行榜缓存 60 秒，叠加本机待同步次数。
- 数据库存储每篇文章的批次记录，兼容旧版单次投掷。统计开销随批次数增长。服务端按账号设置每分钟 30 批的软限制，未做并发事务锁定。
