import { describe, expect, it } from 'vitest';
import { BodySet } from '../src/core/bodies';
import { BarnesHutSolver } from '../src/core/forces/barnes-hut';
import { DirectSolver } from '../src/core/forces/direct';
import { MultipoleSolver } from '../src/core/forces/multipole';
import { ParticleMeshSolver } from '../src/core/forces/particle-mesh';
import type { ForceSolver } from '../src/core/forces/solver';
import { TreePMSolver } from '../src/core/forces/treepm';
import { DEFAULT_PHYSICS } from '../src/core/params';
import { Rng } from '../src/core/rng';
import type { PhysicsParams } from '../src/core/types';

const P: PhysicsParams = {
  ...DEFAULT_PHYSICS,
  dimensions: 2,
  G: 1,
  softening: 0.4,
  theta: 0.4,
  collision: 'none',
};

/** 解析基准用零软化，避免 Plummer 核改变 1/r² 的精确值。 */
const P_EXACT: PhysicsParams = { ...P, softening: 0 };

type GravMode = 'equal' | 'negative' | 'nonequivalent' | 'zero';

/** 两体基准：mass=[1,1]、x=[0,4]，grav 显式配置。 */
function pair(grav0: number, grav1: number): BodySet {
  const b = new BodySet(2);
  b.mass[0] = 1;
  b.mass[1] = 1;
  b.grav[0] = grav0;
  b.grav[1] = grav1;
  b.x[0] = 0;
  b.x[1] = 4;
  b.markGravConfigured();
  return b;
}

/** 平滑圆盘：让 PM/TreePM 的网格近似处于有效区间。 */
function disc(n: number, mode: GravMode): BodySet {
  const rng = new Rng(7);
  const b = new BodySet(n);
  for (let i = 0; i < n; i++) {
    const p = rng.inUnitDisc();
    b.x[i] = p.x * 20;
    b.y[i] = p.y * 20;
    b.mass[i] = 0.01;
    let g = 1;
    if (mode === 'negative') g = i % 4 === 0 ? -0.5 : 1;
    if (mode === 'nonequivalent') g = 0.5 + (i % 5) * 0.25;
    if (mode === 'zero') g = i % 6 === 0 ? 0 : 1;
    b.grav[i] = b.mass[i] * g;
  }
  b.markGravConfigured();
  return b;
}

function clone(b: BodySet): BodySet {
  const c = new BodySet(b.n);
  c.mass.set(b.mass);
  c.grav.set(b.grav);
  c.x.set(b.x);
  c.y.set(b.y);
  c.markGravConfigured();
  return c;
}

const ENGINES: Array<[string, () => ForceSolver]> = [
  ['direct', () => new DirectSolver()],
  ['barnes-hut', () => new BarnesHutSolver()],
  ['multipole', () => new MultipoleSolver()],
  ['particle-mesh', () => new ParticleMeshSolver(64)],
  ['treepm', () => new TreePMSolver(64)],
];

const TREE_ENGINES = ENGINES.slice(0, 3);

function relL2(actual: Float64Array, ref: Float64Array, n: number): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (actual[i] - ref[i]) ** 2;
    den += ref[i] ** 2;
  }
  return Math.sqrt(num / Math.max(den, 1e-30));
}

/** |Σ m·a| / Σ m|a|：惯性质量加权的净内力，理想值为 0。 */
function momentumRatio(b: BodySet, n: number): number {
  let fx = 0;
  let fy = 0;
  let mag = 0;
  for (let i = 0; i < n; i++) {
    fx += b.mass[i] * b.ax[i];
    fy += b.mass[i] * b.ay[i];
    mag += b.mass[i] * Math.hypot(b.ax[i], b.ay[i]);
  }
  return Math.hypot(fx, fy) / Math.max(mag, 1e-30);
}

describe('D4 引力符号 / 非等价引力质量口径', () => {
  it('复现基准：负 grav 排斥，BH/多极与 direct 同口径且动量守恒', () => {
    for (const [name, make] of TREE_ENGINES) {
      const b = pair(1, -1);
      make().compute(b, P_EXACT);
      expect(b.ax[0], name).toBeCloseTo(-0.0625, 12);
      expect(b.ax[1], name).toBeCloseTo(0.0625, 12);
      expect(b.mass[0] * b.ax[0] + b.mass[1] * b.ax[1], name).toBeCloseTo(0, 12);
    }
  });

  it('复现基准：非等价 grav 在 BH/多极也满足动量守恒', () => {
    for (const [name, make] of TREE_ENGINES) {
      const b = pair(1, 2);
      make().compute(b, P_EXACT);
      expect(b.ax[0], name).toBeCloseTo(0.125, 12);
      expect(b.ax[1], name).toBeCloseTo(-0.125, 12);
      expect(b.mass[0] * b.ax[0] + b.mass[1] * b.ax[1], name).toBeCloseTo(0, 12);
    }
  });

  it('零引力质量天体不受力、也不施力', () => {
    const b = new BodySet(3);
    b.mass[0] = b.mass[1] = b.mass[2] = 1;
    b.grav[0] = 1;
    b.grav[1] = 0;
    b.grav[2] = 1;
    b.x[0] = 0;
    b.x[1] = 2;
    b.x[2] = 4;
    b.markGravConfigured();
    for (const [name, make] of TREE_ENGINES) {
      const c = clone(b);
      make().compute(c, P);
      expect(Math.abs(c.ax[1]), name).toBeLessThan(1e-12);
      expect(c.ax[0], name).toBeGreaterThan(0);
      expect(c.ax[2], name).toBeCloseTo(-c.ax[0], 12);
    }
  });

  it('四类引力配置下所有引擎与 direct 一致且 Σm·a≈0', () => {
    const n = 512;
    for (const mode of ['equal', 'negative', 'nonequivalent', 'zero'] as GravMode[]) {
      const ref = disc(n, mode);
      new DirectSolver().compute(ref, P);
      const refX = Float64Array.from(ref.ax.subarray(0, n));
      const refY = Float64Array.from(ref.ay.subarray(0, n));

      for (const [name, make] of ENGINES) {
        const b = clone(ref);
        make().compute(b, P);
        const err = Math.max(relL2(b.ax, refX, n), relL2(b.ay, refY, n));
        if (name === 'direct') {
          expect(err, `${mode}/${name}`).toBeLessThan(1e-12);
        } else if (name === 'barnes-hut' || name === 'multipole') {
          expect(err, `${mode}/${name}`).toBeLessThan(0.03);
        } else {
          // PM/TreePM 受网格分辨率限制，沿用 solvers.test.ts 的宽松口径
          expect(err, `${mode}/${name}`).toBeLessThan(0.8);
        }
        expect(momentumRatio(b, n), `${mode}/${name}`).toBeLessThan(0.03);
      }
    }
  });
});
