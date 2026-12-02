import { describe, expect, it } from 'vitest';
import { checkEnergyConservation, keplerThirdLaw } from '../src/core/experiments';

describe('fun(500) 交互式物理实验', () => {
  it('开普勒第三定律：T²/a³ 为常数且与 4π²/GM 一致', () => {
    const e = keplerThirdLaw();
    expect(e.passed).toBe(true);
    expect(e.samples).toHaveLength(5);
    const expected = (4 * Math.PI * Math.PI) / 1;
    for (const s of e.samples) expect(s.ratio).toBeCloseTo(expected, 6);
  });

  it('中心质量变化时常数随之变化', () => {
    const e = keplerThirdLaw(4);
    expect(e.samples[0].ratio).toBeCloseTo(Math.PI * Math.PI, 6);
    expect(e.passed).toBe(true);
  });

  it('能量守恒判据按相对漂移判定', () => {
    expect(checkEnergyConservation(-1, -1.0005).passed).toBe(true);
    expect(checkEnergyConservation(-1, -1.01).passed).toBe(false);
    expect(checkEnergyConservation(0, 1).passed).toBe(false);
  });
});
