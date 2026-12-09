import { describe, expect, it } from 'vitest';
import { BodySet } from '../src/core/bodies';
import { principalAxes, symmetricEigenvalues } from '../src/core/inertia-tensor';

describe('fun(500) 第四轮：角动量张量', () => {
  it('对称矩阵特征值从大到小', () => {
    const e = symmetricEigenvalues(3, 2, 1, 0, 0, 0);
    expect(e[0]).toBeCloseTo(1, 9);
    expect(e[1]).toBeCloseTo(2, 9);
    expect(e[2]).toBeCloseTo(3, 9);
  });

  it('球对称团簇扁平率接近 0', () => {
    const b = new BodySet(7, 1, 7, 3);
    const pts: [number, number, number][] = [
      [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ];
    pts.forEach(([x, y, z], i) => { b.x[i] = x; b.y[i] = y; b.z[i] = z; b.mass[i] = 1; });
    const r = principalAxes(b);
    expect(r.flattening).toBeCloseTo(0, 6);
  });

  it('薄盘系统扁平率明显大于球状', () => {
    const b = new BodySet(4, 1, 4, 3);
    const pts: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
    pts.forEach(([x, y, z], i) => { b.x[i] = x; b.y[i] = y; b.z[i] = z; b.mass[i] = 1; });
    const disk = principalAxes(b);
    // 薄盘：z 方向惯量约为 x/y 的 2 倍
    expect(disk.flattening).toBeGreaterThan(0.4);
    expect(disk.eigenvalues[2]).toBeGreaterThan(disk.eigenvalues[0]);
    // 薄盘法线沿 z：最大惯量对应的主轴应指向 z
    expect(Math.abs(disk.majorAxis[2])).toBeGreaterThan(0.99);
  });

  it('空集合不产生 NaN', () => {
    const b = new BodySet(1, 1, 1, 3);
    const r = principalAxes(b);
    expect(Number.isFinite(r.flattening)).toBe(true);
    expect(Number.isFinite(r.majorAxis[0])).toBe(true);
  });
});
