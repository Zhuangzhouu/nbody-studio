# 公网部署协作与认证服务

网页端（GitHub Pages）是纯静态的，**不需要服务器**。只有想让别人使用「多人协作」或「注册登录」时，才需要把 `server/collab.mjs` 和 `server/auth.mjs` 部署到公网。

## 架构

```
GitHub Pages（静态网页）
    │  ?relay=wss://collab.你的域名
    │  ?auth=https://auth.你的域名
    ├──> collab.你的域名  → 127.0.0.1:3001  (collab.mjs, WebSocket)
    └──> auth.你的域名    → 127.0.0.1:3101  (auth.mjs, HTTPS REST)
```

两个 Node 服务只监听本机，由反向代理处理公网 TLS。

## 一键生成配置

```bash
node tools/gen-deploy.mjs collab.example.com auth.example.com
```

输出目录 `deploy/` 含：

| 文件 | 用途 |
|---|---|
| `nbody-collab.service` | systemd 单元（协作服务） |
| `nbody-auth.service` | systemd 单元（认证服务） |
| `Caddyfile` | 反向代理 + 自动 HTTPS |
| `env.sh` | 密钥/密码哈希生成命令 |
| `links.txt` | 带参数的分享链接 |

把生成的文件上传到 VPS 的 `/opt/nbody/`，按下面步骤启用。

## VPS 部署步骤（Ubuntu 22.04）

### 1. 准备

```bash
# 安装 Node 22 与 Caddy
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs caddy
sudo mkdir -p /opt/nbody

# 上传服务文件与生成的配置
scp server/collab.mjs server/auth.mjs root@你的IP:/opt/nbody/
scp deploy/*.service root@你的IP:/etc/systemd/system/
scp deploy/Caddyfile root@你的IP:/etc/caddy/Caddyfile
```

### 2. 设置密钥（必须）

```bash
# 生成随机 HMAC 密钥
openssl rand -hex 32

# 生成新管理员密码的 scrypt 哈希
node -e "const c=require('crypto');process.stdout.write(c.scryptSync('你的新密码','nbody-admin-v1',32).toString('hex'))"
```

编辑 `/etc/systemd/system/nbody-auth.service`，把 `AUTH_SECRET` 与 `ADMIN_PASSWORD_HASH` 换成上面生成的值。**不要使用默认值上公网。**

### 3. 域名解析

把 `collab.example.com` 和 `auth.example.com` 都 A 记录指向 VPS IP，等待生效。

### 4. 启动

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nbody-collab nbody-auth
sudo systemctl restart caddy

sudo systemctl status nbody-collab nbody-auth
```

### 5. 验证

```bash
curl https://collab.example.com/health
curl https://auth.example.com/health
```

两者都应返回 `{"ok":true,...}`。

### 6. 分享链接

网页端访问：

```
https://zhuangzhouu.github.io/nbody-studio/?relay=wss://collab.example.com&auth=https://auth.example.com
```

`gen-deploy.mjs` 会在 `links.txt` 里生成这条链接。用户打开后可访客进入，或注册/登录使用协作。

## 无 VPS：Cloudflare Tunnel

如果有域名托管在 Cloudflare，可免公网 IP：

`/etc/cloudflared/config.yml`：

```yaml
tunnel: 你的tunnel-id
credentials-file: /root/.cloudflared/你的tunnel-id.json
ingress:
  - hostname: collab.example.com
    service: http://localhost:3001
  - hostname: auth.example.com
    service: http://localhost:3101
  - service: http_status:404
```

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

服务仍绑 `127.0.0.1`，无需 Caddy，Cloudflare 自动提供 HTTPS 并隐藏源站 IP。

## 安全清单

- [ ] `AUTH_SECRET` 已换成随机值
- [ ] `ADMIN_PASSWORD_HASH` 已换成新密码哈希
- [ ] 两个服务只绑 `127.0.0.1`，由代理对外
- [ ] HTTPS 生效（Caddy 自动 / Cloudflare 自动）
- [ ] 注册按需求决定：`AUTH_ALLOW_REGISTER=0` 可关闭
- [ ] 用户库 `server/users.json` 已加入备份（含密码哈希，勿泄露）
- [ ] 协作房间人数/消息限流保持默认（20 人/房、40 条/秒）

## 相关文件

- `server/collab.mjs` — 协作中继
- `server/auth.mjs` — 认证与注册
- `tools/launcher.mjs` — 本地一键启停（仅本机开发用）
- `src/net/collab.ts` — `?relay=` 参数解析
- `src/net/auth.ts` — `?auth=` 参数解析
