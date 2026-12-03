import { describe, expect, it } from 'vitest';
import { lagrangePoints, massRatio } from '../src/core/lagrange';
import { hillRadius } from '../src/core/physics-formulas';

describe('fun(500) 第四轮：拉格朗日点', () => {
  it('质量比计算', () => {
    expect(massRatio(1, 1)).toBeCloseTo(0.5, 12);
    expect(massRatio(3, 1)).toBeCloseTo(0.25, 12);
    expect(Number.isNaN(massRatio(0, 1))).toBe(true);
  });

  it('返回 5 个点且共线点残差极小', () => {
    const pts = lagrangePoints(0.001);
    expect(pts).toHaveLength(5);
    expect(pts.map((p) => p.id)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5']);
    for (const p of pts.slice(0, 3)) expect(p.residual).toBeLessThan(1e-8);
  });

  it('L1/L2 接近希尔半径（小质量比）', () => {
    const mu = 1e-4;
    const pts = lagrangePoints(mu);
    const l1 = pts.find((p) => p.id === 'L1')!;
    const l2 = pts.find((p) => p.id === 'L2')!;
    // 日地系统 r_H ≈ 0.01a；L1/L2 距次天体约一个希尔半径
    const rh = hillRadius(1, mu, 1);
    expect(Math.abs((1 - mu) - l1.x)).toBeCloseTo(rh, 2);
    expect(Math.abs(l2.x - (1 - mu))).toBeCloseTo(rh, 2);
  });

  it('L4/L5 构成等边三角形', () => {
    const pts = lagrangePoints(0.1);
    const l4 = pts.find((p) => p.id === 'L4')!;
    const l5 = pts.find((p) => p.id === 'L5')!;
    expect(l4.y).toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(l5.y).toBeCloseTo(-Math.sqrt(3) / 2, 12);
    expect(l4.x).toBe(l5.x);
  });

  it('非法质量比返回空', () => {
    expect(lagrangePoints(0)).toEqual([]);
    expect(lagrangePoints(-0.1)).toEqual([]);
    expect(lagrangePoints(0.8)).toEqual([]);
  });
});
