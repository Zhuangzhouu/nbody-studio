/**
 * 七、桌面版工作台 UI：项目卡片、搜索与标签、最近/收藏、锁定与垃圾箱、
 * 存储与数据库状态、备份恢复、一致性检查、诊断导出与重建索引。
 */

import { IndexedDbPersistence, storageEstimate } from '../db/browser';
import type { DbServiceClient } from '../db/client';
import {
  DB_FORMAT, DB_SCHEMA_VERSION, MemoryPersistence, ProjectDatabase,
  type BackupRecord, type DatabaseStats, type Page, type ProjectIndexEntry,
  type ProjectListQuery, type ResultKind, type ResultPageEntry,
} from '../db/core';
import { createWorkbenchOverlay, type WorkbenchOverlay } from './workbench-overlay';
import { clear, el } from './widgets';

export interface WorkbenchBackend {
  readonly kind: 'indexeddb' | 'sqlite' | 'memory';
  status(): Promise<{ stats: DatabaseStats; storage: string }>;
  listProjects(q?: ProjectListQuery): Promise<Page<ProjectIndexEntry>>;
  getProject(id: string): Promise<ProjectIndexEntry | null>;
  upsertProject(entry: ProjectIndexEntry): Promise<ProjectIndexEntry>;
  deleteProject(id: string): Promise<ProjectIndexEntry>;
  restoreProject(id: string): Promise<ProjectIndexEntry>;
  setFavorite(id: string, favorite: boolean): Promise<void>;
  setLocked(id: string, locked: boolean): Promise<void>;
  setTags(id: string, tags: string[]): Promise<void>;
  setArchived(id: string, archived: boolean): Promise<void>;
  purgeTrash(): Promise<number>;
  tags(): Promise<string[]>;
  listResults(opts?: { projectId?: string; kind?: ResultKind; page?: number; pageSize?: number }): Promise<Page<ResultPageEntry>>;
  appendResult(entry: ResultPageEntry): Promise<ResultPageEntry>;
  backup(label?: string): Promise<BackupRecord>;
  backups(): Promise<BackupRecord[]>;
  restoreBackup(id: string): Promise<unknown>;
  exportDatabase(): Promise<string>;
  importDatabase(text: string): Promise<unknown>;
  rebuild(): Promise<void>;
  consistency(files?: Record<string, { hash?: string | null; sizeBytes?: number }>): Promise<string[]>;
}

class LocalBackend implements WorkbenchBackend {
  constructor(readonly db: ProjectDatabase, readonly kind: 'indexeddb' | 'memory') {}
  static async create(preferMemory = false): Promise<LocalBackend> {
    if (preferMemory) {
      const db = new ProjectDatabase(new MemoryPersistence());
      await db.init();
      return new LocalBackend(db, 'memory');
    }
    const db = new ProjectDatabase(new IndexedDbPersistence());
    await db.init();
    return new LocalBackend(db, 'indexeddb');
  }
  async status() {
    const quota = await storageEstimate();
    return {
      storage: quota ? `IndexedDB 已用 ${quota.usage} / ${quota.quota} 字节 (${quota.percent}%)` : 'IndexedDB（配额未知）',
      stats: this.db.stats(),
    };
  }
  listProjects(q?: ProjectListQuery) { return Promise.resolve(this.db.listProjects(q)); }
  getProject(id: string) { return this.db.getProject(id); }
  upsertProject(e: ProjectIndexEntry) { return this.db.upsertProject(e); }
  deleteProject(id: string) { return this.db.deleteProject(id); }
  restoreProject(id: string) { return this.db.restoreProject(id); }
  setFavorite(id: string, v: boolean) { return this.db.setFavorite(id, v); }
  setLocked(id: string, v: boolean) { return this.db.setLocked(id, v); }
  setTags(id: string, t: string[]) { return this.db.setTags(id, t); }
  setArchived(id: string, v: boolean) { return this.db.setArchived(id, v); }
  purgeTrash() { return this.db.purgeTrash(); }
  tags() { return Promise.resolve(this.db.tags()); }
  listResults(o?: { projectId?: string; kind?: ResultKind; page?: number; pageSize?: number }) {
    return Promise.resolve(this.db.listResults(o));
  }
  appendResult(e: ResultPageEntry) { return this.db.appendResult(e); }
  backup(label?: string) { return this.db.backup(label); }
  backups() { return Promise.resolve(this.db.snapshot().backups); }
  restoreBackup(id: string) { return this.db.restoreBackup(id); }
  exportDatabase() { return Promise.resolve(this.db.exportDatabase()); }
  importDatabase(text: string) { return this.db.importDatabase(text); }
  rebuild() { return this.db.rebuild(); }
  consistency(files?: Record<string, { hash?: string | null; sizeBytes?: number }>) {
    return Promise.resolve(this.db.checkConsistency(files ? new Map(Object.entries(files)) : new Map()));
  }
}

class RemoteBackend implements WorkbenchBackend {
  readonly kind = 'sqlite' as const;
  constructor(private readonly client: DbServiceClient) {}
  async status() {
    const s = await this.client.status();
    return { storage: `本地 SQLite 服务（${s.storage}，schema v${s.schema}）`, stats: s.stats };
  }
  listProjects(q?: ProjectListQuery) { return this.client.listProjects(q); }
  getProject(id: string) { return this.client.getProject(id); }
  upsertProject(e: ProjectIndexEntry) { return this.client.upsertProject(e); }
  deleteProject(id: string) { return this.client.deleteProject(id); }
  async restoreProject(id: string) { return (await this.client.restoreProject(id)).project; }
  setFavorite(id: string, v: boolean) { return this.client.setFavorite(id, v); }
  setLocked(id: string, v: boolean) { return this.client.setLocked(id, v); }
  setTags(id: string, t: string[]) { return this.client.setTags(id, t); }
  setArchived(id: string, v: boolean) { return this.client.setArchived(id, v); }
  async purgeTrash() { return (await this.client.purgeTrash()).removed; }
  async tags() { return (await this.client.tags()).tags; }
  listResults(o?: { projectId?: string; kind?: ResultKind; page?: number; pageSize?: number }) {
    return this.client.listResults(o);
  }
  appendResult(e: ResultPageEntry) { return this.client.appendResult(e); }
  backup(label?: string) { return this.client.backup(label); }
  async backups() { return (await this.client.backups()).items; }
  restoreBackup(id: string) { return this.client.restoreBackup(id); }
  async exportDatabase() { return (await this.client.exportDatabase()).data; }
  importDatabase(text: string) { return this.client.importDatabase(text); }
  async rebuild() { await this.client.rebuild(); }
  async consistency(files?: Record<string, { hash?: string | null; sizeBytes?: number }>) {
    return (await this.client.consistency(files ?? {})).errors;
  }
}

export interface WorkbenchPanelCallbacks {
  remote?: DbServiceClient;
  getProjectsForImport?: () => ProjectIndexEntry[];
  onOpenProject?: (id: string) => void;
}

export class WorkbenchPanel {
  readonly overlay: WorkbenchOverlay;
  private backend: WorkbenchBackend;
  private query: ProjectListQuery = { page: 1, pageSize: 20, trashed: false };
  private selectedTag: string | null = null;
  private tab: 'projects' | 'results' | 'maintenance' = 'projects';
  private readonly tabs: HTMLButtonElement[] = [];

  constructor(private readonly cb: WorkbenchPanelCallbacks = {}, backend?: WorkbenchBackend) {
    this.overlay = createWorkbenchOverlay('wb-workbench', '桌面版工作台',
      '本地项目索引 · SQLite / IndexedDB · 备份恢复 · 一致性检查 · 诊断导出');
    this.backend = backend ?? new LocalBackend(new ProjectDatabase(new MemoryPersistence()), 'memory');
    const nav = el('div', 'wb-tabs');
    for (const [key, label] of [['projects', '项目'], ['results', '运行结果'], ['maintenance', '维护与诊断']] as const) {
      const b = el('button', '', label) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => { this.tab = key; void this.render(); });
      nav.append(b);
      this.tabs.push(b);
    }
    this.overlay.body.append(nav, el('div', 'wb-content'));
  }

  /** 初始化数据源：优先本地 SQLite 服务，失败则显式降级到浏览器 IndexedDB。 */
  async init(): Promise<void> {
    if (this.cb.remote) {
      try {
        await this.cb.remote.status();
        this.backend = new RemoteBackend(this.cb.remote);
        this.overlay.setStatus('已连接本地 SQLite 数据库服务', 'ok');
        return;
      } catch (err) {
        this.overlay.setStatus(`SQLite 服务不可用，改用浏览器 IndexedDB：${String(err)}`, 'warn');
      }
    }
    try {
      this.backend = await LocalBackend.create(false);
    } catch (err) {
      this.overlay.setStatus(`IndexedDB 不可用，仅使用临时内存索引：${String(err)}`, 'error');
      this.backend = await LocalBackend.create(true);
    }
  }

  show(): void { this.overlay.show(); void this.render(); }
  hide(): void { this.overlay.hide(); }
  getBackend(): WorkbenchBackend { return this.backend; }

  private async render(): Promise<void> {
    for (let i = 0; i < this.tabs.length; i++) {
      this.tabs[i].classList.toggle('active', (['projects', 'results', 'maintenance'] as const)[i] === this.tab);
    }
    const content = this.overlay.body.querySelector('.wb-content') as HTMLElement | null;
    if (!content) return;
    clear(content);
    try {
      if (this.tab === 'projects') await this.renderProjects(content);
      else if (this.tab === 'results') await this.renderResults(content);
      else await this.renderMaintenance(content);
    } catch (err) {
      this.overlay.setStatus(`工作台渲染失败：${err instanceof Error ? err.message : String(err)}`, 'error');
      content.append(el('div', 'wb-error', '操作失败，请检查数据库状态后重试。'));
    }
  }

  private async renderProjects(box: HTMLElement): Promise<void> {
    const status = await this.backend.status();
    this.overlay.setStatus(`数据源：${status.storage} · 项目 ${status.stats.active} · 最近 ${status.stats.favorites} 收藏 · 垃圾箱 ${status.stats.trashed}`, status.stats.integrityErrors.length ? 'error' : 'ok');

    const search = el('input', 'wb-input') as HTMLInputElement;
    search.placeholder = '搜索项目名称、作者、描述、标签…';
    search.value = this.query.search ?? '';
    search.addEventListener('change', () => { this.query = { ...this.query, search: search.value, page: 1 }; void this.render(); });
    const trashed = el('button', 'btn', this.query.trashed ? '返回项目列表' : '垃圾箱') as HTMLButtonElement;
    trashed.type = 'button';
    trashed.addEventListener('click', () => { this.query = { ...this.query, trashed: !this.query.trashed, page: 1 }; void this.render(); });
    const fav = el('button', 'btn', '仅看收藏') as HTMLButtonElement;
    fav.type = 'button';
    fav.addEventListener('click', () => {
      this.query = { ...this.query, favorite: this.query.favorite ? undefined : true, page: 1 };
      void this.render();
    });
    const searchRow = el('div', 'wb-row');
    searchRow.append(search, trashed, fav);
    box.append(searchRow);

    const tags = await this.backend.tags();
    const tagBar = el('div', 'wb-row');
    for (const t of tags) {
      const b = el('button', 'btn', t) as HTMLButtonElement;
      b.type = 'button';
      b.classList.toggle('active', t === this.selectedTag);
      b.addEventListener('click', () => {
        this.selectedTag = this.selectedTag === t ? null : t;
        this.query = { ...this.query, tags: this.selectedTag ? [this.selectedTag] : undefined, page: 1 };
        void this.render();
      });
      tagBar.append(b);
    }
    box.append(tagBar);

    const page = await this.backend.listProjects(this.query);
    if (!page.items.length) {
      box.append(el('div', 'wb-card', this.query.trashed ? '垃圾箱为空。' : '暂无项目索引，请先在「科研工作区」创建或导入项目。'));
      return;
    }
    const grid = el('div', 'wb-grid');
    for (const p of page.items) {
      const card = el('div', 'wb-card');
      card.append(el('div', 'wb-card-title', `${p.favorite ? '★ ' : ''}${p.name}`));
      card.append(el('div', 'wb-muted', `作者：${p.author || '本地研究者'} · 更新：${p.updatedAt.slice(0, 19)}`));
      card.append(el('div', 'wb-muted', `版本 ${p.versionCount} · 运行 ${p.runCount} · ${p.preview ? `${p.preview.bodyCount} 天体 / ${p.preview.solver}` : '无预览'}`));
      card.append(el('div', 'wb-muted', `标签：${p.tags.join(', ') || '无'} · ${p.locked ? '已锁定' : '可编辑'} · ${p.archived ? '已归档' : '正常'}`));
      const row = el('div', 'wb-row');
      const act = (label: string, fn: () => Promise<unknown> | void): HTMLButtonElement => {
        const b = el('button', 'btn', label) as HTMLButtonElement;
        b.type = 'button';
        b.addEventListener('click', () => void this.run(async () => { await fn(); }));
        return b;
      };
      if (!this.query.trashed) {
        row.append(act('打开', () => this.cb.onOpenProject?.(p.id)));
        row.append(act(p.favorite ? '取消收藏' : '收藏', () => this.backend.setFavorite(p.id, !p.favorite)));
        row.append(act(p.locked ? '解锁' : '锁定', () => this.backend.setLocked(p.id, !p.locked)));
        row.append(act(p.archived ? '取消归档' : '归档', () => this.backend.setArchived(p.id, !p.archived)));
        row.append(act('标签', () => {
          const v = window.prompt('输入标签（逗号分隔）', p.tags.join(', '));
          if (v !== null) return this.backend.setTags(p.id, v.split(','));
        }));
        row.append(act('移入垃圾箱', () => this.backend.deleteProject(p.id)));
      } else {
        row.append(act('恢复', () => this.backend.restoreProject(p.id)));
      }
      card.append(row);
      grid.append(card);
    }
    box.append(grid);

    const pager = el('div', 'wb-row');
    pager.append(el('span', '', `第 ${page.page} / ${page.pages} 页（共 ${page.total} 项）`));
    if (page.page > 1) {
      const prev = el('button', 'btn', '上一页') as HTMLButtonElement;
      prev.type = 'button';
      prev.addEventListener('click', () => { this.query = { ...this.query, page: page.page - 1 }; void this.render(); });
      pager.append(prev);
    }
    if (page.page < page.pages) {
      const next = el('button', 'btn', '下一页') as HTMLButtonElement;
      next.type = 'button';
      next.addEventListener('click', () => { this.query = { ...this.query, page: page.page + 1 }; void this.render(); });
      pager.append(next);
    }
    box.append(pager);
  }

  private async renderResults(box: HTMLElement): Promise<void> {
    const kinds: Array<'' | ResultKind> = ['', 'run', 'batch', 'analysis', 'collab', 'gallery', 'plugin'];
    let kind: '' | ResultKind = '';
    const sel = el('select', 'wb-input') as HTMLSelectElement;
    for (const k of kinds) {
      const o = el('option', '', k || '全部类型') as HTMLOptionElement;
      o.value = k;
      sel.append(o);
    }
    sel.addEventListener('change', () => { kind = sel.value as '' | ResultKind; void this.loadResults(box, kind); });
    const kindRow = el('div', 'wb-row');
    kindRow.append(el('span', '', '结果类型：'), sel);
    box.append(kindRow);
    await this.loadResults(box, kind);
  }

  private async loadResults(box: HTMLElement, kind: '' | ResultKind): Promise<void> {
    const list = box.querySelector('.wb-result-list');
    if (list) clear(list);
    const target = list ?? el('div', 'wb-result-list');
    if (!list) box.append(target);
    const page = await this.backend.listResults({ kind: kind || undefined, page: 1, pageSize: 30 });
    if (!page.items.length) { target.append(el('div', 'wb-card', '暂无分页结果缓存。')); return; }
    for (const r of page.items) {
      target.append(el('div', 'wb-card', `${r.title} · ${r.kind} · ${r.projectId} · ${r.createdAt.slice(0, 19)}`));
    }
    target.append(el('div', 'wb-muted', `共 ${page.total} 条（分页加载，每页 ${page.pageSize} 条）`));
  }

  private async renderMaintenance(box: HTMLElement): Promise<void> {
    const status = await this.backend.status();
    const s = status.stats;
    box.append(el('div', 'wb-card',
      `存储：${status.storage} · schema v${DB_SCHEMA_VERSION} (${DB_FORMAT}) · 项目 ${s.active} · 结果 ${s.results} · 备份 ${s.backups} · 索引大小 ${s.sizeBytes} 字节`));
    box.append(el('div', 'wb-card',
      `完整性错误：${s.integrityErrors.length ? s.integrityErrors.join('；') : '无'} · 文件一致性问题：${s.consistencyErrors.length ? s.consistencyErrors.join('；') : '未检查'}`));
    if (s.integrityErrors.length) box.append(el('div', 'wb-error', '数据库索引损坏，请导入备份或执行「重建索引」（不会删除项目文件）。'));

    const btn = (label: string, fn: () => Promise<void> | void): HTMLButtonElement => {
      const b = el('button', 'btn', label) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => void this.run(fn));
      return b;
    };
    const row = el('div', 'wb-row');
    row.append(
      btn('立即备份', async () => { const r = await this.backend.backup('手动备份'); this.overlay.setStatus(`备份完成：${r.id}`, 'ok'); }),
      btn('导出数据库快照', async () => {
        const text = await this.backend.exportDatabase();
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'nbody-db-snapshot.json';
        a.click(); URL.revokeObjectURL(url);
      }),
      btn('导入数据库快照', async () => {
        const input = document.createElement('input');
        input.type = 'file'; input.accept = '.json';
        input.addEventListener('change', () => void this.run(async () => {
          const f = input.files?.[0];
          if (!f) return;
          await this.backend.importDatabase(await f.text());
          this.overlay.setStatus('数据库快照已导入', 'ok');
        }));
        input.click();
      }),
      btn('一致性检查', async () => {
        const errs = await this.backend.consistency();
        this.overlay.setStatus(errs.length ? `发现 ${errs.length} 处不一致：${errs[0]}` : '文件与索引一致', errs.length ? 'warn' : 'ok');
      }),
      btn('清空垃圾箱', async () => { const n = await this.backend.purgeTrash(); this.overlay.setStatus(`已清理 ${n} 个索引项`, 'ok'); }),
      btn('重建索引', async () => {
        await this.backend.rebuild();
        this.overlay.setStatus('索引已重建；项目文件未改动，请重新扫描导入', 'warn');
      }),
      btn('导出诊断报告', async () => {
        const diag = { format: DB_FORMAT, schema: DB_SCHEMA_VERSION, at: new Date().toISOString(), ...status };
        const url = URL.createObjectURL(new Blob([JSON.stringify(diag, null, 2)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'nbody-db-diagnostics.json';
        a.click(); URL.revokeObjectURL(url);
      }),
    );
    box.append(row);

    const backups = await this.backend.backups();
    box.append(el('div', 'wb-subtitle', `备份记录（${backups.length}）`));
    for (const b of backups) {
      const r = el('div', 'wb-row');
      r.append(el('span', '', `${b.label} · ${b.createdAt} · ${b.sizeBytes} 字节`));
      r.append(btn('恢复此备份', async () => {
        await this.backend.restoreBackup(b.id);
        this.overlay.setStatus(`已恢复备份 ${b.id}`, 'ok');
      }));
      box.append(r);
    }
  }

  private async run(fn: () => Promise<void> | void): Promise<void> {
    try {
      await fn();
      await this.render();
    } catch (err) {
      this.overlay.setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  }
}
