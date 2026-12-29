/**
 * 六、插件 SDK：清单、权限、能力、受控上下文与生命周期类型。
 */

export const PLUGIN_API_VERSION = '1.0.0';
export const PLUGIN_CAPABILITIES = [
  'solver', 'force-model', 'visualization', 'experiment-panel', 'body-type',
  'analysis-chart', 'importer', 'exporter', 'minigame', 'teaching-module',
  'toolbar-button', 'menu', 'shortcut', 'event-listener',
] as const;
export type PluginCapability = typeof PLUGIN_CAPABILITIES[number];

export const PLUGIN_PERMISSIONS = [
  'core:read', 'config:read', 'config:write', 'ui:panel', 'ui:menu', 'ui:shortcut',
  'analysis:register', 'data:import-export', 'network', 'filesystem', 'high-risk',
] as const;
export type PluginPermission = typeof PLUGIN_PERMISSIONS[number];
export const CONSENT_REQUIRED: readonly PluginPermission[] = ['network', 'filesystem', 'high-risk'];

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  apiVersion: string;
  appVersion: string;
  entry: string;
  capabilities: PluginCapability[];
  permissions: PluginPermission[];
  dependencies: Array<{ id: string; version: string }>;
  icon?: string;
  readme?: string;
  checksum?: string;
  signature?: string;
}

export type PluginStatus = 'installed' | 'active' | 'disabled' | 'error';

export interface PluginLogEntry {
  at: string;
  pluginId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface PluginRecord {
  manifest: PluginManifest;
  code: string;
  status: PluginStatus;
  enabled: boolean;
  config: Record<string, unknown>;
  state: Record<string, unknown>;
  grantedPermissions: PluginPermission[];
  installedAt: string;
  lastError: string | null;
  registered: {
    panels: string[]; menus: string[]; shortcuts: string[];
    analyzers: string[]; importers: string[]; exporters: string[];
    solvers: string[]; forceModels: string[]; bodyTypes: string[];
    charts: string[]; toolbar: string[]; listeners: string[];
  };
  /** 注册能力时附带的受控 spec（如力模型 / 积分器覆盖），仅存可 JSON 序列化的纯数据。 */
  specs: Record<string, unknown>;
}

/** 插件在 Worker 沙箱内可见的受控 API。 */
export interface PluginContextAPI {
  getProject: () => unknown;
  getScene: () => unknown;
  getRunState: () => unknown;
  getSelectedBody: () => unknown;
  notify: (message: string, level?: 'info' | 'warn' | 'error') => void;
  getConfig: () => Record<string, unknown>;
  saveConfig: (config: Record<string, unknown>) => void;
  loadState: () => Record<string, unknown>;
  saveState: (state: Record<string, unknown>) => void;
  hasPermission: (permission: PluginPermission) => boolean;
  register: (kind: string, name: string, spec?: unknown) => void;
}

export interface SandboxCallResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

/** 沙箱传输：每个插件实例在独立 Worker 或等价隔离环境中执行。 */
export interface SandboxTransport {
  readonly pluginId: string;
  /** 载入插件代码（受控全局环境内执行）。 */
  init(code: string, api: PluginContextAPI): Promise<SandboxCallResult>;
  /** 调用插件生命周期或事件钩子。 */
  call(method: 'activate' | 'deactivate' | 'onEvent', arg?: unknown): Promise<SandboxCallResult>;
  /** 崩溃或超时后强制终止并释放资源。 */
  terminate(): void;
  readonly terminated: boolean;
}

export interface PluginManagerOptions {
  appVersion?: string;
  apiVersion?: string;
  timeoutMs?: number;
  maxPlugins?: number;
  maxCodeBytes?: number;
  maxMessageBytes?: number;
  storageKey?: string;
  transportFactory?: (pluginId: string, opts: { timeoutMs: number; maxMessageBytes: number }) => SandboxTransport;
  getProject?: () => unknown;
  getScene?: () => unknown;
  getRunState?: () => unknown;
  getSelectedBody?: () => unknown;
  onNotify?: (message: string, level: 'info' | 'warn' | 'error', pluginId: string) => void;
}
