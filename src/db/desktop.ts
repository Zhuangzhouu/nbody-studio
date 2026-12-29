/**
 * 七、Electron 桌面桥接：原生文件打开/保存、拖放与最近文件。
 * 渲染进程只通过 preload 暴露的 window.nbodyDesktop 受控接口通信。
 */

import { validateConfig } from '../core/config/validate';
import { createProject, exportProjectZip, importProjectZip } from '../workspace/project';

export interface DesktopFilePayload {
  name: string;
  filePath: string;
  binary: boolean;
  text: string;
}

export interface DesktopBridge {
  openProject: () => Promise<DesktopFilePayload | null>;
  saveProject: (payload: { name: string; content: string; binary?: boolean; filePath?: string }) => Promise<{ filePath: string; sizeBytes: number } | null>;
  saveProjectAs: (payload: { name: string; content: string; binary?: boolean; filePath?: string }) => Promise<{ filePath: string; sizeBytes: number } | null>;
  openFile: (filePath: string) => Promise<DesktopFilePayload>;
  getRecentFiles: () => Promise<string[]>;
  getStatus: () => Promise<Record<string, unknown>>;
  backupWorkspace: () => Promise<{ created: number; target?: string }>;
  onOpenFile: (cb: (p: DesktopFilePayload) => void) => () => void;
  onSaveRequest: (cb: () => void) => () => void;
  notifySaved: () => void;
}

interface DesktopGlobal {
  nbodyDesktop?: DesktopBridge;
}

export function getDesktopBridge(): DesktopBridge | null {
  return (globalThis as unknown as DesktopGlobal).nbodyDesktop ?? null;
}

export function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/\s/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeBase64(data: Uint8Array): string {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) {
    s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export interface DesktopHooks {
  applyConfig: (raw: unknown, label: string) => void;
  getProjectForExport: () => Promise<{ name: string; data: Uint8Array }>;
  onError?: (message: string) => void;
  onStatus?: (message: string) => void;
}

/** 绑定桌面原生事件；返回解绑函数。 */
export function attachDesktopBridge(hooks: DesktopHooks): () => void {
  const bridge = getDesktopBridge();
  if (!bridge) return () => undefined;
  const offOpen = bridge.onOpenFile((payload) => {
    void (async () => {
      try {
        if (payload.binary) {
          const bytes = decodeBase64(payload.text);
          const imported = await importProjectZip(bytes);
          if (!imported.ok || !imported.project) {
            throw new Error(imported.errors.join('；') || '项目包导入失败');
          }
          const version = imported.project.versions.find((v) => v.version === imported.project!.currentVersion)
            ?? imported.project.versions.at(-1);
          if (!version) throw new Error('项目文件缺少活动版本');
          hooks.applyConfig(version.config, `桌面打开：${payload.name}`);
          hooks.onStatus?.(`已打开项目：${imported.project.name}`);
        } else {
          const parsed: unknown = JSON.parse(payload.text);
          const check = validateConfig(parsed);
          if (!check.ok || !check.config) throw new Error(`配置无效：${check.errors.join('；')}`);
          hooks.applyConfig(check.config, `桌面打开：${payload.name}`);
          hooks.onStatus?.(`已打开配置：${payload.name}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        hooks.onError?.(`打开 ${payload.name} 失败：${msg}`);
      }
    })();
  });
  const offSave = bridge.onSaveRequest(() => {
    void (async () => {
      try {
        const { name, data } = await hooks.getProjectForExport();
        await bridge.saveProject({ name: `${name}.nbs-project`, content: encodeBase64(data), binary: true });
        hooks.onStatus?.(`已保存项目：${name}`);
      } catch (err) {
        hooks.onError?.(`保存项目失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        bridge.notifySaved();
      }
    })();
  });
  return () => { offOpen(); offSave(); };
}

/** 生成当前配置的默认项目导出数据（供桌面保存使用）。 */
export async function defaultProjectExport(config: unknown, name: string): Promise<{ name: string; data: Uint8Array }> {
  const check = validateConfig(config);
  if (!check.ok || !check.config) throw new Error(`当前配置无效：${check.errors.join('；')}`);
  const project = await createProject({
    name,
    config: check.config,
    author: '本地研究者',
    description: '由桌面版保存的项目',
    note: '桌面保存',
  });
  return { name, data: await exportProjectZip(project) };
}
