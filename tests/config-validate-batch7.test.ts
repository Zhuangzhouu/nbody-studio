import { describe, expect, it } from 'vitest';
import { validateConfig } from '../src/core/config/validate';
import { ALLOC_CAP } from '../src/core/scale-policy';

describe('配置校验回归（第 7 批）', () => {
  it('physics.dimensions 被正确读取（此前被完全忽略）', () => {
    const r = validateConfig({ physics: { dimensions: 2 } });
    expect(r.ok).toBe(true);
    expect(r.config?.dimensions).toBe(2);
    const r3 = validateConfig({ physics: { dimensions: 3 } });
    expect(r3.config?.dimensions).toBe(3);
  });

  it('非法维度被拒绝', () => {
    expect(validateConfig({ physics: { dimensions: 4 } }).ok).toBe(false);
    expect(validateConfig({ dimensions: 4 }).ok).toBe(false);
    expect(validateConfig({ dimensions: 1.5 }).ok).toBe(false);
  });

  it('顶层与 physics 维度不一致时以 physics 为准并给出警告', () => {
    const r = validateConfig({ dimensions: 2, physics: { dimensions: 3 } });
    expect(r.ok).toBe(true);
    expect(r.config?.dimensions).toBe(3);
    expect(r.warnings.join(' ')).toContain('不一致');
  });

  it('超过内存硬闸上限的 bodies 列表被拒绝', () => {
    const many = new Array(ALLOC_CAP + 1).fill({ id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 });
    expect(validateConfig({ bodies: many }).ok).toBe(false);
  });

  it('合法配置不受影响', () => {
    const r = validateConfig({ dimensions: 2, physics: { dimensions: 2 }, init: { count: 100 } });
    expect(r.ok).toBe(true);
    expect(r.config?.dimensions).toBe(2);
  });
});
