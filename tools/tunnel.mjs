/**
 * N-Body Studio 内网穿透（零依赖，免管理员权限）。
 *
 * 用法：
 *   node tools/tunnel.mjs                 # 暴露主应用 5173
 *   node tools/tunnel.mjs --port 4777     # 暴露服务启动器 4777
 *   node tools/tunnel.mjs --provider ssh  # 强制使用 localhost.run (SSH)
 *
 * _provider=auto_：优先 tools/bin/cloudflared.exe（Cloudflare Quick Tunnel，
 * 稳定高速），未安装则回退到系统 ssh + localhost.run（免注册、免安装）。
 * 公网地址会写入 logs/tunnel-url.txt，Ctrl+C 退出并关闭隧道。
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(opt('--port', '5173'));
const wanted = opt('--provider', 'auto');
const CF_BIN = path.join(ROOT, 'tools/bin/cloudflared.exe');
let activeProvider = wanted === 'auto' && existsSync(CF_BIN) ? 'cloudflared' : (wanted === 'auto' ? 'ssh' : wanted);

/** 自动探测 127.0.0.1 / [::1]，Vite 默认可能只监听 IPv6 回环。 */
function probe(host) {
  return new Promise((resolve) => {
    const req = http.get({ host, port: PORT, path: '/', timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode > 0);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
async function resolveHost() {
  const explicit = opt('--host', '');
  if (explicit) return explicit;
  for (const h of ['127.0.0.1', '::1']) {
    if (await probe(h)) return h === '::1' ? '[::1]' : h;
  }
  return '127.0.0.1';
}

async function build() {
  const HOST = await resolveHost();
  if (activeProvider === 'cloudflared') {
    if (!existsSync(CF_BIN)) throw new Error('未找到 tools/bin/cloudflared.exe');
    return {
      name: 'cloudflared',
      host: HOST,
      cmd: CF_BIN,
      args: ['tunnel', '--no-autoupdate', '--url', `http://${HOST}:${PORT}`],
    };
  }
  return {
    name: 'localhost.run',
    host: HOST,
    cmd: 'ssh',
    args: [
      '-o', 'BatchMode=yes',
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'ServerAliveInterval=30',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'ExitOnForwardFailure=yes',
      '-T', '-R', `80:${HOST}:${PORT}`,
      'nokey@localhost.run',
    ],
  };
}

mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
const urlFile = path.join(ROOT, 'logs/tunnel-url.txt');
let child = null;
let stopping = false;
let restarts = 0;

async function launch() {
  const cfg = await build();
  console.log(`[tunnel] 启动 ${cfg.name} → http://${cfg.host}:${PORT}`);
  child = spawn(cfg.cmd, cfg.args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let announced = false;
  const KNOWN_EXACT = new Set([
    'localhost.run', 'admin.localhost.run', 'cloudflare.com', 'www.cloudflare.com',
    'trycloudflare.com', 'developers.cloudflare.com', 'github.com', 'api.github.com',
  ]);
  const KNOWN_SUFFIX = ['.localhost.run', '.github.com'];
  const onData = (chunk) => {
    const text = chunk.toString();
    if (cfg.name === 'cloudflared' && /429|provisioning failed/i.test(text)) {
      console.warn('[tunnel] Cloudflare Quick Tunnel 限流，自动回退 localhost.run');
      activeProvider = 'ssh';
      restarts = 0;
      try { writeFileSync(urlFile, '', 'utf8'); } catch { /* 忽略 */ }
      child?.kill('SIGTERM');
      return;
    }
    for (const line of text.split(/\r?\n/)) {
      const urls = [...text.matchAll(/https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?::\d+)?/gi)].map((m) => m[0]);
      const hit = urls.find((u) => {
        const h = u.replace(/^https:\/\//, '').split(':')[0].toLowerCase();
        return !KNOWN_EXACT.has(h) && !KNOWN_SUFFIX.some((k) => h.endsWith(k));
      });
      if (hit && !announced) {
        announced = true;
        writeFileSync(urlFile, hit + '\n', 'utf8');
        console.log(`\n  公网地址：${hit}\n  （已写入 logs/tunnel-url.txt，手机可直接打开）\n`);
      } else if (/error|denied|failed|busy/i.test(line) && line.trim().length < 220) {
        console.log(`[tunnel] ${line.trim()}`);
      }
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (e) => {
    console.error(`[tunnel] 无法启动 ${cfg.cmd}：${e.message}`);
    stopping = true;
  });
  child.on('exit', (code) => {
    if (stopping) return;
    restarts++;
    const wait = Math.min(15000, 2000 * restarts);
    console.warn(`[tunnel] 连接断开 (code=${code})，${wait / 1000}s 后重连…`);
    setTimeout(() => { if (!stopping) void launch().catch((e) => console.error(`[tunnel] ${e.message}`)); }, wait);
  });
}

function shutdown() {
  stopping = true;
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch { /* 已退出 */ }
  }
  try { writeFileSync(urlFile, '', 'utf8'); } catch { /* 忽略 */ }
  console.log('\n[tunnel] 已关闭');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

void launch().catch((e) => { console.error(`[tunnel] ${e.message}`); process.exit(1); });
