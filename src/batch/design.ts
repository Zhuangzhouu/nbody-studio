/**
 * 二、批量实验设计：参数扫描（单/多参数笛卡尔）与蒙特卡洛采样。
 * 复用现有 Rng 保证种子可复现；全部参数写回 SimulationConfig 的既有字段。
 */

import { validateConfig } from '../core/config/validate';
import { Rng, deriveSeed } from '../core/rng';
import type { SimulationConfig } from '../core/types';

export type ParamKey =
  | 'mass'
  | 'semiMajorAxis'
  | 'eccentricity'
  | 'G'
  | 'dt'
  | 'softening'
  | 'initialVelocity'
  | 'seed'
  | 'solver'
  | 'dimensions';

export const PARAM_LABELS: Record<ParamKey, string> = {
  mass: '质量',
  semiMajorAxis: '半长轴',
  eccentricity: '偏心率',
  G: '引力常数',
  dt: '时间步',
  softening: '软化参数',
  initialVelocity: '初始速度',
  seed: '随机种子',
  solver: '求解器',
  dimensions: '维度',
};

export interface SweepAxis {
  key: ParamKey;
  mode: 'range' | 'linspace' | 'values';
  /** range: [min, max, step]；linspace: [start, end, count]；values: 离散值列表 */
  min?: number;
  max?: number;
  step?: number;
  count?: number;
  values?: Array<number | string>;
}

export interface MonteCarloAxis {
  key: ParamKey;
  distribution: 'normal' | 'uniform' | 'loguniform';
  mean?: number;
  std?: number;
  min?: number;
  max?: number;
}

export interface MonteCarloSpec {
  seed: number;
  samples: number;
  repeats: number;
  axes: MonteCarloAxis[];
}

export interface BatchTaskSpec {
  task_id: string;
  parameters: Record<string, number | string>;
  seed: number;
  config: SimulationConfig;
}

export interface DesignResult {
  ok: boolean;
  tasks: BatchTaskSpec[];
  estimatedCount: number;
  truncated: boolean;
  errors: string[];
}

export const DEFAULT_MAX_TASKS = 200;

/** 展开单条扫描轴；返回明确错误而非静默截断。 */
export function expandAxis(axis: SweepAxis): Array<number | string> {
  if (axis.mode === 'values') {
    if (!Array.isArray(axis.values) || !axis.values.length) throw new Error(`参数 ${axis.key} 的 values 不能为空`);
    return [...axis.values];
  }
  if (axis.mode === 'range') {
    const { min, max, step } = axis;
    if (min === undefined || max === undefined || step === undefined || step <= 0 || max < min) {
      throw new Error(`参数 ${axis.key} 的 range 需满足 min <= max 且 step > 0`);
    }
    const out: number[] = [];
    const n = Math.floor((max - min) / step + 1e-9) + 1;
    if (n > 1000) throw new Error(`参数 ${axis.key} 的 range 将产生 ${n} 个点，超过单轴 1000 上限`);
    for (let i = 0; i < n; i++) out.push(Number((min + i * step).toFixed(10)));
    return out;
  }
  if (axis.mode === 'linspace') {
    const { min, max, count } = axis;
    if (min === undefined || max === undefined || count === undefined || !Number.isInteger(count) || count < 1 || count > 1000) {
      throw new Error(`参数 ${axis.key} 的 linspace 需提供 start/end 与 1..1000 的整数 count`);
    }
    if (count === 1) return [min];
    return Array.from({ length: count }, (_, i) => Number((min + ((max - min) * i) / (count - 1)).toFixed(10)));
  }
  throw new Error(`未知扫描模式：${String(axis.mode)}`);
}

/** 估算笛卡尔积任务数（不构造数组）。 */
export function estimateSweepCount(axes: readonly SweepAxis[]): number {
  return axes.reduce((acc, a) => acc * expandAxis(a).length, 1);
}

/** 将参数值应用到 SimulationConfig（返回新对象，不修改输入）。 */
export function applyParameter(base: SimulationConfig, key: ParamKey, value: number | string): SimulationConfig {
  const cfg: SimulationConfig = JSON.parse(JSON.stringify(base)) as SimulationConfig;
  switch (key) {
    case 'G': cfg.physics.G = Number(value); break;
    case 'dt': cfg.physics.dt = Number(value); break;
    case 'softening': cfg.physics.softening = Number(value); break;
    case 'solver': cfg.physics.engine = value as SimulationConfig['physics']['engine']; break;
    case 'dimensions': cfg.physics.dimensions = Number(value) === 3 ? 3 : 2; cfg.dimensions = cfg.physics.dimensions; break;
    case 'seed': cfg.init.seed = Math.round(Number(value)); break;
    case 'mass': {
      const scale = Number(value);
      cfg.init.massMin *= scale;
      cfg.init.massMax *= scale;
      cfg.init.totalMass *= scale;
      if (cfg.bodies) for (const b of cfg.bodies) b.mass *= scale;
      break;
    }
    case 'semiMajorAxis': {
      const scale = Number(value);
      cfg.init.radius *= scale;
      if (cfg.bodies) {
        for (const b of cfg.bodies) {
          b.x *= scale; b.y *= scale; b.z = (b.z ?? 0) * scale;
          // 保持圆轨道速度比例 v ∝ 1/√r
          const vScale = 1 / Math.sqrt(Math.max(scale, 1e-9));
          b.vx *= vScale; b.vy *= vScale; b.vz = (b.vz ?? 0) * vScale;
        }
      }
      break;
    }
    case 'eccentricity': {
      const e = Math.min(0.95, Math.max(0, Number(value)));
      if (cfg.bodies && cfg.bodies.length >= 2) {
        const central = cfg.bodies[0];
        const mu = cfg.physics.G * central.mass;
        for (let i = 1; i < cfg.bodies.length; i++) {
          const b = cfg.bodies[i];
          const r = Math.hypot(b.x - central.x, b.y - central.y, (b.z ?? 0) - (central.z ?? 0));
          if (r <= 0) continue;
          const vCirc = Math.sqrt(mu / r);
          const v = vCirc * Math.sqrt((1 + e) / (1 - e));
          const ux = (b.y - central.y) / r;
          const uy = -(b.x - central.x) / r;
          b.vx = central.vx + ux * v;
          b.vy = central.vy + uy * v;
        }
      }
      break;
    }
    case 'initialVelocity': {
      const scale = Number(value);
      cfg.init.spin *= scale;
      if (cfg.bodies) for (const b of cfg.bodies) {
        b.vx *= scale; b.vy *= scale; b.vz = (b.vz ?? 0) * scale;
      }
      break;
    }
    default: throw new Error(`不支持的参数：${String(key)}`);
  }
  const check = validateConfig(cfg);
  if (!check.ok || !check.config) throw new Error(`参数 ${key}=${String(value)} 生成非法配置：${check.errors.join('；')}`);
  return check.config;
}

function allValues(axis: SweepAxis): Array<number | string> {
  return expandAxis(axis);
}

/** 参数扫描：生成笛卡尔组合，带最大任务数保护与唯一 task_id。 */
export function expandSweep(
  base: SimulationConfig,
  axes: readonly SweepAxis[],
  maxTasks = DEFAULT_MAX_TASKS,
): DesignResult {
  const errors: string[] = [];
  try {
    const vals = axes.map(allValues);
    const estimatedCount = vals.reduce((acc, v) => acc * v.length, 1);
    if (estimatedCount > maxTasks) {
      return { ok: false, tasks: [], estimatedCount, truncated: true, errors: [`任务数 ${estimatedCount} 超过上限 ${maxTasks}，请缩小扫描范围或调大 maxTasks`] };
    }
    const tasks: BatchTaskSpec[] = [];
    const rec = (depth: number, params: Record<string, number | string>): void => {
      if (depth === axes.length) {
        const config = Object.entries(params).reduce(
          (c, [k, v]) => applyParameter(c, k as ParamKey, v),
          base,
        );
        const idx = tasks.length;
        tasks.push({
          task_id: `sweep-${String(idx + 1).padStart(4, '0')}`,
          parameters: { ...params },
          seed: config.init.seed,
          config,
        });
        return;
      }
      for (const v of vals[depth]) rec(depth + 1, { ...params, [axes[depth].key]: v });
    };
    rec(0, {});
    return { ok: true, tasks, estimatedCount, truncated: false, errors };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { ok: false, tasks: [], estimatedCount: 0, truncated: false, errors };
  }
}

/** 蒙特卡洛：依据种子可复现的随机采样 + 重复运行。 */
export function generateMonteCarlo(
  base: SimulationConfig,
  spec: MonteCarloSpec,
  maxTasks = DEFAULT_MAX_TASKS,
): DesignResult {
  const errors: string[] = [];
  if (!Number.isInteger(spec.samples) || spec.samples < 1) errors.push('samples 必须是正整数');
  if (!Number.isInteger(spec.repeats) || spec.repeats < 1) errors.push('repeats 必须是正整数');
  const total = Math.max(0, spec.samples) * Math.max(0, spec.repeats);
  if (total > maxTasks) {
    return { ok: false, tasks: [], estimatedCount: total, truncated: true, errors: [`任务数 ${total} 超过上限 ${maxTasks}`] };
  }
  if (errors.length) return { ok: false, tasks: [], estimatedCount: total, truncated: false, errors };

  const tasks: BatchTaskSpec[] = [];
  try {
    for (let rep = 0; rep < spec.repeats; rep++) {
      const rng = new Rng(deriveSeed(spec.seed, rep + 1));
      for (let s = 0; s < spec.samples; s++) {
        const params: Record<string, number | string> = {};
        let config = base;
        for (const axis of spec.axes) {
          let v: number;
          if (axis.distribution === 'normal') {
            const mean = axis.mean ?? 0;
            const std = axis.std ?? 1;
            if (std <= 0) throw new Error(`参数 ${axis.key} 的正态分布 std 必须 > 0`);
            v = mean + rng.normal() * std;
          } else if (axis.distribution === 'uniform') {
            const min = axis.min ?? 0;
            const max = axis.max ?? 1;
            v = rng.range(min, max);
          } else {
            const min = axis.min ?? 1e-3;
            const max = axis.max ?? 1;
            if (min <= 0 || max <= min) throw new Error(`参数 ${axis.key} 的对数均匀分布需 0 < min < max`);
            v = Math.exp(rng.range(Math.log(min), Math.log(max)));
          }
          if (axis.key === 'seed' || axis.key === 'dimensions' || axis.key === 'solver') {
            v = Math.round(v);
          }
          if (axis.key === 'dimensions') v = v === 3 ? 3 : 2;
          if (axis.key === 'solver') {
            const solvers: SimulationConfig['physics']['engine'][] = ['direct', 'barnes-hut', 'multipole', 'particle-mesh', 'treepm'];
            params[axis.key] = solvers[Math.abs(Math.round(v)) % solvers.length];
          } else {
            params[axis.key] = Number(v.toFixed(8));
          }
          config = applyParameter(config, axis.key, params[axis.key]);
        }
        // 每个样本由可复现子种子驱动，保证重复运行可对齐
        const sampleSeed = deriveSeed(spec.seed, rep * 100003 + s + 7);
        config.init.seed = sampleSeed;
        params.seed = sampleSeed;
        tasks.push({ task_id: `mc-r${rep + 1}-s${String(s + 1).padStart(4, '0')}`, parameters: params, seed: sampleSeed, config });
      }
    }
    return { ok: true, tasks, estimatedCount: total, truncated: false, errors: [] };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { ok: false, tasks: [], estimatedCount: total, truncated: false, errors };
  }
}
