/**
 * 一、科研工作区 UI：项目列表 / 当前项目 / 自动保存 / 版本历史 / Run Manifest / 导入导出备份。
 */

import { downloadBlob } from '../core/config/serialize';
import type { SimulationConfig } from '../core/types';
import { manifestToJSON, type RunManifest } from '../workspace/manifest';
import {
  activeConfig,
  attachRunManifest,
  createProject,
  diffConfigs,
  exportProjectZip,
  importProjectZip,
  restoreProjectVersion,
  saveProjectVersion,
  WorkspaceStore,
  type ResearchProject,
} from '../workspace/project';
import { executeReproducibleRun } from '../workspace/repro';
import { el, clear } from './widgets';
import { createWorkbenchOverlay } from './workbench-overlay';

export interface WorkspacePanelCallbacks {
  getCurrentConfig: () => SimulationConfig;
  applyConfig: (cfg: SimulationConfig, label: string) => void;
  toast: (msg: string, level?: 'info' | 'warn' | 'critical' | 'ok') => void;
}

export class WorkspacePanel {
  private overlay = createWorkbenchOverlay('wb-workspace', '科研工作区', '项目版本 · 不可变 Run Manifest · 可复现运行 · .nbs-project 导入导出');
  private store: WorkspaceStore;
  private selectedId: string | null = null;
  private tab: 'overview' | 'versions' | 'runs' = 'overview';
  private autosaveTimer = 0;
  private dirty = false;
  private lastConfig: SimulationConfig | null = null;

  constructor(private cb: WorkspacePanelCallbacks) {
    this.store = new WorkspaceStore(
      typeof localStorage !== 'undefined' ? localStorage : null,
    );
    const first = this.store.list()[0];
    if (first) this.selectedId = first.id;
    this.render();
  }

  /** 供插件上下文读取当前科研项目。 */
  getCurrentProject(): unknown { return this.current(); }

  show(): void {
    this.render();
    this.overlay.show();
  }

  hide(): void {
    this.overlay.hide();
  }

  /** App 配置变更时通知：显示未保存状态，并按项目设置自动保存。 */
  noteConfigChange(config: SimulationConfig): void {
    this.lastConfig = config;
    const project = this.current();
    if (!project) return;
    const h = hashOfConfigSync(config);
    const active = project.versions.find((v) => v.version === project.currentVersion);
    this.dirty = !!active && h !== active.config_hash;
    if (this.dirty) this.overlay.setStatus('当前项目存在未保存修改', 'warn');
    if (project.autosave && this.dirty) {
      window.clearTimeout(this.autosaveTimer);
      this.autosaveTimer = window.setTimeout(() => {
        void this.saveVersion('自动保存');
      }, 1500);
    }
  }

  private current(): ResearchProject | null {
    return this.selectedId ? this.store.get(this.selectedId) : null;
  }

  private select(id: string): void {
    this.selectedId = id;
    this.dirty = false;
    this.render();
  }

  private async saveVersion(note = ''): Promise<void> {
    const project = this.current();
    if (!project) return;
    const cfg = this.lastConfig ?? this.cb.getCurrentConfig();
    try {
      const updated = await saveProjectVersion(project, cfg, note);
      this.store.save(updated);
      this.dirty = false;
      this.overlay.setStatus(`已保存：${updated.name} · v${updated.currentVersion}`, 'ok');
      this.render();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.overlay.setStatus(`保存失败：${msg}`, 'error');
      this.cb.toast(`项目保存失败：${msg}`, 'critical');
    }
  }

  private render(): void {
    const root = this.overlay.body;
    clear(root);
    const grid = el('div', 'wb-grid');
    const left = el('div', 'wb-col');
    const right = el('div', 'wb-col');

    // 左侧：项目列表 + 新建/导入
    const actions = el('div', 'wb-row');
    const createBtn = el('button', 'btn btn--primary', '+ 新建项目') as HTMLButtonElement;
    createBtn.type = 'button';
    createBtn.addEventListener('click', () => void this.createNew());
    const importBtn = el('button', 'btn', '导入 .nbs-project') as HTMLButtonElement;
    importBtn.type = 'button';
    importBtn.id = 'wb-import-project';
    const fileInput = el('input') as HTMLInputElement;
    fileInput.type = 'file';
    fileInput.accept = '.nbs-project,.zip';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void this.importFile(f);
      fileInput.value = '';
    });
    importBtn.addEventListener('click', () => fileInput.click());
    actions.append(createBtn, importBtn, fileInput);
    left.append(actions);

    const list = el('div', 'wb-list');
    list.id = 'wb-project-list';
    const projects = this.store.list();
    if (!projects.length) {
      list.append(el('div', 'wb-muted', '暂无项目。点击「新建项目」或导入 .nbs-project。'));
    }
    for (const p of projects) {
      const item = el('button', `wb-item${p.id === this.selectedId ? ' active' : ''}`);
      item.type = 'button';
      item.dataset.projectId = p.id;
      item.append(
        el('span', 'wb-item-title', `${p.name} · v${p.currentVersion}`),
        el('span', 'wb-item-meta', `${p.author} · ${p.runs.length} 次运行 · ${p.updatedAt.slice(0, 16).replace('T', ' ')}`),
      );
      item.addEventListener('click', () => this.select(p.id));
      list.append(item);
    }
    left.append(list);

    // 右侧：当前项目详情
    const project = this.current();
    if (!project) {
      right.append(el('div', 'wb-muted', '选择一个项目，或从当前模拟新建项目。'));
      grid.append(left, right);
      root.append(grid);
      return;
    }

    const head = el('div', 'wb-row');
    head.append(el('strong', '', project.name));
    head.append(el('span', 'wb-badge', `v${project.currentVersion}`));
    if (this.dirty) head.append(el('span', 'wb-badge', '未保存修改'));
    const saveBtn = el('button', 'btn btn--primary', '手动保存') as HTMLButtonElement;
    saveBtn.type = 'button';
    saveBtn.id = 'wb-save-version';
    saveBtn.addEventListener('click', () => void this.saveVersion('手动保存'));
    const exportBtn = el('button', 'btn', '导出 ZIP') as HTMLButtonElement;
    exportBtn.type = 'button';
    exportBtn.addEventListener('click', () => void this.exportZip());
    const backupBtn = el('button', 'btn', '备份') as HTMLButtonElement;
    backupBtn.type = 'button';
    backupBtn.addEventListener('click', () => void this.exportZip(true));
    const dupBtn = el('button', 'btn', '复制') as HTMLButtonElement;
    dupBtn.type = 'button';
    dupBtn.addEventListener('click', () => {
      const copy = this.store.duplicate(project.id);
      this.selectedId = copy.id;
      this.render();
    });
    const renameBtn = el('button', 'btn', '重命名') as HTMLButtonElement;
    renameBtn.type = 'button';
    renameBtn.addEventListener('click', () => {
      const name = window.prompt('新的项目名称', project.name);
      if (!name?.trim()) return;
      const updated: ResearchProject = { ...project, name: name.trim(), updatedAt: new Date().toISOString() };
      this.store.save(updated);
      this.render();
    });
    const delBtn = el('button', 'btn', '删除') as HTMLButtonElement;
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => {
      if (!window.confirm(`确认删除项目「${project.name}」？建议先导出备份。`)) return;
      this.store.remove(project.id);
      this.selectedId = this.store.list()[0]?.id ?? null;
      this.render();
    });
    head.append(saveBtn, exportBtn, backupBtn, dupBtn, renameBtn, delBtn);
    right.append(head);

    const metaRow = el('div', 'wb-row');
    const nameInput = el('input', 'wb-input') as HTMLInputElement;
    nameInput.value = project.name;
    nameInput.placeholder = '项目名称';
    const descInput = el('input', 'wb-input') as HTMLInputElement;
    descInput.value = project.description;
    descInput.placeholder = '描述';
    const tagsInput = el('input', 'wb-input') as HTMLInputElement;
    tagsInput.value = project.tags.join(', ');
    tagsInput.placeholder = '标签（逗号分隔）';
    const autoLabel = el('label', 'wb-label');
    autoLabel.append('自动保存');
    const autoCheck = el('input') as HTMLInputElement;
    autoCheck.type = 'checkbox';
    autoCheck.checked = project.autosave;
    autoCheck.addEventListener('change', () => {
      this.store.save({ ...project, autosave: autoCheck.checked });
    });
    autoLabel.append(autoCheck);
    const applyMeta = el('button', 'btn', '更新元数据') as HTMLButtonElement;
    applyMeta.type = 'button';
    applyMeta.addEventListener('click', () => {
      this.store.save({
        ...project,
        name: nameInput.value.trim() || project.name,
        description: descInput.value.trim(),
        tags: tagsInput.value.split(',').map((s) => s.trim()).filter(Boolean),
        updatedAt: new Date().toISOString(),
      });
      this.render();
    });
    metaRow.append(nameInput, descInput, tagsInput, autoLabel, applyMeta);
    right.append(metaRow);

    const tabs = el('div', 'wb-tabs');
    for (const [key, label] of [['overview', '当前项目'], ['versions', '版本历史'], ['runs', 'Run Manifest']] as const) {
      const btn = el('button', `btn${this.tab === key ? ' active' : ''}`, label) as HTMLButtonElement;
      btn.type = 'button';
      btn.addEventListener('click', () => { this.tab = key; this.render(); });
      tabs.append(btn);
    }
    right.append(tabs);

    if (this.tab === 'overview') this.renderOverview(right, project);
    else if (this.tab === 'versions') this.renderVersions(right, project);
    else this.renderRuns(right, project);

    grid.append(left, right);
    root.append(grid);
  }

  private renderOverview(root: HTMLElement, project: ResearchProject): void {
    const cfg = activeConfig(project);
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '当前场景与运行状态'));
    const table = el('table', 'wb-table');
    const rows: Array<[string, string]> = [
      ['项目 ID', project.id],
      ['作者', project.author],
      ['当前版本', `v${project.currentVersion}`],
      ['维度 / 引擎', `${cfg.physics.dimensions}D · ${cfg.physics.engine} · ${cfg.physics.integrator}`],
      ['时间步 / 软化', `${cfg.physics.dt} / ${cfg.physics.softening}`],
      ['随机种子', String(cfg.init.seed)],
      ['天体数', String(cfg.bodies?.length ?? cfg.init.count)],
      ['自动保存', project.autosave ? '开启（1.5 s 防抖）' : '关闭'],
      ['未保存修改', this.dirty ? '是' : '否'],
      ['版本数 / 运行数', `${project.versions.length} / ${project.runs.length}`],
    ];
    for (const [k, v] of rows) {
      const tr = el('tr');
      tr.append(el('th', '', k), el('td', 'wb-mono', v));
      table.append(tr);
    }
    card.append(table);
    const loadBtn = el('button', 'btn', '载入当前项目场景到模拟器') as HTMLButtonElement;
    loadBtn.type = 'button';
    loadBtn.addEventListener('click', () => {
      this.cb.applyConfig(JSON.parse(JSON.stringify(cfg)) as SimulationConfig, `项目 ${project.name} v${project.currentVersion}`);
      this.cb.toast(`已载入「${project.name}」v${project.currentVersion}`, 'ok');
    });
    card.append(loadBtn);
    root.append(card);
  }

  private renderVersions(root: HTMLElement, project: ResearchProject): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '版本历史与配置差异'));
    const noteInput = el('input', 'wb-input') as HTMLInputElement;
    noteInput.placeholder = '版本备注（保存时写入）';
    const saveBtn = el('button', 'btn btn--primary', '保存当前配置为新版本') as HTMLButtonElement;
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', () => void this.saveVersion(noteInput.value));
    const row = el('div', 'wb-row');
    row.append(noteInput, saveBtn);
    card.append(row);

    const table = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['版本', '备注', '时间', 'config_hash', '操作']) th.append(el('th', '', h));
    table.append(th);
    for (const v of project.versions) {
      const tr = el('tr');
      tr.append(
        el('td', '', `v${v.version}${v.version === project.currentVersion ? ' (当前)' : ''}`),
        el('td', '', v.note),
        el('td', '', v.createdAt.slice(0, 19).replace('T', ' ')),
        el('td', 'wb-mono', v.config_hash.slice(0, 12)),
      );
      const ops = el('td');
      const restore = el('button', 'btn', '恢复') as HTMLButtonElement;
      restore.type = 'button';
      restore.addEventListener('click', () => {
        const next = restoreProjectVersion(project, v.version);
        this.store.save(next);
        this.cb.applyConfig(JSON.parse(JSON.stringify(activeConfig(next))) as SimulationConfig, `恢复 v${v.version}`);
        this.cb.toast(`已恢复 v${v.version} 并生成 v${next.currentVersion}`, 'ok');
        this.render();
      });
      const diff = el('button', 'btn', '对比当前') as HTMLButtonElement;
      diff.type = 'button';
      diff.addEventListener('click', () => {
        const cur = activeConfig(project);
        const changes = diffConfigs(v.config, cur);
        this.overlay.setStatus(
          changes.length ? `v${v.version} → 当前：${changes.length} 处差异，例如 ${changes.slice(0, 3).map((c) => c.path).join(', ')}` : `v${v.version} 与当前配置一致`,
          changes.length ? 'warn' : 'ok',
        );
      });
      ops.append(restore, diff);
      tr.append(ops);
      table.append(tr);
    }
    card.append(table);
    root.append(card);
  }

  private renderRuns(root: HTMLElement, project: ResearchProject): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', 'Run Manifest 列表（不可变）'));
    const runBtn = el('button', 'btn btn--primary', '运行一次并生成 Manifest') as HTMLButtonElement;
    runBtn.type = 'button';
    runBtn.id = 'wb-run-manifest';
    runBtn.addEventListener('click', () => void this.runOnce(project));
    card.append(runBtn);
    if (!project.runs.length) card.append(el('div', 'wb-muted', '尚无运行记录。'));
    const table = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['run_id', '状态', '版本', '种子', 'result_hash', '操作']) th.append(el('th', '', h));
    table.append(th);
    for (const m of project.runs) {
      const tr = el('tr');
      tr.append(
        el('td', 'wb-mono', m.run_id),
        el('td', '', m.status),
        el('td', '', `app ${m.app_version} / ${m.worker_version}`),
        el('td', '', String(m.random_seed)),
        el('td', 'wb-mono', m.result_hash.slice(0, 12) || '—'),
      );
      const ops = el('td');
      const exportJson = el('button', 'btn', '导出 JSON') as HTMLButtonElement;
      exportJson.type = 'button';
      exportJson.addEventListener('click', () => downloadBlob(`${m.run_id}.json`, manifestToJSON(m)));
      const rerun = el('button', 'btn', '重新运行') as HTMLButtonElement;
      rerun.type = 'button';
      rerun.addEventListener('click', () => void this.reproduce(project, m));
      ops.append(exportJson, rerun);
      tr.append(ops);
      table.append(tr);
    }
    card.append(table);
    root.append(card);
  }

  private async createNew(): Promise<void> {
    try {
      const project = await createProject({
        name: `科研项目 ${new Date().toLocaleTimeString('zh-CN')}`,
        author: this.cb.getCurrentConfig().meta?.name ?? '本地研究者',
        config: this.cb.getCurrentConfig(),
      });
      this.store.save(project);
      this.selectedId = project.id;
      this.tab = 'overview';
      this.overlay.setStatus(`已创建项目 ${project.name} (v1)`, 'ok');
      this.render();
    } catch (err) {
      this.overlay.setStatus(`创建失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  private async exportZip(backup = false): Promise<void> {
    const project = this.current();
    if (!project) return;
    try {
      const bytes = await exportProjectZip(project);
      const name = backup ? `${project.name}-backup-${Date.now()}.nbs-project` : `${project.name}.nbs-project`;
      downloadBlob(name, bytes, 'application/zip');
      this.overlay.setStatus(`已导出 ${name}（${(bytes.length / 1024).toFixed(1)} KB）`, 'ok');
    } catch (err) {
      this.overlay.setStatus(`导出失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  private async importFile(file: File): Promise<void> {
    if (file.size > 64 * 1024 * 1024) {
      this.overlay.setStatus('导入失败：文件超过 64 MB 上限', 'error');
      return;
    }
    const res = await importProjectZip(new Uint8Array(await file.arrayBuffer()));
    if (!res.ok || !res.project) {
      const msg = `导入失败：${res.errors.slice(0, 4).join('；')}`;
      this.overlay.setStatus(msg, 'error');
      this.cb.toast(msg, 'critical');
      return;
    }
    this.store.save(res.project);
    this.selectedId = res.project.id;
    this.overlay.setStatus(`导入成功：${res.project.name} · v${res.project.currentVersion} · ${res.project.runs.length} 条 Manifest`, 'ok');
    this.render();
  }

  private async runOnce(project: ResearchProject, baseline?: RunManifest): Promise<void> {
    this.overlay.setStatus('正在执行确定性运行…');
    let cfg: SimulationConfig;
    try {
      cfg = baseline ? activeConfigForRun(project, baseline) : activeConfig(project);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.overlay.setStatus(`无法运行：${msg}`, 'error');
      this.cb.toast(msg, 'critical');
      return;
    }
    const outcome = await executeReproducibleRun(cfg, {
      project_id: project.id,
      project_version: baseline?.project_version ?? project.currentVersion,
      steps: 64,
      manifest: baseline,
    });
    if (baseline) {
      this.overlay.setStatus(
        outcome.ok
          ? `复现成功：result_hash 一致（${outcome.manifest?.result_hash.slice(0, 12)}…）${outcome.warnings.length ? ` · 警告：${outcome.warnings[0]}` : ''}`
          : `复现失败：${outcome.errors.join('；')}`,
        outcome.ok ? 'ok' : 'error',
      );
      this.cb.toast(outcome.ok ? '复现成功：结果哈希一致' : `复现失败：${outcome.errors[0]}`, outcome.ok ? 'ok' : 'critical');
    } else if (outcome.manifest) {
      const next = attachRunManifest(project, outcome.manifest);
      this.store.save(next);
      this.overlay.setStatus(
        `运行完成：${outcome.manifest.run_id} · ${outcome.manifest.status} · ${outcome.manifest.result_hash.slice(0, 12)}…`,
        outcome.manifest.status === 'success' ? 'ok' : 'error',
      );
    }
    this.render();
  }

  private async reproduce(project: ResearchProject, manifest: RunManifest): Promise<void> {
    await this.runOnce(project, manifest);
  }
}

/** 以 Manifest 记录的 config_hash 匹配项目版本；找不到时明确报错。 */
function activeConfigForRun(project: ResearchProject, manifest: RunManifest): SimulationConfig {
  const v = project.versions.find((x) => x.config_hash === manifest.config_hash);
  if (!v) throw new Error(`项目缺少与 Manifest config_hash ${manifest.config_hash.slice(0, 12)} 对应的版本，无法复现`);
  return v.config;
}

/** 同步哈希（用于自动保存脏检查，优先 Web Crypto）。 */
function hashOfConfigSync(cfg: SimulationConfig): string {
  return JSON.stringify({
    dimensions: cfg.dimensions,
    physics: cfg.physics,
    init: cfg.init,
    stellar: cfg.stellar ?? null,
    bodies: cfg.bodies ?? null,
  });
}
