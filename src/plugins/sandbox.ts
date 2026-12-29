/**
 * 六、插件 Worker 沙箱：CSP 兼容（无 eval/Function），构造 blob Worker 隔离执行插件代码。
 * 插件无法访问 DOM 根节点、主线程全局变量、核心物理对象、任意网络与文件系统；
 * 所有受控 API 通过 postMessage 完成，超时或崩溃即终止 Worker。
 */

import { PLUGIN_PERMISSIONS } from './types';
import type { PluginContextAPI, SandboxCallResult, SandboxTransport } from './types';

export const SANDBOX_CHANNEL = 'nbody-plugin/v1';

/** 生成 Worker 源码：前缀锁定危险全局，中段为插件代码，后缀为受控消息桥。 */
export function buildSandboxWorkerSource(code: string): string {
  return `
'use strict';
(function () {
  const send = self.postMessage.bind(self);
  const blocked = [
    'window', 'document', 'parent', 'top', 'opener', 'frames', 'localStorage',
    'sessionStorage', 'indexedDB', 'caches', 'fetch', 'XMLHttpRequest',
    'WebSocket', 'EventSource', 'importScripts', 'Worker', 'SharedWorker',
    'Notification', 'navigator', 'location', 'postMessage'
  ];
  for (const key of blocked) {
    try { Object.defineProperty(self, key, { value: undefined, configurable: false, writable: false }); } catch {}
  }
  let hooks = {};
  let ctxSnapshot = {};
  function emit(kind, id, method, args) {
    send({ channel: '${SANDBOX_CHANNEL}', kind, id, method, args });
  }
  const ctx = {
    getProject: () => ctxSnapshot.project,
    getScene: () => ctxSnapshot.scene,
    getRunState: () => ctxSnapshot.run,
    getSelectedBody: () => ctxSnapshot.selectedBody,
    hasPermission: (p) => (ctxSnapshot.grantedPermissions || []).includes(p),
    getConfig: () => ctxSnapshot.config || {},
    saveConfig: (cfg) => emit('api', 0, 'saveConfig', [cfg]),
    loadState: () => ctxSnapshot.state || {},
    saveState: (st) => emit('api', 0, 'saveState', [st]),
    notify: (message, level) => emit('api', 0, 'notify', [message, level]),
    register: (kind, name, spec) => emit('api', 0, 'register', [kind, name, spec]),
  };
  function registerPlugin(h) {
    if (!h || typeof h !== 'object') throw new Error('registerPlugin 需要对象参数');
    hooks = h;
  }
  self.onmessage = (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    try {
      if (msg.type === 'init') {
        ctxSnapshot = msg.snapshot || {};
        ${code}
        emit('result', msg.id, 'init', { ok: true });
      } else if (msg.type === 'activate') {
        const r = typeof hooks.activate === 'function' ? hooks.activate(ctx) : undefined;
        emit('result', msg.id, 'activate', { ok: true, value: r === undefined ? null : r });
      } else if (msg.type === 'deactivate') {
        const r = typeof hooks.deactivate === 'function' ? hooks.deactivate(ctx) : undefined;
        emit('result', msg.id, 'deactivate', { ok: true, value: r === undefined ? null : r });
      } else if (msg.type === 'onEvent') {
        const r = typeof hooks.onEvent === 'function' ? hooks.onEvent(msg.payload, ctx) : undefined;
        emit('result', msg.id, 'onEvent', { ok: true, value: r === undefined ? null : r });
      }
    } catch (err) {
      emit('error', msg.id, msg.type, { message: err instanceof Error ? err.message : String(err) });
    }
  };
})();
`;
}

interface PendingCall {
  resolve: (r: SandboxCallResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** 浏览器 Worker 沙箱实现。 */
export class BrowserWorkerSandbox implements SandboxTransport {
  private worker: Worker | null = null;
  private url: string | null = null;
  private pending = new Map<number, PendingCall>();
  private seq = 0;
  private dead = false;
  private api: PluginContextAPI | null = null;
  private snapshot: Record<string, unknown> = {};

  constructor(
    readonly pluginId: string,
    private readonly opts: { timeoutMs: number; maxMessageBytes: number },
  ) {}

  get terminated(): boolean { return this.dead; }

  init(code: string, api: PluginContextAPI): Promise<SandboxCallResult> {
    this.api = api;
    if (typeof Worker === 'undefined') {
      return Promise.resolve({ ok: false, error: '当前环境不支持 Web Worker 插件沙箱' });
    }
    if (code.length > 500_000) return Promise.resolve({ ok: false, error: '插件代码超过 500KB 上限' });
    try {
      const source = buildSandboxWorkerSource(code);
      this.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      this.worker = new Worker(this.url);
      this.worker.onmessage = (ev) => this.onMessage(ev.data);
      this.worker.onerror = (ev) => {
        this.failAll(`插件 Worker 运行异常：${ev.message || '未知错误'}`);
        this.terminate();
      };
    } catch (err) {
      return Promise.resolve({ ok: false, error: `插件沙箱创建失败：${err instanceof Error ? err.message : String(err)}` });
    }
    this.snapshot = {
      project: api.getProject(), scene: api.getScene(), run: api.getRunState(),
      selectedBody: api.getSelectedBody(), config: api.getConfig(),
      state: api.loadState(),
      grantedPermissions: PLUGIN_PERMISSIONS.filter((p) => api.hasPermission(p)),
    };
    return this.request('init', this.snapshot);
  }

  call(method: 'activate' | 'deactivate' | 'onEvent', arg?: unknown): Promise<SandboxCallResult> {
    if (this.dead || !this.worker) return Promise.resolve({ ok: false, error: '插件沙箱已终止' });
    return this.request(method, arg);
  }

  terminate(): void {
    this.dead = true;
    this.failAll('插件沙箱已终止');
    this.worker?.terminate();
    this.worker = null;
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
  }

  private request(type: string, payload?: unknown): Promise<SandboxCallResult> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.failAll(`插件执行超时（>${this.opts.timeoutMs}ms），已终止沙箱`);
        this.terminate();
      }, this.opts.timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        const text = JSON.stringify({ id, type, payload, snapshot: this.snapshot });
        if (text.length > this.opts.maxMessageBytes) throw new Error('插件消息超过大小上限');
        this.worker?.postMessage({ id, type, payload, snapshot: this.snapshot });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  private onMessage(raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return;
    const msg = raw as Record<string, unknown>;
    if (msg.channel !== SANDBOX_CHANNEL) return;
    if (msg.kind === 'api') {
      const method = String(msg.method ?? '');
      const args = Array.isArray(msg.args) ? msg.args : [];
      const api = this.api;
      if (!api) return;
      if (method === 'saveConfig' && typeof args[0] === 'object' && args[0] !== null) {
        api.saveConfig(args[0] as Record<string, unknown>);
        this.snapshot.config = args[0];
      } else if (method === 'saveState' && typeof args[0] === 'object' && args[0] !== null) {
        api.saveState(args[0] as Record<string, unknown>);
        this.snapshot.state = args[0];
      } else if (method === 'notify') {
        api.notify(String(args[0] ?? ''), args[1] === 'warn' || args[1] === 'error' ? args[1] : 'info');
      } else if (method === 'register' && typeof args[0] === 'string' && typeof args[1] === 'string') {
        api.register(args[0], args[1], args[2]);
      }
      return;
    }
    const id = Number(msg.id);
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    if (msg.kind === 'error') {
      const payload = msg.args as Record<string, unknown> | undefined;
      entry.resolve({ ok: false, error: String(payload?.message ?? '插件执行失败') });
      return;
    }
    const payload = msg.args as Record<string, unknown> | undefined;
    entry.resolve({ ok: payload?.ok !== false, value: payload?.value });
  }

  private failAll(message: string): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: message });
    }
    this.pending.clear();
  }
}

/** 确定性测试传输：以受控函数表模拟插件钩子，便于验证生命周期、权限与崩溃隔离。 */
export class FakeSandboxTransport implements SandboxTransport {
  terminated = false;
  hooks: {
    activate?: (ctx: PluginContextAPI) => unknown;
    deactivate?: (ctx: PluginContextAPI) => unknown;
    onEvent?: (payload: unknown, ctx: PluginContextAPI) => unknown;
  } = {};
  api: PluginContextAPI | null = null;
  failNextCall: string | null = null;

  constructor(readonly pluginId: string, private readonly opts?: { timeoutMs?: number }) {}

  async init(code: string, api: PluginContextAPI): Promise<SandboxCallResult> {
    this.api = api;
    if (code.includes('__INIT_ERROR__')) return { ok: false, error: '插件初始化失败' };
    return { ok: true };
  }

  async call(method: 'activate' | 'deactivate' | 'onEvent', arg?: unknown): Promise<SandboxCallResult> {
    if (this.terminated) return { ok: false, error: '插件沙箱已终止' };
    if (this.failNextCall) {
      const err = this.failNextCall;
      this.failNextCall = null;
      return { ok: false, error: err };
    }
    try {
      if (method === 'activate') return { ok: true, value: this.hooks.activate?.(this.api!) ?? null };
      if (method === 'deactivate') return { ok: true, value: this.hooks.deactivate?.(this.api!) ?? null };
      return { ok: true, value: this.hooks.onEvent?.(arg, this.api!) ?? null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  terminate(): void { this.terminated = true; }
}
