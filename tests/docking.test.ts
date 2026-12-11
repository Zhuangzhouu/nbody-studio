import { describe, it, expect } from 'vitest';
import {
  createDock, stepDock, dockErrors, dockStars, portPosition, targetCenter,
  wrapAngle, DOCK_LEVELS, DOCK_CONFIG, type DockControls, type DockState,
} from '../src/features/docking/sim';

const IDLE: DockControls = { thrust: 0, strafe: 0, rotate: 0 };

/** 把飞船直接放到端口上并匹配速度/姿态，用于判定测试 */
function atPort(level = 0): DockState {
  const s = createDock(level);
  const p = portPosition(s);
  const spin = DOCK_LEVELS[level].targetSpin;
  const c = Math.cos(s.targetAngle), sn = Math.sin(s.targetAngle);
  return {
    ...s,
    x: p.x, y: p.y,
    vx: -sn * spin * DOCK_CONFIG.portDistance * 3,
    vy: c * spin * DOCK_CONFIG.portDistance * 3,
    theta: s.targetAngle,
    omega: spin,
  };
}

/** 自动驾驶（同上，用来验证关卡可通关） */
function auto(s: DockState): DockControls {
  const p = portPosition(s), dx = p.x - s.x, dy = p.y - s.y, dist = Math.hypot(dx, dy);
  const desired = Math.atan2(dy, dx);
  const targetSpeed = Math.min(6, dist * 0.35);
  const evx = Math.cos(desired) * targetSpeed - s.vx, evy = Math.sin(desired) * targetSpeed - s.vy;
  const c = Math.cos(s.theta), sn = Math.sin(s.theta);
  return {
    thrust: Math.max(-1, Math.min(1, (evx * c + evy * sn) / DOCK_CONFIG.thrustAccel * 6)),
    strafe: Math.max(-1, Math.min(1, (-evx * sn + evy * c) / DOCK_CONFIG.strafeAccel * 6)),
    rotate: Math.max(-1, Math.min(1, (wrapAngle((dist < 30 ? s.targetAngle : desired) - s.theta) * 2 - (s.omega - DOCK_LEVELS[s.level].targetSpin) * 1.2) / DOCK_CONFIG.angularAccel)),
  };
}

describe('轨道对接 · 几何与判定', () => {
  it('wrapAngle 归一化到 (-π, π]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI * 2)).toBeCloseTo(0);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI * 3)).toBeCloseTo(Math.PI);
  });

  it('目标端口随目标角旋转', () => {
    const a = portPosition(createDock(0));
    const b = portPosition({ ...createDock(0), targetAngle: Math.PI / 2 });
    expect(Math.abs(a.x - b.x)).toBeGreaterThan(1);
    expect(Math.abs(a.y - b.y)).toBeGreaterThan(1);
  });

  it('在端口上且速度/姿态匹配 → 满足对接', () => {
    const s = atPort(0);
    const e = dockErrors(s);
    expect(e.dist).toBeCloseTo(0);
    expect(e.ok).toBe(true);
    expect(dockStars(stepDock(s, IDLE, 1 / 60))).toBeGreaterThanOrEqual(1);
  });

  it('速度过大 → 不满足对接', () => {
    const s = { ...atPort(0), vx: 40 };
    expect(dockErrors(s).ok).toBe(false);
  });

  it('姿态偏差过大 → 不满足对接', () => {
    const s = { ...atPort(0), theta: atPort(0).targetAngle + 1.2 };
    expect(dockErrors(s).ok).toBe(false);
  });
});

describe('轨道对接 · 物理与资源', () => {
  it('主推沿机头方向加速', () => {
    const s = { ...createDock(0), theta: 0, vx: 0, vy: 0, x: 0, y: 0 };
    const r = stepDock(s, { thrust: 1, strafe: 0, rotate: 0 }, 0.05);
    expect(r.vx).toBeGreaterThan(0);
    expect(Math.abs(r.vy)).toBeLessThan(0.01);
  });

  it('燃料消耗且耗尽后无法加速', () => {
    let s = { ...createDock(0), fuel: 0.02, theta: 0, vx: 0, vy: 0 };
    for (let i = 0; i < 20; i++) s = stepDock(s, { thrust: 1, strafe: 0, rotate: 0 }, 0.05);
    expect(s.fuel).toBe(0);
    const v = s.vx;
    s = stepDock(s, { thrust: 1, strafe: 0, rotate: 0 }, 0.05);
    expect(s.vx).toBeCloseTo(v);
  });

  it('快速撞击目标本体 → 船体损毁', () => {
    const c = targetCenter(createDock(0));
    const s = { ...createDock(0), x: c.x + 1, y: c.y, vx: -40, vy: 0 };
    const r = stepDock(s, IDLE, 0.05);
    expect(r.status).toBe('crashed');
    expect(r.hull).toBe(0);
  });

  it('对接成功后不再推进', () => {
    const s = { ...atPort(0), status: 'docked' as const };
    expect(stepDock(s, { thrust: 1, strafe: 0, rotate: 0 }, 0.05)).toBe(s);
  });

  it('step 不修改原 state', () => {
    const s = createDock(0);
    stepDock(s, { thrust: 1, strafe: 0, rotate: 0 }, 0.05);
    expect(s.vx).toBe(DOCK_LEVELS[0].startVx);
    expect(s.t).toBe(0);
  });
});

describe('轨道对接 · 关卡与星级', () => {
  it('五十关难度参数整体递进', () => {
    expect(DOCK_LEVELS).toHaveLength(50);
    // 容差整体收紧（允许个别关为可通关性微调放宽）
    expect(DOCK_LEVELS[DOCK_LEVELS.length - 1].tolerance).toBeLessThan(DOCK_LEVELS[0].tolerance);
    // 后期关卡燃料更紧张或目标更难
    expect(DOCK_LEVELS[DOCK_LEVELS.length - 1].fuel).toBeLessThanOrEqual(DOCK_LEVELS[0].fuel);
  });

  it('每关都能在燃料耗尽前自动驾驶对接成功', () => {
    for (let lv = 0; lv < DOCK_LEVELS.length; lv++) {
      let s = createDock(lv);
      let i = 0;
      while (s.status === 'flying' && i < 60 * 80) { s = stepDock(s, auto(s), 1 / 60); i++; }
      expect(s.status, `第 ${lv + 1} 关应可对接`).toBe('docked');
      expect(dockStars(s)).toBeGreaterThanOrEqual(1);
    }
  });

  it('星级随剩余燃料/精度/用时变化', () => {
    const perfect = { ...atPort(0), status: 'docked' as const, fuel: 1, t: 1 };
    const wasteful = { ...atPort(0), status: 'docked' as const, fuel: 0.05, t: 55 };
    expect(dockStars(perfect)).toBe(3);
    expect(dockStars(wasteful)).toBeLessThan(dockStars(perfect));
    expect(dockStars(createDock(0))).toBe(0); // 未完成不给星
  });
});

describe('轨道对接 · 精度评分边界', () => {
  it('压线成功的对接仍获得精度分（修复 precision 恒为 0）', () => {
    // 构造距离接近容差上限的合法对接：旧公式 1 - dist/(cap) - speed项 会变负被 clamp 到 0，
    // 导致只有压线成功永远拿不到 3 星；新公式在容差内线性映射，压线也能拿 2 星以上。
    const s = atPort(0);
    const cap = DOCK_CONFIG.portDistance * DOCK_LEVELS[0].tolerance;
    const nearLimit = {
      ...s,
      x: s.x + cap * 0.92,
      status: 'docked' as const, fuel: 1, t: 2,
    };
    const precise = { ...s, status: 'docked' as const, fuel: 1, t: 2 };
    // 两者都合法对接；精确对接 3 星，压线对接至少 2 星（精度分不再归零）
    expect(dockStars(precise)).toBe(3);
    expect(dockStars(nearLimit)).toBeGreaterThanOrEqual(2);
    expect(dockStars(nearLimit)).toBeLessThanOrEqual(dockStars(precise));
  });
});
