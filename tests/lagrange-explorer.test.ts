import { describe, expect, it } from 'vitest';
import {
  buildSystem, deriv, isStable, ratioFromMasses, ROUTH_MU, simulateParticle, step,
  SYSTEM_PRESETS, LAGRANGE_KNOWLEDGE,
} from '../src/features/lagrange/sim';

describe('第五期原创功能：拉格朗日点探索', () => {
  it('系统构建：主次天体位置 + 5 个平衡点', () => {
    const sys = buildSystem(1e-3);
    expect(sys.primary.x).toBeCloseTo(-0.001, 12);
    expect(sys.secondary.x).toBeCloseTo(0.999, 12);
    expect(sys.points.map((p) => p.id)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5']);
    expect(buildSystem(-1).mu).toBe(1e-3);
    expect(buildSystem(0.9).mu).toBe(1e-3);
  });

  it('质量比：约定大质量在前，μ = m2/(m1+m2)', () => {
    expect(ratioFromMasses(1, 1)).toBeCloseTo(0.5, 12);
    expect(ratioFromMasses(1, 3)).toBeCloseTo(0.25, 12);
    expect(ratioFromMasses(3, 1)).toBeCloseTo(0.25, 12);
  });

  it('Routh 判据：L4/L5 稳定需 μ < 0.03852', () => {
    expect(ROUTH_MU).toBeCloseTo(0.03852, 4);
    expect(isStable('L4', 0.001)).toBe(true);
    expect(isStable('L5', 0.01215)).toBe(true);
    expect(isStable('L4', 0.1)).toBe(false);
    expect(isStable('L5', 0.5)).toBe(false);
    expect(isStable('L1', 0.001)).toBe(false);
    expect(isStable('L2', 0.001)).toBe(false);
    expect(isStable('L3', 0.001)).toBe(false);
  });

  it('共转系导数：平衡点处引力+离心力近似平衡', () => {
    const sys = buildSystem(1e-3);
    const l4 = sys.points.find((p) => p.id === 'L4')!;
    // L4 处加速度（含科里奥利，速度为 0 时后者为零）应接近 0
    const d = deriv([l4.x, l4.y, 0, 0], sys.mu);
    expect(Math.hypot(d[2], d[3])).toBeLessThan(1e-6);
    expect(d[0]).toBeCloseTo(0, 10);
    expect(d[1]).toBeCloseTo(0, 10);
  });

  it('RK4 单步：静止状态有限且确定性', () => {
    const a = step([0.5, 0.3, 0, 0], 0.01, 0.02);
    const b = step([0.5, 0.3, 0, 0], 0.01, 0.02);
    expect(a).toEqual(b);
    expect(a.every(Number.isFinite)).toBe(true);
  });

  it('测试粒子：地月系统 co-orbital L4 有界、L1 逃逸', () => {
    const sys = buildSystem(0.01215);
    const l4 = sys.points.find((p) => p.id === 'L4')!;
    const l1 = sys.points.find((p) => p.id === 'L1')!;
    const rL4 = simulateParticle(l4, sys.mu, 0.02, 2400, 0.02);
    const rL1 = simulateParticle(l1, sys.mu, 0.02, 2400, 0.02);
    expect(rL4.escaped).toBe(false);
    expect(rL1.escaped).toBe(true);
    expect(rL4.path.length).toBeGreaterThan(10);
  });

  it('天平动：大 μ 时 L4 也会失稳逃逸', () => {
    const sys = buildSystem(0.1);
    const l4 = sys.points.find((p) => p.id === 'L4')!;
    expect(simulateParticle(l4, sys.mu, 0.02, 2400, 0.02).escaped).toBe(true);
  });

  it('预设与知识卡齐全', () => {
    expect(SYSTEM_PRESETS.length).toBeGreaterThanOrEqual(4);
    expect(SYSTEM_PRESETS.every((p) => p.mu > 0 && p.mu <= 0.5)).toBe(true);
    expect(LAGRANGE_KNOWLEDGE).toHaveLength(3);
  });
});
