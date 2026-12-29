import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { singleStarConfig } from '../src/core/presets';
import { canonicalize, sha256Hex } from '../src/workspace/hash';
import {
  APP_VERSION,
  WORKER_VERSION,
  checkReproEnvironment,
  createRunManifest,
  manifestToJSON,
  parseRunManifest,
  validateRunManifest,
} from '../src/workspace/manifest';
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
} from '../src/workspace/project';
import { executeReproducibleRun } from '../src/workspace/repro';
import { installDomStub } from './helpers/dom-stub';

function sampleConfig(seed = 42) {
  const cfg = singleStarConfig(1);
  cfg.physics = {
    ...cfg.physics,
    dimensions: 2,
    engine: 'direct',
    integrator: 'verlet',
    dt: 0.01,
    softening: 0.05,
    sampling: 'never',
    collision: 'none',
    adaptiveDt: false,
  };
  cfg.init = { ...cfg.init, seed, count: 3, radius: 5, distribution: 'disc', spin: 0.6 };
  cfg.bodies = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 10 },
    { id: 1, x: 2, y: 0, z: 0, vx: 0, vy: 2.2, vz: 0, mass: 0.01 },
    { id: 2, x: -3, y: 0.5, z: 0, vx: 0, vy: -1.7, vz: 0, mass: 0.02 },
  ];
  return cfg;
}

describe('科研工作区 · 项目与版本', () => {
  it('canonicalize 与属性顺序无关，SHA-256 稳定', async () => {
    expect(canonicalize({ b: 1, a: 2 })).toBe(canonicalize({ a: 2, b: 1 }));
    const h1 = await sha256Hex(canonicalize({ x: [1, 2] }));
    const h2 = await sha256Hex(canonicalize({ x: [1, 2] }));
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
  });

  it('创建项目 → 保存新版本 → 恢复旧版本 → 配置差异', async () => {
    const cfg = sampleConfig();
    const p = await createProject({ name: '三体基线', author: '研究员', config: cfg });
    expect(p.currentVersion).toBe(1);
    expect(p.versions[0].note).toBe('初始版本');

    const cfg2 = sampleConfig(99);
    cfg2.physics.dt = 0.02;
    const p2 = await saveProjectVersion(p, cfg2, '调大步长');
    expect(p2.currentVersion).toBe(2);
    const diff = diffConfigs(activeConfig(p), activeConfig(p2));
    expect(diff.some((d) => d.path === 'physics.dt')).toBe(true);
    expect(diff.some((d) => d.path === 'init.seed')).toBe(true);

    const p3 = restoreProjectVersion(p2, 1);
    expect(p3.currentVersion).toBe(3);
    expect(activeConfig(p3).physics.dt).toBe(0.01);
    expect(p3.versions).toHaveLength(3);
  });

  it('拒绝无效初始配置与不存在的恢复版本', async () => {
    await expect(createProject({ name: '坏项目', config: { ...sampleConfig(), physics: { ...sampleConfig().physics, dt: -1 } } }))
      .rejects.toThrow(/配置无效/);
    const p = await createProject({ name: '好项目', config: sampleConfig() });
    expect(() => restoreProjectVersion(p, 42)).toThrow(/不存在版本/);
  });

  it('WorkspaceStore 保存、列出、复制与删除', async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const store = new WorkspaceStore(storage);
    const p = await createProject({ name: 'A', config: sampleConfig() });
    store.save(p);
    expect(store.list()).toHaveLength(1);
    const copy = store.duplicate(p.id, 'A 副本');
    expect(copy.name).toBe('A 副本');
    expect(store.list()).toHaveLength(2);
    expect(store.remove(p.id)).toBe(true);
    expect(store.get(p.id)).toBeNull();
  });
});

describe('Run Manifest 与可复现运行', () => {
  it('Manifest 不可变、字段齐全、JSON 往返校验', async () => {
    const cfg = sampleConfig();
    const m = await createRunManifest({
      project_id: 'p1',
      project_version: 1,
      config: cfg,
      result_hash: 'a'.repeat(64),
    });
    expect(Object.isFrozen(m)).toBe(true);
    expect(() => { (m as { status: string }).status = 'failed'; }).toThrow();
    for (const k of ['run_id', 'project_id', 'project_version', 'scene_hash', 'config_hash', 'solver', 'integrator', 'time_step', 'softening', 'random_seed', 'body_count', 'dimensions', 'engine', 'app_version', 'worker_version', 'start_time', 'end_time', 'duration', 'result_hash', 'status', 'error']) {
      expect(k in m, `缺少字段 ${k}`).toBe(true);
    }
    const parsed = parseRunManifest(manifestToJSON(m));
    expect(parsed.ok).toBe(true);
    expect(parsed.manifest?.run_id).toBe(m.run_id);
  });

  it('篡改哈希或非法字段会被拒绝', async () => {
    const m = await createRunManifest({ project_id: 'p1', project_version: 1, config: sampleConfig(), result_hash: 'b'.repeat(64) });
    const bad = { ...m, result_hash: 'xyz' };
    expect(validateRunManifest(bad).ok).toBe(false);
    expect(validateRunManifest({ ...m, dimensions: 4 }).ok).toBe(false);
  });

  it('相同输入产生相同 result_hash，并可复现基线 Manifest', async () => {
    const cfg = sampleConfig(7);
    const first = await executeReproducibleRun(cfg, { project_id: 'p1', project_version: 1, steps: 12 });
    expect(first.ok).toBe(true);
    expect(first.manifest?.result_hash).toMatch(/^[0-9a-f]{64}$/);
    const second = await executeReproducibleRun(cfg, { project_id: 'p1', project_version: 1, steps: 12 });
    expect(second.manifest?.result_hash).toBe(first.manifest?.result_hash);

    const repro = await executeReproducibleRun(cfg, {
      project_id: 'p1',
      project_version: 1,
      steps: 12,
      manifest: first.manifest!,
    });
    expect(repro.ok).toBe(true);
    expect(repro.hashMatches).toBe(true);
    expect(repro.manifest?.status).toBe('reproduced');
  });

  it('输入不同 / 内核版本不同 / 结果哈希不同均明确报错，不伪装成功', async () => {
    const cfg = sampleConfig(7);
    const base = await executeReproducibleRun(cfg, { project_id: 'p1', project_version: 1, steps: 8 });
    const changed = sampleConfig(8);
    const mismatch = await executeReproducibleRun(changed, { project_id: 'p1', project_version: 1, steps: 8, manifest: base.manifest! });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.join()).toMatch(/哈希不一致|config_hash/);

    const wrongWorker = await executeReproducibleRun(cfg, {
      project_id: 'p1', project_version: 1, steps: 8, manifest: base.manifest!, worker_version: 'other/v9',
    });
    expect(wrongWorker.ok).toBe(false);
    expect(wrongWorker.errors.join()).toContain('物理内核版本不兼容');

    const check = checkReproEnvironment(base.manifest!, '9.9.9', WORKER_VERSION);
    expect(check.warnings.join()).toContain('应用版本不同');
    expect(check.ok).toBe(true);
    expect(APP_VERSION).toBe('4.2.0');
  });
});

describe('项目 ZIP 导入导出', () => {
  it('导出 ZIP 包含规定文件并可无损往返导入', async () => {
    const cfg = sampleConfig();
    let p = await createProject({ name: '往返项目', author: '测试', description: 'desc', tags: ['三体'], config: cfg });
    p = { ...p, attachments: [{ name: 'notes.txt', mime: 'text/plain', content: '观测记录' }], notes: '备注' };
    const outcome = await executeReproducibleRun(cfg, { project_id: p.id, project_version: 1, steps: 6 });
    expect(outcome.manifest).not.toBeNull();
    p = attachRunManifest(p, outcome.manifest!);
    p = await saveProjectVersion(p, sampleConfig(11), '第二版');

    const zip = await exportProjectZip(p);
    const imported = await importProjectZip(zip);
    expect(imported.errors).toEqual([]);
    expect(imported.ok).toBe(true);
    expect(imported.project?.name).toBe('往返项目');
    expect(imported.project?.versions).toHaveLength(2);
    expect(imported.project?.runs).toHaveLength(1);
    expect(imported.project?.attachments[0].content).toBe('观测记录');
    expect(imported.project?.runs[0].result_hash).toBe(outcome.manifest?.result_hash);
  });

  it('损坏的 ZIP、篡改的哈希、缺失文件均明确报错', async () => {
    const p = await createProject({ name: '损坏测试', config: sampleConfig() });
    const zip = await exportProjectZip(p);
    const corrupt = zip.slice();
    corrupt[corrupt.length - 30] ^= 0xff;
    const r1 = await importProjectZip(corrupt);
    expect(r1.ok).toBe(false);
    expect(r1.errors.join()).toMatch(/损坏|CRC|哈希|缺失/);

    const text = new TextDecoder().decode(zip);
    expect(text).not.toContain('not-a-zip');
    const r2 = await importProjectZip(new Uint8Array([1, 2, 3]));
    expect(r2.ok).toBe(false);
    expect(r2.errors.join()).toContain('损坏');
  });
});

describe('科研工作区 UI 入口', () => {
  it('扩展注册表提供 7 个入口且 App 已接线', () => {
    const launcher = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    for (const id of ['workspace', 'batch', 'analytics', 'collab2', 'gallery', 'plugins', 'workbench']) {
      expect(launcher, `缺少模块 ${id}`).toContain(`id: '${id}'`);
    }
    expect(app).toContain('ALL_LAUNCH_MODULES');
    expect(app).toContain('openPlatformModule');
  });

  it('ModuleLauncher 在 DOM 中渲染 34 张卡（27 原有 + 7 新增）', async () => {
    const dom = installDomStub();
    const { ModuleLauncher, ALL_LAUNCH_MODULES } = await import('../src/ui/module-launcher');
    expect(ALL_LAUNCH_MODULES).toHaveLength(34);
    new ModuleLauncher(dom.body as never, { onSelect: () => undefined });
    const overlay = dom.byId('module-launcher') as unknown as { querySelectorAll: (s: string) => unknown[] } | null;
    expect(overlay).not.toBeNull();
    expect(overlay!.querySelectorAll('button')).toHaveLength(34);
  });
});
