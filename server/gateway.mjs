/**
 * 同源网关：单端口聚合主应用(5173)与协作/画廊/数据库/认证服务，支持 WebSocket 升级。
 *
 * 用途：内网穿透或局域网环境下只暴露一个 HTTPS 端口，前端通过同源相对路径访问后端，
 * 避免 HTTPS 页面访问 http://host:3001 等端口触发 Mixed Content / PNA 拦截。
 * 响应 HTML 注入 <meta name="nbody-gateway" content="1">，客户端据此自动切换同源路径。
 */

import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { recordAccess } from './access-log.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg('port', '3400'));
const TARGETS = [
  ['/api/collab2', 3002, 'collab2'],
  ['/api/gallery', 3201, 'gallery'],
  ['/api/db', 3301, 'db'],
  ['/api/auth', 3101, 'auth'],
  ['/api/collab', 3001, 'collab'],
  ['/', 5173, 'dev'],
];

export function route(url) {
  for (const [prefix, port, service] of TARGETS) {
    if (prefix === '/') return { port, service, path: url };
    if (url === prefix || url.startsWith(prefix + '/')) {
      return { port, service, path: url.slice(prefix.length) || '/' };
    }
  }
  return null;
}

function proxyRequest(req, res, target) {
  const upstream = http.request({
    host: '127.0.0.1',
    port: target.port,
    method: req.method,
    path: target.path,
    headers: {
      ...req.headers,
      host: `127.0.0.1:${target.port}`,
      'x-forwarded-for': String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || ''),
      'x-forwarded-proto': String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')),
    },
  }, (up) => {
    const headers = { ...up.headers };
    delete headers['content-length'];
    const isHtml = String(up.headers['content-type'] || '').includes('text/html');
    if (isHtml) delete headers['content-encoding'];
    res.writeHead(up.statusCode || 502, headers);
    if (isHtml) {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => {
        let body = Buffer.concat(chunks).toString('utf8');
        const tag = '<meta name="nbody-gateway" content="1" />';
        body = /<\/head>/i.test(body) ? body.replace(/<\/head>/i, `${tag}</head>`) : `${tag}${body}`;
        res.end(body);
      });
    } else {
      up.pipe(res);
    }
  });
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`[gateway] 上游 ${target.service}(${target.port}) 不可用：${err.message}`);
  });
  req.pipe(upstream);
}

function proxyUpgrade(req, clientSocket, head, target) {
  const upstream = http.request({
    host: '127.0.0.1',
    port: target.port,
    method: 'GET',
    path: target.path,
    headers: {
      ...req.headers,
      host: `127.0.0.1:${target.port}`,
      connection: 'Upgrade',
      upgrade: 'websocket',
    },
  });
  upstream.on('upgrade', (upRes, upSocket, upHead) => {
    recordAccess(req, null, target.service, { ws: true });
    let raw = `HTTP/1.1 101 Switching Protocols\r\n`;
    for (const [k, v] of Object.entries(upRes.headers)) raw += `${k}: ${v}\r\n`;
    raw += '\r\n';
    clientSocket.write(raw);
    if (upHead?.length) clientSocket.write(upHead);
    if (head?.length) upSocket.write(head);
    upSocket.pipe(clientSocket);
    clientSocket.pipe(upSocket);
    const close = () => { upSocket.destroy(); clientSocket.destroy(); };
    upSocket.on('error', close);
    clientSocket.on('error', close);
    upSocket.on('close', close);
    clientSocket.on('close', close);
  });
  upstream.on('error', () => {
    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    clientSocket.destroy();
  });
  upstream.end();
}

const server = http.createServer((req, res) => {
  const target = route(req.url || '/');
  if (!target) { res.writeHead(404); res.end('[gateway] 未知路由'); return; }
  recordAccess(req, res, 'gateway');
  proxyRequest(req, res, target);
});

server.on('upgrade', (req, socket, head) => {
  const target = route(req.url || '/');
  if (!target) { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
  proxyUpgrade(req, socket, head, target);
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[gateway] 同源网关已启动：http://127.0.0.1:${PORT}/`);
    for (const [prefix, port, service] of TARGETS) {
      console.log(`  ${prefix.padEnd(14)} → ${service}(${port})`);
    }
  });
}
