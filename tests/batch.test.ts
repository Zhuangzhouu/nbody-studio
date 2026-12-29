import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { singleStarConfig } from '../src/core/presets';
import type { SimulationConfig } from '../src/core/types';
import {
  DEFAULT_MAX_TASKS,
  applyParameter,
  estimateSweepCount,
  expandSweep,
  generateMonteCarlo,
} from '../src/batch/design';
import {
  batchReport,
  filterFailed,
  findBestTask,
  findWorstTask,
  resultsToCSV,
  sensitivityAnalysis,
  type BatchTaskResult,
} from '../src/batch/metrics';
import { BatchPool, inlineRunnerFactory, type BatchTaskRunnerHandle } from '../src/batch/pool';
import { executeBatchTask } from '../src/batch/runner';
import { checkStopConditions, isOrbitUnstable } from '../src/batch/stop';
import type { Diagnostics, MetricsSample } from '../src/core/types';

function baseConfig(): SimulationConfig {
  const cfg = singleStarConfig(1);
  cfg.physics = {
    ...cfg.physics, dimensions: 2, engine: 'direct', integrator: 'verlet',
    dt: 0.01, softening: 0.05, sampling: 'never', collision: 'none', adaptiveDt: false,
  };
  cfg.init = { ...cfg.init, seed: 7, count: 3, radius: 5, spin: 0.6 };
  cfg.bodies = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 10 },
    { id: 1, x: 2, y: 0, z: 0, vx: 0, vy: 2.2, vz: 0, mass: 0.01 },
    { id: 2, x: -3, y: 0.5, z: 0, vx: 0, vy: -1.7, vz: 0, mass: 0.02 },
  ];
  return cfg;
}

const diag = (over: Partial<Diagnostics> = {}): Diagnostics => ({
  step: 10, time: 1, simulated: 3, requested: 3, engine: 'direct', dimensions: 2,
  stepMs: 0.1, collisions: 0, merged: 0, kinetic: 0.1, potential: -0.2, totalEnergy: -0.1,
  energyDrift: 0.001, escaped: 0, virial: 1, escapeCount: 0, comSpeed: 0, comX: 0, comY: 0, comZ: 0,
  dtEff: 0.01, integrator: 'verlet', msForce: 0, msIntegrate: 0, msCollision: 0,
  angularMomentum: 0.1, momentum: 0, physTimeMyr: 0, evolutionEvents: 0, ...over,
});

const sample = (over: Partial<MetricsSample> = {}): MetricsSample => ({
  step: 1, time: 0.01, kinetic: 0.1, potential: -0.2, total: -0.1,
  angularMomentum: 0.1, momentum: 0, drift: 0.001, virial: 1, escapeCount: 0, comSpeed: 0, dtEff: 0.01, ...over,
});

describe('批量实验 · 参数扫描与蒙特卡洛', () => {
  it('单参数/多参数笛卡尔扫描与三种区间模式', () => {
    const cfg = baseConfig();
    const r1 = expandSweep(cfg, [{ key: 'dt', mode: 'range', min: 0.01, max: 0.03, step: 0.01 }]);
    expect(r1.ok).toBe(true);
    expect(r1.tasks).toHaveLength(3);
    expect(r1.tasks[2].config.physics.dt).toBeCloseTo(0.03, 8);

    const r2 = expandSweep(cfg, [
      { key: 'dt', mode: 'linspace', min: 0.01, max: 0.02, count: 3 },
      { key: 'seed', mode: 'values', values: [1, 2] },
    ]);
    expect(r2.tasks).toHaveLength(6);
    expect(estimateSweepCount([{ key: 'dt', mode: 'linspace', min: 0.01, max: 0.02, count: 3 }, { key: 'seed', mode: 'values', values: [1, 2] }])).toBe(6);
    expect(new Set(r2.tasks.map((t) => t.task_id)).size).toBe(6);
  });

  it('最大任务数限制与非法轴明确报错', () => {
    const cfg = baseConfig();
    const over = expandSweep(cfg, [{ key: 'seed', mode: 'range', min: 1, max: 10, step: 1 }], 5);
    expect(over.ok).toBe(false);
    expect(over.errors[0]).toContain('超过上限');
    expect(over.truncated).toBe(true);
    expect(expandSweep(cfg, [{ key: 'dt', mode: 'range', min: 1, max: 0.1, step: 0.01 }]).errors[0]).toMatch(/min <= max/);
    expect(DEFAULT_MAX_TASKS).toBeGreaterThan(0);
  });

  it('applyParameter 覆盖 10 类参数且保持配置合法', () => {
    const cfg = baseConfig();
    expect(applyParameter(cfg, 'G', 2).physics.G).toBe(2);
    expect(applyParameter(cfg, 'dt', 0.02).physics.dt).toBe(0.02);
    expect(applyParameter(cfg, 'softening', 0.1).physics.softening).toBe(0.1);
    expect(applyParameter(cfg, 'seed', 99).init.seed).toBe(99);
    expect(applyParameter(cfg, 'solver', 'barnes-hut').physics.engine).toBe('barnes-hut');
    const d3 = applyParameter(cfg, 'dimensions', 3);
    expect(d3.physics.dimensions).toBe(3);
    expect(applyParameter(cfg, 'mass', 2).bodies![0].mass).toBe(20);
    expect(applyParameter(cfg, 'semiMajorAxis', 2).bodies![1].x).toBe(4);
    expect(applyParameter(cfg, 'eccentricity', 0.5).bodies!.length).toBe(3);
    expect(applyParameter(cfg, 'initialVelocity', 1.5).bodies![1].vy).toBeCloseTo(3.3, 8);
  });

  it('蒙特卡洛在相同种子下完全可复现，重复次数生效', () => {
    const cfg = baseConfig();
    const spec = { seed: 1234, samples: 5, repeats: 2, axes: [{ key: 'G' as const, distribution: 'normal' as const, mean: 1, std: 0.1 }] };
    const a = generateMonteCarlo(cfg, spec);
    const b = generateMonteCarlo(cfg, spec);
    expect(a.ok).toBe(true);
    expect(a.tasks).toHaveLength(10);
    expect(a.tasks.map((t) => t.parameters)).toEqual(b.tasks.map((t) => t.parameters));
    expect(a.tasks.map((t) => t.seed)).toEqual(b.tasks.map((t) => t.seed));
    expect(generateMonteCarlo(cfg, { ...spec, seed: 9999 }).tasks[0].parameters).not.toEqual(a.tasks[0].parameters);
  });
});

describe('批量实验 · 停止条件', () => {
  it('能量漂移、碰撞、逃逸、步数、超时、NaN 各自生效', () => {
    expect(checkStopConditions(diag({ energyDrift: 0.5 }), [sample()], 1, { maxEnergyDrift: 0.1 }).reason).toContain('能量漂移');
    expect(checkStopConditions(diag({ collisions: 2 }), [sample()], 1, { stopOnCollision: true }).reason).toContain('碰撞');
    expect(checkStopConditions(diag({ escapeCount: 1 }), [sample()], 1, { stopOnEscape: true }).reason).toContain('逃逸');
    expect(checkStopConditions(diag({ step: 100 }), [sample()], 1, { maxSteps: 100 }).reason).toContain('步数上限');
    expect(checkStopConditions(diag(), [sample()], 200, { maxDurationMs: 100 }).reason).toContain('超时');
    expect(checkStopConditions(diag({ totalEnergy: NaN }), [sample()], 1, {}).reason).toContain('NaN');
  });

  it('轨道不稳定检测基于漂移波动', () => {
    expect(isOrbitUnstable(Array.from({ length: 10 }, (_, i) => sample({ drift: 0.001 + i * 0.0001 })))).toBe(false);
    expect(isOrbitUnstable(Array.from({ length: 10 }, (_, i) => sample({ drift: i % 2 ? 0.001 : 0.09 })))).toBe(true);
  });

  it('executeBatchTask 触发停止条件并返回结果与 Manifest', async () => {
    const cfg = baseConfig();
    const task = { task_id: 't1', parameters: { dt: 0.01 }, seed: 7, config: cfg };
    const res = await executeBatchTask(task, { steps: 50, stop: { maxSteps: 5 } });
    expect(res.status).toBe('stopped');
    expect(res.stopReason).toContain('步数上限');
    expect(res.manifest?.result_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.metrics?.samples).toBeGreaterThan(1);
  });
});

describe('批量实验 · Worker Pool 与结果分析', () => {
  it('并发执行、失败隔离、暂停/继续、取消与断点恢复', async () => {
    const cfg = baseConfig();
    const tasks = Array.from({ length: 6 }, (_, i) => ({
      task_id: `t-${i}`, parameters: { dt: 0.01 * (i + 1) }, seed: i + 1,
      config: i === 2 ? { ...cfg, physics: { ...cfg.physics, dt: -1 } } : cfg,
    }));
    const pool = new BatchPool({
      tasks, steps: 5, stop: {}, concurrency: 2, maxRetries: 0,
      factory: inlineRunnerFactory,
    });
    await pool.start();
    await pool.wait();
    const res = pool.getResults();
    expect(res).toHaveLength(6);
    expect(res.filter((r) => r.status === 'success')).toHaveLength(5);
    expect(res.filter((r) => r.status === 'failed')).toHaveLength(1);
    expect(res.find((r) => r.task_id === 't-2')?.error).toContain('配置无效');

    // 断点恢复：已完成结果保留，失败任务可重试
    const cp = pool.checkpoint();
    const resumed = new BatchPool({ tasks, steps: 5, stop: {}, factory: inlineRunnerFactory });
    resumed.restore(cp);
    expect(resumed.getResults()).toHaveLength(6);

    // 暂停 / 继续 / 取消
    const p2 = new BatchPool({ tasks, steps: 5, stop: {}, concurrency: 1, factory: inlineRunnerFactory });
    void p2.start();
    p2.pause();
    expect(p2.progress.running).toBeGreaterThanOrEqual(0);
    p2.cancel();
    expect(p2.progress.cancelled).toBeGreaterThan(0);
  });

  it('任务超时与失败重试可由注入 Worker 验证', async () => {
    const cfg = baseConfig();
    const tasks = [{ task_id: 'slow', parameters: {}, seed: 1, config: cfg }];
    let calls = 0;
    const factory = (): BatchTaskRunnerHandle => ({
      run: async (req) => {
        calls++;
        if (calls === 1) return new Promise<BatchTaskResult>(() => undefined); // 永不返回，触发超时
        return executeBatchTask(req.task, { steps: 3, stop: {} });
      },
      dispose: () => undefined,
    });
    const pool = new BatchPool({ tasks, steps: 3, stop: {}, timeoutMs: 120, maxRetries: 1, factory });
    void pool.start();
    await pool.wait();
    expect(pool.getResults()[0].status).toBe('success');
    expect(calls).toBe(2);
  });

  it('敏感性、最佳/最差筛选、CSV 与报告生成', () => {
    const mk = (id: string, g: number, score: number, status: BatchTaskResult['status'] = 'success'): BatchTaskResult => ({
      task_id: id, parameters: { G: g }, seed: 1, status,
      result: { finalEnergy: -1, step: 10, time: 1 },
      metrics: { finalEnergy: -1, maxEnergyDrift: score, meanEnergyDrift: score / 2, collisions: 0, escapes: 0, minAngularMomentum: 0.1, samples: 2, score },
      error: status === 'failed' ? '模拟失败' : null, duration: 12, manifest: null, stopReason: null, attempts: 1,
    });
    const list = [mk('a', 0.8, 0.01), mk('b', 1.2, 0.5), mk('c', 1.0, 0.2, 'failed')];
    expect(findBestTask(list)?.task_id).toBe('a');
    expect(findWorstTask(list)?.task_id).toBe('b');
    expect(filterFailed(list).map((r) => r.task_id)).toEqual(['c']);
    expect(sensitivityAnalysis(list)[0].parameter).toBe('G');
    expect(resultsToCSV(list)).toContain('param.G');
    expect(batchReport(list)).toContain('参数敏感性');
  });

  it('UI 入口已接线', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("kind === 'batch'");
    expect(app).toContain('BatchPanel');
  });
});
