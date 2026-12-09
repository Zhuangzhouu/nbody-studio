import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SPECIAL_STARS, specialStarById } from '../src/core/special-stars';
import { buildMultiTimeline } from '../src/core/evolution-timeline';

describe('fun(250) 三项功能', () => {
  it('假想星扩充到 14 种且新增种类完整', () => {
    expect(SPECIAL_STARS).toHaveLength(14);
    for (const id of ['wolfRayet', 'pulsar', 'thorneZytkow', 'dysonStar', 'antimatterStar', 'brownDwarf', 'giantG', 'strangeStar']) {
      const s = specialStarById(id);
      expect(s).toBeDefined();
      expect(s!.phases.length).toBeGreaterThanOrEqual(3);
      expect(s!.phases[0].color).toBe(s!.color);
    }
  });

  it('新增四种排布覆盖 2D/3D 与 UI', () => {
    const types = readFileSync(new URL('../src/core/types.ts', import.meta.url), 'utf8');
    for (const d of ['ring', 'spiral', 'trojan', 'shell']) {
      expect(types).toContain(`'${d}'`);
    }
    const gen = readFileSync(new URL('../src/core/generator.ts', import.meta.url), 'utf8');
    for (const fn of ['fillRing2D', 'fillSpiral2D', 'fillTrojan2D', 'fillRing3D', 'fillSpiral3D', 'fillTrojan3D', 'fillShell3D']) {
      expect(gen).toContain(`function ${fn}`);
    }
    const ui = readFileSync(new URL('../src/ui/controls.ts', import.meta.url), 'utf8');
    expect(ui).toContain("value: 'spiral'");
  });

  it('多星时间轴构造正确', () => {
    const m = buildMultiTimeline([{ mass: 1 }, { mass: 5 }, { mass: 20 }]);
    expect(m.members).toHaveLength(3);
    expect(m.totalMyr).toBeGreaterThan(0);
    for (const member of m.members) {
      expect(member.model.phases.length).toBeGreaterThan(0);
      expect(member.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('多星 UI 接线完整', () => {
    const src = readFileSync(new URL('../src/ui/evolution-timeline.ts', import.meta.url), 'utf8');
    expect(src).toContain('setMulti(');
    expect(src).toContain('renderStaticMulti()');
    expect(src).toContain('renderHrMulti()');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('onRequestMultiStar:');
  });
});
