import { describe, expect, it } from 'vitest';
import {
  equalTimeSectors, normalizeOrbit, orbitMetrics, positionAtE, positionAtTime,
  solveEccentricAnomaly, speedAt, sweptAreaFraction, KEPLER_LAWS,
} from '../src/features/kepler/sim';

describe('第五期原创功能：开普勒实验室', () => {
  it('第三定律：T = 2π√(a³/μ)，a³/T² 恒定', () => {
    const a1 = orbitMetrics({ a: 1, e: 0, mu: 1 });
    const a2 = orbitMetrics({ a: 4, e: 0.5, mu: 1 });
    expect(a1.period).toBeCloseTo(2 * Math.PI, 10);
    expect(a2.period).toBeCloseTo(2 * Math.PI * 8, 10);
    expect(1 ** 3 / a1.period ** 2).toBeCloseTo(4 ** 3 / a2.period ** 2, 10);
  });

  it('周期与偏心率无关（同 a 不同 e）', () => {
    const a = orbitMetrics({ a: 3, e: 0, mu: 1 });
    const b = orbitMetrics({ a: 3, e: 0.8, mu: 1 });
    expect(a.period).toBeCloseTo(b.period, 10);
  });

  it('椭圆几何：近日点/远日点/焦距/面积', () => {
    const m = orbitMetrics({ a: 5, e: 0.6, mu: 1 });
    expect(m.periapsis).toBeCloseTo(2, 10);
    expect(m.apoapsis).toBeCloseTo(8, 10);
    expect(m.focalDistance).toBeCloseTo(3, 10);
    expect(m.semiMinor).toBeCloseTo(4, 10);
    expect(m.area).toBeCloseTo(Math.PI * 20, 10);
    expect(m.specificEnergy).toBeCloseTo(-0.1, 10);
  });

  it('开普勒方程迭代收敛：M = E − e·sinE', () => {
    for (const e of [0, 0.2, 0.6, 0.9]) {
      for (const M of [0, 0.7, 2, 4.5, 6]) {
        const E = solveEccentricAnomaly(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(M, 11);
      }
    }
  });

  it('偏近点角位置：近日点在 +x，远日点在 −x', () => {
    const o = { a: 3, e: 0.5, mu: 1 };
    const peri = positionAtE(o, 0);
    const apo = positionAtE(o, Math.PI);
    expect(peri.r).toBeCloseTo(1.5, 10);
    expect(apo.r).toBeCloseTo(4.5, 10);
    expect(peri.x).toBeGreaterThan(0);
    expect(apo.x).toBeLessThan(0);
    expect(peri.y).toBeCloseTo(0, 10);
  });

  it('面积定律：等时间扫过等面积占比', () => {
    const o = { a: 3, e: 0.7, mu: 1 };
    // 1/4 周期对应 E 解出的面积占比应为 0.25
    const q = solveEccentricAnomaly(Math.PI / 2, o.e);
    expect(sweptAreaFraction(o, q)).toBeCloseTo(0.25, 10);
    const h = solveEccentricAnomaly(Math.PI, o.e);
    expect(sweptAreaFraction(o, h)).toBeCloseTo(0.5, 10);
  });

  it('等时扇区分段数量为 count，端点闭合', () => {
    const sectors = equalTimeSectors({ a: 2, e: 0.5, mu: 1 }, 12);
    expect(sectors).toHaveLength(12);
    for (const s of sectors) expect(s).toHaveLength(4);
    expect(sectors[0][0]).toBeCloseTo(sectors[sectors.length - 1][2], 8);
  });

  it('活力公式：近日点速度 > 远日点速度', () => {
    const o = { a: 3, e: 0.6, mu: 1 };
    const m = orbitMetrics(o);
    expect(speedAt(o, m.periapsis)).toBeGreaterThan(speedAt(o, m.apoapsis));
    // 圆轨道速度 = √(μ/r)
    expect(speedAt({ a: 2, e: 0, mu: 4 }, 2)).toBeCloseTo(Math.sqrt(2), 10);
  });

  it('positionAtTime：一个周期后回到近日点', () => {
    const o = { a: 2, e: 0.4, mu: 1.5 };
    const m = orbitMetrics(o);
    const p0 = positionAtTime(o, 0);
    const p1 = positionAtTime(o, m.period);
    expect(p0.x).toBeCloseTo(p1.x, 8);
    expect(p0.y).toBeCloseTo(p1.y, 8);
  });

  it('非法输入归一化 + 三定律文案齐全', () => {
    expect(normalizeOrbit(-1, 2, 0)).toEqual({ a: 1, e: 0.95, mu: 1 });
    expect(KEPLER_LAWS).toHaveLength(3);
    expect(KEPLER_LAWS.map((k) => k.id)).toEqual(['orbit', 'area', 'period']);
  });
});
