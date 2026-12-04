# VPS 部署指南

## 一键安装

假设你有一台 Debian 11+ 或 Ubuntu 20.04+ 的 VPS，域名为 `notes.example.com`。

### 步骤 1：准备 Deploy Key

在本地生成一对 SSH 密钥用于拉取仓库（VPS 无需与 GitHub 账号关联）。

```bash
# 生成密钥（无密码）
ssh-keygen -t ed25519 -C "fieldnotes@notes.example.com" -f fieldnotes_key -N ''

# 把公钥添加到仓库
cat fieldnotes_key.pub
# 复制输出，粘贴到 GitHub：仓库 → Settings → Deploy keys → Add deploy key
# ⚠️ 不要勾选 "Allow write access"（只读）
```

### 步骤 2：运行安装脚本

```bash
# SSH 到 VPS
ssh root@your-vps-ip

# 一键安装
bash <(curl -fsSL https://raw.githubusercontent.com/ReverieAurora/Experience/main/deploy/install.sh) notes.example.com

# 或者手动下载脚本再运行
curl -O https://raw.githubusercontent.com/ReverieAurora/Experience/main/deploy/install.sh
bash install.sh notes.example.com
```

脚本会：
1. 安装 git、Node.js 22、Caddy
2. 创建 `fieldnotes` 系统用户
3. 拉取代码到 `/opt/fieldnotes/repo`
4. 生成配置 `/etc/fieldnotes.env`
5. 配置 systemd 服务和 Caddy 反向代理
6. 启动服务并申请 HTTPS 证书

**输出示例**：
```
==> 安装依赖…
node v22.9.0 · Caddy v2.9.1
==> 创建服务用户…
==> 把下面这行公钥添加为仓库的 Deploy key（只读）
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFx8... fieldnotes@notes.example.com
添加好后按回车继续…
```

### 步骤 3：配置 GitHub

脚本完成后，遵循提示：

#### 3a. 设置域名 DNS

把 `notes.example.com` 的 A 记录指向 VPS IP 地址。Caddy 会自动申请 Let's Encrypt 证书。

```bash
# 检查证书申请情况
journalctl -u caddy -n 20

# 也可以在 VPS 上测试
curl -I https://notes.example.com
```

#### 3b. 创建 GitHub OAuth App

在 GitHub 上新建 OAuth App：

1. 进入 Settings → Developer settings → OAuth Apps → New OAuth App
2. 填写信息：
   - **Application name**：机你太美
   - **Homepage URL**：`https://notes.example.com`
   - **Authorization callback URL**：`https://notes.example.com/oauth/`
3. 获得 Client ID 和 Client secret
4. 编辑 VPS 配置：

```bash
# VPS 上编辑配置
sudo nano /etc/fieldnotes.env

# 或者直接修改
sudo sed -i 's/GITHUB_CLIENT_ID=.*/GITHUB_CLIENT_ID=你的_Client_ID/' /etc/fieldnotes.env
sudo sed -i 's/GITHUB_CLIENT_SECRET=.*/GITHUB_CLIENT_SECRET=你的_Client_Secret/' /etc/fieldnotes.env

# 重启服务生效
sudo systemctl restart fieldnotes
```

#### 3c. 配置 GitHub Webhook

在仓库 Settings → Webhooks → Add webhook：

- **Payload URL**：`https://notes.example.com/hooks/github`
- **Content type**：`application/json`
- **Secret**：从 `/etc/fieldnotes.env` 中复制 `WEBHOOK_SECRET=` 后的值
- **Which events**：选择 `Just the push event`
- **Active**：勾选

验证 Webhook：点 Webhooks 列表中该项，查看 Recent Deliveries，确保返回 202 状态码。

### 步骤 4：创建管理员和队员账号

#### 创建第一个管理员（GitHub 登录）

打开 `https://notes.example.com/admin/`，页面会要求用 GitHub 登录。如果登录的用户在 `ADMIN_GITHUB_USERS` 中（默认 ReverieAurora），就会进入管理后台。

#### 创建队员账号

有两种方式：

**方式 A：Web 控制台**（推荐）
1. 以管理员身份登录 `/admin/`
2. 在「新建账号」填表创建
3. 系统生成初始密码，分发给队员

**方式 B：命令行**
```bash
# SSH 到 VPS
ssh root@your-vps-ip

# 创建账号
cd /opt/fieldnotes/repo
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs add zhangsan 张三

# 输出：已创建 zhangsan，初始密码：xxxx-xxxx-xxxx
```

## 日常运维

### 查看日志

```bash
# 实时日志
journalctl -u fieldnotes -f

# 最近 50 行
journalctl -u fieldnotes -n 50

# 过去 1 小时的日志
journalctl -u fieldnotes --since "1 hour ago"
```

### 管理账号

```bash
cd /opt/fieldnotes/repo

# 列出所有账号
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs list

# 重置某个账号的密码（原有登录立即失效）
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs reset zhangsan

# 停用账号（无法登录，但不删除数据）
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs disable zhangsan

# 重新启用账号
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs enable zhangsan

# 删除账号
sudo -u fieldnotes ENV_FILE=/etc/fieldnotes.env node server/cli.mjs delete zhangsan
```

### 手动同步内容

```bash
# 若 Webhook 未配置或超时，可手动同步
curl -X POST http://127.0.0.1:8787/api/admin/sync \
  -H "Origin: http://127.0.0.1:8787"

# 或通过 Web 管理界面：/admin/ 中点「立即同步」
```

### 更新代码

```bash
cd /opt/fieldnotes/repo

# 拉取最新
sudo -u fieldnotes git pull

# 若网关代码更新，systemd 会自动重启
# 若仅前端或内容更新，刷新浏览器即可
```

## 监控与告警

### 检查服务健康

```bash
# 查看服务状态
sudo systemctl status fieldnotes

# 检查端口是否监听（应为 8787）
sudo netstat -tlnp | grep node
```

### 设置日志告警（可选）

```bash
# 若有错误，systemd 会记录，可通过邮件告警
# 以下是 Ubuntu 配置示例
sudo apt install mailutils
sudo systemctl restart rsyslog

# 在 /etc/rsyslog.d/ 中添加规则...
```

## 故障排查

### 问题：`curl https://notes.example.com` 返回错误

**排查**：
1. 检查域名 DNS 是否生效：`nslookup notes.example.com`
2. 检查 Caddy 是否正常：`sudo systemctl status caddy`
3. 查看 Caddy 日志：`journalctl -u caddy -n 20`

**解决**：
- 如果是 DNS 问题，等待 DNS 生效（通常 15 分钟内）
- 如果 Caddy 崩溃，检查 `/etc/caddy/Caddyfile` 语法，然后重启

### 问题：管理员无法登录

**排查**：
1. 确认 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET` 已配置：
   ```bash
   sudo grep GITHUB /etc/fieldnotes.env
   ```
2. 确认 GitHub 账号在允许名单中：
   ```bash
   sudo grep ADMIN_GITHUB_USERS /etc/fieldnotes.env
   ```
3. 查看日志：`journalctl -u fieldnotes -n 20`

**解决**：
- 重新配置 OAuth：编辑 `/etc/fieldnotes.env`，然后 `sudo systemctl restart fieldnotes`
- 检查 GitHub OAuth App 的 callback URL 是否正确

### 问题：编辑后台无法推送

**排查**：
1. 检查 Deploy Key 权限：
   ```bash
   cd /opt/fieldnotes/repo && sudo -u fieldnotes git remote -v
   sudo -u fieldnotes git push origin main --dry-run
   ```
2. 查看日志中的 Git 错误

**解决**：
- 重新添加 Deploy Key，这次勾选「Allow write access」
- 或者让有推送权限的 GitHub 账号手动触发 Webhook

### 问题：内容长时间不同步

**排查**：
1. 检查 Webhook 是否收到请求：
   - 仓库 → Settings → Webhooks，点相应项，查看 Recent Deliveries
   - 若无请求，说明仓库 Push 未触发 Webhook
2. 检查定时同步是否启用：
   ```bash
   sudo grep SYNC_INTERVAL_MINUTES /etc/fieldnotes.env
   ```
3. 查看最后同步时间：访问 `/admin/` 中的「内容同步」模块

**解决**：
- 若 Webhook 配置正确但未触发，检查仓库是否有 Push 事件
- 若定时同步为 0，改为正整数（如 5 分钟），然后重启

## 更新和回滚

### 更新到最新版本

```bash
cd /opt/fieldnotes/repo
sudo -u fieldnotes git fetch origin
sudo -u fieldnotes git merge origin/main

# 若有网关代码更新，自动重启
# 若仅前端或内容更新，立即生效
```

### 回滚到之前的版本

```bash
cd /opt/fieldnotes/repo

# 查看提交历史
sudo -u fieldnotes git log --oneline -n 10

# 回滚到指定提交
sudo -u fieldnotes git reset --hard <commit-hash>

# 若涉及网关代码，会自动重启；等待重启完成后访问检查
```

## 安全建议

1. **更换默认配置**：安装后立即修改 SESSION_SECRET
2. **定期备份**：定期备份 `/var/lib/fieldnotes/users.json`
3. **限制 SSH 访问**：只允许特定 IP 通过 SSH 连接
4. **监控日志**：定期检查服务日志，发现异常及时处理
5. **及时更新**：定期从 GitHub 拉取最新代码

## 获取帮助

- 检查本 README 的「故障排查」部分
- 查看服务日志：`journalctl -u fieldnotes`
- 在 GitHub 提出 Issue
