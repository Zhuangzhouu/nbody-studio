/**
 * N-Body Studio 本地服务启动器（零依赖）。
 *
 * 运行：node tools/launcher.mjs
 * 然后浏览器打开 http://localhost:4777
 *
 * 功能：一键启动/停止 dev(5173)、collab(3001)、auth(3101)、
 * collab2(3002)、gallery(3201)、db(3301)、gateway(3400)，
 * 显示运行状态、端口、日志尾部。关闭本进程会连带停止所有子服务。
 */

import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordAccess } from '../server/access-log.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.LAUNCHER_PORT || 4777);

const SERVICES = {
  dev: {
    label: '开发服务器',
    port: 5173,
    cmd: process.execPath,
    args: [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--host', '0.0.0.0'],
    cwd: ROOT,
    color: '#378ADD',
  },
  collab: {
    label: '多人协作',
    port: 3001,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/collab.mjs')],
    cwd: ROOT,
    color: '#1D9E75',
  },
  auth: {
    label: '认证服务',
    port: 3101,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/auth.mjs')],
    cwd: ROOT,
    color: '#7F77DD',
  },
  collab2: {
    label: '协作 2.0',
    port: 3002,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/collab2.mjs')],
    cwd: ROOT,
    color: '#22D3EE',
  },
  gallery: {
    label: '社区画廊',
    port: 3201,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/gallery.mjs')],
    cwd: ROOT,
    color: '#F472B6',
  },
  db: {
    label: '项目数据库',
    port: 3301,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/db-service.mjs')],
    cwd: ROOT,
    color: '#86EFAC',
  },
  gateway: {
    label: '同源网关',
    port: 3400,
    cmd: process.execPath,
    args: [path.join(ROOT, 'server/gateway.mjs')],
    cwd: ROOT,
    color: '#FBBF24',
  },
};

/** id -> { proc, logs[] } */
const running = new Map();

function start(id) {
  const s = SERVICES[id];
  if (!s || running.has(id)) return;
  const proc = spawn(s.cmd, s.args, { cwd: s.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const logs = [];
  const push = (chunk) => {
    const text = chunk.toString().trim();
    if (text) logs.push(text);
    if (logs.length > 40) logs.shift();
  };
  proc.stdout.on('data', push);
  proc.stderr.on('data', push);
  proc.on('exit', (code) => {
    logs.push(`[退出] code=${code}`);
    setTimeout(() => running.delete(id), 500);
  });
  running.set(id, { proc, logs });
}

function stop(id) {
  const r = running.get(id);
  if (!r) return;
  try { r.proc.kill('SIGTERM'); } catch { /* 已退出 */ }
  running.delete(id);
}

function stopAll() {
  for (const id of Object.keys(SERVICES)) stop(id);
}

process.on('SIGINT', () => { stopAll(); process.exit(0); });
process.on('SIGTERM', () => { stopAll(); process.exit(0); });

function html() {
  const cards = Object.entries(SERVICES).map(([id, s]) => `
    <div class="card" id="card-${id}">
      <div class="row"><span class="dot" style="background:${s.color}"></span><b>${s.label}</b><span class="port">:${s.port}</span></div>
      <div class="state" id="state-${id}">未启动</div>
      <div class="actions">
        <button id="start-${id}" onclick="act('${id}','start')">启动</button>
        <button id="stop-${id}" onclick="act('${id}','stop')" disabled>停止</button>
      </div>
      <pre id="log-${id}"></pre>
    </div>`).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>N-Body Studio 服务启动器</title>
<style>
body{font:14px/1.6 system-ui,sans-serif;background:#0b111c;color:#e6edf3;margin:0;padding:24px}
h1{font-size:18px;font-weight:500;margin:0 0 4px}
p.sub{color:#8b949e;margin:0 0 20px;font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.card{background:#111827;border:1px solid #30363d;border-radius:12px;padding:16px}
.row{display:flex;align-items:center;gap:8px}
.dot{width:8px;height:8px;border-radius:50%}
.port{color:#8b949e;font-size:12px;margin-left:auto}
.state{font-size:12px;color:#8b949e;margin:8px 0}
.actions{display:flex;gap:8px}
button{background:#21262d;color:#e6edf3;border:1px solid #30363d;border-radius:6px;padding:6px 14px;cursor:pointer;font-size:13px}
button:hover:not(:disabled){background:#30363d}
button:disabled{opacity:.4;cursor:default}
pre{background:#06090f;border-radius:6px;padding:8px;font-size:11px;color:#8b949e;height:90px;overflow:auto;margin:10px 0 0;white-space:pre-wrap}
a{color:#58a6ff}
</style></head><body>
<h1>N-Body Studio 服务启动器</h1>
<p class="sub">关闭本启动器会连带停止所有服务 · 网页端：<a href="http://localhost:5173/" target="_blank">localhost:5173</a></p>
<div class="grid">${cards}</div>
<script>
async function act(id, op){
  await fetch('/api/'+op, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  refresh();
}
async function refresh(){
  const d = await (await fetch('/api/status')).json();
  for(const [id,s] of Object.entries(d)){
    document.getElementById('state-'+id).textContent = s.running ? '运行中 · PID '+s.pid : '未启动';
    document.getElementById('start-'+id).disabled = s.running;
    document.getElementById('stop-'+id).disabled = !s.running;
    document.getElementById('log-'+id).textContent = s.logs.slice(-12).join('\\n');
  }
}
setInterval(refresh, 1500); refresh();
</script></body></html>`;
}

const server = http.createServer(async (req, res) => {
  res.once('finish', () => recordAccess(req, res, 'launcher'));
  const url = req.url?.split('?')[0];
  if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html());
  }
  if (req.method === 'GET' && url === '/api/status') {
    const status = {};
    for (const [id, s] of Object.entries(SERVICES)) {
      const r = running.get(id);
      status[id] = {
        running: !!r && !r.proc.killed,
        pid: r?.proc.pid ?? null,
        logs: r?.logs ?? [],
        port: s.port,
      };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(status));
  }
  if (req.method === 'POST' && (url === '/api/start' || url === '/api/stop')) {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let id = '';
      try { id = JSON.parse(body || '{}').id || ''; } catch { /* 忽略 */ }
      if (id === 'all') {
        if (url === '/api/start') Object.keys(SERVICES).forEach(start);
        else stopAll();
      } else if (SERVICES[id]) {
        if (url === '/api/start') start(id); else stop(id);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`N-Body Studio 启动器已打开：http://localhost:${PORT}`);
  console.log('在浏览器打开上面的地址，点按钮即可启停服务。Ctrl+C 退出并关闭所有服务。');
  // 开机自启用：AUTOSTART=1 时立即拉起全部服务，无需手动点按钮
  if (process.env.AUTOSTART === '1') {
    Object.keys(SERVICES).forEach(start);
    console.log(`[AUTOSTART] 已自动启动全部服务：${Object.keys(SERVICES).join(', ')}`);
  }
});
