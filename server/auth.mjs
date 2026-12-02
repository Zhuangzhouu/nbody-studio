/**
 * N-Body Studio 本地认证服务（零运行时依赖，Node 内置 http/crypto）。
 *
 * 用途：开发者账户登录后解锁「更多控制权」（放宽天体数上限、调试开关等）。
 * 这不是公网认证系统：仅供本机/局域网开发使用，token 有效期短，密钥来自环境变量。
 *
 * 启动：node server/auth.mjs
 * 默认监听 127.0.0.1:3101（只绑本机，避免局域网明文暴露）
 *
 * 账户（初始）：name=admin / password=adminpassword
 *   - 密码以 scrypt 哈希存储，服务端不保存明文
 *   - 可用 ADMIN_PASSWORD_HASH / AUTH_SECRET 环境变量覆盖
 *
 * API：
 *   POST /api/login   { name, password } -> { token, role, expiresAt }
 *   GET  /api/verify  (Authorization: Bearer <token>) -> { ok, name, role }
 *   POST /api/logout  (Bearer) -> { ok }
 *   GET  /health      -> { ok }
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.AUTH_PORT || 3101);
const HOST = process.env.AUTH_HOST || '127.0.0.1';
const SALT = 'nbody-admin-v1';
const ADMIN_HASH = process.env.ADMIN_PASSWORD_HASH
  || '7485048dc7000adc5539805a08e9d89c82ae5bbe6bec01ac6b4aa28728f8ecca';
const SECRET = process.env.AUTH_SECRET || 'nbody-studio-dev-only-change-me';
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 小时

/** 账户表：开发者角色可解锁额外控制权。 */
const ACCOUNTS = [
  { name: 'admin', role: 'developer', hash: ADMIN_HASH },
];

function json(res, code, obj, extra = {}) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    ...extra,
  });
  res.end(JSON.stringify(obj));
}

/** HMAC token：base64url(payload).signature，无状态，不落库。 */
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

function readBody(req) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', (c) => {
      buf += c;
      if (buf.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(buf || '{}')); } catch { resolve({}); }
    });
  });
}

/**
 * 登录失败退避：按来源 IP 记录连续失败次数与下次允许时间。
 * 服务默认只绑 127.0.0.1，但若被误配为 0.0.0.0 暴露到网络，
 * 没有退避时可被暴力破解密码。
 */
const LOGIN_MAX_FAILS = 5;
const LOGIN_BACKOFF_MS = 30_000;
const loginFails = new Map(); // ip -> { count, until }

function loginBlocked(ip) {
  const rec = loginFails.get(ip);
  if (!rec) return false;
  if (rec.until > Date.now()) return true;
  if (rec.until) loginFails.delete(ip); // 冷却结束，清空
  return false;
}

function noteLoginFail(ip) {
  const rec = loginFails.get(ip) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= LOGIN_MAX_FAILS) {
    rec.until = Date.now() + LOGIN_BACKOFF_MS;
    rec.count = 0;
  }
  loginFails.set(ip, rec);
}

function clearLoginFail(ip) {
  loginFails.delete(ip);
}

const server = http.createServer(async (req, res) => {
  const url = req.url?.split('?')[0];
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (url === '/health') return json(res, 200, { ok: true });

  if (url === '/api/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (loginBlocked(ip)) {
      return json(res, 429, { ok: false, error: '登录失败次数过多，请稍后再试' });
    }
    const { name, password } = await readBody(req);
    if (typeof name !== 'string' || typeof password !== 'string') {
      return json(res, 400, { ok: false, error: '请输入账户与密码' });
    }
    const acct = ACCOUNTS.find((a) => a.name === name);
    // 恒定时间比较，避免账户枚举时序侧信道
    const inputHash = crypto.scryptSync(password, SALT, 32).toString('hex');
    const match = acct && crypto.timingSafeEqual(Buffer.from(inputHash), Buffer.from(acct.hash));
    if (!match) {
      noteLoginFail(ip);
      return json(res, 401, { ok: false, error: '账户或密码错误' });
    }
    clearLoginFail(ip);
    const payload = { name: acct.name, role: acct.role, exp: Date.now() + TOKEN_TTL_MS };
    return json(res, 200, {
      ok: true, token: signToken(payload), role: acct.role,
      expiresAt: payload.exp,
    });
  }

  if (url === '/api/verify' && req.method === 'GET') {
    const p = verifyToken(bearer(req));
    if (!p) return json(res, 401, { ok: false, error: '未登录或会话已过期' });
    return json(res, 200, { ok: true, name: p.name, role: p.role, exp: p.exp });
  }

  if (url === '/api/logout' && req.method === 'POST') {
    // 无状态 token 无法服务端吊销，客户端删除即可；这里仅响应确认
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { ok: false, error: '未找到' });
});

server.listen(PORT, HOST, () => {
  console.log(`N-Body Studio auth service: http://${HOST}:${PORT}`);
  console.log('初始开发者账户：admin / adminpassword（仅供本地开发）');
});
