/**
 * 本地场景库（B 组功能）：把常用配置保存到浏览器 localStorage。
 * 纯前端、零依赖；单场景上限 1 MB，总条目上限 50，避免配额耗尽。
 */

export interface SavedScene {
  id: string;
  name: string;
  createdAt: string;
  /** 完整 SimulationConfig 的 JSON 文本。 */
  configText: string;
}

const KEY = 'nbody.scene-library.v1';
/** fun(250) 第五轮：按用户隔离场景库；访客使用全局库。 */
let ownerKey = '';
export function setSceneOwner(name: string | null): void {
  ownerKey = name ? `:${name}` : '';
}
function storageKey(): string { return KEY + ownerKey; }
const MAX_SCENES = 50;
const MAX_CONFIG_BYTES = 1_000_000;

export interface SceneLibraryResult {
  ok: boolean;
  scenes: SavedScene[];
  error?: string;
}

function read(): SavedScene[] {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is SavedScene =>
      !!s && typeof s === 'object' &&
      typeof (s as SavedScene).id === 'string' &&
      typeof (s as SavedScene).name === 'string' &&
      typeof (s as SavedScene).configText === 'string',
    );
  } catch {
    return [];
  }
}

function write(scenes: SavedScene[]): boolean {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(scenes));
    return true;
  } catch {
    return false;
  }
}

export function listScenes(): SavedScene[] {
  return read();
}

export function saveScene(name: string, configText: string): SceneLibraryResult {
  if (!name.trim()) return { ok: false, scenes: read(), error: '名称不能为空' };
  if (configText.length > MAX_CONFIG_BYTES) {
    return { ok: false, scenes: read(), error: '配置超过 1 MB 上限' };
  }
  const scenes = read();
  const existing = scenes.find((s) => s.name === name.trim());
  const entry: SavedScene = {
    id: existing?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim(),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    configText,
  };
  const next = existing
    ? scenes.map((s) => (s.id === existing.id ? entry : s))
    : [entry, ...scenes];
  if (!existing && next.length > MAX_SCENES) {
    return { ok: false, scenes, error: `场景数已达上限 ${MAX_SCENES}` };
  }
  if (!write(next)) return { ok: false, scenes, error: '本地存储写入失败' };
  return { ok: true, scenes: next };
}

export function deleteScene(id: string): SceneLibraryResult {
  const scenes = read();
  const next = scenes.filter((s) => s.id !== id);
  if (next.length === scenes.length) return { ok: false, scenes, error: '场景不存在' };
  if (!write(next)) return { ok: false, scenes, error: '本地存储写入失败' };
  return { ok: true, scenes: next };
}

export function getScene(id: string): SavedScene | undefined {
  return read().find((s) => s.id === id);
}
