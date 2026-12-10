import { describe, expect, it } from 'vitest';
import {
  backgroundStars, einsteinRadius, imageAngles, lensSourceDistance, magnification,
  normalizeLens, traceRay, LENS_PRESETS, LENS_KNOWLEDGE,
} from '../src/features/lensing/sim';

describe('第五期原创功能：引力透镜', () => {
  it('归一化：非法参数回退', () => {
    expect(normalizeLens(-1, 0, 0)).toEqual({ massSun: 1e11, dL: 1, dS: 2 });
    const c = normalizeLens(1e11, 5, 3);
    expect(c.dS).toBeGreaterThan(c.dL);
  });

  it('D_LS = D_S − D_L 且非负', () => {
    const c = normalizeLens(1e11, 1, 3);
    expect(lensSourceDistance(c)).toBeCloseTo(2, 10);
    expect(lensSourceDistance(normalizeLens(1, 3, 3))).toBeGreaterThan(0);
  });

  it('爱因斯坦半径：∝ √M，数量级正确', () => {
    const base = normalizeLens(1e11, 1, 3);
    const e1 = einsteinRadius(base);
    const e4 = einsteinRadius(normalizeLens(4e11, 1, 3));
    expect(e4 / e1).toBeCloseTo(2, 8);
    expect(e1).toBeGreaterThan(0.1);
    expect(e1).toBeLessThan(10); // 星系透镜约 1 角秒量级
  });

  it('透镜方程：β=0 成爱因斯坦环，两像等半径', () => {
    const [a, b] = imageAngles(1, 0);
    expect(a).toBeCloseTo(1, 10);
    expect(b).toBeCloseTo(1, 10);
  });

  it('透镜方程：像角满足 β = θ − θ_E²/θ', () => {
    const tE = 0.8, beta = 0.3;
    const [thPlus] = imageAngles(tE, beta);
    expect(thPlus - (tE * tE) / thPlus).toBeCloseTo(beta, 10);
    expect(imageAngles(tE, beta)[1]).toBeLessThan(imageAngles(tE, beta)[0]);
  });

  it('放大率：越靠近爱因斯坦环越大', () => {
    expect(magnification(1, 1.01)).toBeGreaterThan(magnification(1, 2));
    expect(magnification(1, 10)).toBeCloseTo(1, 3);
    expect(magnification(1, 3)).toBeGreaterThan(1);
  });

  it('光线追踪：偏折方向朝透镜，小 b 偏折更大', () => {
    const small = traceRay(0.5, 1);
    const large = traceRay(2, 1);
    // b>0 光线向下（朝透镜）偏折，终点 y 更小
    expect(small[5]).toBeLessThan(small[1]);
    expect(large[5]).toBeLessThan(large[1]);
    expect(Math.abs(small[5] - small[1])).toBeGreaterThan(Math.abs(large[5] - large[1]));
    expect(small.every(Number.isFinite)).toBe(true);
  });

  it('背景星场：种子可复现、数量正确', () => {
    const a = backgroundStars(42, 50);
    const b = backgroundStars(42, 50);
    expect(a).toEqual(b);
    expect(a).toHaveLength(50);
    expect(a.every((s) => Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1)).toBe(true);
  });

  it('预设与知识卡齐全', () => {
    expect(LENS_PRESETS).toHaveLength(4);
    expect(LENS_KNOWLEDGE).toHaveLength(3);
  });
});
