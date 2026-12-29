/**
 * 本地认证客户端：登录 / 校验 / 登出 / 权限判断。
 * token 存在 sessionStorage（关闭标签页即失效），不发往第三方。
 * 服务未启动时所有方法返回明确错误，UI 需提示用户先运行 node server/auth.mjs。
 */

import { gatewayHttpUrl } from './same-origin';

export interface AuthSession {
  token: string;
  name: string;
  role: string;
  expiresAt: number;
}

const KEY = 'nbody.auth.session';

export function defaultAuthUrl(): string {
  const custom = new URLSearchParams(location.search).get('auth');
  if (custom) return custom;
  const same = gatewayHttpUrl('/api/auth');
  if (same) return same;
  return `http://${location.hostname || '127.0.0.1'}:3101`;
}

export class AuthClient {
  private session: AuthSession | null = null;

  constructor(private readonly baseUrl = defaultAuthUrl()) {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as AuthSession;
        if (s.expiresAt > Date.now()) this.session = s;
        else sessionStorage.removeItem(KEY);
      }
    } catch { /* sessionStorage 不可用 */ }
  }

  get current(): AuthSession | null { return this.session; }
  get isDeveloper(): boolean { return this.session?.role === 'developer'; }

  private async post(path: string, body: unknown, withAuth = false): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> {
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(withAuth && this.session ? { Authorization: `Bearer ${this.session.token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      const data = await res.json() as Record<string, unknown>;
      if (!res.ok) return { ok: false, error: String(data.error ?? `HTTP ${res.status}`) };
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: `认证服务不可用：${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /** 注册新用户：成功后自动建立会话。 */
  async register(name: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.post('/api/register', { name, password });
    if (!r.ok || !r.data) return { ok: false, error: r.error };
    const s: AuthSession = {
      token: String(r.data.token),
      name: String(r.data.name ?? name),
      role: String(r.data.role ?? 'user'),
      expiresAt: Number(r.data.expiresAt ?? Date.now()),
    };
    this.session = s;
    try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 忽略 */ }
    return { ok: true };
  }

  async login(name: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.post('/api/login', { name, password });
    if (!r.ok || !r.data) return { ok: false, error: r.error };
    const s: AuthSession = {
      token: String(r.data.token),
      name: String(r.data.name ?? name),
      role: String(r.data.role ?? 'user'),
      expiresAt: Number(r.data.expiresAt ?? Date.now()),
    };
    this.session = s;
    try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 忽略 */ }
    return { ok: true };
  }

  async verify(): Promise<boolean> {
    if (!this.session) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/verify`, {
        headers: { Authorization: `Bearer ${this.session.token}` },
        signal: AbortSignal.timeout(5000),
      });
      const data = await res.json() as Record<string, unknown>;
      if (res.ok && data.ok) return true;
      this.logout();
      return false;
    } catch {
      return false; // 服务离线不强制登出，保留会话以便恢复后继续用
    }
  }

  logout(): void {
    void this.post('/api/logout', {}, true);
    this.session = null;
    try { sessionStorage.removeItem(KEY); } catch { /* 忽略 */ }
  }
}
