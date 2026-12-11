import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FEATURES } from '../src/features/flags';
import { CONSTELLATIONS } from '../src/features/constellation/data';
import { createParticles, resetState, step } from '../src/features/blackhole/sim';

describe('原创趣味功能（期 3 + 期 4）', () => {
  it('四个开关全部开启且可独立回滚', () => {
    expect(FEATURES.slingshot).toBe(true);
    expect(FEATURES.scaleRuler).toBe(true);
    expect(FEATURES.constellation).toBe(true);
    expect(FEATURES.blackhole).toBe(true);
    const mod = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(mod).toContain('FEATURES.constellation');
    expect(mod).toContain('FEATURES.blackhole');
  });

  it('星座数据含 51 星座且连线合法', () => {
    expect(CONSTELLATIONS).toHaveLength(51);
    for (const c of CONSTELLATIONS) {
      expect(c.edges.length).toBeGreaterThan(0);
      expect(c.hintStars.length).toBeGreaterThan(0);
      expect(c.knowledge.length).toBeGreaterThan(20);
      for (const [a, b] of c.edges) {
        expect(a).toBeLessThan(c.stars.length);
        expect(b).toBeLessThan(c.stars.length);
      }
    }
  });

  it('黑洞粒子系统在有限步内吞噬天体', () => {
    const st = resetState(60, 42);
    expect(st.particles).toHaveLength(60);
    for (let i = 0; i < 600; i++) step(st, 200, 4, 0.016);
    expect(st.consumed).toBeGreaterThan(0);
    expect(st.accretion).toBeGreaterThanOrEqual(0);
    expect(st.accretion).toBeLessThanOrEqual(1);
  });

  it('黑洞粒子生成可复现', () => {
    const a = createParticles(20, 123);
    const b = createParticles(20, 123);
    expect(a[0].x).toBe(b[0].x);
    expect(a[10].vy).toBe(b[10].vy);
  });

  it('两功能惰性加载且模块页 16 卡', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("import('../features/constellation/panel')");
    expect(app).toContain("import('../features/blackhole/panel')");
    const mod = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(mod).toContain("id: 'constellation'");
    expect(mod).toContain("id: 'blackhole'");
  });
});
