/**
 * 六、插件管理 UI：列表、详情、权限授权、启停卸载、安装、配置、日志与更新检查。
 */

import { createPluginPackage } from '../plugins/package';
import { PluginManager } from '../plugins/manager';
import type { PluginKernelConfig } from '../plugins/physics-bridge';
import { consentRequired } from '../plugins/permissions';
import {
  CONSENT_REQUIRED, PLUGIN_API_VERSION,
  type PluginLogEntry, type PluginManifest, type PluginPermission, type PluginRecord,
} from '../plugins/types';
import { createWorkbenchOverlay, type WorkbenchOverlay } from './workbench-overlay';
import { clear, el } from './widgets';

const KERNEL_FLAG_KEY = 'nbody.plugins.kernel-enabled';

export interface PluginsPanelCallbacks {
  getProject?: () => unknown;
  getScene?: () => unknown;
  getRunState?: () => unknown;
  getSelectedBody?: () => unknown;
  onNotify?: (message: string, level: 'info' | 'warn' | 'error', pluginId: string) => void;
  /** 受控内核注入回调：null 表示恢复内置物理内核。 */
  onKernelChange?: (config: PluginKernelConfig | null) => void;
  appVersion?: string;
}

export class PluginsPanel {
  readonly overlay: WorkbenchOverlay;
  readonly manager: PluginManager;
  private selectedId: string | null = null;
  private tab: 'list' | 'logs' | 'install' | 'kernel' = 'list';
  private kernelEnabled = false;
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly content: HTMLElement;

  constructor(private readonly cb: PluginsPanelCallbacks = {}, manager?: PluginManager) {
    this.manager = manager ?? new PluginManager({
      appVersion: cb.appVersion ?? '4.2.0',
      apiVersion: PLUGIN_API_VERSION,
      getProject: cb.getProject,
      getScene: cb.getScene,
      getRunState: cb.getRunState,
      getSelectedBody: cb.getSelectedBody,
      onNotify: cb.onNotify,
    });
    this.overlay = createWorkbenchOverlay('wb-plugins', '插件 SDK 与插件管理',
      'Worker 沙箱隔离 · 显式权限授权 · 清单与包校验 · 生命周期管理');
    const nav = el('div', 'wb-tabs');
    for (const [key, label] of [['list', '已安装插件'], ['kernel', '物理内核'], ['install', '安装插件'], ['logs', '插件日志']] as const) {
      const b = el('button', '', label) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => { this.tab = key; this.render(); });
      nav.append(b);
      this.tabs.push(b);
    }
    this.content = el('div', 'wb-content');
    this.overlay.body.append(nav, this.content);
    try { this.kernelEnabled = localStorage.getItem(KERNEL_FLAG_KEY) === '1'; } catch { /* 忽略存储不可用 */ }
    void this.manager.restore().then(() => { this.syncKernel(); this.render(); });
  }

  show(): void {
    this.overlay.show();
    this.render();
  }

  hide(): void { this.overlay.hide(); }

  private render(): void {
    for (let i = 0; i < this.tabs.length; i++) {
      this.tabs[i].classList.toggle('active', (['list', 'kernel', 'install', 'logs'] as const)[i] === this.tab);
    }
    clear(this.content);
    if (this.tab === 'list') this.renderList();
    else if (this.tab === 'kernel') this.renderKernel();
    else if (this.tab === 'install') this.renderInstall();
    else this.renderLogs();
  }

  /** 同步已启用插件注册的物理内核到主物理 Worker。 */
  private syncKernel(): void {
    if (!this.cb.onKernelChange) return;
    const { config, warnings } = this.manager.getKernelConfig();
    this.cb.onKernelChange(this.kernelEnabled ? config : null);
    for (const w of warnings) this.overlay.setStatus(w, 'warn');
  }

  private renderKernel(): void {
    const { config, warnings } = this.manager.getKernelConfig();
    const toggle = el('label', 'wb-check');
    const input = el('input') as HTMLInputElement;
    input.type = 'checkbox';
    input.checked = this.kernelEnabled;
    input.addEventListener('change', () => {
      this.kernelEnabled = input.checked;
      try { localStorage.setItem(KERNEL_FLAG_KEY, input.checked ? '1' : '0'); } catch { /* 忽略存储不可用 */ }
      this.syncKernel();
      this.overlay.setStatus(
        this.kernelEnabled
          ? (config ? `已接入插件内核：${config.source}` : '尚无已启用插件注册物理内核，当前仍使用内置内核')
          : '已恢复内置物理内核',
        this.kernelEnabled && !config ? 'warn' : 'ok',
      );
      this.render();
    });
    toggle.append(input, el('span', '', '启用插件物理内核（受控注入主物理 Worker）'));
    this.content.append(el('div', 'wb-card', '插件只能通过 register("force-model" | "solver", name, spec) 声明受限力核与积分器覆盖；表达式经白名单解析，不使用 eval，超过 maxBodies 自动回退内置直接求和。'), toggle);
    if (config) {
      this.content.append(el('div', 'wb-subtitle', '当前可用内核'));
      this.content.append(el('div', 'wb-muted', `来源：${config.source}`));
      this.content.append(el('div', 'wb-muted', config.force
        ? `力核：${config.force.kernel}${config.force.kernel === 'custom' ? ` · ${config.force.expression}` : ''} · maxBodies=${config.force.maxBodies ?? 64}`
        : '力核：内置'));
      this.content.append(el('div', 'wb-muted', `积分器：${config.integrator ?? '随用户配置'}`));
    } else {
      this.content.append(el('div', 'wb-muted', '当前无已启用插件声明物理内核。可安装并启用 examples/plugins/custom-solver 示例。'));
    }
    for (const w of warnings) this.content.append(el('div', 'wb-error', w));
  }

  private renderList(): void {
    const records = this.manager.list();
    const bar = el('div', 'wb-row');
    const refresh = el('button', 'btn', '刷新列表') as HTMLButtonElement;
    refresh.type = 'button';
    refresh.addEventListener('click', () => this.render());
    const check = el('button', 'btn', '检查更新') as HTMLButtonElement;
    check.type = 'button';
    check.addEventListener('click', () => {
      const updates = this.manager.checkUpdates([]);
      this.overlay.setStatus(updates.length ? `发现 ${updates.length} 个可更新插件（请导入新版包）` : '当前无可用更新', 'ok');
    });
    bar.append(refresh, check, el('span', 'wb-muted', `共 ${records.length} 个插件`));
    this.content.append(bar);

    if (!records.length) {
      this.content.append(el('div', 'wb-card', '尚未安装插件。可在「安装插件」页导入 .nbs-plugin 包或粘贴清单与代码。'));
      return;
    }

    const layout = el('div', 'wb-split');
    const list = el('div', 'wb-list');
    for (const r of records) {
      const row = el('button', 'wb-list-item');
      row.type = 'button';
      row.classList.toggle('active', r.manifest.id === this.selectedId);
      row.append(el('div', '', `${r.manifest.name} · v${r.manifest.version}`),
        el('div', 'wb-muted', `${r.status} · ${r.manifest.id}`));
      row.addEventListener('click', () => { this.selectedId = r.manifest.id; this.render(); });
      list.append(row);
    }
    layout.append(list, el('div', 'wb-detail'));
    const detail = layout.lastElementChild as HTMLElement;
    const selected = records.find((r) => r.manifest.id === this.selectedId) ?? records[0];
    this.selectedId = selected.manifest.id;
    this.renderDetail(detail, selected);
    this.content.append(layout);
  }

  private renderDetail(box: HTMLElement, r: PluginRecord): void {
    const m = r.manifest;
    box.append(el('h3', '', `${m.name} v${m.version}`));
    box.append(el('div', 'wb-muted', `作者：${m.author} · ID：${m.id}`));
    box.append(el('p', '', m.description));
    box.append(el('div', 'wb-muted', `API ${m.apiVersion} · App ${m.appVersion} · 入口 ${m.entry}`));
    box.append(el('div', 'wb-muted', `能力：${m.capabilities.join(', ') || '无'} · 状态：${r.status}`));
    if (r.lastError) box.append(el('div', 'wb-error', `最近错误：${r.lastError}`));

    const actions = el('div', 'wb-row');
    const toggle = el('button', 'btn', r.enabled ? '停用' : '启用') as HTMLButtonElement;
    toggle.type = 'button';
    toggle.addEventListener('click', () => void this.run(async () => {
      if (r.enabled) await this.manager.disable(m.id);
      else await this.manager.enable(m.id);
      this.syncKernel();
      this.overlay.setStatus(`${m.name} 已${r.enabled ? '停用' : '启用'}`, 'ok');
    }));
    const uninstall = el('button', 'btn', '卸载') as HTMLButtonElement;
    uninstall.type = 'button';
    uninstall.addEventListener('click', () => void this.run(async () => {
      await this.manager.uninstall(m.id);
      this.syncKernel();
      this.selectedId = null;
      this.overlay.setStatus(`已卸载 ${m.name}`, 'ok');
    }));
    const exportCfg = el('button', 'btn', '导出配置') as HTMLButtonElement;
    exportCfg.type = 'button';
    exportCfg.addEventListener('click', () => {
      const text = this.manager.exportConfig(m.id);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${m.id}.plugin-config.json`;
      a.click(); URL.revokeObjectURL(url);
    });
    const exportPkg = el('button', 'btn', '导出插件包') as HTMLButtonElement;
    exportPkg.type = 'button';
    exportPkg.addEventListener('click', () => void this.run(async () => {
      const data = await createPluginPackage(m, r.code, m.readme ?? '');
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url; a.download = `${m.id}-${m.version}.nbs-plugin`;
      a.click(); URL.revokeObjectURL(url);
    }));
    actions.append(toggle, uninstall, exportCfg, exportPkg);
    box.append(actions);

    const consent = consentRequired(m.permissions);
    if (consent.length) {
      box.append(el('div', 'wb-subtitle', '高风险权限授权（需用户显式同意）'));
      for (const p of consent) {
        const label = el('label', 'wb-check');
        const input = el('input') as HTMLInputElement;
        input.type = 'checkbox';
        input.checked = r.grantedPermissions.includes(p);
        input.addEventListener('change', () => {
          const next = input.checked
            ? [...r.grantedPermissions, p]
            : r.grantedPermissions.filter((x) => x !== p);
          try {
            this.manager.grantPermissions(m.id, next);
            this.overlay.setStatus(`权限 ${p} 已${input.checked ? '授权' : '撤销'}`, 'ok');
          } catch (err) { this.overlay.setStatus(String(err), 'error'); }
        });
        label.append(input, el('span', '', `${p} · ${CONSENT_REQUIRED.includes(p) ? '需谨慎授权' : ''}`));
        box.append(label);
      }
    }
    box.append(el('div', 'wb-muted', `已授权：${r.grantedPermissions.join(', ') || '无'}`));

    const reg = Object.entries(r.registered).filter(([, v]) => v.length);
    box.append(el('div', 'wb-subtitle', '已注册能力'));
    box.append(el('div', 'wb-muted', reg.length ? reg.map(([k, v]) => `${k}: ${v.join('/')}`).join('；') : '无'));

    const cfg = el('textarea', 'wb-textarea') as HTMLTextAreaElement;
    cfg.value = JSON.stringify(r.config, null, 2);
    cfg.rows = 4;
    const saveCfg = el('button', 'btn', '保存插件配置') as HTMLButtonElement;
    saveCfg.type = 'button';
    saveCfg.addEventListener('click', () => {
      try {
        const parsed: unknown = JSON.parse(cfg.value);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('配置必须为 JSON 对象');
        this.manager.importConfig(m.id, JSON.stringify({ schema: 'nbody-plugin-config/v1', id: m.id, config: parsed, state: r.state }));
        this.overlay.setStatus('插件配置已保存', 'ok');
      } catch (err) { this.overlay.setStatus(`配置保存失败：${String(err)}`, 'error'); }
    });
    box.append(el('div', 'wb-subtitle', '插件配置'), cfg, saveCfg);
  }

  private renderInstall(): void {
    const file = el('input') as HTMLInputElement;
    file.type = 'file';
    file.accept = '.nbs-plugin,.zip';
    const installBtn = el('button', 'btn', '安装插件包') as HTMLButtonElement;
    installBtn.type = 'button';
    installBtn.addEventListener('click', () => void this.run(async () => {
      const f = file.files?.[0];
      if (!f) return this.overlay.setStatus('请先选择 .nbs-plugin 插件包', 'warn');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const rec = await this.manager.installPackage(bytes);
      this.selectedId = rec.manifest.id;
      this.tab = 'list';
      this.overlay.setStatus(`已安装 ${rec.manifest.name}（高风险权限需手动授权后启用）`, 'ok');
    }));
    this.content.append(el('div', 'wb-card', '安装 .nbs-plugin 插件包'), file, installBtn);
    this.content.append(el('div', 'wb-subtitle', '或粘贴 manifest.json + 插件代码（plugin.mjs）'));
    const manifestText = el('textarea', 'wb-textarea') as HTMLTextAreaElement;
    manifestText.placeholder = '{"id":"...","name":"...","version":"1.0.0",...}';
    manifestText.rows = 6;
    const codeText = el('textarea', 'wb-textarea') as HTMLTextAreaElement;
    codeText.placeholder = 'registerPlugin({ activate(ctx) { ctx.notify("Hello"); } });';
    codeText.rows = 6;
    const rawBtn = el('button', 'btn', '安装源码插件') as HTMLButtonElement;
    rawBtn.type = 'button';
    rawBtn.addEventListener('click', () => void this.run(async () => {
      let raw: unknown;
      try { raw = JSON.parse(manifestText.value); }
      catch { throw new Error('manifest.json 不是合法 JSON'); }
      const rec = await this.manager.install(raw as PluginManifest, codeText.value);
      this.selectedId = rec.manifest.id;
      this.tab = 'list';
      this.overlay.setStatus(`已安装 ${rec.manifest.name}`, 'ok');
    }));
    this.content.append(manifestText, codeText, rawBtn);
  }

  private renderLogs(): void {
    const logs: PluginLogEntry[] = this.manager.getLogs();
    const clearBtn = el('button', 'btn', '清空日志') as HTMLButtonElement;
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      this.manager.clearLogs();
      this.render();
    });
    // 日志由管理器内部维护；提供导出以便故障排查。
    const exportBtn = el('button', 'btn', '导出日志') as HTMLButtonElement;
    exportBtn.type = 'button';
    exportBtn.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'nbody-plugin-logs.json';
      a.click(); URL.revokeObjectURL(url);
    });
    this.content.append(el('div', 'wb-row', `共 ${logs.length} 条`), clearBtn, exportBtn);
    const box = el('div', 'wb-log');
    for (const l of logs.slice(-200).reverse()) {
      box.append(el('div', `wb-log-line ${l.level}`, `[${l.at}] ${l.pluginId} · ${l.level} · ${l.message}`));
    }
    this.content.append(box);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    try { await fn(); this.render(); }
    catch (err) {
      this.overlay.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.render();
    }
  }
}
