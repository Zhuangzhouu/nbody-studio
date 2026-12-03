/**
 * 公网部署配置生成器（零依赖）。
 *
 * 用法：node tools/gen-deploy.mjs <协作域名> <认证域名> [网页端地址]
 * 例：  node tools/gen-deploy.mjs collab.example.com auth.example.com \
 *         https://zhuangzhouu.github.io/nbody-studio/
 *
 * 输出 deploy/ 目录：systemd 单元、Caddyfile、环境变量模板、分享链接。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [collabDomain, authDomain, site = 'https://zhuangzhouu.github.io/nbody-studio/'] = process.argv.slice(2);
if (!collabDomain || !authDomain) {
  console.error('用法：node tools/gen-deploy.mjs <协作域名> <认证域名> [网页端地址]');
  process.exit(1);
}
for (const d of [collabDomain, authDomain]) {
  if (!/^[a-z0-9.-]+$/i.test(d)) {
    console.error(`域名不合法：${d}`);
    process.exit(1);
  }
}

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'deploy');
fs.mkdirSync(OUT, { recursive: true });

const collabService = `[Unit]
Description=N-Body Studio collab relay
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/nbody
Environment=COLLAB_PORT=3001
Environment=COLLAB_HOST=127.0.0.1
ExecStart=/usr/bin/node /opt/nbody/collab.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
`;

const authService = `[Unit]
Description=N-Body Studio auth service
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/nbody
Environment=AUTH_PORT=3101
Environment=AUTH_HOST=127.0.0.1
Environment=AUTH_SECRET=REPLACE_WITH_32_BYTE_RANDOM_HEX
Environment=ADMIN_PASSWORD_HASH=REPLACE_WITH_SCRYPT_HEX
Environment=AUTH_USERS_FILE=/opt/nbody/users.json
ExecStart=/usr/bin/node /opt/nbody/auth.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
`;

const caddyfile = `${collabDomain} {
    reverse_proxy 127.0.0.1:3001
}

${authDomain} {
    reverse_proxy 127.0.0.1:3101
}
`;

const envScript = `# 在 VPS 上执行，把输出填进 nbody-auth.service
# 1) HMAC 密钥
openssl rand -hex 32

# 2) 管理员密码哈希（把 你的新密码 改成实际密码）
node -e "const c=require('crypto');process.stdout.write(c.scryptSync('你的新密码','nbody-admin-v1',32).toString('hex'))"
`;

const base = site.endsWith('/') ? site : `${site}/`;
const shareUrl = `${base}?relay=wss://${collabDomain}&auth=https://${authDomain}`;
const links = [
  '网页端分享链接（复制到浏览器打开）：',
  shareUrl,
  '',
  '健康检查：',
  `https://${collabDomain}/health`,
  `https://${authDomain}/health`,
  '',
  '详细步骤见 docs/PUBLIC-DEPLOY.md',
  '',
].join('\n');

for (const [name, content] of [
  ['nbody-collab.service', collabService],
  ['nbody-auth.service', authService],
  ['Caddyfile', caddyfile],
  ['env.sh', envScript],
  ['links.txt', links],
]) {
  fs.writeFileSync(path.join(OUT, name), content, 'utf8');
  console.log('生成', path.join(OUT, name));
}
console.log('\n分享链接：\n' + shareUrl);
console.log('\n下一步：按 docs/PUBLIC-DEPLOY.md 上传到 VPS 并启用。');
