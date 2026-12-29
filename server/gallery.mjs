/**
 * 五、社区画廊本地 REST 服务（零运行时依赖）。
 * 启动：node server/gallery.mjs
 * 环境变量：GALLERY_PORT（默认 3201）、GALLERY_HOST（默认 127.0.0.1）、
 *           GALLERY_DATA（默认 .gallery-data/gallery.json）、GALLERY_APP_ORIGIN（嵌入目标应用地址）、
 *           GALLERY_ADMIN_TOKEN（审核/管理令牌）。
 * 仅显式发布的场景会写入本地画廊；用户项目文件绝不自动上传。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recordAccess } from './access-log.mjs';

const PORT = Number(process.env.GALLERY_PORT || 3201);
const HOST = process.env.GALLERY_HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.GALLERY_DATA || '.gallery-data');
const DATA_FILE = path.join(DATA_DIR, 'gallery.json');
const APP_ORIGIN = process.env.GALLERY_APP_ORIGIN || 'http://127.0.0.1:5173';
const ADMIN_TOKEN = process.env.GALLERY_ADMIN_TOKEN || '';
const MAX_BODY_BYTES = 2_500_000;
const MAX_REQ_PER_MIN = 120;
const SCHEMA = 'nbody-studio/gallery/v1';
const CATEGORIES = ['教学', '三体', '恒星演化', '黑洞', '游戏', '艺术', '科研'];
const LICENSES = ['CC0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'MIT', '私有'];
const UNSAFE = /<\s*\/?\s*(script|iframe|object|embed|svg|style)|javascript:|on\w+\s*=/i;
const BANNED = ['赌博', '色情', '诈骗', '违禁'];

let db = loadDb();
const rate = new Map();

function loadDb() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.schema !== SCHEMA) throw new Error(`不兼容的数据库版本：${parsed.schema}`);
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { schema: SCHEMA, scenes: [], comments: [], reports: [], authors: [], accessLog: [] };
    }
    throw err;
  }
}

function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(temp, DATA_FILE);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

function hash(value) {
  return crypto.createHash('sha256').update(canonical(value)).digest('hex');
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function checkRate(key) {
  const now = Date.now();
  const slot = rate.get(key) ?? { at: now, count: 0 };
  if (now - slot.at >= 60_000) { slot.at = now; slot.count = 0; }
  slot.count++;
  rate.set(key, slot);
  if (slot.count > MAX_REQ_PER_MIN) throw Object.assign(new Error('请求频率超限，请稍后重试'), { status: 429 });
}

function userFrom(req) {
  const id = String(req.headers['x-user-id'] ?? '').trim().slice(0, 64);
  const name = String(req.headers['x-user-name'] ?? '').trim().slice(0, 40);
  const token = String(req.headers['x-access-token'] ?? '').trim();
  let role = 'user';
  if (ADMIN_TOKEN && token && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(ADMIN_TOKEN))) role = 'admin';
  if (role !== 'admin' && String(req.headers['x-user-role'] ?? '') === 'moderator') role = 'moderator';
  return { id: id || 'anonymous', name: name || '访客', role };
}

function ensureAuthor(user) {
  if (!db.authors.some((a) => a.id === user.id)) {
    db.authors.push({ id: user.id, name: user.name, bio: '', joinedAt: new Date().toISOString() });
  }
}

function cleanText(value, max, label) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) throw Object.assign(new Error(`${label}不能为空`), { status: 400 });
  if (s.length > max) throw Object.assign(new Error(`${label}超过 ${max} 字符上限`), { status: 400 });
  if (UNSAFE.test(s)) throw Object.assign(new Error(`${label}含不安全 HTML/脚本`), { status: 400 });
  for (const w of BANNED) if (s.includes(w)) throw Object.assign(new Error(`${label}含违规关键词`), { status: 400 });
  return s;
}

function validatePublish(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('请求体必须为对象'), { status: 400 });
  const title = cleanText(body.title, 120, '标题');
  const description = cleanText(body.description, 4000, '描述');
  const authorName = cleanText(body.authorName, 40, '作者名');
  if (!CATEGORIES.includes(body.category) || !LICENSES.includes(body.license)) {
    throw Object.assign(new Error('分类或许可证无效'), { status: 400 });
  }
  if (!Array.isArray(body.tags) || body.tags.length > 10) throw Object.assign(new Error('标签数量超限'), { status: 400 });
  const tags = [...new Set(body.tags.filter((t) => typeof t === 'string').map((t) => t.trim().slice(0, 24)).filter(Boolean))];
  for (const t of tags) if (UNSAFE.test(t)) throw Object.assign(new Error('标签含不安全内容'), { status: 400 });
  const configText = JSON.stringify(body.config);
  if (!configText || configText.length > 2_000_000 || body.config === undefined || body.config === null) {
    throw Object.assign(new Error('场景配置缺失或超过 2MB 上限'), { status: 400 });
  }
  let preview = null;
  if (body.preview) {
    if (typeof body.preview !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(body.preview) || body.preview.length > 1_500_000) {
      throw Object.assign(new Error('预览图格式无效或过大'), { status: 400 });
    }
    preview = body.preview;
  }
  return {
    title, description, authorName, tags, category: body.category, license: body.license,
    config: body.config, configHash: hash(body.config), preview,
    changelog: typeof body.changelog === 'string' ? body.changelog.trim().slice(0, 500) : '首次发布',
    runSummary: body.runSummary ?? null,
  };
}

function findScene(id) {
  const scene = db.scenes.find((s) => s.id === id);
  if (!scene) throw Object.assign(new Error(`场景 ${id} 不存在`), { status: 404 });
  return scene;
}

function canModify(scene, user) {
  return user.role === 'admin' || scene.authorId === user.id;
}

function log(sceneId, action, by) {
  db.accessLog.push({ sceneId, action, by, at: new Date().toISOString() });
  if (db.accessLog.length > 20_000) db.accessLog.splice(0, db.accessLog.length - 20_000);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw Object.assign(new Error('请求体超过 2.5MB 上限'), { status: 413 });
    chunks.push(chunk);
  }
  if (!total) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }); }
}

function send(res, status, obj) {
  const text = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function listScenes(url, user) {
  const q = url.searchParams;
  let items = db.scenes.filter((s) => s.moderation === 'published' || (user.id !== 'anonymous' && (canModify(s, user) || user.role === 'moderator')));
  if (q.get('category')) items = items.filter((s) => s.category === q.get('category'));
  if (q.get('tag')) items = items.filter((s) => s.tags.includes(q.get('tag')));
  if (q.get('author')) items = items.filter((s) => s.authorId === q.get('author') || s.authorName === q.get('author'));
  if (q.get('license')) items = items.filter((s) => s.license === q.get('license'));
  if (q.get('version')) items = items.filter((s) => s.version === Number(q.get('version')));
  if (q.get('search')) {
    const needle = q.get('search').toLowerCase();
    items = items.filter((s) => `${s.title} ${s.description} ${s.tags.join(' ')} ${s.authorName}`.toLowerCase().includes(needle));
  }
  const hot = (s) => s.likes + s.favorites * 2 + s.forks * 3 + s.runs * 0.1;
  items = [...items].sort((a, b) => {
    if (q.get('sort') === 'latest') return b.updatedAt.localeCompare(a.updatedAt);
    if (q.get('sort') === 'most-runs') return b.runs - a.runs;
    if (q.get('sort') === 'most-favorites') return b.favorites - a.favorites;
    return hot(b) - hot(a);
  });
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(q.get('pageSize') ?? 12))));
  const total = items.length;
  const page = Math.min(Math.max(1, Math.floor(Number(q.get('page') ?? 1))), Math.max(1, Math.ceil(total / pageSize)));
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize };
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const p = url.pathname;
  const method = req.method;
  const user = userFrom(req);
  checkRate(user.id);

  if (p === '/health' && method === 'GET') {
    return send(res, 200, { ok: true, scenes: db.scenes.length, comments: db.comments.length, reports: db.reports.length, schema: SCHEMA });
  }
  if (p === '/embed.html' && method === 'GET') {
    const q = new URLSearchParams(url.search);
    q.set('embed', '1');
    const target = `${APP_ORIGIN.replace(/\/$/, '')}/?${q.toString()}`;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>N-Body Studio 可嵌入实验</title>` +
      `<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e5e7eb;font:14px system-ui}iframe{width:100%;height:100%;border:0}</style></head>` +
      `<body><iframe id="stage" src="${target.replace(/"/g, '&quot;')}" allow="autoplay" loading="eager"></iframe></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(html);
  }
  if (p === '/api/scenes' && method === 'GET') return send(res, 200, listScenes(url, user));
  if (p === '/api/scenes' && method === 'POST') {
    let body;
    try { body = validatePublish(await readBody(req)); }
    catch (err) { throw Object.assign(new Error(`发布校验失败：${err.message}`), { status: err.status ?? 400 }); }
    ensureAuthor(user);
    const now = new Date().toISOString();
    const scene = {
      id: makeId('scene'), title: body.title, description: body.description,
      authorId: user.id, authorName: user.name || body.authorName, version: 1,
      tags: body.tags, category: body.category, license: body.license,
      createdAt: now, updatedAt: now, config: body.config, configHash: body.configHash,
      preview: body.preview, runSummary: body.runSummary ?? { runs: 0, lastResultHash: null, lastStatus: null, lastDurationMs: null, lastStep: null, lastEnergyDrift: null },
      versions: [{ version: 1, createdAt: now, changelog: body.changelog, configHash: body.configHash, config: body.config, runSummary: body.runSummary }],
      views: 0, runs: 0, forks: 0, likes: 0, favorites: 0, likedBy: [], favoritedBy: [],
      moderation: user.role === 'admin' ? 'published' : 'pending',
      moderationNote: null, attachments: [],
    };
    db.scenes.unshift(scene);
    log(scene.id, 'publish', user.id);
    saveDb();
    return send(res, 201, scene);
  }
  if (p === '/api/reports' && method === 'GET') {
    if (user.role !== 'admin' && user.role !== 'moderator') throw Object.assign(new Error('无权限查看举报'), { status: 403 });
    return send(res, 200, db.reports);
  }

  const m = p.match(/^\/api\/scenes\/([A-Za-z0-9_-]+)(?:\/(like|favorite|fork|view|run|comment|report|moderation))?$/);
  if (m) {
    const [, id, action] = m;
    const scene = findScene(id);
    if (!action && method === 'GET') {
      scene.views++;
      log(id, 'view', user.id);
      saveDb();
      return send(res, 200, { scene, comments: db.comments.filter((c) => c.sceneId === id && c.status === 'visible') });
    }
    if (!action && method === 'PUT') {
      if (!canModify(scene, user)) throw Object.assign(new Error('无权限修改该场景'), { status: 403 });
      let body;
      try { body = validatePublish(await readBody(req)); }
      catch (err) { throw Object.assign(new Error(`更新校验失败：${err.message}`), { status: err.status ?? 400 }); }
      const now = new Date().toISOString();
      const version = scene.version + 1;
      scene.version = version;
      scene.title = body.title; scene.description = body.description;
      scene.tags = body.tags; scene.category = body.category; scene.license = body.license;
      scene.config = body.config; scene.configHash = body.configHash; scene.updatedAt = now;
      if (body.preview) scene.preview = body.preview;
      if (body.runSummary) scene.runSummary = body.runSummary;
      scene.versions.push({ version, createdAt: now, changelog: body.changelog, configHash: body.configHash, config: body.config, runSummary: body.runSummary });
      log(id, 'update', user.id);
      saveDb();
      return send(res, 200, scene);
    }
    if (!action && method === 'DELETE') {
      if (!canModify(scene, user)) throw Object.assign(new Error('无权限删除该场景'), { status: 403 });
      db.scenes = db.scenes.filter((s) => s.id !== id);
      db.comments = db.comments.filter((c) => c.sceneId !== id);
      db.reports = db.reports.filter((r) => r.sceneId !== id);
      log(id, 'delete', user.id);
      saveDb();
      return send(res, 200, { ok: true });
    }
    if (action === 'like' && method === 'POST') {
      const i = scene.likedBy.indexOf(user.id);
      if (i >= 0) { scene.likedBy.splice(i, 1); scene.likes--; } else { scene.likedBy.push(user.id); scene.likes++; }
      log(id, 'like', user.id); saveDb(); return send(res, 200, scene);
    }
    if (action === 'favorite' && method === 'POST') {
      const i = scene.favoritedBy.indexOf(user.id);
      if (i >= 0) { scene.favoritedBy.splice(i, 1); scene.favorites--; } else { scene.favoritedBy.push(user.id); scene.favorites++; }
      log(id, 'favorite', user.id); saveDb(); return send(res, 200, scene);
    }
    if (action === 'fork' && method === 'POST') {
      if (scene.moderation !== 'published') throw Object.assign(new Error('只能 Fork 已发布场景'), { status: 403 });
      const body = await readBody(req);
      const fork = {
        ...structuredClone(scene), id: makeId('scene'),
        title: String(body.title ?? `${scene.title} · Remix`).trim().slice(0, 120),
        authorId: user.id, authorName: user.name, version: 1,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        likes: 0, favorites: 0, likedBy: [], favoritedBy: [], forks: 0, views: 0, runs: 0,
        moderation: 'pending', forkedFrom: scene.id,
        versions: [{ version: 1, createdAt: new Date().toISOString(), changelog: `Fork 自 ${scene.title} v${scene.version}`, configHash: scene.configHash, config: scene.config }],
      };
      scene.forks++;
      db.scenes.unshift(fork);
      log(id, 'fork', user.id); saveDb();
      return send(res, 201, fork);
    }
    if (action === 'view' && method === 'POST') {
      scene.views++; log(id, 'view', user.id); saveDb(); return send(res, 200, scene);
    }
    if (action === 'run' && method === 'POST') {
      scene.runs++;
      const body = await readBody(req);
      scene.runSummary = { ...(scene.runSummary ?? {}), ...body, runs: scene.runs };
      log(id, 'run', user.id); saveDb(); return send(res, 200, scene);
    }
    if (action === 'comment' && method === 'POST') {
      if (scene.moderation !== 'published') throw Object.assign(new Error('场景未发布，不能评论'), { status: 403 });
      const body = await readBody(req);
      const text = cleanText(body.text, 4000, '评论');
      const item = {
        id: makeId('cmt'), sceneId: id, authorId: user.id, authorName: user.name,
        text, parentId: typeof body.parentId === 'string' ? body.parentId : null,
        createdAt: new Date().toISOString(), status: 'visible',
      };
      db.comments.push(item); log(id, 'comment', user.id); saveDb();
      return send(res, 201, item);
    }
    if (action === 'report' && method === 'POST') {
      const body = await readBody(req);
      const reason = cleanText(body.reason, 300, '举报原因');
      const item = { id: makeId('rpt'), sceneId: id, reason, reporterId: user.id, createdAt: new Date().toISOString(), status: 'open' };
      db.reports.push(item); log(id, 'report', user.id); saveDb();
      return send(res, 201, item);
    }
    if (action === 'moderation' && method === 'POST') {
      if (user.role !== 'admin' && user.role !== 'moderator') throw Object.assign(new Error('无权限审核'), { status: 403 });
      const body = await readBody(req);
      if (!['published', 'pending', 'rejected', 'unlisted'].includes(body.status)) throw Object.assign(new Error('审核状态无效'), { status: 400 });
      scene.moderation = body.status;
      scene.moderationNote = typeof body.note === 'string' ? body.note.slice(0, 500) : null;
      log(id, `moderation:${body.status}`, user.id); saveDb();
      return send(res, 200, scene);
    }
  }

  const author = p.match(/^\/api\/authors\/([A-Za-z0-9_-]+)$/);
  if (author && method === 'GET') {
    const a = db.authors.find((x) => x.id === author[1]);
    if (!a) throw Object.assign(new Error('作者不存在'), { status: 404 });
    return send(res, 200, { ...a, scenes: db.scenes.filter((s) => s.authorId === a.id && s.moderation === 'published') });
  }
  throw Object.assign(new Error(`未找到接口：${method} ${p}`), { status: 404 });
}

const server = http.createServer((req, res) => {
  res.once('finish', () => recordAccess(req, res, 'gallery'));
  handle(req, res).catch((err) => {
    const status = err?.status ?? 500;
    if (status >= 500) console.error('[gallery]', err);
    send(res, status, { error: err instanceof Error ? err.message : String(err) });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`N-Body Studio 社区画廊本地服务已启动：http://${HOST}:${PORT}/`);
  console.log(`健康检查：http://${HOST}:${PORT}/health · 嵌入页：http://${HOST}:${PORT}/embed.html?scene=<id>`);
});
