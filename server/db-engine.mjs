/**
 * 七、本地项目数据库引擎（浏览器与 Node 共用，零依赖纯逻辑）。
 * 项目文件始终是唯一真源；数据库仅保存索引、分页结果缓存与备份快照。
 */

export const DB_SCHEMA_VERSION = 3;
export const DB_FORMAT = 'nbody-studio/db/v3';

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** 纯 JS SHA-256（与 src/workspace/hash.ts 等价，供 .mjs 引擎在浏览器与 Node 共用）。 */
export function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padded.length - 4, bitLen >>> 0, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + hh) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const emptyState = () => {
  const now = new Date().toISOString();
  return { schema: DB_SCHEMA_VERSION, projects: [], results: [], backups: [], meta: { createdAt: now, updatedAt: now, lastBackupAt: null } };
};

export function checkIntegrity(state) {
  const errs = [];
  if (!state || typeof state !== 'object' || Array.isArray(state)) return ['数据库状态必须为对象'];
  if (state.schema !== DB_SCHEMA_VERSION) errs.push(`schema 版本不匹配：${state.schema}`);
  if (!Array.isArray(state.projects)) return [...errs, 'projects 字段缺失'];
  if (!Array.isArray(state.results)) return [...errs, 'results 字段缺失'];
  if (!Array.isArray(state.backups)) errs.push('backups 字段缺失');
  const ids = new Set();
  for (const p of state.projects) {
    if (!p || typeof p.id !== 'string' || !p.id) { errs.push('存在无 id 的项目索引'); continue; }
    if (ids.has(p.id)) errs.push(`项目 id 重复：${p.id}`);
    ids.add(p.id);
    if (typeof p.name !== 'string' || !p.name.trim()) errs.push(`项目 ${p.id} 名称缺失`);
    if (!Array.isArray(p.tags)) errs.push(`项目 ${p.id} 标签格式无效`);
    if (typeof p.versionCount !== 'number' || p.versionCount < 0 || typeof p.runCount !== 'number' || p.runCount < 0) {
      errs.push(`项目 ${p.id} 计数无效`);
    }
  }
  const resultIds = new Set();
  for (const r of state.results) {
    if (!r || typeof r.id !== 'string' || !r.id) { errs.push('存在无 id 的结果记录'); continue; }
    if (resultIds.has(r.id)) errs.push(`结果 id 重复：${r.id}`);
    resultIds.add(r.id);
    if (!ids.has(r.projectId)) errs.push(`结果 ${r.id} 引用了不存在的项目 ${r.projectId}`);
  }
  for (const b of state.backups ?? []) {
    if (!b || typeof b.id !== 'string' || !b.id) errs.push('存在无 id 的备份记录');
  }
  return errs;
}

export function migrateState(raw, target = DB_SCHEMA_VERSION) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('数据库状态无效：必须为对象');
  const state = clone(raw);
  const version = state.schema;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error('数据库 schema 版本缺失或无效');
  if (version > target) throw new Error(`数据库版本 ${version} 高于当前程序支持的 ${target}，请升级程序后再打开`);
  if (version < 2) {
    for (const p of state.projects ?? []) {
      p.favorite ??= false; p.locked ??= false; p.trashed ??= false;
      p.trashedAt ??= null; p.archived ??= false; p.tags ??= [];
    }
    state.results ??= [];
    state.schema = 2;
  }
  if (version < 3) {
    state.backups ??= [];
    const now = new Date().toISOString();
    state.meta ??= { createdAt: now, updatedAt: now, lastBackupAt: null };
    for (const r of state.results ?? []) if (typeof r.summary !== 'object' || r.summary === null) r.summary = {};
    state.schema = 3;
  }
  const errs = checkIntegrity(state);
  if (errs.length) throw new Error(`数据库完整性校验失败：${errs.join('；')}`);
  return state;
}

function pageOf(items, opts, defaultSize, maxSize) {
  const pageSize = Math.max(1, Math.min(maxSize, opts.pageSize ?? defaultSize));
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, opts.page ?? 1));
  return { items: clone(items.slice((page - 1) * pageSize, page * pageSize)), total, page, pageSize, pages };
}

export class ProjectDatabase {
  constructor(persistence) {
    this.persistence = persistence;
    this.state = emptyState();
    this.initialized = false;
  }

  get ready() { return this.initialized; }
  snapshot() { return clone(this.state); }

  async init() {
    const journal = await this.persistence.loadJournal();
    if (journal) {
      let recovered;
      try { recovered = migrateState(JSON.parse(journal)); }
      catch (err) { throw new Error(`数据库崩溃日志损坏，请从最近备份恢复或重建索引：${err.message}`); }
      await this.persistence.save(recovered);
      await this.persistence.clearJournal();
    }
    const raw = await this.persistence.load();
    if (raw) this.state = migrateState(raw);
    else { this.state = emptyState(); await this.persistence.save(this.state); }
    this.initialized = true;
    return this.snapshot();
  }

  async transaction(fn) {
    if (!this.initialized) throw new Error('数据库尚未初始化');
    const draft = clone(this.state);
    const result = fn(draft);
    const errs = checkIntegrity(draft);
    if (errs.length) throw new Error(`事务回滚：${errs.join('；')}`);
    draft.meta.updatedAt = new Date().toISOString();
    await this.persistence.saveJournal(JSON.stringify(draft));
    try { await this.persistence.save(draft); }
    catch (err) { throw new Error(`事务持久化失败（崩溃日志保留以便恢复）：${err instanceof Error ? err.message : String(err)}`); }
    await this.persistence.clearJournal();
    this.state = draft;
    return result;
  }

  async upsertProject(entry) {
    if (!entry?.id || !entry?.name?.trim()) throw new Error('项目索引必须包含 id 与名称');
    return this.transaction((draft) => {
      const idx = draft.projects.findIndex((p) => p.id === entry.id);
      const existing = idx >= 0 ? draft.projects[idx] : null;
      if (existing?.locked && existing.name !== entry.name) throw new Error(`项目 ${entry.id} 已锁定，禁止修改元数据`);
      const merged = idx >= 0 ? { ...existing, ...clone(entry), updatedAt: new Date().toISOString() } : clone(entry);
      if (idx >= 0) draft.projects[idx] = merged;
      else draft.projects.push(merged);
      return clone(merged);
    });
  }

  async getProject(id) { return clone(this.state.projects.find((p) => p.id === id) ?? null); }

  requireUnlocked(id) {
    const p = this.state.projects.find((x) => x.id === id);
    if (!p) throw new Error(`项目 ${id} 不存在`);
    if (p.locked) throw new Error(`项目 ${id} 已锁定，请先解锁`);
    return p;
  }

  async deleteProject(id) {
    return this.transaction((draft) => {
      const p = draft.projects.find((x) => x.id === id);
      if (!p) throw new Error(`项目 ${id} 不存在`);
      if (p.locked) throw new Error(`项目 ${id} 已锁定，禁止删除`);
      p.trashed = true; p.trashedAt = new Date().toISOString();
      return clone(p);
    });
  }

  async restoreProject(id) {
    return this.transaction((draft) => {
      const p = draft.projects.find((x) => x.id === id);
      if (!p) throw new Error(`项目 ${id} 不存在`);
      p.trashed = false; p.trashedAt = null;
      return clone(p);
    });
  }

  async purgeTrash() {
    return this.transaction((draft) => {
      const before = draft.projects.length;
      draft.projects = draft.projects.filter((p) => !p.trashed);
      const kept = new Set(draft.projects.map((p) => p.id));
      draft.results = draft.results.filter((r) => kept.has(r.projectId));
      return before - draft.projects.length;
    });
  }

  async setFavorite(id, favorite) {
    this.requireUnlocked(id);
    await this.transaction((draft) => { draft.projects.find((x) => x.id === id).favorite = !!favorite; });
  }

  async setLocked(id, locked) {
    await this.transaction((draft) => {
      const p = draft.projects.find((x) => x.id === id);
      if (!p) throw new Error(`项目 ${id} 不存在`);
      p.locked = !!locked;
    });
  }

  async setTags(id, tags) {
    this.requireUnlocked(id);
    if (!Array.isArray(tags)) throw new Error('标签必须为数组');
    await this.transaction((draft) => {
      draft.projects.find((x) => x.id === id).tags = [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 40);
    });
  }

  async setArchived(id, archived) {
    this.requireUnlocked(id);
    await this.transaction((draft) => { draft.projects.find((x) => x.id === id).archived = !!archived; });
  }

  listProjects(query = {}) {
    const trashed = query.trashed ?? false;
    let items = this.state.projects.filter((p) => p.trashed === trashed);
    if (query.search) {
      const q = String(query.search).trim().toLowerCase();
      items = items.filter((p) => [p.name, p.author, p.description, ...(p.tags ?? [])].join(' ').toLowerCase().includes(q));
    }
    if (query.tags?.length) items = items.filter((p) => query.tags.every((t) => p.tags.includes(t)));
    if (query.author) items = items.filter((p) => p.author === query.author);
    if (query.favorite !== undefined) items = items.filter((p) => p.favorite === query.favorite);
    if (query.archived !== undefined) items = items.filter((p) => p.archived === query.archived);
    if (query.locked !== undefined) items = items.filter((p) => p.locked === query.locked);
    const key = query.sort ?? 'updatedAt';
    const dir = query.order === 'asc' ? 1 : -1;
    items = [...items].sort((a, b) => (a[key] < b[key] ? -dir : a[key] > b[key] ? dir : 0));
    return pageOf(items, query, 20, 200);
  }

  tags() {
    return [...new Set(this.state.projects.filter((p) => !p.trashed).flatMap((p) => p.tags ?? []))].sort();
  }

  async appendResult(entry) {
    if (!entry?.id || !entry.projectId) throw new Error('结果记录必须包含 id 与 projectId');
    if (!this.state.projects.some((p) => p.id === entry.projectId)) {
      throw new Error(`结果 ${entry.id} 引用了不存在的项目 ${entry.projectId}`);
    }
    return this.transaction((draft) => {
      if (draft.results.some((r) => r.id === entry.id)) throw new Error(`结果 id 重复：${entry.id}`);
      draft.results.push(clone(entry));
      return clone(entry);
    });
  }

  listResults(opts = {}) {
    let items = this.state.results.filter((r) =>
      (!opts.projectId || r.projectId === opts.projectId) && (!opts.kind || r.kind === opts.kind));
    items = [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return pageOf(items, opts, 20, 100);
  }

  async deleteResults(projectId) {
    return this.transaction((draft) => {
      const before = draft.results.length;
      draft.results = draft.results.filter((r) => r.projectId !== projectId);
      return before - draft.results.length;
    });
  }

  checkConsistency(files) {
    const errs = [];
    for (const p of this.state.projects) {
      if (p.trashed) continue;
      const f = files instanceof Map ? files.get(p.filePath) : files?.[p.filePath];
      if (!f) { errs.push(`项目 ${p.id} 的文件缺失：${p.filePath}`); continue; }
      if (p.fileHash && f.hash && p.fileHash !== f.hash) errs.push(`项目 ${p.id} 文件哈希不一致：${p.filePath}`);
      if (p.sizeBytes > 0 && f.sizeBytes !== undefined && p.sizeBytes !== f.sizeBytes) {
        errs.push(`项目 ${p.id} 文件大小不一致：${p.filePath}`);
      }
    }
    return errs;
  }

  async backup(label = '手动备份') {
    const rec = await this.transaction((draft) => {
      const item = {
        id: `bak-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: new Date().toISOString(),
        label: String(label).trim().slice(0, 80) || '手动备份',
        stateHash: '',
        sizeBytes: 0,
      };
      draft.backups.push(item);
      draft.meta.lastBackupAt = item.createdAt;
      return clone(item);
    });
    const snap = this.snapshot();
    snap.backups = snap.backups.filter((b) => b.id !== rec.id);
    const data = JSON.stringify(snap);
    const hash = sha256Hex(data);
    if (this.persistence.saveBackupData) await this.persistence.saveBackupData(rec.id, data);
    return this.transaction((draft) => {
      const target = draft.backups.find((b) => b.id === rec.id);
      target.stateHash = hash;
      target.sizeBytes = data.length;
      return clone(target);
    });
  }

  async restoreBackup(id) {
    const rec = this.state.backups.find((b) => b.id === id);
    if (!rec) throw new Error(`备份 ${id} 不存在`);
    const raw = await this.persistence.loadBackupData(id);
    if (!raw) throw new Error(`备份 ${id} 缺少内容，无法恢复`);
    let restored;
    try { restored = migrateState(JSON.parse(raw)); }
    catch (err) { throw new Error(`备份 ${id} 内容损坏：${err.message}`); }
    if (sha256Hex(raw) !== rec.stateHash) throw new Error(`备份 ${id} 哈希校验失败，拒绝恢复`);
    await this.transaction((draft) => {
      draft.projects = restored.projects;
      draft.results = restored.results;
      draft.meta.updatedAt = new Date().toISOString();
    });
    return this.snapshot();
  }

  exportDatabase() {
    return JSON.stringify({ format: DB_FORMAT, state: this.snapshot() }, null, 2);
  }

  async importDatabase(text) {
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new Error('数据库导入文件不是合法 JSON'); }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('数据库导入格式无效');
    if (parsed.format !== DB_FORMAT) throw new Error(`数据库导入格式不匹配：${String(parsed.format ?? '未知')}`);
    const state = migrateState(parsed.state);
    return this.transaction((draft) => {
      draft.projects = state.projects;
      draft.results = state.results;
      draft.backups = state.backups;
      draft.meta = state.meta;
    }).then(() => this.snapshot());
  }

  async rebuild() {
    await this.transaction((draft) => {
      draft.projects = [];
      draft.results = [];
      draft.backups = [];
    });
  }

  stats(files) {
    const p = this.state.projects;
    return {
      total: p.length,
      active: p.filter((x) => !x.trashed).length,
      trashed: p.filter((x) => x.trashed).length,
      favorites: p.filter((x) => x.favorite && !x.trashed).length,
      locked: p.filter((x) => x.locked).length,
      archived: p.filter((x) => x.archived).length,
      results: this.state.results.length,
      backups: this.state.backups.length,
      integrityErrors: checkIntegrity(this.state),
      consistencyErrors: files ? this.checkConsistency(files) : [],
      sizeBytes: JSON.stringify(this.state).length,
    };
  }
}

export class MemoryPersistence {
  constructor() { this.state = null; this.journal = null; this.backups = new Map(); }
  async load() { return clone(this.state); }
  async save(state) { this.state = clone(state); }
  async loadJournal() { return this.journal; }
  async saveJournal(text) { this.journal = text; }
  async clearJournal() { this.journal = null; }
  async saveBackupData(id, data) { this.backups.set(id, data); }
  async loadBackupData(id) { return this.backups.get(id) ?? null; }
}
