import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG, SAFE_VY, SAFE_VX, createState, step, autopilot, runAuto,
  LANDER_LEVELS, createLevelState, runAutoLevel,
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

describe('月面着陆器 · 关卡', () => {
  it('提供 50 个关卡且配置/初始状态合法', () => {
    expect(LANDER_LEVELS).toHaveLength(50);
    for (const lv of LANDER_LEVELS) {
      expect(lv.config.fuel).toBeGreaterThan(0);
      expect(lv.config.maxThrust).toBeGreaterThan(lv.config.gravity);
      expect(lv.config.padHalf).toBeGreaterThan(0);
      expect(lv.name.length).toBeGreaterThan(0);
      const s = createLevelState(LANDER_LEVELS.indexOf(lv));
      expect(s.status).toBe('flying');
      expect(s.y).toBeGreaterThan(0);
    }
  });

  it('每关都能自动驾驶软着陆（关卡可通关）', () => {
    for (let i = 0; i < LANDER_LEVELS.length; i++) {
      const { final } = runAutoLevel(i);
      expect(final.status, `第 ${i + 1} 关 ${LANDER_LEVELS[i].name} 应可软着陆`).toBe('landed');
    }
  });

  it('createLevelState 覆盖可选初始状态', () => {
    const farPad = LANDER_LEVELS.find((l) => l.id === 'far-pad')!;
    const idx = LANDER_LEVELS.indexOf(farPad);
    const s = createLevelState(idx);
    expect(s.x).toBe(farPad.start![0]);
    expect(s.vx).toBe(farPad.start![2]);
  });

  it('关卡难度递进：后期关卡配置更苛刻', () => {
    const early = LANDER_LEVELS[0].config;
    const finale = LANDER_LEVELS[LANDER_LEVELS.length - 1].config;
    expect(finale.padHalf).toBeLessThan(early.padHalf);
    expect(finale.gravity).toBeGreaterThan(early.gravity);
  });
});

describe('月面着陆器 · 触地姿态判定', () => {
  it('无推力自由落体时，倾角滑杆不影响软着陆判定', () => {
    // 物理上无推力时姿态不改变运动；此前实现会把 angle=60 误判为"姿态倾斜"
    const cfg = { gravity: 9, maxThrust: 22, fuel: 10, padX: 500, padHalf: 100 };
    // y 很低 + 初始下降速度在 SAFE_VY 内，自由落体触地时仍安全
    const start = { ...createState(cfg), x: 500, y: 6, vx: 0, vy: -8, fuel: 0 };
    // 用 step 推进到触地：推力 0、倾角 60
    let s = start;
    for (let i = 0; i < 120 && s.status === 'flying'; i++) s = step(s, cfg, 0, 60, 1 / 60);
    expect(s.status).toBe('landed');
  });

  it('有推力且倾角过大仍判坠毁', () => {
    const cfg = { gravity: 9, maxThrust: 22, fuel: 10, padX: 500, padHalf: 100 };
    const start = { ...createState(cfg), x: 500, y: 20, vx: 0, vy: -10, fuel: 5 };
    let s = start;
    for (let i = 0; i < 120 && s.status === 'flying'; i++) s = step(s, cfg, 0.5, 50, 1 / 60);
    // 推力存在时 50° 超阈值（或由此产生的横速超限），必须坠毁而非自动放行
    expect(s.status).toBe('crashed');
  });
});
