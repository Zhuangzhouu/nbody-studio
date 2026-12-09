/**
 * 物理状态检查点：在配置序列化（serialize.ts）之外，独立保存逐体运行时状态。
 *
 * 旧配置导出会把恒星年龄硬编码为 0、把演化相位退化为 auto，因此无法续算。
 * 本模块把 BodySet 的全部旁路数组（starType/birthMyr/lifespanMyr/evolvesFlag/
 * phaseAppliedMyr/explicitRadius/radius）与模拟时间、步数一起保存，
 * 支持 create → JSON → parse → restore 的无损 round-trip。
 */

import { STAR_TYPE_CODES, starTypeCode } from './bodies';
import { bodiesFromSet } from './config/serialize';
import { validateConfig } from './config/validate';
import type { RuntimeStarType, SimulationConfig } from './types';
import { World } from './world';

export const CHECKPOINT_SCHEMA = 'nbody-studio/checkpoint/v1' as const;

/** 单个天体的完整运行时状态（不含加速度，加速度可由位置/速度重算）。 */
export interface CheckpointBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mass: number;
  grav: number;
  radius: number;
  /** 运行时类型字符串，含 giant/supergiant/wolfRayet 等演化相位。 */
  starType: RuntimeStarType;
  /** 出生物理时刻（Myr）。 */
  birthMyr: number;
  /** 当前相位结束时刻（Myr）。 */
  lifespanMyr: number;
  /** 是否参与演化状态机（0/1）。 */
  evolvesFlag: number;
  /** 上次相位事件 / 星风批量应用的物理时刻（Myr）。 */
  phaseAppliedMyr: number;
  /** 半径是否由配置显式指定（0/1）。 */
  explicitRadius: number;
}

/** 可续算的物理状态检查点。 */
export interface Checkpoint {
  schema: typeof CHECKPOINT_SCHEMA;
  savedAt: string;
  /** 采样权重：每个模拟粒子代表的实际天体数。丢失会让引力/动能变成 1/w。 */
  weight: number;
  simTime: number;
  step: number;
  config: SimulationConfig;
  bodies: CheckpointBody[];
}

export interface RestoreResult {
  world: World | null;
  errors: string[];
}

export interface ParseResult {
  ok: boolean;
  checkpoint?: Checkpoint;
  errors: string[];
}

const BODY_NUMBER_KEYS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'mass', 'grav', 'radius',
  'birthMyr', 'lifespanMyr', 'phaseAppliedMyr',
] as const;

const RUNTIME_TYPES: readonly string[] = STAR_TYPE_CODES.filter((t) => t !== 'auto');

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 当前 World 的物理状态 → 检查点。 */
export function createCheckpoint(world: World): Checkpoint {
  const b = world.bodies;
  const savedAt = new Date().toISOString();
  const useZ = world.physics.dimensions === 3;
  const bodies: CheckpointBody[] = new Array(b.n);
  for (let i = 0; i < b.n; i++) {
    bodies[i] = {
      x: b.x[i],
      y: b.y[i],
      z: useZ ? b.z[i] : 0,
      vx: b.vx[i],
      vy: b.vy[i],
      vz: useZ ? b.vz[i] : 0,
      mass: b.mass[i],
      grav: b.grav[i],
      radius: b.radius[i],
      // 'auto' 是配置期占位，不会在运行时出现；自产检查点若含码 1 统一落到 planet
      starType: (STAR_TYPE_CODES[b.starType[i]] === 'auto'
        ? 'planet' : STAR_TYPE_CODES[b.starType[i]] ?? 'planet') as RuntimeStarType,
      birthMyr: b.birthMyr[i],
      lifespanMyr: b.lifespanMyr[i],
      evolvesFlag: b.evolvesFlag[i],
      phaseAppliedMyr: b.phaseAppliedMyr[i],
      explicitRadius: b.explicitRadius[i],
    };
  }

  const config: SimulationConfig = {
    schema: 'nbody-studio/v2',
    version: 2,
    meta: { name: 'N-Body Studio 物理检查点', createdAt: savedAt },
    dimensions: world.physics.dimensions,
    physics: { ...world.physics },
    init: { ...world.init },
    view: { ...world.view },
    // World 不持有运行态；检查点恢复后默认暂停，由 UI 自行决定继续播放。
    run: { playing: false, speed: 1 },
    stellar: { ...world.stellar },
    // 逐体配置保留常规字段；演化相位等运行时信息存于上方 bodies（独立于 serialize.ts 的退化逻辑）。
    bodies: bodiesFromSet(b),
  };

  return {
    schema: CHECKPOINT_SCHEMA,
    savedAt,
    weight: world.bodies.weight,
    simTime: world.time,
    step: world.stepCount,
    config,
    bodies,
  };
}

/** 校验未知输入是否为合法检查点；不修改输入。 */
export function validateCheckpoint(raw: unknown): ParseResult {
  const errors: string[] = [];
  if (!isObject(raw)) return { ok: false, errors: ['检查点根节点必须是 JSON 对象'] };

  if (raw.schema !== CHECKPOINT_SCHEMA) {
    errors.push(`不支持的 checkpoint schema：${String(raw.schema)}，期望 ${CHECKPOINT_SCHEMA}`);
  }
  if (typeof raw.savedAt !== 'string' || !Number.isFinite(Date.parse(raw.savedAt))) {
    errors.push('savedAt 必须是 ISO 时间字符串');
  }
  if (typeof raw.simTime !== 'number' || !Number.isFinite(raw.simTime)) {
    errors.push('simTime 必须是有限数字');
  }
  // 旧检查点没有 weight，按 1 兼容；非法值拒绝
  if (raw.weight !== undefined && (typeof raw.weight !== 'number' || !Number.isFinite(raw.weight) || raw.weight <= 0)) {
    errors.push('weight 必须是正有限数字');
  }
  if (
    typeof raw.step !== 'number' || !Number.isFinite(raw.step) ||
    !Number.isInteger(raw.step) || raw.step < 0
  ) {
    errors.push('step 必须是非负整数');
  }

  const config = raw.config;
  if (!isObject(config)) {
    errors.push('config 必须是 JSON 对象');
  } else {
    if (config.schema !== 'nbody-studio/v2' || config.version !== 2) {
      errors.push('config 必须是 nbody-studio/v2 版本 2 配置');
    }
    if (config.dimensions !== 2 && config.dimensions !== 3) {
      errors.push('config.dimensions 必须是 2 或 3');
    }
    for (const key of ['physics', 'init', 'view', 'run'] as const) {
      if (!isObject(config[key])) errors.push(`config.${key} 必须是 JSON 对象`);
    }
  }

  const bodies = raw.bodies;
  if (!Array.isArray(bodies)) {
    errors.push('bodies 必须是数组');
  } else {
    for (let i = 0; i < bodies.length; i++) {
      const item = bodies[i];
      const path = `bodies[${i}]`;
      if (!isObject(item)) {
        errors.push(`${path} 必须是对象`);
        continue;
      }
      for (const key of BODY_NUMBER_KEYS) {
        if (typeof item[key] !== 'number' || !Number.isFinite(item[key])) {
          errors.push(`${path}.${key} 必须是有限数字`);
        }
      }
      if (!RUNTIME_TYPES.includes(String(item.starType))) {
        errors.push(`${path}.starType 不是合法的运行时恒星类型：${String(item.starType)}`);
      }
      for (const key of ['evolvesFlag', 'explicitRadius'] as const) {
        if (item[key] !== 0 && item[key] !== 1) errors.push(`${path}.${key} 必须是 0 或 1`);
      }
      const is2D = isObject(config) && (config.dimensions === 2 ||
        (isObject(config.physics) && config.physics.dimensions === 2));
      if (is2D && (item.z !== 0 || item.vz !== 0)) {
        errors.push(`${path} 在 2D 模式下 z/vz 必须为 0`);
      }
    }
    // 配置中的逐体列表与实际运行时列表必须一一对应，避免半截检查点被恢复。
    if (isObject(config) && Array.isArray(config.bodies) && config.bodies.length !== bodies.length) {
      errors.push(`config.bodies 长度 ${config.bodies.length} 与 bodies 长度 ${bodies.length} 不一致`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, checkpoint: raw as unknown as Checkpoint, errors: [] };
}

/** 从检查点恢复 World，并逐字段覆盖 BodySet 的运行时旁路数组。 */
export function restoreCheckpoint(cp: Checkpoint): RestoreResult {
  const checked = validateCheckpoint(cp);
  if (!checked.ok || !checked.checkpoint) return { world: null, errors: checked.errors };

  const source = checked.checkpoint;
  const parsed = validateConfig(source.config);
  if (!parsed.ok || !parsed.config) {
    return { world: null, errors: parsed.errors };
  }
  const config = parsed.config;

  let world: World;
  try {
    world = new World(config);
  } catch (err) {
    return { world: null, errors: [`创建 World 失败：${err instanceof Error ? err.message : String(err)}`] };
  }

  const b = world.bodies;
  const n = source.bodies.length;
  if (b.capacity < n) b.grow(n);
  b.n = n;
  b.dimensions = config.physics.dimensions;

  for (let i = 0; i < n; i++) {
    const s = source.bodies[i];
    b.x[i] = s.x;
    b.y[i] = s.y;
    b.z[i] = config.physics.dimensions === 3 ? s.z : 0;
    b.vx[i] = s.vx;
    b.vy[i] = s.vy;
    b.vz[i] = config.physics.dimensions === 3 ? s.vz : 0;
    b.mass[i] = s.mass;
    b.grav[i] = s.grav;
    b.radius[i] = s.radius;
    b.starType[i] = starTypeCode(s.starType);
    b.birthMyr[i] = s.birthMyr;
    b.lifespanMyr[i] = s.lifespanMyr;
    b.evolvesFlag[i] = s.evolvesFlag;
    b.phaseAppliedMyr[i] = s.phaseAppliedMyr;
    b.explicitRadius[i] = s.explicitRadius;
  }
  // 加速度不在检查点中：下一帧积分器会按需重算。
  b.ax.fill(0);
  b.ay.fill(0);
  b.az.fill(0);
  // 采样权重决定 gravMass/动能：丢失会让所有引力缩小 w 倍
  b.weight = source.weight ?? 1;
  b.requested = Math.max(b.n, Math.round(b.n * b.weight));
  b.markGravConfigured();

  world.time = source.simTime;
  world.stepCount = source.step;
  return { world, errors: [] };
}

/** 检查点 → JSON 文本。 */
export function checkpointToJSON(cp: Checkpoint, pretty = true): string {
  return JSON.stringify(cp, null, pretty ? 2 : 0);
}

/** JSON 文本 → 检查点（含完整校验）。 */
export function parseCheckpoint(text: string): ParseResult {
  if (typeof text !== 'string') return { ok: false, errors: ['检查点文本必须是字符串'] };
  try {
    return validateCheckpoint(JSON.parse(text));
  } catch (err) {
    return {
      ok: false,
      errors: [`JSON 语法错误：${err instanceof Error ? err.message : String(err)}`],
    };
  }
}
