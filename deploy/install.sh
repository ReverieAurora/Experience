#!/usr/bin/env bash
# 机你太美 · 一键安装（Debian 11+ / Ubuntu 20.04+，以 root 运行）
#   bash install.sh notes.example.com git@github.com:ReverieAurora/Experience.git
# 可以重复运行：已有的密钥、配置和账号不会被覆盖。
set -euo pipefail

DOMAIN="${1:?用法：bash install.sh <域名> [仓库 SSH 地址]}"
REPO="${2:-git@github.com:ReverieAurora/Experience.git}"
APP=/opt/fieldnotes
ENV_FILE=/etc/fieldnotes.env

[ "$(id -u)" -eq 0 ] || { echo "请用 root 运行（sudo bash install.sh …）"; exit 1; }
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "域名格式不正确：$DOMAIN"; exit 1; }
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

say "安装依赖（git、Node.js 22、Caddy）"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
echo "node $(node -v) · $(caddy version | cut -d' ' -f1)"

say "创建服务用户 fieldnotes"
id fieldnotes >/dev/null 2>&1 || useradd --system --home-dir "$APP" --create-home --shell /usr/sbin/nologin fieldnotes
install -d -o fieldnotes -g fieldnotes -m 700 "$APP/.ssh"
if [ ! -f "$APP/.ssh/id_ed25519" ]; then
  sudo -u fieldnotes ssh-keygen -q -t ed25519 -N '' -C "fieldnotes@$DOMAIN" -f "$APP/.ssh/id_ed25519"
fi
sudo -u fieldnotes sh -c "ssh-keyscan -t ed25519 github.com >> '$APP/.ssh/known_hosts' 2>/dev/null; sort -u -o '$APP/.ssh/known_hosts' '$APP/.ssh/known_hosts'"

if [ ! -d "$APP/repo/.git" ]; then
  say "把下面这行公钥添加为仓库的 Deploy key（只读）"
  echo "  仓库 → Settings → Deploy keys → Add deploy key，不要勾选 Allow write access"
  echo
  cat "$APP/.ssh/id_ed25519.pub"
  echo
  until sudo -u fieldnotes git ls-remote "$REPO" >/dev/null 2>&1; do
    read -r -p "添加好后按回车继续（Ctrl+C 退出）… " _
  done
  sudo -u fieldnotes git clone --quiet "$REPO" "$APP/repo"
fi
echo "仓库：$APP/repo（$(sudo -u fieldnotes git -C "$APP/repo" log -1 --format='%h %s')）"

say "生成配置 $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  secret() { node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"; }
  sed -e "s#^PUBLIC_URL=.*#PUBLIC_URL=https://$DOMAIN#" \
      -e "s#^SESSION_SECRET=.*#SESSION_SECRET=$(secret)#" \
      -e "s#^WEBHOOK_SECRET=.*#WEBHOOK_SECRET=$(secret)#" \
      "$APP/repo/deploy/env.example" > "$ENV_FILE"
  chown root:fieldnotes "$ENV_FILE"
  chmod 640 "$ENV_FILE"
else
  echo "已存在，保留原配置。"
fi

say "配置 systemd 和 Caddy"
install -m 644 "$APP/repo/deploy/fieldnotes.service" /etc/systemd/system/fieldnotes.service
sed "s#__DOMAIN__#$DOMAIN#g" "$APP/repo/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable fieldnotes >/dev/null
systemctl restart fieldnotes
systemctl reload caddy 2>/dev/null || systemctl restart caddy

if command -v ufw >/dev/null && ufw status | grep -q active; then
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi

sleep 2
systemctl --no-pager --lines=5 status fieldnotes || true
WEBHOOK=$(grep '^WEBHOOK_SECRET=' "$ENV_FILE" | cut -d= -f2-)

say "完成。接下来："
cat <<EOF
1. 域名 $DOMAIN 的 A 记录指向本机 IP。Caddy 会自动申请 HTTPS 证书。
2. 在 GitHub 新建 OAuth App（Settings → Developer settings → OAuth Apps → New OAuth App）：
     Homepage URL               https://$DOMAIN
     Authorization callback URL https://$DOMAIN/oauth/
   把 Client ID 和 Client secret 填进 $ENV_FILE，然后运行：systemctl restart fieldnotes
3. 在仓库 Settings → Webhooks → Add webhook：
     Payload URL   https://$DOMAIN/hooks/github
     Content type  application/json
     Secret        $WEBHOOK
     事件只选 Just the push event
4. 打开 https://$DOMAIN/admin/ ，用 GitHub 登录后创建队员账号。
   也可以在服务器上执行：
     cd $APP/repo && sudo -u fieldnotes ENV_FILE=$ENV_FILE node server/cli.mjs add <用户名> <名称>
查看日志：journalctl -u fieldnotes -f
EOF
