/**
 * 本地访问 IP 记录（无网站界面，纯日志文件）。
 *
 * 四个本地服务共用：dev(5173)、collab(3001)、auth(3101)、launcher(4777)。
 * 每条一行 JSON（JSONL），写入 logs/access.log，超过 2MB 轮转为 access.log.1。
 * 记录失败不影响主服务（全部 try/catch）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const LOG_DIR = path.join(ROOT, 'logs');
const LOG = path.join(LOG_DIR, 'access.log');
const MAX_BYTES = 2_000_000;

function clientIp(req) {
  const xf = req.headers?.['x-forwarded-for'];
  const raw = (typeof xf === 'string' && xf.split(',')[0].trim())
    || req.socket?.remoteAddress
    || 'unknown';
  // IPv4-mapped IPv6 (::ffff:x) 与 IPv6 回环 (::1) 归一，便于阅读
  const normalized = raw.replace(/^::ffff:/, '');
  return normalized === '::1' ? '127.0.0.1' : normalized;
}

function append(line) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > MAX_BYTES) {
      try { fs.renameSync(LOG, LOG + '.1'); } catch { /* 忽略轮转失败 */ }
    }
    fs.appendFileSync(LOG, line + '\n');
  } catch { /* 记录失败不影响服务 */ }
}

/**
 * 记录一次请求。
 * @param {object} req Node IncomingMessage（含 headers/socket/url/method）
 * @param {object|null} res ServerResponse（用于取 statusCode；WebSocket 传 null）
 * @param {string} service 服务标识：dev/collab/auth/launcher
 * @param {object} [opts] { ws?:boolean, onlyHtml?:boolean }
 */
export function recordAccess(req, res, service, opts = {}) {
  try {
    const url = (req.url || '/').split('?')[0];
    if (opts.onlyHtml) {
      const accept = String(req.headers?.accept || '');
      const ext = path.extname(url);
      // dev server 只记录页面文档请求：无扩展名路径（如 "/"）一律记录；
      // 带扩展名的静态资源/HMR 模块仅当明确请求 HTML 时才记录。
      if (ext && !accept.includes('text/html')) return;
    }
    const status = opts.ws ? 101 : (res?.statusCode || 0);
    const entry = {
      t: new Date().toISOString(),
      service,
      ip: clientIp(req),
      m: req.method || (opts.ws ? 'WS' : '-'),
      path: url.slice(0, 160),
      status,
      ua: String(req.headers?.['user-agent'] || '').slice(0, 120),
    };
    append(JSON.stringify(entry));
  } catch { /* 忽略 */ }
}

export const ACCESS_LOG = LOG;
