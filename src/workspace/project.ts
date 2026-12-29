/**
 * 科研工作区：项目模型、版本历史、Run Manifest 归档、ZIP 导入导出与本地存储。
 * 项目文件（.nbs-project）是唯一真源，存储层仅作索引与缓存。
 */

import { validateConfig } from '../core/config/validate';
import type { SimulationConfig } from '../core/types';
import { hashObject, sha256Hex } from './hash';
import {
  APP_VERSION,
  WORKER_VERSION,
  createRunManifest,
  parseRunManifest,
  validateRunManifest,
  type RunManifest,
} from './manifest';
import { createZip, readZip, zipTextEntry, type ZipEntry } from './zip';

export const PROJECT_FORMAT = 'nbody-studio/project/v1';
export const PROJECT_FILE_VERSION = 1;

export interface ProjectAttachment {
  name: string;
  mime: string;
  /** UTF-8 文本内容（二进制附件请以 base64 文本存储并标注 mime）。 */
  content: string;
}

export interface ProjectVersion {
  version: number;
  createdAt: string;
  note: string;
  config: SimulationConfig;
  scene_hash: string;
  config_hash: string;
}

export interface ResearchProject {
  schema: typeof PROJECT_FORMAT;
  file_version: number;
  id: string;
  name: string;
  author: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  currentVersion: number;
  versions: ProjectVersion[];
  runs: RunManifest[];
  attachments: ProjectAttachment[];
  notes: string;
  autosave: boolean;
}

export interface ProjectCreateInput {
  name: string;
  author?: string;
  description?: string;
  tags?: string[];
  config: SimulationConfig;
  note?: string;
}

export interface ConfigDiff {
  path: string;
  before: unknown;
  after: unknown;
}

/** 比较两个配置对象的差异（路径级）。 */
export function diffConfigs(a: SimulationConfig, b: SimulationConfig): ConfigDiff[] {
  const out: ConfigDiff[] = [];
  const walk = (x: unknown, y: unknown, path: string): void => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
      const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)]);
      for (const k of keys) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
      return;
    }
    out.push({ path, before: x ?? null, after: y ?? null });
  };
  walk(a, b, '');
  return out;
}

export function activeConfig(project: ResearchProject): SimulationConfig {
  const v = project.versions.find((x) => x.version === project.currentVersion) ?? project.versions.at(-1);
  if (!v) throw new Error(`项目 ${project.id} 没有任何版本记录`);
  return v.config;
}

/** 创建新项目（版本号从 1 开始）。 */
export async function createProject(input: ProjectCreateInput): Promise<ResearchProject> {
  const parsed = validateConfig(input.config);
  if (!parsed.ok || !parsed.config) {
    throw new Error(`项目初始配置无效：${parsed.errors.join('；')}`);
  }
  const cfg = parsed.config;
  const now = new Date().toISOString();
  const id = `proj-${(await sha256Hex(`${now}-${input.name}-${Math.random()}`)).slice(0, 12)}`;
  const scene_hash = await hashObject({ bodies: cfg.bodies ?? null, init: cfg.init, dimensions: cfg.dimensions });
  const config_hash = await hashObject({ physics: cfg.physics, init: cfg.init, stellar: cfg.stellar ?? null, bodies: cfg.bodies ?? null });
  return {
    schema: PROJECT_FORMAT,
    file_version: PROJECT_FILE_VERSION,
    id,
    name: input.name.trim() || '未命名项目',
    author: input.author?.trim() || '本地研究者',
    description: input.description?.trim() || '',
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now,
    currentVersion: 1,
    versions: [{ version: 1, createdAt: now, note: input.note || '初始版本', config: cfg, scene_hash, config_hash }],
    runs: [],
    attachments: [],
    notes: '',
    autosave: true,
  };
}

/** 保存新版本；配置与旧版本相同则拒绝生成无意义版本。 */
export async function saveProjectVersion(
  project: ResearchProject,
  config: SimulationConfig,
  note = '',
): Promise<ResearchProject> {
  const parsed = validateConfig(config);
  if (!parsed.ok || !parsed.config) throw new Error(`保存失败，配置无效：${parsed.errors.join('；')}`);
  const cfg = parsed.config;
  const last = project.versions.at(-1);
  const config_hash = await hashObject({ physics: cfg.physics, init: cfg.init, stellar: cfg.stellar ?? null, bodies: cfg.bodies ?? null });
  if (last && config_hash === last.config_hash) {
    return { ...project, updatedAt: new Date().toISOString() };
  }
  const version = (project.versions.at(-1)?.version ?? 0) + 1;
  const now = new Date().toISOString();
  const v: ProjectVersion = {
    version,
    createdAt: now,
    note: note.trim() || `版本 ${version}`,
    config: cfg,
    scene_hash: await hashObject({ bodies: cfg.bodies ?? null, init: cfg.init, dimensions: cfg.dimensions }),
    config_hash,
  };
  return {
    ...project,
    updatedAt: now,
    currentVersion: version,
    versions: [...project.versions, v],
  };
}

/** 恢复旧版本：生成一条新版本记录（不抹除历史）。 */
export function restoreProjectVersion(project: ResearchProject, version: number): ResearchProject {
  const target = project.versions.find((v) => v.version === version);
  if (!target) throw new Error(`项目 ${project.id} 不存在版本 ${version}`);
  const now = new Date().toISOString();
  const newVersion = (project.versions.at(-1)?.version ?? 0) + 1;
  const copy: ProjectVersion = {
    ...target,
    version: newVersion,
    createdAt: now,
    note: `恢复自版本 ${version}${target.note ? `（${target.note}）` : ''}`,
    config: JSON.parse(JSON.stringify(target.config)) as SimulationConfig,
  };
  return { ...project, updatedAt: now, currentVersion: newVersion, versions: [...project.versions, copy] };
}

/** 记录一次运行 Manifest（不可变）。 */
export function attachRunManifest(project: ResearchProject, manifest: RunManifest): ResearchProject {
  const checked = validateRunManifest(manifest);
  if (!checked.ok || !checked.manifest) throw new Error(`Run Manifest 无效：${checked.errors.join('；')}`);
  if (checked.manifest.project_id !== project.id) throw new Error('Run Manifest 的 project_id 与当前项目不一致');
  return {
    ...project,
    updatedAt: new Date().toISOString(),
    runs: [...project.runs, checked.manifest],
  };
}

/** 导出项目为 ZIP 字节流。 */
export async function exportProjectZip(project: ResearchProject): Promise<Uint8Array> {
  const cfg = activeConfig(project);
  const active = project.versions.find((v) => v.version === project.currentVersion) ?? project.versions.at(-1);
  const checksums: Record<string, string> = {};
  const add = (arr: ZipEntry[], name: string, text: string): void => {
    arr.push(zipTextEntry(name, text));
  };
  const entries: ZipEntry[] = [];
  const meta = {
    ...project,
    versions: project.versions.map((v) => ({
      version: v.version,
      createdAt: v.createdAt,
      note: v.note,
      scene_hash: v.scene_hash,
      config_hash: v.config_hash,
      configPath: `versions/v${v.version}.json`,
    })),
    runs: project.runs.map((r) => ({ run_id: r.run_id, path: `runs/${r.run_id}.json` })),
    attachments: project.attachments.map((a) => ({ name: a.name, mime: a.mime, path: `attachments/${a.name}` })),
  };
  add(entries, 'project.json', JSON.stringify(meta, null, 2));
  const placeholderHash = await sha256Hex(JSON.stringify({
    project_id: project.id,
    version: project.currentVersion,
    scene_hash: active?.scene_hash ?? '',
    config_hash: active?.config_hash ?? '',
    placeholder: true,
  }));
  add(entries, 'manifest.json', JSON.stringify(project.runs.at(-1) ?? await createRunManifest({
    project_id: project.id,
    project_version: project.currentVersion,
    config: cfg,
    result_hash: placeholderHash,
    status: 'stopped',
    error: '项目导出占位清单（尚无运行）',
  }), null, 2));
  add(entries, 'scene.json', JSON.stringify(cfg, null, 2));
  for (const v of project.versions) add(entries, `versions/v${v.version}.json`, JSON.stringify(v.config, null, 2));
  for (const r of project.runs) add(entries, `runs/${r.run_id}.json`, JSON.stringify(r, null, 2));
  for (const a of project.attachments) add(entries, `attachments/${a.name}`, a.content);
  const readme = [
    `N-Body Studio 科研项目包`,
    `项目：${project.name}`,
    `作者：${project.author}`,
    `ID：${project.id}`,
    `当前版本：${project.currentVersion}`,
    `应用版本：${APP_VERSION} / 内核：${WORKER_VERSION}`,
    `导出时间：${new Date().toISOString()}`,
    `说明：project.json 含元数据与索引；scene.json 为当前场景；versions/ 保存各版本配置；runs/ 保存不可变 Run Manifest；attachments/ 为附件；checksums.json 校验全部文件。`,
    `导入：在「科研工作区 → 导入项目」选择本 .nbs-project 文件。`,
  ].join('\n');
  add(entries, 'README.txt', readme);
  for (const e of entries) checksums[e.name] = await sha256Hex(e.data);
  add(entries, 'checksums.json', JSON.stringify(checksums, null, 2));
  return createZip(entries);
}

export interface ImportResult {
  ok: boolean;
  project: ResearchProject | null;
  errors: string[];
}

/** 校验并导入 .nbs-project ZIP；结构、版本、哈希、配置任一错误即明确报错。 */
export async function importProjectZip(data: Uint8Array): Promise<ImportResult> {
  let entries: ZipEntry[];
  try {
    entries = readZip(data);
  } catch (err) {
    return { ok: false, project: null, errors: [`项目包损坏：${err instanceof Error ? err.message : String(err)}`] };
  }
  const map = new Map(entries.map((e) => [e.name, e.data]));
  const errors: string[] = [];
  const required = ['project.json', 'manifest.json', 'scene.json', 'README.txt', 'checksums.json'];
  for (const name of required) if (!map.has(name)) errors.push(`缺少必需文件：${name}`);
  if (errors.length) return { ok: false, project: null, errors };

  const text = (name: string): string => new TextDecoder('utf-8', { fatal: true }).decode(map.get(name)!);
  let checksums: Record<string, string>;
  try {
    checksums = JSON.parse(text('checksums.json')) as Record<string, string>;
  } catch {
    return { ok: false, project: null, errors: ['checksums.json 不是合法 JSON'] };
  }
  for (const e of entries) {
    if (e.name === 'checksums.json') continue;
    const want = checksums[e.name];
    if (typeof want !== 'string') { errors.push(`checksums.json 缺少 ${e.name} 的校验值`); continue; }
    const got = await sha256Hex(e.data);
    if (got !== want) errors.push(`文件 ${e.name} 哈希不匹配（项目包已损坏或被篡改）`);
  }
  if (errors.length) return { ok: false, project: null, errors };

  let meta: Record<string, unknown>;
  let scene: SimulationConfig;
  try {
    meta = JSON.parse(text('project.json')) as Record<string, unknown>;
    scene = JSON.parse(text('scene.json')) as SimulationConfig;
  } catch (err) {
    return { ok: false, project: null, errors: [`project.json / scene.json JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
  }
  if (meta.schema !== PROJECT_FORMAT) errors.push(`不支持的项目 schema：${String(meta.schema)}`);
  if (meta.file_version !== PROJECT_FILE_VERSION) errors.push(`不支持的项目文件版本：${String(meta.file_version)}，期望 ${PROJECT_FILE_VERSION}`);
  const cfgCheck = validateConfig(scene);
  if (!cfgCheck.ok) errors.push(...cfgCheck.errors.map((e) => `scene.json：${e}`));
  if (errors.length) return { ok: false, project: null, errors };

  const versions: ProjectVersion[] = [];
  const vMetas = Array.isArray(meta.versions) ? meta.versions : [];
  for (const raw of vMetas) {
    if (!raw || typeof raw !== 'object') { errors.push('versions 索引包含非法条目'); continue; }
    const vm = raw as Record<string, unknown>;
    const path = String(vm.configPath ?? '');
    if (!map.has(path)) { errors.push(`版本配置文件缺失：${path}`); continue; }
    let vCfg: SimulationConfig;
    try { vCfg = JSON.parse(text(path)) as SimulationConfig; }
    catch { errors.push(`版本配置 JSON 损坏：${path}`); continue; }
    const vc = validateConfig(vCfg);
    if (!vc.ok) { errors.push(...vc.errors.map((e) => `${path}：${e}`)); continue; }
    versions.push({
      version: Number(vm.version),
      createdAt: String(vm.createdAt ?? ''),
      note: String(vm.note ?? ''),
      scene_hash: String(vm.scene_hash ?? ''),
      config_hash: String(vm.config_hash ?? ''),
      config: vc.config!,
    });
  }
  if (!versions.length) errors.push('项目不包含任何有效版本');

  const runs: RunManifest[] = [];
  const rMetas = Array.isArray(meta.runs) ? meta.runs : [];
  for (const raw of rMetas) {
    if (!raw || typeof raw !== 'object') { errors.push('runs 索引包含非法条目'); continue; }
    const path = String((raw as Record<string, unknown>).path ?? '');
    if (!map.has(path)) { errors.push(`运行清单文件缺失：${path}`); continue; }
    const parsed = parseRunManifest(text(path));
    if (!parsed.ok || !parsed.manifest) { errors.push(...parsed.errors.map((e) => `${path}：${e}`)); continue; }
    runs.push(parsed.manifest);
  }
  const manifestCheck = parseRunManifest(text('manifest.json'));
  if (!manifestCheck.ok) errors.push(...manifestCheck.errors.map((e) => `manifest.json：${e}`));

  const attachments: ProjectAttachment[] = [];
  for (const raw of (Array.isArray(meta.attachments) ? meta.attachments : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const am = raw as Record<string, unknown>;
    const path = String(am.path ?? '');
    if (!map.has(path)) { errors.push(`附件缺失：${path}`); continue; }
    attachments.push({ name: String(am.name ?? path), mime: String(am.mime ?? 'text/plain'), content: text(path) });
  }
  if (errors.length) return { ok: false, project: null, errors };

  versions.sort((a, b) => a.version - b.version);
  const project: ResearchProject = {
    schema: PROJECT_FORMAT,
    file_version: PROJECT_FILE_VERSION,
    id: String(meta.id ?? ''),
    name: String(meta.name ?? '导入项目'),
    author: String(meta.author ?? '未知'),
    description: String(meta.description ?? ''),
    tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
    createdAt: String(meta.createdAt ?? new Date().toISOString()),
    updatedAt: String(meta.updatedAt ?? new Date().toISOString()),
    currentVersion: Number(meta.currentVersion ?? versions.at(-1)!.version),
    versions,
    runs,
    attachments,
    notes: String(meta.notes ?? ''),
    autosave: meta.autosave !== false,
  };
  if (!project.id) errors.push('project.json 缺少 id');
  return { ok: errors.length === 0, project: errors.length ? null : project, errors };
}

const STORAGE_KEY = 'nbody.workspace.projects.v1';

/** 本地项目索引（浏览器 localStorage；桌面版由 SQLite 服务接管）。 */
export class WorkspaceStore {
  private projects = new Map<string, ResearchProject>();

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> | null = null) {
    if (storage) {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        try {
          const arr = JSON.parse(raw) as ResearchProject[];
          for (const p of arr) if (p?.id) this.projects.set(p.id, p);
        } catch {
          throw new Error('本地项目索引损坏（localStorage JSON 解析失败），请从 .nbs-project 文件恢复');
        }
      }
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify([...this.projects.values()]));
    } catch (err) {
      throw new Error(`本地项目索引写入失败（可能存储空间不足）：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  save(project: ResearchProject): void {
    this.projects.set(project.id, JSON.parse(JSON.stringify(project)) as ResearchProject);
    this.persist();
  }

  get(id: string): ResearchProject | null {
    return this.projects.get(id) ?? null;
  }

  list(): ResearchProject[] {
    return [...this.projects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  remove(id: string): boolean {
    const ok = this.projects.delete(id);
    if (ok) this.persist();
    return ok;
  }

  duplicate(id: string, newName?: string): ResearchProject {
    const src = this.get(id);
    if (!src) throw new Error(`项目 ${id} 不存在`);
    const copy: ResearchProject = JSON.parse(JSON.stringify(src)) as ResearchProject;
    copy.id = `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    copy.name = newName || `${src.name}（副本）`;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    this.save(copy);
    return copy;
  }
}
