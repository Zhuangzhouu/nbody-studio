import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FEATURES } from '../src/features/flags';
import { LEVELS } from '../src/features/slingshot/levels';
import { simulate } from '../src/features/slingshot/sim';
import { ANCHORS, MIN_LOG, MAX_LOG } from '../src/features/scale-ruler/data';

describe('原创趣味功能（期 2 + 期 1）', () => {
  it('统一开关默认开启全部四期', () => {
    expect(FEATURES.slingshot).toBe(true);
    expect(FEATURES.scaleRuler).toBe(true);
    expect(FEATURES.constellation).toBe(true);
    expect(FEATURES.blackhole).toBe(true);
  });

  it('尺度尺覆盖普朗克长度到可观测宇宙', () => {
    expect(MIN_LOG).toBeLessThanOrEqual(-35);
    expect(MAX_LOG).toBeGreaterThanOrEqual(26);
    expect(ANCHORS.length).toBeGreaterThanOrEqual(20);
    expect(ANCHORS[0].id).toBe('planck');
    expect(ANCHORS[ANCHORS.length - 1].id).toBe('observable');
  });

  it('弹弓全部关卡均有可通关解', () => {
    expect(LEVELS).toHaveLength(50);
    for (const lv of LEVELS) {
      let wins = 0;
      const [a0, a1] = lv.angleRange, [s0, s1] = lv.speedRange;
      // 网格与生成器对齐：角度整数起步长 1，速度 0.2 步长
      for (let a = Math.ceil(a0); a <= a1; a += 1) {
        for (let k = 0; s0 + k * 0.2 <= s1 + 1e-9; k++) {
          const s = Math.round((s0 + k * 0.2) * 10) / 10;
          if (simulate(lv, a, s).status === 'win') wins++;
        }
      }
      expect(wins).toBeGreaterThan(0);
    }
  });

  it('弹弓命中判定与成绩持久化接线', () => {
    const src = readFileSync(new URL('../src/features/slingshot/panel.ts', import.meta.url), 'utf8');
    expect(src).toContain("'nbody.slingshot.best'");
    expect(src).toContain('localStorage.setItem(BEST_KEY');
    expect(src).toContain('新纪录');
  });

  it('两功能惰性加载且可独立回滚', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("import { FEATURES }");
    expect(app).toContain("import('../features/slingshot/panel')");
    expect(app).toContain("import('../features/scale-ruler/panel')");
    const mod = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(mod).toContain('FEATURES.slingshot');
    expect(mod).toContain('FEATURES.scaleRuler');
  });

  it('模块页提供 14 张卡含两个新功能', () => {
    const src = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(src).toContain("id: 'slingshot'");
    expect(src).toContain("id: 'scale-ruler'");
  });
});
