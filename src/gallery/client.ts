/**
 * 五、社区画廊 REST 客户端：对接 server/gallery.mjs，失败显式报错，不做静默成功降级。
 */

import { gatewayHttpUrl } from '../net/same-origin';
import type {
  GalleryPage, GalleryQuery, GalleryUser, ModerationStatus,
  PublishSceneInput, RunSummary, Scene, SceneComment, SceneReport,
} from './types';

export function defaultGalleryApiUrl(): string {
  if (typeof location === 'undefined') return 'http://127.0.0.1:3201';
  const custom = new URLSearchParams(location.search).get('galleryApi');
  if (custom) return custom.replace(/\/$/, '');
  const same = gatewayHttpUrl('/api/gallery');
  if (same) return same;
  return `http://${location.hostname}:3201`;
}

export class GalleryApiClient {
  constructor(
    private readonly baseUrl: string = defaultGalleryApiUrl(),
    private user?: GalleryUser,
  ) {}

  setUser(user: GalleryUser | undefined): void { this.user = user; }

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.user) {
      headers['X-User-Id'] = this.user.id;
      headers['X-User-Name'] = this.user.name;
      headers['X-User-Role'] = this.user.role;
      if (this.user.token) headers['X-Access-Token'] = this.user.token;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new Error(`画廊服务不可用（${this.baseUrl}），请先运行 node server/gallery.mjs：${err instanceof Error ? err.message : String(err)}`);
    }
    const text = await res.text();
    let data: unknown;
    try { data = text ? JSON.parse(text) : {}; }
    catch { throw new Error(`画廊服务返回非法 JSON（HTTP ${res.status}）`); }
    if (!res.ok) {
      const msg = typeof data === 'object' && data !== null && 'error' in data ? String((data as { error: unknown }).error) : `HTTP ${res.status}`;
      throw new Error(`画廊请求失败：${msg}`);
    }
    return data as T;
  }

  health(): Promise<{ ok: boolean; scenes: number }> { return this.request('/health'); }
  list(query: GalleryQuery = {}): Promise<GalleryPage> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    return this.request(`/api/scenes?${q.toString()}`);
  }
  getScene(id: string): Promise<{ scene: Scene; comments: SceneComment[] }> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}`);
  }
  publish(input: PublishSceneInput): Promise<Scene> { return this.request('/api/scenes', 'POST', input); }
  update(id: string, input: PublishSceneInput): Promise<Scene> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}`, 'PUT', input);
  }
  deleteScene(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}`, 'DELETE');
  }
  like(id: string): Promise<Scene> { return this.request(`/api/scenes/${encodeURIComponent(id)}/like`, 'POST'); }
  favorite(id: string): Promise<Scene> { return this.request(`/api/scenes/${encodeURIComponent(id)}/favorite`, 'POST'); }
  fork(id: string, title?: string): Promise<Scene> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}/fork`, 'POST', title ? { title } : {});
  }
  view(id: string): Promise<Scene> { return this.request(`/api/scenes/${encodeURIComponent(id)}/view`, 'POST'); }
  run(id: string, summary: RunSummary): Promise<Scene> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}/run`, 'POST', summary);
  }
  comment(id: string, text: string, parentId: string | null = null): Promise<SceneComment> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}/comment`, 'POST', { text, parentId });
  }
  report(id: string, reason: string): Promise<SceneReport> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}/report`, 'POST', { reason });
  }
  moderation(id: string, status: ModerationStatus, note = ''): Promise<Scene> {
    return this.request(`/api/scenes/${encodeURIComponent(id)}/moderation`, 'POST', { status, note });
  }
  getAuthor(id: string): Promise<{ id: string; name: string; bio: string; joinedAt: string; scenes: Scene[] }> {
    return this.request(`/api/authors/${encodeURIComponent(id)}`);
  }
  reports(): Promise<SceneReport[]> { return this.request('/api/reports'); }
}
