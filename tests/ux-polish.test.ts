import { describe, expect, it } from 'vitest';
import {
  clampSpeed, deltaDirection, isMeaningfulDelta, parseHudNumber, parseState,
  UX_KEY, DEFAULT_UX,
} from '../src/features/ux-polish/state';

describe('第六期体验增强', () => {
  it('速度归一化：范围 0.25–2，非法回退 1', () => {
    expect(clampSpeed(0.1)).toBe(0.25);
    expect(clampSpeed(5)).toBe(2);
    expect(clampSpeed(NaN)).toBe(1);
    expect(clampSpeed(1.5)).toBe(1.5);
  });

  it('HUD 数值解析：千分位/科学计数/复合文本', () => {
    expect(parseHudNumber('1,234')).toBe(1234);
    expect(parseHudNumber('1.2e3 Myr')).toBe(1200);
    expect(parseHudNumber('-0.05%')).toBeCloseTo(-0.05, 10);
    expect(parseHudNumber('—')).toBeNull();
  });

  it('变化方向：增/减/不变/非数值', () => {
    expect(deltaDirection('100', '120')).toBe(1);
    expect(deltaDirection('100', '80')).toBe(-1);
    expect(deltaDirection('100', '100')).toBe(0);
    expect(deltaDirection('—', '100')).toBe(0);
    expect(isMeaningfulDelta('1.0000001', '1.0000002')).toBe(false);
    expect(isMeaningfulDelta('100', '101')).toBe(true);
  });

  it('损坏存储逐字段回退默认', () => {
    expect(parseState(null)).toEqual(DEFAULT_UX);
    expect(parseState('bad')).toEqual(DEFAULT_UX);
    expect(parseState({ ripple: false, motionSpeed: 99 })).toMatchObject({ ripple: false, motionSpeed: 2 });
    expect(parseState({ hudArrows: false })).toMatchObject({ hudDelta: false });
  });

  it('存储键稳定', () => {
    expect(UX_KEY).toBe('nbody.ux-polish.v1');
  });

  it('面板接线到开关、模块页与 app', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const flags = fs.readFileSync(new URL('../src/features/flags.ts', import.meta.url), 'utf8');
    expect(flags).toContain('uxPolish');
    const mod = fs.readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(mod).toContain("id: 'ux-polish'");
    const app = fs.readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("import('../features/ux-polish/panel')");
    const css = fs.readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
    expect(css).toContain('--ux-motion-scale');
    expect(css).toContain('ux-ripple');
  });
});
