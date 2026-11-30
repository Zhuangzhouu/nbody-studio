import { describe, expect, it } from 'vitest';
import { World } from '../src/core/world';
import { BodySet } from '../src/core/bodies';
import { computeEnergy } from '../src/core/energy';
import { mainSequenceLifespan, metallicityFactors, SOLAR_METALLICITY } from '../src/core/stellar';
import { singleStarConfig } from '../src/core/presets';

const baseCfg = (overrides: Record<string, unknown> = {}) => ({
  schema: 'nbody-studio/v2', version: 2, dimensions: 2,
  physics: {
    dimensions: 2, G: 1, dt: 1, softening: 1, theta: 0.5, integrator: 'yoshida4',
    collision: 'none', restitution: 0, bodyRadius: 0.01, engine: 'direct',
    sampling: 'never', maxSimulated: 10, adaptiveDt: true, dtSafety: 1,
    escapeRadius: 0, rSplitGrids: 4,
  },
  init: { count: 1, distribution: 'disc', radius: 1, massMin: 1, massMax: 1, totalMass: 1, normalizeMass: false, spin: 0, jitter: 0, thickness: 0, seed: 1 },
  view: { trails: false, trailLength: 1, trailBodies: 1, trailPoints: 10, maxRenderPoints: 0, colorMode: 'speed', pointSize: 2, glow: false, showGrid: false },
  run: { playing: true, speed: 1 },
  bodies: [{ id: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 }],
  ...overrides,
});

describe('物理审查回归（第 6 批）', () => {
  it('自适应步长限制相邻步 4 倍变化', () => {
    const cfg = baseCfg() as never;
    const w = new World(cfg);
    const wa = w as unknown as { bodies: { ax: Float64Array }; dtEff: number; computeDt: (p: unknown) => number };
    wa.bodies.ax[0] = 100;
    wa.dtEff = 1;
    const dt = wa.computeDt((cfg as { physics: unknown }).physics);
    expect(dt).toBeGreaterThanOrEqual(0.25);
    expect(dt).toBeLessThanOrEqual(4);
  });

  it('能量诊断动能按采样权重放大', () => {
    const b = new BodySet(2, 10, 2, 2);
    b.n = 2;
    b.mass[0] = b.mass[1] = 1;
    b.grav[0] = b.grav[1] = 1;
    b.vx[0] = 1; b.vx[1] = -1;
    b.x[0] = -1; b.x[1] = 1;
    const e = computeEnergy(b, 1, 0)!;
    expect(e.kinetic).toBeCloseTo(10, 9);
    expect(e.potential).toBeCloseTo(-50, 9);
  });

  it('swapRemove 搬运恒星字段，幸存体不被错误演化', () => {
    const b = new BodySet(2, 1, 2, 2);
    b.starType[0] = 5; b.starType[1] = 9;
    b.evolvesFlag[0] = 1; b.evolvesFlag[1] = 0;
    b.lifespanMyr[0] = 10000; b.lifespanMyr[1] = 0;
    b.swapRemove(0);
    expect(b.starType[0]).toBe(9);
    expect(b.evolvesFlag[0]).toBe(0);
    expect(b.lifespanMyr[0]).toBe(0);
  });

  it('金属丰度寿命：世界初始寿命与时间轴使用同一因子', () => {
    const z = 0.05;
    const cfg = singleStarConfig(2);
    cfg.stellar = { ...cfg.stellar!, metallicity: z };
    const world = new World(cfg);
    const expected = mainSequenceLifespan(2) * metallicityFactors(z).life;
    expect(world.bodies.lifespanMyr[0]).toBeCloseTo(expected, 4);
    expect(expected).toBeLessThan(mainSequenceLifespan(2)); // 高 Z 寿命缩短
    expect(metallicityFactors(SOLAR_METALLICITY).life).toBeCloseTo(1, 9);
  });
});
