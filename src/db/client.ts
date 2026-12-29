/**
 * 七、本地项目数据库 REST 客户端（连接 Node 22 SQLite 服务）。
 * 默认仅监听 127.0.0.1，不上传任何项目内容到第三方。
 */

import { gatewayHttpUrl } from '../net/same-origin';
import type {
  BackupRecord, DatabaseState, DatabaseStats, Page, ProjectIndexEntry,
  ProjectListQuery, ResultKind, ResultPageEntry,
} from './core';

export function defaultDbApiUrl(): string {
  if (typeof location === 'undefined') return 'http://127.0.0.1:3301';
  const custom = new URLSearchParams(location.search).get('dbApi');
  if (custom) return custom.replace(/\/$/, '');
  const same = gatewayHttpUrl('/api/db');
  if (same) return same;
  return 'http://127.0.0.1:3301';
}

export class DbServiceClient {
  constructor(private readonly baseUrl: string = defaultDbApiUrl()) {}

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    // HTTPS 静态站点访问本机 HTTP 服务会被浏览器 Private Network Access 拦截，
    // 提前拒绝以避免产生控制台 CORS 报错，并交由工作台降级到 IndexedDB。
    if (typeof location !== 'undefined' && location.protocol === 'https:' &&
        /^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(this.baseUrl)) {
      throw new Error('HTTPS 静态页面无法访问本地 HTTP 数据库服务（浏览器安全限制），请使用本地 dev server 或桌面版工作台');
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new Error(`无法连接本地数据库服务 ${this.baseUrl}：${err instanceof Error ? err.message : String(err)}（请运行 node server/db-service.mjs）`);
    }
    let data: unknown;
    try { data = await res.json(); }
    catch { throw new Error(`本地数据库服务返回非 JSON 响应（HTTP ${res.status}）`); }
    if (!res.ok) {
      const msg = (data as { error?: unknown })?.error;
      throw new Error(`数据库服务错误（HTTP ${res.status}）：${msg ? String(msg) : '未知错误'}`);
    }
    return data as T;
  }

  status(): Promise<{ ok: boolean; schema: number; storage: string; stats: DatabaseStats }> {
    return this.request('/api/status');
  }
  listProjects(q: ProjectListQuery = {}): Promise<Page<ProjectIndexEntry>> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) {
      if (v === undefined || v === null) continue;
      p.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
    const s = p.toString();
    return this.request(`/api/projects${s ? `?${s}` : ''}`);
  }
  getProject(id: string): Promise<ProjectIndexEntry | null> {
    return this.request(`/api/projects/${encodeURIComponent(id)}`);
  }
  upsertProject(entry: ProjectIndexEntry): Promise<ProjectIndexEntry> {
    return this.request('/api/projects', 'POST', entry);
  }
  deleteProject(id: string): Promise<ProjectIndexEntry> {
    return this.request(`/api/projects/${encodeURIComponent(id)}`, 'DELETE');
  }
  restoreProject(id: string): Promise<{ ok: boolean; project: ProjectIndexEntry }> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/restore`, 'POST', {});
  }
  setFavorite(id: string, favorite: boolean): Promise<void> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/favorite`, 'POST', { favorite });
  }
  setLocked(id: string, locked: boolean): Promise<void> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/locked`, 'POST', { locked });
  }
  setTags(id: string, tags: string[]): Promise<void> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/tags`, 'POST', { tags });
  }
  setArchived(id: string, archived: boolean): Promise<void> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/archive`, 'POST', { archived });
  }
  purgeTrash(): Promise<{ removed: number }> {
    return this.request('/api/trash/purge', 'POST', {});
  }
  tags(): Promise<{ tags: string[] }> {
    return this.request('/api/tags');
  }
  listResults(opts: { projectId?: string; kind?: ResultKind; page?: number; pageSize?: number } = {}): Promise<Page<ResultPageEntry>> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(opts)) if (v !== undefined) p.set(k, String(v));
    const s = p.toString();
    return this.request(`/api/results${s ? `?${s}` : ''}`);
  }
  appendResult(entry: ResultPageEntry): Promise<ResultPageEntry> {
    return this.request('/api/results', 'POST', entry);
  }
  deleteResults(projectId: string): Promise<{ removed: number }> {
    return this.request(`/api/results/${encodeURIComponent(projectId)}`, 'DELETE');
  }
  backup(label = '手动备份'): Promise<BackupRecord> {
    return this.request('/api/backup', 'POST', { label });
  }
  backups(): Promise<{ items: BackupRecord[] }> {
    return this.request('/api/backups');
  }
  restoreBackup(id: string): Promise<DatabaseState> {
    return this.request(`/api/backups/${encodeURIComponent(id)}/restore`, 'POST', {});
  }
  exportDatabase(): Promise<{ data: string }> {
    return this.request('/api/database/export');
  }
  importDatabase(data: string): Promise<DatabaseState> {
    return this.request('/api/database/import', 'POST', { data });
  }
  rebuild(): Promise<{ ok: boolean }> {
    return this.request('/api/database/rebuild', 'POST', {});
  }
  consistency(files: Record<string, { hash?: string | null; sizeBytes?: number }>): Promise<{ errors: string[] }> {
    return this.request('/api/consistency', 'POST', { files });
  }
  transaction(ops: unknown[]): Promise<{ applied: number }> {
    return this.request('/api/transaction', 'POST', { ops });
  }
}
