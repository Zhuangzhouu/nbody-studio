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
  // ===== 深空对接 13–50（参数化生成 + 自动驾驶自检）=====
  { name: '近轨精配 13', startX: 72.0, startY: 10.0, startVx: -1.80, startVy: 0.80, startTheta: 0.40, startOmega: 0.02, targetSpin: 0.00, drift: 0.0, fuel: 0.92, tolerance: 1.50 },
  { name: '自旋校准 14', startX: 75.6, startY: -10.5, startVx: -1.83, startVy: -0.84, startTheta: -0.43, startOmega: -0.02, targetSpin: -0.00, drift: 0.2, fuel: 0.92, tolerance: 1.49 },
  { name: '漂移拦截 15', startX: 79.3, startY: 11.1, startVx: -1.87, startVy: 0.88, startTheta: 0.46, startOmega: 0.03, targetSpin: 0.01, drift: 0.3, fuel: 0.92, tolerance: 1.49 },
  { name: '双轴逼近 16', startX: 82.9, startY: -11.6, startVx: -1.90, startVy: -0.93, startTheta: -0.49, startOmega: -0.03, targetSpin: -0.01, drift: 0.5, fuel: 0.91, tolerance: 1.48 },
  { name: '逆向对接口 17', startX: 86.5, startY: 12.2, startVx: -1.93, startVy: 0.97, startTheta: 0.52, startOmega: 0.03, targetSpin: 0.02, drift: 0.7, fuel: 0.91, tolerance: 1.47 },
  { name: '窄门校准 18', startX: 75.1, startY: -12.7, startVx: -1.97, startVy: -1.01, startTheta: -0.55, startOmega: -0.03, targetSpin: -0.02, drift: 0.8, fuel: 0.91, tolerance: 1.46 },
  { name: '远岸对接 19', startX: 78.8, startY: 13.3, startVx: -2.00, startVy: 1.05, startTheta: 0.57, startOmega: 0.04, targetSpin: 0.03, drift: 1.0, fuel: 0.91, tolerance: 1.46 },
  { name: '高速回收 20', startX: 82.4, startY: -13.8, startVx: -2.03, startVy: -1.09, startTheta: -0.60, startOmega: -0.04, targetSpin: -0.03, drift: 1.2, fuel: 0.90, tolerance: 1.45 },
  { name: '低燃航行 21', startX: 86.0, startY: 14.3, startVx: -2.07, startVy: 1.13, startTheta: 0.63, startOmega: 0.04, targetSpin: 0.03, drift: 1.3, fuel: 0.90, tolerance: 1.44 },
  { name: '终局考验 22', startX: 89.6, startY: -14.9, startVx: -2.10, startVy: -1.18, startTheta: -0.66, startOmega: -0.04, targetSpin: -0.04, drift: 1.5, fuel: 0.90, tolerance: 1.43 },
  { name: '近轨精配 23', startX: 78.3, startY: 15.4, startVx: -2.13, startVy: 1.22, startTheta: 0.69, startOmega: 0.04, targetSpin: 0.04, drift: 1.7, fuel: 0.90, tolerance: 1.43 },
  { name: '自旋校准 24', startX: 81.9, startY: -16.0, startVx: -2.17, startVy: -1.26, startTheta: -0.72, startOmega: -0.05, targetSpin: -0.05, drift: 1.8, fuel: 0.89, tolerance: 1.42 },
  { name: '漂移拦截 25', startX: 85.5, startY: 16.5, startVx: -2.20, startVy: 1.30, startTheta: 0.75, startOmega: 0.05, targetSpin: 0.05, drift: 2.0, fuel: 0.89, tolerance: 1.41 },
  { name: '双轴逼近 26', startX: 89.1, startY: -17.0, startVx: -2.23, startVy: -1.34, startTheta: -0.78, startOmega: -0.05, targetSpin: -0.05, drift: 2.2, fuel: 0.89, tolerance: 1.41 },
  { name: '逆向对接口 27', startX: 92.8, startY: 17.6, startVx: -2.27, startVy: 1.38, startTheta: 0.81, startOmega: 0.06, targetSpin: 0.06, drift: 2.3, fuel: 0.89, tolerance: 1.40 },
  { name: '窄门校准 28', startX: 81.4, startY: -18.1, startVx: -2.30, startVy: -1.43, startTheta: -0.84, startOmega: -0.06, targetSpin: -0.06, drift: 2.5, fuel: 0.88, tolerance: 1.39 },
  { name: '远岸对接 29', startX: 85.0, startY: 18.7, startVx: -2.33, startVy: 1.47, startTheta: 0.87, startOmega: 0.06, targetSpin: 0.07, drift: 2.7, fuel: 0.88, tolerance: 1.38 },
  { name: '高速回收 30', startX: 88.6, startY: -19.2, startVx: -2.37, startVy: -1.51, startTheta: -0.90, startOmega: -0.06, targetSpin: -0.07, drift: 2.8, fuel: 0.88, tolerance: 1.38 },
  { name: '低燃航行 31', startX: 92.3, startY: 19.8, startVx: -2.40, startVy: 1.55, startTheta: 0.92, startOmega: 0.07, targetSpin: 0.08, drift: 3.0, fuel: 0.88, tolerance: 1.37 },
  { name: '终局考验 32', startX: 95.9, startY: -20.3, startVx: -2.43, startVy: -1.59, startTheta: -0.95, startOmega: -0.07, targetSpin: -0.08, drift: 3.2, fuel: 0.87, tolerance: 1.36 },
  { name: '近轨精配 33', startX: 84.5, startY: 20.8, startVx: -2.47, startVy: 1.63, startTheta: 0.98, startOmega: 0.07, targetSpin: 0.08, drift: 3.3, fuel: 0.87, tolerance: 1.35 },
  { name: '自旋校准 34', startX: 88.1, startY: -21.4, startVx: -2.50, startVy: -1.68, startTheta: -1.01, startOmega: -0.07, targetSpin: -0.09, drift: 3.5, fuel: 0.87, tolerance: 1.35 },
  { name: '漂移拦截 35', startX: 91.8, startY: 21.9, startVx: -2.53, startVy: 1.72, startTheta: 1.04, startOmega: 0.07, targetSpin: 0.09, drift: 3.7, fuel: 0.87, tolerance: 1.34 },
  { name: '双轴逼近 36', startX: 95.4, startY: -22.5, startVx: -2.57, startVy: -1.76, startTheta: -1.07, startOmega: -0.08, targetSpin: -0.10, drift: 3.8, fuel: 0.86, tolerance: 1.33 },
  { name: '逆向对接口 37', startX: 99.0, startY: 23.0, startVx: -2.60, startVy: 1.80, startTheta: 1.10, startOmega: 0.08, targetSpin: 0.10, drift: 4.0, fuel: 0.86, tolerance: 1.33 },
  { name: '窄门校准 38', startX: 87.6, startY: -23.5, startVx: -2.63, startVy: -1.84, startTheta: -1.13, startOmega: -0.08, targetSpin: -0.10, drift: 4.2, fuel: 0.86, tolerance: 1.32 },
  { name: '远岸对接 39', startX: 91.3, startY: 24.1, startVx: -2.67, startVy: 1.88, startTheta: 1.16, startOmega: 0.08, targetSpin: 0.11, drift: 4.3, fuel: 0.86, tolerance: 1.31 },
  { name: '高速回收 40', startX: 94.9, startY: -24.6, startVx: -2.70, startVy: -1.93, startTheta: -1.19, startOmega: -0.09, targetSpin: -0.11, drift: 4.5, fuel: 0.85, tolerance: 1.30 },
  { name: '低燃航行 41', startX: 98.5, startY: 25.2, startVx: -2.73, startVy: 1.97, startTheta: 1.22, startOmega: 0.09, targetSpin: 0.12, drift: 4.7, fuel: 0.85, tolerance: 1.30 },
  { name: '终局考验 42', startX: 102.1, startY: -25.7, startVx: -2.77, startVy: -2.01, startTheta: -1.25, startOmega: -0.09, targetSpin: -0.12, drift: 4.8, fuel: 0.85, tolerance: 1.29 },
  { name: '近轨精配 43', startX: 90.8, startY: 26.3, startVx: -2.80, startVy: 2.05, startTheta: 1.27, startOmega: 0.10, targetSpin: 0.13, drift: 5.0, fuel: 0.85, tolerance: 1.28 },
  { name: '自旋校准 44', startX: 94.4, startY: -26.8, startVx: -2.83, startVy: -2.09, startTheta: -1.30, startOmega: -0.10, targetSpin: -0.13, drift: 5.2, fuel: 0.84, tolerance: 1.27 },
  { name: '漂移拦截 45', startX: 98.0, startY: 27.3, startVx: -2.87, startVy: 2.13, startTheta: 1.33, startOmega: 0.10, targetSpin: 0.13, drift: 5.3, fuel: 0.84, tolerance: 1.27 },
  { name: '双轴逼近 46', startX: 101.6, startY: -27.9, startVx: -2.90, startVy: -2.17, startTheta: -1.36, startOmega: -0.10, targetSpin: -0.14, drift: 5.5, fuel: 0.84, tolerance: 1.26 },
  { name: '逆向对接口 47', startX: 105.3, startY: 28.4, startVx: -2.93, startVy: 2.22, startTheta: 1.39, startOmega: 0.11, targetSpin: 0.14, drift: 5.7, fuel: 0.84, tolerance: 1.25 },
  { name: '窄门校准 48', startX: 93.9, startY: -29.0, startVx: -2.97, startVy: -2.26, startTheta: -1.42, startOmega: -0.11, targetSpin: -0.15, drift: 5.8, fuel: 0.83, tolerance: 1.24 },
  { name: '远岸对接 49', startX: 97.5, startY: 29.5, startVx: -3.00, startVy: 2.30, startTheta: 1.45, startOmega: 0.11, targetSpin: 0.15, drift: 6.0, fuel: 0.83, tolerance: 1.24 },
  { name: '高速回收 50', startX: 101.1, startY: -30.0, startVx: -3.03, startVy: -2.34, startTheta: -1.48, startOmega: -0.11, targetSpin: -0.15, drift: 6.2, fuel: 0.83, tolerance: 1.23 },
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
