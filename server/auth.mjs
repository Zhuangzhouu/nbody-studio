/**
 * N-Body Studio 认证服务（零运行时依赖，Node 内置 http/crypto）。
 *
 * 支持：访客（无需登录）、注册用户（role=user）、开发者账户（role=developer）。
 * 用户数据存本地 JSON 文件（scrypt 哈希，不存明文），可配置路径。
 *
 * 启动：node server/auth.mjs
 * 默认监听 127.0.0.1:3101；公网部署请设 AUTH_HOST=0.0.0.0 并经 HTTPS 反代。
 *
 * 环境变量：
 *   AUTH_PORT / AUTH_HOST
 *   AUTH_SECRET           HMAC token 密钥（公网必须覆盖）
 *   ADMIN_PASSWORD_HASH   admin 密码哈希（公网必须覆盖）
 *   AUTH_USERS_FILE       用户库路径（默认 server/users.json）
 *   AUTH_ALLOW_REGISTER   设为 0 关闭注册（默认开启）
 *
 * API：
 *   POST /api/register { name, password }        -> { ok, token, role, expiresAt }
 *   POST /api/login    { name, password }        -> { ok, token, role, expiresAt }
 *   GET  /api/verify   (Bearer)                  -> { ok, name, role, exp }
 *   POST /api/logout   (Bearer)                  -> { ok }
 *   GET  /health                                 -> { ok, users }
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.AUTH_PORT || 3101);
const HOST = process.env.AUTH_HOST || '127.0.0.1';
const SALT = 'nbody-admin-v1';
const ADMIN_HASH = process.env.ADMIN_PASSWORD_HASH
  || '7485048dc7000adc5539805a08e9d89c82ae5bbe6bec01ac6b4aa28728f8ecca';
// Bug: 默认密钥固定会让任何人伪造 token。公网必须显式设置 AUTH_SECRET。
const DEFAULT_SECRET = 'nbody-studio-dev-only-change-me';
const SECRET = process.env.AUTH_SECRET || DEFAULT_SECRET;
if (HOST !== '127.0.0.1' && SECRET === DEFAULT_SECRET) {
  console.error('[安全错误] 非本机监听必须设置 AUTH_SECRET 环境变量，否则 token 可被伪造。');
  process.exit(1);
}
if (HOST !== '127.0.0.1' && ADMIN_HASH === '7485048dc7000adc5539805a08e9d89c82ae5bbe6bec01ac6b4aa28728f8ecca') {
  console.error('[安全错误] 非本机监听必须设置 ADMIN_PASSWORD_HASH 环境变量，否则 admin 使用默认密码。');
  process.exit(1);
}
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const USERS_FILE = process.env.AUTH_USERS_FILE
  || path.join(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), 'users.json');
const ALLOW_REGISTER = process.env.AUTH_ALLOW_REGISTER !== '0';

const MIN_NAME = 2;
const MAX_NAME = 24;
const MIN_PASS = 6;
const MAX_PASS = 128;
const MAX_USERS = 1000;
const LOGIN_MAX_FAILS = 5;
const LOGIN_BACKOFF_MS = 30_000;

/** 用户库：{ users: [{name, role, hash, createdAt}] }。admin 由环境变量提供，不入库。 */
function loadUsers() {
  try {
    const raw = fs.readFileSync(USERS_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data.users)) return [];
    return data.users.filter((u) =>
      u && typeof u.name === 'string' && typeof u.hash === 'string' &&
      typeof u.role === 'string');
  } catch {
    return [];
  }
}

function saveUsers(users) {
  try {
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    fs.writeFileSync(USERS_FILE, JSON.stringify({ users }, null, 2), { mode: 0o600 });
    return true;
  } catch (err) {
    console.error('保存用户库失败:', err.message);
    return false;
  }
}

function hashPassword(password) {
  return crypto.scryptSync(password, SALT, 32).toString('hex');
}

function safeEqualHex(a, b) {
  try {
    const ba = Buffer.from(a, 'hex'), bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch { return false; }
}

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
  } catch { return null; }
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

function readBody(req, limit = 4096) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', (c) => {
      buf += c;
      if (buf.length > limit) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(buf || '{}')); } catch { resolve({}); }
    });
  });
}

/** 按 IP 的失败退避与注册频率限制。 */
const loginFails = new Map();
const registerFails = new Map();

function blocked(map, ip) {
  const rec = map.get(ip);
  if (!rec) return false;
  if (rec.until > Date.now()) return true;
  if (rec.until) map.delete(ip);
  return false;
}
function noteFail(map, ip, max, backoff) {
  const rec = map.get(ip) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= max) { rec.until = Date.now() + backoff; rec.count = 0; }
  map.set(ip, rec);
}
function clearFail(map, ip) { map.delete(ip); }

function validateName(name) {
  return typeof name === 'string' &&
    name.length >= MIN_NAME && name.length <= MAX_NAME &&
    /^[\w\u4e00-\u9fa5-]+$/.test(name);
}
function validatePassword(password) {
  return typeof password === 'string' &&
    password.length >= MIN_PASS && password.length <= MAX_PASS;
}

function findAccount(name) {
  if (name === 'admin') return { name: 'admin', role: 'developer', hash: ADMIN_HASH };
  return loadUsers().find((u) => u.name === name) || null;
}

function issueToken(acct) {
  const payload = { name: acct.name, role: acct.role, exp: Date.now() + TOKEN_TTL_MS };
  return {
    ok: true, token: signToken(payload), role: acct.role,
    name: acct.name, expiresAt: payload.exp,
  };
}

const server = http.createServer(async (req, res) => {
  const url = req.url?.split('?')[0];
  if (req.method === 'OPTIONS') return json(res, 204, {});
  if (url === '/health') {
    return json(res, 200, { ok: true, users: loadUsers().length });
  }

  if (url === '/api/register' && req.method === 'POST') {
    if (!ALLOW_REGISTER) return json(res, 403, { ok: false, error: '注册已关闭' });
    const ip = req.socket.remoteAddress || 'unknown';
    if (blocked(registerFails, ip)) {
      return json(res, 429, { ok: false, error: '注册过于频繁，请稍后再试' });
    }
    const { name, password } = await readBody(req);
    if (!validateName(name)) {
      noteFail(registerFails, ip, 10, LOGIN_BACKOFF_MS);
      return json(res, 400, { ok: false, error: `用户名需 ${MIN_NAME}–${MAX_NAME} 字符，仅字母数字中文下划线连字符` });
    }
    if (!validatePassword(password)) {
      noteFail(registerFails, ip, 10, LOGIN_BACKOFF_MS);
      return json(res, 400, { ok: false, error: `密码需 ${MIN_PASS}–${MAX_PASS} 字符` });
    }
    const users = loadUsers();
    if (name === 'admin' || users.some((u) => u.name === name)) {
      return json(res, 409, { ok: false, error: '用户名已存在' });
    }
    if (users.length >= MAX_USERS) {
      return json(res, 503, { ok: false, error: '用户数已达上限' });
    }
    users.push({ name, role: 'user', hash: hashPassword(password), createdAt: new Date().toISOString() });
    if (!saveUsers(users)) return json(res, 500, { ok: false, error: '保存用户失败' });
    clearFail(registerFails, ip);
    return json(res, 201, issueToken({ name, role: 'user' }));
  }

  if (url === '/api/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (blocked(loginFails, ip)) {
      return json(res, 429, { ok: false, error: '登录失败次数过多，请稍后再试' });
    }
    const { name, password } = await readBody(req);
    if (typeof name !== 'string' || typeof password !== 'string') {
      return json(res, 400, { ok: false, error: '请输入账户与密码' });
    }
    const acct = findAccount(name);
    const match = acct && safeEqualHex(hashPassword(password), acct.hash);
    if (!match) {
      noteFail(loginFails, ip, LOGIN_MAX_FAILS, LOGIN_BACKOFF_MS);
      return json(res, 401, { ok: false, error: '账户或密码错误' });
    }
    clearFail(loginFails, ip);
    return json(res, 200, issueToken(acct));
  }

  if (url === '/api/verify' && req.method === 'GET') {
    const p = verifyToken(bearer(req));
    if (!p) return json(res, 401, { ok: false, error: '未登录或会话已过期' });
    return json(res, 200, { ok: true, name: p.name, role: p.role, exp: p.exp });
  }

  if (url === '/api/logout' && req.method === 'POST') {
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { ok: false, error: '未找到' });
});

server.listen(PORT, HOST, () => {
  console.log(`N-Body Studio auth service: http://${HOST}:${PORT}`);
  console.log(`用户库：${USERS_FILE}（注册${ALLOW_REGISTER ? '已开启' : '已关闭'}）`);
  console.log('初始开发者账户：admin / adminpassword（仅供本地开发，公网务必覆盖）');
});
