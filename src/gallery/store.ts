/**
 * 五、社区画廊存储与业务服务：发布、版本、评论、收藏点赞、统计、举报审核、Fork/Remix。
 * 浏览器版用 LocalStorageStorage，服务端用 MemoryStorage/文件存储；用户项目绝不自动上传。
 */

import { hashObject } from '../workspace/hash';
import {
  type AuthorProfile, type GalleryPage, type GalleryQuery, type GalleryUser,
  type ModerationStatus, type PublishSceneInput, type RunSummary, type Scene,
  type SceneComment, type SceneReport,
} from './types';
import { MAX_DESCRIPTION_CHARS, validatePublishInput } from './validate';

export const GALLERY_SCHEMA = 'nbody-studio/gallery/v1';

export interface GalleryDatabase {
  schema: string;
  scenes: Scene[];
  comments: SceneComment[];
  reports: SceneReport[];
  authors: AuthorProfile[];
  accessLog: Array<{ sceneId: string; action: string; by: string; at: string }>;
}

export interface GalleryStorage {
  load(): Promise<GalleryDatabase>;
  save(db: GalleryDatabase): Promise<void>;
}

export function emptyDatabase(): GalleryDatabase {
  return { schema: GALLERY_SCHEMA, scenes: [], comments: [], reports: [], authors: [], accessLog: [] };
}

export class MemoryStorage implements GalleryStorage {
  private db: GalleryDatabase;
  constructor(initial?: GalleryDatabase) { this.db = initial ? structuredClone(initial) : emptyDatabase(); }
  async load(): Promise<GalleryDatabase> { return structuredClone(this.db); }
  async save(db: GalleryDatabase): Promise<void> { this.db = structuredClone(db); }
}

const LOCAL_KEY = 'nbody.gallery.v1';

export class LocalStorageStorage implements GalleryStorage {
  async load(): Promise<GalleryDatabase> {
    if (typeof localStorage === 'undefined') return emptyDatabase();
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return emptyDatabase();
    const parsed = JSON.parse(raw) as GalleryDatabase;
    if (parsed.schema !== GALLERY_SCHEMA) throw new Error('本地画廊数据库版本不兼容');
    return parsed;
  }
  async save(db: GalleryDatabase): Promise<void> {
    if (typeof localStorage === 'undefined') throw new Error('当前环境不支持 localStorage');
    localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function ensureAuthor(db: GalleryDatabase, user: GalleryUser | undefined, name: string): string {
  const id = user?.id ?? 'anonymous';
  if (!db.authors.some((a) => a.id === id)) {
    db.authors.push({ id, name: user?.name ?? name, bio: '', joinedAt: new Date().toISOString() });
  }
  return id;
}

function canModify(scene: Scene, user: GalleryUser | undefined): boolean {
  if (!user) return false;
  return user.role === 'admin' || scene.authorId === user.id;
}

function canModerate(user: GalleryUser | undefined): boolean {
  return user?.role === 'admin' || user?.role === 'moderator';
}

/** 画廊业务服务：所有公开输入均校验，所有失败均显式抛错。 */
export class GalleryService {
  private rate = new Map<string, { at: number; count: number }>();

  constructor(private storage: GalleryStorage, private maxActionsPerMin = 80) {}

  private async withDb<T>(fn: (db: GalleryDatabase) => Promise<T> | T): Promise<T> {
    const db = await this.storage.load();
    if (db.schema !== GALLERY_SCHEMA) throw new Error(`画廊数据库版本不兼容：${db.schema}`);
    const result = await fn(db);
    await this.storage.save(db);
    return result;
  }

  private checkRate(user: GalleryUser | undefined): void {
    const key = user?.id ?? 'anonymous';
    const now = Date.now();
    const slot = this.rate.get(key) ?? { at: now, count: 0 };
    if (now - slot.at >= 60_000) { slot.at = now; slot.count = 0; }
    slot.count++;
    this.rate.set(key, slot);
    if (slot.count > this.maxActionsPerMin) throw new Error('操作频率超限，请稍后重试');
  }

  async publish(raw: PublishSceneInput, user?: GalleryUser, opts?: { moderation?: ModerationStatus; forkedFrom?: string }): Promise<Scene> {
    this.checkRate(user);
    const check = await validatePublishInput(raw);
    if (!check.ok || !check.value) throw new Error(`发布校验失败：${check.errors.join('；')}`);
    const v = check.value;
    return this.withDb((db) => {
      ensureAuthor(db, user, v.authorName);
      const now = new Date().toISOString();
      const scene: Scene = {
        id: makeId('scene'), title: v.title, description: v.description,
        authorId: v.authorId, authorName: v.authorName, version: 1,
        tags: v.tags, category: v.category, license: v.license,
        createdAt: now, updatedAt: now, config: v.config, configHash: v.configHash,
        preview: v.preview ?? null,
        runSummary: v.runSummary ?? { runs: 0, lastResultHash: null, lastStatus: null, lastDurationMs: null, lastStep: null, lastEnergyDrift: null },
        versions: [{ version: 1, createdAt: now, changelog: v.changelog ?? '首次发布', configHash: v.configHash, config: v.config, runSummary: v.runSummary }],
        views: 0, runs: 0, forks: 0, likes: 0, favorites: 0, likedBy: [], favoritedBy: [],
        moderation: opts?.moderation ?? 'published', moderationNote: null, attachments: [],
        ...(opts?.forkedFrom ? { forkedFrom: opts.forkedFrom } : {}),
      };
      db.scenes.unshift(scene);
      db.accessLog.push({ sceneId: scene.id, action: 'publish', by: v.authorId, at: now });
      return scene;
    });
  }

  /** 更新场景产生新版本并保留历史；仅作者或管理员可调用。 */
  async update(sceneId: string, raw: PublishSceneInput, user?: GalleryUser): Promise<Scene> {
    this.checkRate(user);
    const check = await validatePublishInput(raw);
    if (!check.ok || !check.value) throw new Error(`更新校验失败：${check.errors.join('；')}`);
    const v = check.value;
    return this.withDb((db) => {
      const scene = db.scenes.find((s) => s.id === sceneId);
      if (!scene) throw new Error(`场景 ${sceneId} 不存在`);
      if (!canModify(scene, user)) throw new Error('无权限修改该场景（仅作者或管理员）');
      const now = new Date().toISOString();
      const nextVersion = scene.version + 1;
      const version = {
        version: nextVersion, createdAt: now, changelog: v.changelog ?? `更新至 v${nextVersion}`,
        configHash: v.configHash, config: v.config, runSummary: v.runSummary,
      };
      scene.title = v.title; scene.description = v.description; scene.tags = v.tags;
      scene.category = v.category; scene.license = v.license;
      scene.version = nextVersion; scene.config = v.config; scene.configHash = v.configHash;
      scene.updatedAt = now; scene.preview = v.preview ?? scene.preview;
      if (v.runSummary) scene.runSummary = v.runSummary;
      scene.versions.push(version);
      db.accessLog.push({ sceneId, action: 'update', by: user?.id ?? v.authorId, at: now });
      return scene;
    });
  }

  async deleteScene(sceneId: string, user?: GalleryUser): Promise<void> {
    this.checkRate(user);
    return this.withDb((db) => {
      const i = db.scenes.findIndex((s) => s.id === sceneId);
      if (i < 0) throw new Error(`场景 ${sceneId} 不存在`);
      if (!canModify(db.scenes[i], user)) throw new Error('无权限删除该场景');
      db.scenes.splice(i, 1);
      db.comments = db.comments.filter((c) => c.sceneId !== sceneId);
      db.reports = db.reports.filter((r) => r.sceneId !== sceneId);
      db.accessLog.push({ sceneId, action: 'delete', by: user?.id ?? 'anonymous', at: new Date().toISOString() });
    });
  }

  async setModeration(sceneId: string, status: ModerationStatus, note: string, user?: GalleryUser): Promise<Scene> {
    this.checkRate(user);
    if (!canModerate(user)) throw new Error('仅审核员或管理员可修改审核状态');
    return this.withDb((db) => {
      const scene = db.scenes.find((s) => s.id === sceneId);
      if (!scene) throw new Error(`场景 ${sceneId} 不存在`);
      scene.moderation = status;
      scene.moderationNote = note.trim().slice(0, 500) || null;
      db.accessLog.push({ sceneId, action: `moderation:${status}`, by: user?.id ?? 'anonymous', at: new Date().toISOString() });
      return scene;
    });
  }

  /** Fork / Remix：基于源场景配置创建新场景，记录来源与 Fork 计数。 */
  async fork(sceneId: string, user: GalleryUser | undefined, title?: string): Promise<Scene> {
    this.checkRate(user);
    const source = await this.getScene(sceneId);
    if (source.moderation !== 'published') throw new Error('只能 Fork 已公开发布的场景');
    const name = user?.name ?? source.authorName;
    const input: PublishSceneInput = {
      title: (title ?? `${source.title} · Remix`).trim().slice(0, 120),
      description: source.description, authorId: user?.id ?? 'anonymous', authorName: name,
      tags: [...source.tags], category: source.category, license: source.license,
      config: source.config, changelog: `Fork 自 ${source.title} v${source.version}`,
      preview: source.preview, runSummary: source.runSummary,
    };
    const created = await this.publish(input, user, { forkedFrom: source.id });
    await this.withDb((db) => {
      const s = db.scenes.find((x) => x.id === sceneId);
      if (s) s.forks++;
    });
    return created;
  }

  async like(sceneId: string, user?: GalleryUser): Promise<Scene> {
    this.checkRate(user);
    return this.withDb((db) => {
      const scene = this.published(db, sceneId);
      const uid = user?.id ?? 'anonymous';
      const i = scene.likedBy.indexOf(uid);
      if (i >= 0) { scene.likedBy.splice(i, 1); scene.likes--; }
      else { scene.likedBy.push(uid); scene.likes++; }
      return scene;
    });
  }

  async favorite(sceneId: string, user?: GalleryUser): Promise<Scene> {
    this.checkRate(user);
    return this.withDb((db) => {
      const scene = this.published(db, sceneId);
      const uid = user?.id ?? 'anonymous';
      const i = scene.favoritedBy.indexOf(uid);
      if (i >= 0) { scene.favoritedBy.splice(i, 1); scene.favorites--; }
      else { scene.favoritedBy.push(uid); scene.favorites++; }
      return scene;
    });
  }

  async comment(sceneId: string, user: GalleryUser | undefined, text: string, parentId: string | null = null): Promise<SceneComment> {
    this.checkRate(user);
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_DESCRIPTION_CHARS) throw new Error('评论必须为 1..4000 字符');
    if (/<\s*\/?\s*(script|iframe)|javascript:/i.test(trimmed)) throw new Error('评论包含不安全内容');
    return this.withDb((db) => {
      const scene = this.published(db, sceneId);
      if (parentId && !db.comments.some((c) => c.id === parentId && c.sceneId === sceneId)) {
        throw new Error('回复的目标评论不存在');
      }
      const name = user?.name ?? '访客';
      const item: SceneComment = {
        id: makeId('cmt'), sceneId, authorId: user?.id ?? 'anonymous', authorName: name,
        text: trimmed, parentId, createdAt: new Date().toISOString(), status: 'visible',
      };
      db.comments.push(item);
      db.accessLog.push({ sceneId, action: 'comment', by: item.authorId, at: item.createdAt });
      return item;
    });
  }

  async report(sceneId: string, user: GalleryUser | undefined, reason: string): Promise<SceneReport> {
    this.checkRate(user);
    const r = reason.trim();
    if (!r || r.length > 300) throw new Error('举报原因必须为 1..300 字符');
    return this.withDb((db) => {
      this.published(db, sceneId);
      const item: SceneReport = {
        id: makeId('rpt'), sceneId, reason: r,
        reporterId: user?.id ?? 'anonymous', createdAt: new Date().toISOString(), status: 'open',
      };
      db.reports.push(item);
      db.accessLog.push({ sceneId, action: 'report', by: item.reporterId, at: item.createdAt });
      return item;
    });
  }

  async recordView(sceneId: string): Promise<Scene> {
    return this.withDb((db) => {
      const scene = this.published(db, sceneId);
      scene.views++;
      db.accessLog.push({ sceneId, action: 'view', by: 'anonymous', at: new Date().toISOString() });
      return scene;
    });
  }

  async recordRun(sceneId: string, summary: RunSummary): Promise<Scene> {
    return this.withDb((db) => {
      const scene = this.published(db, sceneId);
      scene.runs++;
      scene.runSummary = { ...summary, runs: summary.runs ?? scene.runSummary.runs + 1 };
      db.accessLog.push({ sceneId, action: 'run', by: 'anonymous', at: new Date().toISOString() });
      return scene;
    });
  }

  private published(db: GalleryDatabase, sceneId: string): Scene {
    const scene = db.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`场景 ${sceneId} 不存在`);
    if (scene.moderation !== 'published') throw new Error(`场景 ${sceneId} 当前不可公开访问（状态：${scene.moderation}）`);
    return scene;
  }

  async getScene(sceneId: string, user?: GalleryUser): Promise<Scene> {
    return this.withDb((db) => {
      const scene = db.scenes.find((s) => s.id === sceneId);
      if (!scene) throw new Error(`场景 ${sceneId} 不存在`);
      if (scene.moderation !== 'published' && !canModify(scene, user) && !canModerate(user)) {
        throw new Error(`场景 ${sceneId} 当前不可访问`);
      }
      return structuredClone(scene);
    });
  }

  async getAuthor(authorId: string): Promise<AuthorProfile & { scenes: Scene[] }> {
    return this.withDb((db) => {
      const author = db.authors.find((a) => a.id === authorId);
      if (!author) throw new Error(`作者 ${authorId} 不存在`);
      return {
        ...structuredClone(author),
        scenes: structuredClone(db.scenes.filter((s) => s.authorId === authorId && s.moderation === 'published')),
      };
    });
  }

  async commentsOf(sceneId: string): Promise<SceneComment[]> {
    return this.withDb((db) => structuredClone(db.comments.filter((c) => c.sceneId === sceneId && c.status === 'visible')));
  }

  async reports(): Promise<SceneReport[]> {
    return this.withDb((db) => structuredClone(db.reports));
  }

  async list(query: GalleryQuery = {}, user?: GalleryUser): Promise<GalleryPage> {
    return this.withDb((db) => {
      let items = db.scenes.filter((s) => s.moderation === 'published'
        || (user && (canModify(s, user) || canModerate(user))));
      if (query.category) items = items.filter((s) => s.category === query.category);
      if (query.tag) items = items.filter((s) => s.tags.includes(query.tag!));
      if (query.author) items = items.filter((s) => s.authorId === query.author || s.authorName === query.author);
      if (query.version !== undefined) items = items.filter((s) => s.version === query.version);
      if (query.license) items = items.filter((s) => s.license === query.license);
      if (query.search) {
        const q = query.search.toLowerCase();
        items = items.filter((s) => `${s.title} ${s.description} ${s.tags.join(' ')} ${s.authorName}`.toLowerCase().includes(q));
      }
      const hot = (s: Scene) => s.likes + s.favorites * 2 + s.forks * 3 + s.runs * 0.1;
      items = [...items].sort((a, b) => {
        if (query.sort === 'latest') return b.updatedAt.localeCompare(a.updatedAt);
        if (query.sort === 'most-runs') return b.runs - a.runs;
        if (query.sort === 'most-favorites') return b.favorites - a.favorites;
        return hot(b) - hot(a);
      });
      const pageSize = Math.min(50, Math.max(1, Math.floor(query.pageSize ?? 12)));
      const total = items.length;
      const page = Math.min(Math.max(1, Math.floor(query.page ?? 1)), Math.max(1, Math.ceil(total / pageSize)));
      const start = (page - 1) * pageSize;
      return { items: structuredClone(items.slice(start, start + pageSize)), total, page, pageSize };
    });
  }

  async exportScene(sceneId: string): Promise<string> {
    const scene = await this.getScene(sceneId);
    const comments = await this.commentsOf(sceneId);
    return JSON.stringify({
      schema: 'nbody-studio/scene-export/v1',
      exportedAt: new Date().toISOString(),
      scene, comments,
      exportHash: await hashObject(scene.config),
    }, null, 2);
  }

  async importScene(text: string, user?: GalleryUser): Promise<Scene> {
    this.checkRate(user);
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { throw new Error('导入文件不是合法 JSON'); }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('导入文件格式无效');
    const obj = raw as Record<string, unknown>;
    if (obj.schema !== 'nbody-studio/scene-export/v1' || typeof obj.scene !== 'object' || obj.scene === null) {
      throw new Error('不是受支持的场景导出格式');
    }
    const src = obj.scene as Record<string, unknown>;
    const hash = await hashObject(src.config);
    if (obj.exportHash !== hash) throw new Error('导入场景配置哈希不一致，文件可能已损坏或被篡改');
    return this.publish({
      title: `${String(src.title ?? '导入场景')}（导入）`,
      description: String(src.description ?? ''),
      authorId: user?.id ?? 'anonymous',
      authorName: user?.name ?? String(src.authorName ?? '访客'),
      tags: Array.isArray(src.tags) ? src.tags.filter((t): t is string => typeof t === 'string') : [],
      category: (src.category as PublishSceneInput['category']) ?? '科研',
      license: (src.license as PublishSceneInput['license']) ?? 'CC-BY-4.0',
      config: src.config,
      changelog: '从场景导出文件导入',
    }, user);
  }
}
