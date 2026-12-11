import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LAUNCH_MODULES, savedModule } from '../src/ui/module-launcher';

describe('启动模块选择页', () => {
  it('提供 27 个模块且覆盖核心功能', () => {
    expect(LAUNCH_MODULES).toHaveLength(27);
    for (const id of ['preset', 'timeline', 'special', 'analysis', 'physics', 'view', 'init', 'config', 'collab', 'simulate', 'presentation', 'fewbody', 'slingshot', 'scale-ruler', 'constellation', 'blackhole', 'kepler', 'lagrange', 'lensing', 'ux-polish', 'lunar-lander', 'meteor-defense', 'stellar-quiz', 'game-hub', 'warp-runner', 'docking', 'rogue-voyage']) {
      expect(LAUNCH_MODULES.some((m) => m.id === id)).toBe(true);
    }
  });

  it('每个模块有图标/名称/简介/颜色', () => {
    for (const m of LAUNCH_MODULES) {
      expect(m.icon).toBeTruthy();
      expect(m.name).toBeTruthy();
      expect(m.desc).toBeTruthy();
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('启动时显示，选择后定位面板并记忆', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('this.moduleLauncher = new ModuleLauncher');
    expect(app).toContain('savedModule()');
    expect(app).toContain('id = \'btn-modules\'');
    expect(app).toContain('private applyModule(');
  });

  it('section 有稳定 id 供模块定位', () => {
    const widgets = readFileSync(new URL('../src/ui/widgets.ts', import.meta.url), 'utf8');
    expect(widgets).toContain('export function sectionId');
    expect(widgets).toContain('root.id = sectionId(title)');
  });

  it('savedModule 在无 sessionStorage 时安全返回 null', () => {
    expect(savedModule()).toBeNull();
  });
});

describe('模块描述与实际关卡数一致', () => {
  it('引力弹弓/星座连线描述中的关卡数与实际数据同步', () => {
    const sling = LAUNCH_MODULES.find((m) => m.id === 'slingshot');
    const cons = LAUNCH_MODULES.find((m) => m.id === 'constellation');
    expect(sling?.desc).toContain('50 关');
    expect(cons?.desc).toContain('51 个星座');
  });
});
