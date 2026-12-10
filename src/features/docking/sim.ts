/**
 * 轨道对接核心逻辑（纯函数，可独立测试）。
 *
 * 2D 简化：飞船有位置/速度/姿态角/角速度，目标空间站缓慢旋转并轻微漂移。
 * 玩家施加主推（沿机头）、侧推（垂直机头）、姿态推力，消耗燃料。
 * 对接判定：靠近目标端口 + 相对速度足够小 + 姿态对齐 + 角速度足够小。
 * 撞太猛则失败（船体归零）；燃料耗尽则漂流。
 */

export type DockStatus = 'flying' | 'docked' | 'crashed' | 'stranded';

export interface DockControls {
  thrust: number;   // -1..1 主推（+前 / -后）
  strafe: number;   // -1..1 侧推（+右 / -左）
  rotate: number;   // -1..1 姿态（-逆时针 / +顺时针）
}

export interface DockState {
  x: number; y: number;       // 飞船位置（相对目标）
  vx: number; vy: number;     // 速度
  theta: number;              // 姿态角（弧度，0 指向 +x）
  omega: number;              // 角速度（弧度/秒）
  fuel: number;               // 0..1
  hull: number;               // 0..1
  t: number;                  // 已用时间
  targetAngle: number;        // 目标端口角（随时间旋转）
  targetDx: number; targetDy: number; // 目标漂移速度
  level: number;
  status: DockStatus;
  maxDeviation: number;       // 记录最大偏离（教学读数）
}

export interface DockLevel {
  name: string;
  startX: number; startY: number;
  startVx: number; startVy: number;
  startTheta: number; startOmega: number;
  targetSpin: number;         // 目标旋转速度（弧度/秒）
  drift: number;              // 目标漂移幅度
  fuel: number;
  tolerance: number;          // 对接容差倍率（越小越难）
}

export const DOCK_LEVELS: readonly DockLevel[] = [
  { name: '近地停泊', startX: 60, startY: 8, startVx: -2, startVy: 0, startTheta: 0.3, startOmega: 0, targetSpin: 0, drift: 0, fuel: 1, tolerance: 1.8 },
  { name: '缓慢自转', startX: 70, startY: -14, startVx: -1.5, startVy: 1, startTheta: -0.6, startOmega: 0, targetSpin: 0.15, drift: 0, fuel: 0.95, tolerance: 1.7 },
  { name: '横向漂移', startX: 85, startY: 24, startVx: -3, startVy: -2, startTheta: 0.8, startOmega: 0.1, targetSpin: 0, drift: 4, fuel: 0.9, tolerance: 1.6 },
  { name: '自旋 + 漂移', startX: 90, startY: -28, startVx: -2.5, startVy: 2.5, startTheta: 1.1, startOmega: -0.15, targetSpin: -0.18, drift: 5, fuel: 0.88, tolerance: 1.45 },
  { name: '高速逼近', startX: 105, startY: 35, startVx: -5, startVy: -2.5, startTheta: -1.2, startOmega: 0.2, targetSpin: 0.22, drift: 6, fuel: 0.85, tolerance: 1.35 },
  // ===== 进阶关卡（6–12）=====
  { name: '逆行对接口', startX: 78, startY: -10, startVx: -1.8, startVy: 1.2, startTheta: 2.2, startOmega: -0.05, targetSpin: -0.12, drift: 3, fuel: 0.88, tolerance: 1.45 },
  { name: '远端漂移', startX: 95, startY: 18, startVx: -3.5, startVy: -1.5, startTheta: 0.6, startOmega: 0, targetSpin: 0.1, drift: 10, fuel: 0.8, tolerance: 1.25 },
  { name: '双重自旋', startX: 85, startY: -22, startVx: -2.4, startVy: 1.8, startTheta: -0.8, startOmega: -0.12, targetSpin: 0.18, drift: 4, fuel: 0.85, tolerance: 1.35 },
  { name: '低燃料', startX: 75, startY: 12, startVx: -2.2, startVy: -0.8, startTheta: 0.4, startOmega: 0, targetSpin: 0.12, drift: 4, fuel: 0.55, tolerance: 1.15 },
  { name: '高速自旋', startX: 92, startY: -28, startVx: -3, startVy: 2, startTheta: 1.1, startOmega: 0.08, targetSpin: -0.15, drift: 5, fuel: 0.9, tolerance: 1.4 },
  { name: '窄门精配', startX: 82, startY: 20, startVx: -2.5, startVy: -2, startTheta: -0.5, startOmega: 0.05, targetSpin: 0.18, drift: 6, fuel: 0.72, tolerance: 1.0 },
  { name: '终章 · 深空对接', startX: 100, startY: -34, startVx: -3.5, startVy: 2.5, startTheta: 1.6, startOmega: -0.1, targetSpin: 0.18, drift: 7, fuel: 0.92, tolerance: 1.35 },
];

export const DOCK_CONFIG = {
  thrustAccel: 7,        // 主推加速度（单位/秒²，归一到距离单位）
  strafeAccel: 4,
  angularAccel: 1.6,     // 姿态角加速度
  angularDamp: 0.6,      // 姿态阻尼（每秒衰减比例）
  fuelBurn: 0.055,       // 满推每秒燃料消耗
  portDistance: 9,       // 对接端口距离阈值（基础）
  portSpeed: 3.2,        // 相对速度阈值（基础）
  portAngle: 0.22,       // 姿态对齐阈值（弧度，基础）
  portOmega: 0.35,       // 角速度阈值（基础）
  crashSpeed: 12,        // 撞击致损速度
  hullRadius: 6,
  dtMax: 0.05,
} as const;

export function createDock(levelIndex = 0): DockState {
  const lv = DOCK_LEVELS[Math.max(0, Math.min(DOCK_LEVELS.length - 1, levelIndex))];
  return {
    x: lv.startX, y: lv.startY,
    vx: lv.startVx, vy: lv.startVy,
    theta: lv.startTheta, omega: lv.startOmega,
    fuel: lv.fuel, hull: 1, t: 0,
    targetAngle: 0,
    targetDx: lv.drift, targetDy: 0,
    level: levelIndex,
    status: 'flying',
    maxDeviation: 0,
  };
}

/** 目标端口位置（目标中心在缓慢漂移） */
export function targetCenter(s: DockState): { x: number; y: number } {
  return { x: Math.sin(s.t * 0.3) * s.targetDx, y: Math.cos(s.t * 0.22) * s.targetDy };
}

/** 目标端口朝向点 */
export function portPosition(s: DockState): { x: number; y: number } {
  const c = targetCenter(s);
  return { x: c.x + Math.cos(s.targetAngle) * DOCK_CONFIG.portDistance * 3, y: c.y + Math.sin(s.targetAngle) * DOCK_CONFIG.portDistance * 3 };
}

/** 归一化角度到 (-π, π] */
export function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

/** 当前是否满足对接条件（返回各项误差与总判定） */
export function dockErrors(s: DockState): {
  dist: number; speed: number; angle: number; omega: number; ok: boolean;
} {
  const lv = DOCK_LEVELS[s.level] ?? DOCK_LEVELS[0];
  const p = portPosition(s);
  const px = p.x - s.x, py = p.y - s.y;
  const dist = Math.hypot(px, py);
  // 目标端口速度 = 中心漂移速度 + 端口旋转切向
  const spin = lv.targetSpin;
  const cvx = Math.cos(s.t * 0.3) * s.targetDx * 0.3;
  const cvy = -Math.sin(s.t * 0.22) * s.targetDy * 0.22;
  const tvx = cvx - Math.sin(s.targetAngle) * spin * DOCK_CONFIG.portDistance * 3;
  const tvy = cvy + Math.cos(s.targetAngle) * spin * DOCK_CONFIG.portDistance * 3;
  const speed = Math.hypot(s.vx - tvx, s.vy - tvy);
  const angle = Math.abs(wrapAngle(s.theta - s.targetAngle));
  const omega = Math.abs(s.omega - spin);
  const ok = dist <= DOCK_CONFIG.portDistance * lv.tolerance
    && speed <= DOCK_CONFIG.portSpeed * lv.tolerance
    && angle <= DOCK_CONFIG.portAngle * lv.tolerance
    && omega <= DOCK_CONFIG.portOmega * lv.tolerance;
  return { dist, speed, angle, omega, ok };
}

/**
 * 推进一帧。控制输入经过夹取；燃料为 0 时无法施加推力。
 * 不修改传入 state。
 */
export function stepDock(s: DockState, controls: DockControls, dtIn: number): DockState {
  if (s.status !== 'flying') return s;
  const dt = Math.max(0, Math.min(DOCK_CONFIG.dtMax, dtIn));
  if (dt === 0) return s;

  const thrust = Math.max(-1, Math.min(1, controls.thrust));
  const strafe = Math.max(-1, Math.min(1, controls.strafe));
  const rotate = Math.max(-1, Math.min(1, controls.rotate));
  const hasFuel = s.fuel > 0;
  const c = Math.cos(s.theta), sn = Math.sin(s.theta);
  // 机头方向 (c, sn)，右侧 (-sn, c)
  let ax = 0, ay = 0;
  if (hasFuel) {
    ax += (thrust * c - strafe * sn) * DOCK_CONFIG.thrustAccel;
    ay += (thrust * sn + strafe * c) * DOCK_CONFIG.strafeAccel;
  }
  const omega = s.omega + (hasFuel ? rotate * DOCK_CONFIG.angularAccel : 0) * dt;
  const omegaDamped = omega * (1 - DOCK_CONFIG.angularDamp * dt);
  const nextTheta = s.theta + omegaDamped * dt;
  const burn = hasFuel ? (Math.abs(thrust) + Math.abs(strafe) + Math.abs(rotate) * 0.5) * DOCK_CONFIG.fuelBurn * dt : 0;
  const nextFuel = Math.max(0, s.fuel - burn);

  const lv = DOCK_LEVELS[s.level] ?? DOCK_LEVELS[0];
  let next: DockState = {
    ...s,
    x: s.x + s.vx * dt + 0.5 * ax * dt * dt,
    y: s.y + s.vy * dt + 0.5 * ay * dt * dt,
    vx: s.vx + ax * dt,
    vy: s.vy + ay * dt,
    theta: wrapAngle(nextTheta),
    omega: omegaDamped,
    fuel: nextFuel,
    t: s.t + dt,
    targetAngle: wrapAngle(s.targetAngle + lv.targetSpin * dt),
  };

  const p = portPosition(next);
  const center = targetCenter(next);
  const distToCenter = Math.hypot(next.x - center.x, next.y - center.y);
  const speed = Math.hypot(next.vx, next.vy);
  // 撞上目标本体（离中心太近且速度过快）
  if (distToCenter < DOCK_CONFIG.hullRadius && speed > DOCK_CONFIG.crashSpeed) {
    return { ...next, hull: 0, status: 'crashed' };
  }
  // 对接成功
  if (dockErrors(next).ok) return { ...next, status: 'docked' };
  // 燃料耗尽且远离目标 → 漂流失败
  if (next.fuel <= 0 && distToCenter > 140) return { ...next, status: 'stranded' };
  return next;
}

/** 三星评分：剩余燃料 40% + 对接精度 35% + 用时 25% */
export function dockStars(s: DockState): number {
  if (s.status !== 'docked') return 0;
  const lv = DOCK_LEVELS[s.level] ?? DOCK_LEVELS[0];
  const err = dockErrors(s);
  const fuelScore = Math.min(1, s.fuel / Math.max(0.01, lv.fuel));
  const precision = Math.max(0, 1 - err.dist / (DOCK_CONFIG.portDistance * lv.tolerance)
    - err.speed / (DOCK_CONFIG.portSpeed * lv.tolerance) * 0.3);
  const timeScore = Math.max(0, 1 - s.t / 60);
  const total = fuelScore * 0.4 + precision * 0.35 + timeScore * 0.25;
  if (total >= 0.72) return 3;
  if (total >= 0.45) return 2;
  return 1;
}
