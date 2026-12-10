import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG, SAFE_VY, SAFE_VX, createState, step, autopilot, runAuto,
} from '../src/features/lunar-lander/sim';

describe('月面着陆器核心', () => {
  it('自由落体（零推力）会坠毁', () => {
    let s = createState();
    for (let i = 0; i < 60 * 60 && s.status === 'flying'; i++) {
      s = step(s, DEFAULT_CONFIG, 0, 0, 1 / 60);
    }
    expect(s.status).toBe('crashed');
    expect(s.message).toContain('下降过快');
  });

  it('自动驾驶可稳定软着陆且关卡可通关', () => {
    for (let k = 0; k < 5; k++) {
      const { final } = runAuto(DEFAULT_CONFIG);
      expect(final.status).toBe('landed');
      expect(Math.abs(final.x - DEFAULT_CONFIG.padX)).toBeLessThanOrEqual(DEFAULT_CONFIG.padHalf);
      expect(final.fuel).toBeGreaterThan(0);
      expect(final.t).toBeLessThan(60);
    }
  });

  it('软着陆后速度归零、状态锁定', () => {
    const { final } = runAuto(DEFAULT_CONFIG);
    expect(final.vx).toBe(0);
    expect(final.vy).toBe(0);
    const locked = step(final, DEFAULT_CONFIG, 1, 0, 1 / 60);
    expect(locked).toBe(final);
  });

  it('推力随燃料消耗，耗尽后无法再加速', () => {
    let s = createState({ ...DEFAULT_CONFIG, fuel: 0.2 });
    s = step(s, DEFAULT_CONFIG, 1, 0, 0.1);
    expect(s.fuel).toBeCloseTo(0.1, 2);
    s = step(s, DEFAULT_CONFIG, 1, 0, 0.2);
    expect(s.fuel).toBe(0);
    // 燃料为 0 时自由落体：vy 应减少（向下加速）
    const vy0 = s.vy;
    s = step(s, DEFAULT_CONFIG, 1, 0, 0.1);
    expect(s.vy).toBeLessThan(vy0);
  });

  it('右倾推力产生正的横向加速度', () => {
    let s = createState();
    s.vx = 0;
    const r = step(s, DEFAULT_CONFIG, 1, 40, 1 / 60);
    const l = step(s, DEFAULT_CONFIG, 1, -40, 1 / 60);
    expect(r.vx).toBeGreaterThan(0);
    expect(l.vx).toBeLessThan(0);
  });

  it('偏离着陆坪即使慢速也坠毁', () => {
    const s = { ...createState(), x: 100, y: 2, vy: -5, vx: 0, fuel: 5 };
    const r = step(s, DEFAULT_CONFIG, 0, 0, 0.3);
    expect(r.status).toBe('crashed');
    expect(r.message).toContain('偏离着陆坪');
  });

  it('自动控制在合理范围内输出推力与倾角', () => {
    const s = createState();
    const a = autopilot(s, DEFAULT_CONFIG);
    expect(a.thrust).toBeGreaterThanOrEqual(0);
    expect(a.thrust).toBeLessThanOrEqual(1);
    expect(a.angle).toBeGreaterThanOrEqual(-50);
    expect(a.angle).toBeLessThanOrEqual(50);
  });

  it('安全阈值常量合理', () => {
    expect(SAFE_VY).toBeGreaterThan(0);
    expect(SAFE_VX).toBeGreaterThan(0);
    expect(SAFE_VY).toBeGreaterThan(SAFE_VX);
  });
});
