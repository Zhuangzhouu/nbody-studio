/**
 * 七、本地项目数据库服务（Node 22+，SQLite 优先，可选 --storage=json）。
 * 仅保存项目索引、分页结果与备份；项目文件仍由用户持有，服务端不拥有真源。
 * 启动：node server/db-service.mjs [--port 3301] [--storage sqlite|json] [--db <path>]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ProjectDatabase, DB_SCHEMA_VERSION, checkIntegrity } from './db-engine.mjs';
import { recordAccess } from './access-log.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const port = Number(arg('--port', '3301'));
const storageMode = arg('--storage', 'sqlite');
const dataDir = path.resolve(arg('--db', path.join(process.cwd(), '.tools', 'db')));
const dbFile = path.join(dataDir, 'projects.sqlite');
const jsonFile = path.join(dataDir, 'database.json');
const journalFile = path.join(dataDir, 'journal.json');
const backupDir = path.join(dataDir, 'backups');
const MAX_BODY = 8 * 1024 * 1024;

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(backupDir, { recursive: true });

/** SQLite 持久化（node:sqlite，Node 22+）。 */
class SqlitePersistence {
  constructor(file) {
    let DatabaseSync;
    try { ({ DatabaseSync } = require('node:sqlite')); }
    catch { throw new Error('node:sqlite 不可用：请使用 Node 22+ 或显式指定 --storage=json'); }
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    this.db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);');
    this.db.exec('CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, data TEXT NOT NULL);');
  }

  get(k) {
    const row = this.db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
    return row ? row.v : null;
  }

  set(k, v) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
      this.db.exec('COMMIT');
    } catch (err) { this.db.exec('ROLLBACK'); throw err; }
  }

  async load() { const v = this.get('state'); return v ? JSON.parse(v) : null; }
  async save(state) { this.set('state', JSON.stringify(state)); }
  async loadJournal() { return this.get('journal'); }
  async saveJournal(text) { this.set('journal', text); }
  async clearJournal() { this.db.prepare('DELETE FROM kv WHERE k = ?').run('journal'); }
  async saveBackupData(id, data) {
    this.db.prepare('INSERT INTO backups (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(id, data);
  }
  async loadBackupData(id) {
    const row = this.db.prepare('SELECT data FROM backups WHERE id = ?').get(id);
    return row ? row.data : null;
  }
}

/** 原子文件持久化（--storage=json，用于不支持 node:sqlite 的环境）。 */
class JsonFilePersistence {
  async read(file) {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  async write(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data, 'utf8');
    fs.renameSync(tmp, file);
  }
  async load() { return this.read(jsonFile); }
  async save(state) { return this.write(jsonFile, JSON.stringify(state)); }
  async loadJournal() { return this.read(journalFile); }
  async saveJournal(text) { return this.write(journalFile, text); }
  async clearJournal() { if (fs.existsSync(journalFile)) fs.unlinkSync(journalFile); }
  async saveBackupData(id, data) { return this.write(path.join(backupDir, `${id}.json`), data); }
  async loadBackupData(id) { return this.read(path.join(backupDir, `${id}.json`)); }
}

const persistence = storageMode === 'json' ? new JsonFilePersistence() : new SqlitePersistence(dbFile);
const database = new ProjectDatabase(persistence);

function send(res, code, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('请求体超过 8MB 上限')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

function qs(url) { return Object.fromEntries(url.searchParams.entries()); }

async function handle(req, res) {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  const p = url.pathname;
  const method = req.method ?? 'GET';
  if (method === 'OPTIONS') return send(res, 204, '');

  if (p === '/api/status' && method === 'GET') {
    return send(res, 200, { ok: true, schema: DB_SCHEMA_VERSION, storage: storageMode, stats: database.stats() });
  }
  if (p === '/api/projects' && method === 'GET') {
    const q = qs(url);
    return send(res, 200, database.listProjects({
      search: q.search, tags: q.tags ? q.tags.split(',').filter(Boolean) : undefined,
      author: q.author, favorite: q.favorite === undefined ? undefined : q.favorite === 'true',
      trashed: q.trashed === 'true', archived: q.archived === undefined ? undefined : q.archived === 'true',
      locked: q.locked === undefined ? undefined : q.locked === 'true',
      sort: q.sort, order: q.order, page: q.page ? Number(q.page) : 1, pageSize: q.pageSize ? Number(q.pageSize) : 20,
    }));
  }
  if (p === '/api/projects' && method === 'POST') {
    const body = await readBody(req);
    return send(res, 200, await database.upsertProject(body));
  }
  if (p === '/api/tags' && method === 'GET') return send(res, 200, { tags: database.tags() });
  if (p === '/api/trash/purge' && method === 'POST') return send(res, 200, { removed: await database.purgeTrash() });

  let m = /^\/api\/projects\/([^/]+)\/(favorite|locked|tags|archive|restore)$/.exec(p);
  if (m && method === 'POST') {
    const [, id, action] = m;
    const body = await readBody(req);
    if (action === 'favorite') await database.setFavorite(id, !!body.favorite);
    else if (action === 'locked') await database.setLocked(id, !!body.locked);
    else if (action === 'tags') await database.setTags(id, body.tags);
    else if (action === 'archive') await database.setArchived(id, !!body.archived);
    else if (action === 'restore') await database.restoreProject(id);
    return send(res, 200, { ok: true, project: await database.getProject(id) });
  }
  m = /^\/api\/projects\/([^/]+)$/.exec(p);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (method === 'GET') return send(res, 200, await database.getProject(id));
    if (method === 'DELETE') return send(res, 200, await database.deleteProject(id));
  }

  if (p === '/api/results' && method === 'GET') {
    const q = qs(url);
    return send(res, 200, database.listResults({
      projectId: q.projectId, kind: q.kind, page: q.page ? Number(q.page) : 1, pageSize: q.pageSize ? Number(q.pageSize) : 20,
    }));
  }
  if (p === '/api/results' && method === 'POST') return send(res, 200, await database.appendResult(await readBody(req)));
  m = /^\/api\/results\/([^/]+)$/.exec(p);
  if (m && method === 'DELETE') return send(res, 200, { removed: await database.deleteResults(decodeURIComponent(m[1])) });

  if (p === '/api/backups' && method === 'GET') return send(res, 200, { items: database.snapshot().backups });
  if (p === '/api/backup' && method === 'POST') {
    const body = await readBody(req);
    return send(res, 200, await database.backup(String(body.label ?? '手动备份')));
  }
  m = /^\/api\/backups\/([^/]+)\/restore$/.exec(p);
  if (m && method === 'POST') return send(res, 200, await database.restoreBackup(decodeURIComponent(m[1])));

  if (p === '/api/database/export' && method === 'GET') return send(res, 200, { data: database.exportDatabase() });
  if (p === '/api/database/import' && method === 'POST') {
    const body = await readBody(req);
    return send(res, 200, await database.importDatabase(String(body.data ?? '')));
  }
  if (p === '/api/database/rebuild' && method === 'POST') {
    await database.rebuild();
    return send(res, 200, { ok: true });
  }
  if (p === '/api/consistency' && method === 'POST') {
    const body = await readBody(req);
    return send(res, 200, { errors: database.checkConsistency(new Map(Object.entries(body.files ?? {}))) });
  }
  if (p === '/api/transaction' && method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.ops)) throw new Error('ops 必须为数组');
    const applied = await database.transaction((draft) => {
      let count = 0;
      for (const op of body.ops) {
        if (op.type === 'upsertProject') {
          const idx = draft.projects.findIndex((x) => x.id === op.entry.id);
          if (idx >= 0) draft.projects[idx] = { ...draft.projects[idx], ...op.entry };
          else draft.projects.push(op.entry);
        } else if (op.type === 'tag' && op.action === 'setTags') {
          const target = draft.projects.find((x) => x.id === op.id);
          if (!target) throw new Error(`项目 ${op.id} 不存在`);
          target.tags = op.tags;
        } else throw new Error(`不支持的事务操作：${String(op.type)}`);
        count++;
      }
      return count;
    });
    return send(res, 200, { applied });
  }
  return send(res, 404, { error: `未知接口：${method} ${p}` });
}

await database.init();
const server = http.createServer((req, res) => {
  res.once('finish', () => recordAccess(req, res, 'db'));
  handle(req, res).catch((err) => {
    send(res, 400, { error: err instanceof Error ? err.message : String(err), integrity: checkIntegrity(database.snapshot()) });
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log(`[nbody-db] 本地项目数据库服务已启动: http://127.0.0.1:${port} (storage=${storageMode}, schema=${DB_SCHEMA_VERSION})`);
});
