import { describe, expect, it } from 'vitest';
import { starTypeCode } from '../src/core/bodies';
import {
  CHECKPOINT_SCHEMA,
  checkpointToJSON,
  createCheckpoint,
  parseCheckpoint,
  restoreCheckpoint,
  type Checkpoint,
  type CheckpointBody,
} from '../src/core/checkpoint';
import { bodiesFromSet } from '../src/core/config/serialize';
import { singleStarConfig } from '../src/core/presets';
import type { Dimensions, PhaseType, SimulationConfig } from '../src/core/types';
import { World } from '../src/core/world';

function makeConfig(dimensions: Dimensions, masses: number[]): SimulationConfig {
  const cfg = singleStarConfig(masses[0]);
  cfg.dimensions = dimensions;
  cfg.physics = {
    ...cfg.physics,
    dimensions,
    sampling: 'never',
    maxSimulated: 100,
    collision: 'none',
  };
  cfg.bodies = masses.map((mass, i) => ({
    id: i,
    x: i * 2 - 1,
    y: i * 0.5,
    z: dimensions === 3 ? i * 0.75 : 0,
    vx: 0.1 * i,
    vy: -0.2 * i,
    vz: dimensions === 3 ? 0.05 * i : 0,
    mass,
    star: { type: 'auto', age: 0 },
  }));
  return cfg;
}

function roundTrip(cp: Checkpoint): Checkpoint {
  const text = checkpointToJSON(cp);
  const parsed = parseCheckpoint(text);
  expect(parsed.errors).toEqual([]);
  expect(parsed.ok).toBe(true);
  expect(parsed.checkpoint).toBeDefined();
  const { world, errors } = restoreCheckpoint(parsed.checkpoint!);
  expect(errors).toEqual([]);
  expect(world).not.toBeNull();
  return createCheckpoint(world!);
}

function expectBodyClose(a: CheckpointBody, b: CheckpointBody): void {
  for (const key of [
    'x', 'y', 'z', 'vx', 'vy', 'vz', 'mass', 'grav', 'radius',
    'birthMyr', 'lifespanMyr', 'phaseAppliedMyr',
  ] as const) {
    expect(Math.abs(a[key] - b[key]), key).toBeLessThanOrEqual(1e-9);
  }
  expect(a.starType).toBe(b.starType);
  expect(a.evolvesFlag).toBe(b.evolvesFlag);
  expect(a.explicitRadius).toBe(b.explicitRadius);
}

describe('物理状态检查点', () => {
  it('create → JSON → parse → restore → create：字段一致（3D）', () => {
    const world = new World(makeConfig(3, [12, 1.5, 0.4]));
    world.step();
    world.time = 123.5;
    world.stepCount = 7;
    const b = world.bodies;
    // 制造非默认旁路状态：相位、寿命、批量应用时刻、显式半径、引力质量。
    b.starType[0] = starTypeCode('giant');
    b.birthMyr[0] = -12.25;
    b.lifespanMyr[0] = 20.5;
    b.phaseAppliedMyr[0] = 60.75;
    b.evolvesFlag[0] = 1;
    b.explicitRadius[0] = 1;
    b.radius[0] = 3.125;
    b.grav[1] = 2.75;

    const cp = createCheckpoint(world);
    expect(cp.schema).toBe(CHECKPOINT_SCHEMA);
    expect(cp.config.schema).toBe('nbody-studio/v2');
    expect(cp.config.dimensions).toBe(3);
    const cp2 = roundTrip(cp);
    expect(cp2.simTime).toBeCloseTo(cp.simTime, 9);
    expect(cp2.step).toBe(cp.step);
    expect(cp2.bodies).toHaveLength(cp.bodies.length);
    cp.bodies.forEach((body, i) => expectBodyClose(body, cp2.bodies[i]));
  });

  it('2D 模式 z/vz 归零且 round-trip 通过', () => {
    const world = new World(makeConfig(2, [3, 0.8]));
    world.step();
    world.time = 42;
    world.stepCount = 3;
    const cp = createCheckpoint(world);
    expect(cp.bodies.every((body) => body.z === 0 && body.vz === 0)).toBe(true);
    const cp2 = roundTrip(cp);
    cp.bodies.forEach((body, i) => expectBodyClose(body, cp2.bodies[i]));
  });

  it.each(['giant', 'supergiant', 'wolfRayet'] as PhaseType[])(
    '%s 相位与 birthMyr/lifespanMyr/phaseAppliedMyr 完整保留',
    (phase) => {
      const world = new World(singleStarConfig(10));
      const b = world.bodies;
      b.starType[0] = starTypeCode(phase);
      b.birthMyr[0] = -7.5;
      b.lifespanMyr[0] = 123.456;
      b.phaseAppliedMyr[0] = 88.875;
      b.evolvesFlag[0] = 1;
      world.time = 90;
      world.stepCount = 11;

      // 对照：旧配置导出会把相位退化成 auto、年龄归零。
      const old = bodiesFromSet(b);
      expect(old[0].star?.type).toBe('auto');
      expect(old[0].star?.age).toBe(0);

      const cp2 = roundTrip(createCheckpoint(world));
      expect(cp2.bodies[0].starType).toBe(phase);
      expect(cp2.bodies[0].birthMyr).toBeCloseTo(-7.5, 9);
      expect(cp2.bodies[0].lifespanMyr).toBeCloseTo(123.456, 9);
      expect(cp2.bodies[0].phaseAppliedMyr).toBeCloseTo(88.875, 9);
      expect(cp2.bodies[0].evolvesFlag).toBe(1);

      const { world: restored, errors } = restoreCheckpoint(createCheckpoint(world));
      expect(errors).toEqual([]);
      expect(restored!.bodies.starAt(0)).toBe(phase);
      expect(restored!.bodies.lifespanMyr[0]).toBeCloseTo(123.456, 9);
      expect(restored!.time).toBe(90);
      expect(restored!.stepCount).toBe(11);
    },
  );

  it('非法 schema 被拒（parse 与 restore 均返回错误）', () => {
    const cp = createCheckpoint(new World(singleStarConfig(2)));
    const bad = { ...cp, schema: 'nbody-studio/checkpoint/v0' };
    const parsed = parseCheckpoint(JSON.stringify(bad));
    expect(parsed.ok).toBe(false);
    expect(parsed.checkpoint).toBeUndefined();
    expect(parsed.errors.join()).toContain('schema');
    const restored = restoreCheckpoint(bad as unknown as Checkpoint);
    expect(restored.world).toBeNull();
    expect(restored.errors.join()).toContain('schema');
  });

  it('config.bodies 与 bodies 长度不一致被拒', () => {
    const cp = createCheckpoint(new World(makeConfig(3, [2, 1])));
    cp.bodies.push({ ...cp.bodies[0] });
    const parsed = parseCheckpoint(checkpointToJSON(cp));
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join()).toContain('长度');
    expect(restoreCheckpoint(cp).world).toBeNull();
  });

  it('损坏的 JSON 与缺失字段被拒', () => {
    expect(parseCheckpoint('{oops').ok).toBe(false);
    const cp = createCheckpoint(new World(singleStarConfig(1)));
    const broken = JSON.parse(checkpointToJSON(cp));
    delete broken.bodies[0].lifespanMyr;
    const parsed = parseCheckpoint(JSON.stringify(broken));
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join()).toContain('lifespanMyr');
  });
});
