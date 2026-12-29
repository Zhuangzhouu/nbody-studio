/**
 * 六、插件清单校验、版本兼容性、依赖解析与权限检查。
 */

import {
  CONSENT_REQUIRED, PLUGIN_API_VERSION, PLUGIN_CAPABILITIES, PLUGIN_PERMISSIONS,
  type PluginCapability, type PluginManifest, type PluginPermission,
} from './types';

export interface CheckResult {
  ok: boolean;
  errors: string[];
}

export function parseVersion(value: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareVersion(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** 支持 "*"、"1.2.3"、">=1.0.0 <2.0.0"、"^1.2.0"、"~1.2.0"。 */
export function versionSatisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (!v) return false;
  const r = range.trim();
  if (!r || r === '*') return true;
  if (r.startsWith('^')) {
    const base = parseVersion(r.slice(1));
    if (!base) return false;
    return compareVersion(v, base) >= 0 && (base[0] > 0 ? v[0] === base[0] : v[0] === 0 && v[1] === base[1]);
  }
  if (r.startsWith('~')) {
    const base = parseVersion(r.slice(1));
    if (!base) return false;
    return compareVersion(v, base) >= 0 && v[0] === base[0] && v[1] === base[1];
  }
  const parts = r.split(/\s+/);
  return parts.every((part) => {
    const op = /^(>=|<=|>|<|=)?(.+)$/.exec(part);
    if (!op) return false;
    const target = parseVersion(op[2]);
    if (!target) return false;
    const c = compareVersion(v, target);
    switch (op[1] ?? '=') {
      case '>=': return c >= 0;
      case '<=': return c <= 0;
      case '>': return c > 0;
      case '<': return c < 0;
      default: return c === 0;
    }
  });
}

export function validateManifest(raw: unknown): { ok: boolean; manifest?: PluginManifest; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['manifest 必须为 JSON 对象'] };
  }
  const m = raw as Record<string, unknown>;
  const id = typeof m.id === 'string' ? m.id.trim() : '';
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id)) errors.push('插件 id 必须为小写字母、数字、点、下划线或连字符（2..64 字符）');
  for (const key of ['name', 'author', 'description', 'entry', 'apiVersion', 'appVersion'] as const) {
    if (typeof m[key] !== 'string' || !(m[key] as string).trim()) errors.push(`缺少插件字段 ${key}`);
  }
  if (!parseVersion(typeof m.version === 'string' ? m.version : '')) errors.push('插件 version 必须为 x.y.z');
  if (typeof m.entry === 'string' && !/^(?!.*\.\.)(?!\/)[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(js|mjs)$/.test(m.entry)) {
    errors.push('插件 entry 必须是包内 .js 或 .mjs 相对路径（禁止 .. 或绝对路径）');
  }
  const capabilities = Array.isArray(m.capabilities) ? m.capabilities : [];
  const permissions = Array.isArray(m.permissions) ? m.permissions : [];
  for (const c of capabilities) if (!PLUGIN_CAPABILITIES.includes(c as PluginCapability)) errors.push(`未知能力：${String(c)}`);
  for (const p of permissions) if (!PLUGIN_PERMISSIONS.includes(p as PluginPermission)) errors.push(`未知权限：${String(p)}`);
  if (!permissions.includes('core:read')) errors.push('插件必须声明 core:read 基础权限');
  const deps = Array.isArray(m.dependencies) ? m.dependencies : [];
  for (const d of deps) {
    if (typeof d !== 'object' || d === null) { errors.push('依赖声明无效'); continue; }
    const item = d as Record<string, unknown>;
    if (typeof item.id !== 'string' || typeof item.version !== 'string') errors.push('依赖必须包含 id 与 version');
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    manifest: {
      id, name: String(m.name), version: String(m.version),
      author: String(m.author), description: String(m.description),
      apiVersion: String(m.apiVersion), appVersion: String(m.appVersion),
      entry: String(m.entry),
      capabilities: capabilities as PluginCapability[],
      permissions: permissions as PluginPermission[],
      dependencies: deps as PluginManifest['dependencies'],
      icon: typeof m.icon === 'string' ? m.icon : undefined,
      readme: typeof m.readme === 'string' ? m.readme : undefined,
      checksum: typeof m.checksum === 'string' ? m.checksum : undefined,
      signature: typeof m.signature === 'string' ? m.signature : undefined,
    },
  };
}

export function checkCompatibility(
  manifest: PluginManifest,
  appVersion: string,
  apiVersion: string = PLUGIN_API_VERSION,
): CheckResult {
  const errors: string[] = [];
  const apiOk = versionSatisfies(apiVersion, manifest.apiVersion);
  if (!apiOk) errors.push(`插件 API 版本不兼容：需要 ${manifest.apiVersion}，当前 ${apiVersion}`);
  const appOk = versionSatisfies(appVersion, manifest.appVersion);
  if (!appOk) errors.push(`应用版本不兼容：需要 ${manifest.appVersion}，当前 ${appVersion}`);
  return { ok: errors.length === 0, errors };
}

export function checkDependencies(
  manifest: PluginManifest,
  installed: Array<{ id: string; version: string; enabled: boolean }>,
): CheckResult {
  const errors: string[] = [];
  for (const dep of manifest.dependencies) {
    const found = installed.find((x) => x.id === dep.id);
    if (!found) errors.push(`缺少依赖插件：${dep.id}（需要 ${dep.version}）`);
    else if (!versionSatisfies(found.version, dep.version)) {
      errors.push(`依赖版本不兼容：${dep.id} 需要 ${dep.version}，当前 ${found.version}`);
    } else if (!found.enabled) errors.push(`依赖插件未启用：${dep.id}`);
  }
  return { ok: errors.length === 0, errors };
}

export function consentRequired(permissions: readonly PluginPermission[]): PluginPermission[] {
  return permissions.filter((p) => CONSENT_REQUIRED.includes(p));
}

export function checkPermissions(
  manifest: PluginManifest,
  granted: readonly PluginPermission[],
): CheckResult {
  const missing = consentRequired(manifest.permissions).filter((p) => !granted.includes(p));
  return {
    ok: missing.length === 0,
    errors: missing.length ? [`高风险权限未获用户授权：${missing.join(', ')}`] : [],
  };
}
