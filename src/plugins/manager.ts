/**
 * 六、插件生命周期管理器：安装、授权、启用、停用、卸载、配置/状态持久化、事件派发与更新检查。
 * 所有插件代码在独立 SandboxTransport 中执行；崩溃仅影响单个插件。
 */

import { parseVersion, checkCompatibility, checkDependencies, checkPermissions, validateManifest } from './permissions';
import { readPluginPackage } from './package';
import { extractKernelFromRecords } from './physics-bridge';
import { BrowserWorkerSandbox, FakeSandboxTransport } from './sandbox';
import {
  PLUGIN_API_VERSION,
  type PluginContextAPI, type PluginLogEntry, type PluginManifest,
  type PluginManagerOptions, type PluginPermission, type PluginRecord,
  type SandboxTransport,
} from './types';

const DEFAULT_STORAGE_KEY = 'nbody.plugins.v1';

interface Persisted {
  schema: string;
  records: PluginRecord[];
}

function capabilityPermission(kind: string): PluginPermission | null {
  switch (kind) {
    case 'panel': return 'ui:panel';
    case 'menu': return 'ui:menu';
    case 'shortcut': return 'ui:shortcut';
    case 'analyzer': case 'chart': return 'analysis:register';
    case 'importer': case 'exporter': return 'data:import-export';
    case 'toolbar': case 'listener': case 'solver': case 'force-model':
    case 'body-type': case 'visualization': case 'experiment-panel':
    case 'minigame': case 'teaching-module': return 'core:read';
    default: return null;
  }
}

function registryKey(kind: string): keyof PluginRecord['registered'] | null {
  switch (kind) {
    case 'panel': return 'panels';
    case 'menu': return 'menus';
    case 'shortcut': return 'shortcuts';
    case 'analyzer': return 'analyzers';
    case 'importer': return 'importers';
    case 'exporter': return 'exporters';
    case 'solver': return 'solvers';
    case 'force-model': return 'forceModels';
    case 'body-type': return 'bodyTypes';
    case 'chart': return 'charts';
    case 'toolbar': return 'toolbar';
    case 'listener': return 'listeners';
    default: return null;
  }
}

function emptyRegistry(): PluginRecord['registered'] {
  return {
    panels: [], menus: [], shortcuts: [], analyzers: [], importers: [], exporters: [],
    solvers: [], forceModels: [], bodyTypes: [], charts: [], toolbar: [], listeners: [],
  };
}

export class PluginManager {
  private readonly appVersion: string;
  private readonly apiVersion: string;
  private readonly timeoutMs: number;
  private readonly maxPlugins: number;
  private readonly maxCodeBytes: number;
  private readonly maxMessageBytes: number;
  private readonly storageKey: string;
  private readonly records = new Map<string, PluginRecord>();
  private readonly sandboxes = new Map<string, SandboxTransport>();
  private readonly logs: PluginLogEntry[] = [];
  private readonly transportFactory: (id: string, opts: { timeoutMs: number; maxMessageBytes: number }) => SandboxTransport;

  constructor(private readonly opts: PluginManagerOptions = {}) {
    this.appVersion = opts.appVersion ?? '4.2.0';
    this.apiVersion = opts.apiVersion ?? PLUGIN_API_VERSION;
    this.timeoutMs = opts.timeoutMs ?? 2000;
    this.maxPlugins = opts.maxPlugins ?? 50;
    this.maxCodeBytes = opts.maxCodeBytes ?? 500_000;
    this.maxMessageBytes = opts.maxMessageBytes ?? 500_000;
    this.storageKey = opts.storageKey ?? DEFAULT_STORAGE_KEY;
    this.transportFactory = opts.transportFactory ?? ((id, o) => new BrowserWorkerSandbox(id, o));
  }

  /** 确定性测试工厂：注入 FakeSandboxTransport。 */
  static forTesting(opts: PluginManagerOptions = {}): PluginManager {
    return new PluginManager({ ...opts, transportFactory: opts.transportFactory ?? ((id) => new FakeSandboxTransport(id)) });
  }

  private log(pluginId: string, level: PluginLogEntry['level'], message: string): void {
    this.logs.push({ at: new Date().toISOString(), pluginId, level, message });
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') return;
    const data: Persisted = { schema: 'nbody-plugins/v1', records: [...this.records.values()] };
    try { localStorage.setItem(this.storageKey, JSON.stringify(data)); }
    catch (err) { this.log('system', 'error', `插件状态持久化失败：${err instanceof Error ? err.message : String(err)}`); }
  }

  /** 从本地存储恢复已安装插件，并重新启用此前处于启用状态的插件。 */
  async restore(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    let raw: string | null = null;
    try { raw = localStorage.getItem(this.storageKey); } catch { return; }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Persisted;
      if (parsed.schema !== 'nbody-plugins/v1' || !Array.isArray(parsed.records)) {
        throw new Error('插件存储版本不兼容');
      }
      for (const r of parsed.records) {
        const check = validateManifest(r.manifest);
        if (!check.ok) { this.log(r.manifest?.id ?? 'unknown', 'error', `已存插件清单损坏：${check.errors.join('；')}`); continue; }
        r.status = 'installed';
        r.lastError = null;
        r.registered = r.registered ?? emptyRegistry();
        r.specs = r.specs ?? {};
        this.records.set(r.manifest.id, r);
      }
      for (const r of this.records.values()) {
        if (r.enabled) {
          try { await this.enable(r.manifest.id); }
          catch (err) { this.log(r.manifest.id, 'error', `恢复启用失败：${err instanceof Error ? err.message : String(err)}`); }
        }
      }
    } catch (err) {
      this.log('system', 'error', `插件存储恢复失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  list(): PluginRecord[] { return [...this.records.values()]; }
  get(id: string): PluginRecord | undefined { return this.records.get(id); }
  getLogs(): PluginLogEntry[] { return [...this.logs]; }
  clearLogs(): void { this.logs.length = 0; }

  async install(
    manifest: PluginManifest,
    code: string,
    opts: { grantedPermissions?: PluginPermission[]; readme?: string; enable?: boolean } = {},
  ): Promise<PluginRecord> {
    const check = validateManifest(manifest);
    if (!check.ok) throw new Error(`插件安装失败：${check.errors.join('；')}`);
    if (this.records.has(manifest.id)) throw new Error(`插件 ${manifest.id} 已安装，请先卸载`);
    if (this.records.size >= this.maxPlugins) throw new Error(`插件数量已达上限 ${this.maxPlugins}`);
    const compat = checkCompatibility(manifest, this.appVersion, this.apiVersion);
    if (!compat.ok) throw new Error(`插件版本不兼容：${compat.errors.join('；')}`);
    const deps = checkDependencies(manifest, this.list().map((r) => ({
      id: r.manifest.id, version: r.manifest.version, enabled: r.enabled,
    })));
    if (!deps.ok) throw new Error(`插件依赖不满足：${deps.errors.join('；')}`);
    if (code.length > this.maxCodeBytes) throw new Error(`插件代码超过 ${this.maxCodeBytes} 字节上限`);
    const granted = opts.grantedPermissions ?? [...manifest.permissions.filter((p) => p !== 'network' && p !== 'filesystem' && p !== 'high-risk')];
    const record: PluginRecord = {
      manifest, code, status: 'installed', enabled: false,
      config: {}, state: {}, grantedPermissions: [...new Set(granted)],
      installedAt: new Date().toISOString(), lastError: null,
      registered: emptyRegistry(), specs: {},
    };
    this.records.set(manifest.id, record);
    this.log(manifest.id, 'info', `已安装插件 ${manifest.name} v${manifest.version}`);
    this.persist();
    if (opts.enable) await this.enable(manifest.id);
    return record;
  }

  async installPackage(data: Uint8Array, opts: { grantedPermissions?: PluginPermission[]; enable?: boolean } = {}): Promise<PluginRecord> {
    const pkg = await readPluginPackage(data);
    return this.install(pkg.manifest, pkg.code, { ...opts, readme: pkg.readme });
  }

  grantPermissions(id: string, permissions: PluginPermission[]): PluginRecord {
    const record = this.records.get(id);
    if (!record) throw new Error(`插件 ${id} 不存在`);
    const allowed = new Set([...record.grantedPermissions]);
    for (const p of permissions) if (record.manifest.permissions.includes(p)) allowed.add(p);
    record.grantedPermissions = [...allowed];
    this.log(id, 'info', `权限授权更新：${record.grantedPermissions.join(', ') || '无'}`);
    this.persist();
    return record;
  }

  async enable(id: string): Promise<PluginRecord> {
    const record = this.records.get(id);
    if (!record) throw new Error(`插件 ${id} 不存在`);
    const compat = checkCompatibility(record.manifest, this.appVersion, this.apiVersion);
    if (!compat.ok) {
      record.status = 'error'; record.lastError = compat.errors.join('；');
      this.log(id, 'error', record.lastError);
      this.persist();
      throw new Error(`插件版本不兼容：${record.lastError}`);
    }
    const deps = checkDependencies(record.manifest, this.list().map((r) => ({
      id: r.manifest.id, version: r.manifest.version, enabled: r.enabled && r.manifest.id !== id,
    })));
    if (!deps.ok) throw new Error(`插件依赖不满足：${deps.errors.join('；')}`);
    const perm = checkPermissions(record.manifest, record.grantedPermissions);
    if (!perm.ok) throw new Error(perm.errors.join('；'));

    const sandbox = this.transportFactory(id, { timeoutMs: this.timeoutMs, maxMessageBytes: this.maxMessageBytes });
    const api = this.makeContext(record, sandbox);
    record.registered = emptyRegistry();
    record.specs = {};
    const init = await sandbox.init(record.code, api);
    if (!init.ok) {
      sandbox.terminate();
      record.status = 'error'; record.enabled = false; record.lastError = init.error ?? '初始化失败';
      this.log(id, 'error', record.lastError);
      this.persist();
      throw new Error(record.lastError);
    }
    const activated = await sandbox.call('activate');
    if (!activated.ok) {
      sandbox.terminate();
      record.status = 'error'; record.enabled = false; record.lastError = activated.error ?? '激活失败';
      this.log(id, 'error', record.lastError);
      this.persist();
      throw new Error(record.lastError);
    }
    this.sandboxes.set(id, sandbox);
    record.enabled = true; record.status = 'active'; record.lastError = null;
    this.log(id, 'info', `插件已启用（${record.manifest.capabilities.join(', ') || '无能力声明'}）`);
    this.persist();
    return record;
  }

  async disable(id: string): Promise<PluginRecord> {
    const record = this.records.get(id);
    if (!record) throw new Error(`插件 ${id} 不存在`);
    const sandbox = this.sandboxes.get(id);
    if (sandbox) {
      const r = await sandbox.call('deactivate');
      if (!r.ok) this.log(id, 'warn', `停用钩子异常：${r.error}`);
      sandbox.terminate();
      this.sandboxes.delete(id);
    }
    record.enabled = false; record.status = 'disabled';
    record.registered = emptyRegistry();
    record.specs = {};
    this.log(id, 'info', '插件已停用');
    this.persist();
    return record;
  }

  async uninstall(id: string): Promise<void> {
    if (!this.records.has(id)) throw new Error(`插件 ${id} 不存在`);
    await this.disable(id);
    this.records.delete(id);
    this.log(id, 'info', '插件已卸载');
    this.persist();
  }

  /** 向所有已启用插件派发事件；单个插件异常不影响其他插件。 */
  dispatchEvent(type: string, payload: unknown): void {
    for (const [id, sandbox] of this.sandboxes) {
      void sandbox.call('onEvent', { type, payload }).then((r) => {
        if (!r.ok) {
          const record = this.records.get(id);
          if (record) {
            record.status = 'error'; record.lastError = r.error ?? '事件处理失败';
            record.enabled = false;
          }
          sandbox.terminate();
          this.sandboxes.delete(id);
          this.log(id, 'error', `事件 ${type} 处理失败，已隔离插件：${r.error}`);
          this.persist();
        }
      });
    }
  }

  /** 汇总当前已启用插件注册的物理内核（力模型 / 积分器覆盖）。 */
  getKernelConfig(): ReturnType<typeof extractKernelFromRecords> {
    return extractKernelFromRecords(this.list());
  }

  /** 检查目录中是否有更新版本（版本比较，不自动下载安装）。 */
  checkUpdates(catalog: PluginManifest[]): Array<{ id: string; installed: string; latest: string }> {
    const updates: Array<{ id: string; installed: string; latest: string }> = [];
    for (const m of catalog) {
      const r = this.records.get(m.id);
      if (!r) continue;
      const a = parseVersion(r.manifest.version);
      const b = parseVersion(m.version);
      if (a && b && (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) || (b[0] === a[0] && b[1] === a[1] && b[2] > a[2]))) {
        updates.push({ id: m.id, installed: r.manifest.version, latest: m.version });
      }
    }
    return updates;
  }

  exportConfig(id: string): string {
    const record = this.records.get(id);
    if (!record) throw new Error(`插件 ${id} 不存在`);
    return JSON.stringify({ schema: 'nbody-plugin-config/v1', id, config: record.config, state: record.state }, null, 2);
  }

  importConfig(id: string, text: string): void {
    const record = this.records.get(id);
    if (!record) throw new Error(`插件 ${id} 不存在`);
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error('插件配置不是合法 JSON'); }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('插件配置格式无效');
    const obj = parsed as Record<string, unknown>;
    if (obj.schema !== 'nbody-plugin-config/v1' || obj.id !== id) throw new Error('插件配置标识不匹配');
    if (!obj.config || typeof obj.config !== 'object' || Array.isArray(obj.config)) throw new Error('插件配置字段无效');
    record.config = obj.config as Record<string, unknown>;
    if (obj.state && typeof obj.state === 'object' && !Array.isArray(obj.state)) record.state = obj.state as Record<string, unknown>;
    this.persist();
  }

  private makeContext(record: PluginRecord, sandbox: SandboxTransport): PluginContextAPI {
    return {
      getProject: () => this.opts.getProject?.() ?? null,
      getScene: () => this.opts.getScene?.() ?? null,
      getRunState: () => this.opts.getRunState?.() ?? null,
      getSelectedBody: () => this.opts.getSelectedBody?.() ?? null,
      hasPermission: (p) => record.grantedPermissions.includes(p),
      getConfig: () => ({ ...record.config }),
      saveConfig: (cfg) => {
        if (!this.validatePlainRecord(cfg)) return;
        record.config = cfg;
        this.persist();
      },
      loadState: () => ({ ...record.state }),
      saveState: (st) => {
        if (!this.validatePlainRecord(st)) return;
        record.state = st;
        this.persist();
      },
      notify: (message, level = 'info') => {
        const text = String(message).slice(0, 300);
        this.log(record.manifest.id, level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info', text);
        this.opts.onNotify?.(text, level, record.manifest.id);
      },
      register: (kind, name, spec) => {
        const key = registryKey(kind);
        const required = capabilityPermission(kind);
        if (!key || !required) { this.log(record.manifest.id, 'warn', `拒绝注册未知能力：${kind}`); return; }
        if (!record.grantedPermissions.includes(required)) {
          this.log(record.manifest.id, 'error', `权限不足，拒绝注册 ${kind}（需要 ${required}）`);
          return;
        }
        if (typeof name !== 'string' || !name.trim() || name.length > 80) return;
        const list = record.registered[key] as string[];
        if (!list.includes(name)) list.push(name);
        if (spec !== undefined && (kind === 'force-model' || kind === 'solver')) {
          if (this.validatePlainRecord(spec) && JSON.stringify(spec).length <= 16_000) {
            record.specs[`${kind}:${name}`] = spec;
          } else {
            this.log(record.manifest.id, 'warn', `${kind} spec 超出大小上限或格式无效，已忽略`);
          }
        }
        this.log(record.manifest.id, 'info', `已注册 ${kind}：${name}`);
        this.persist();
      },
    };
  }

  private validatePlainRecord(v: unknown): v is Record<string, unknown> {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
    return JSON.stringify(v).length <= 100_000;
  }
}
