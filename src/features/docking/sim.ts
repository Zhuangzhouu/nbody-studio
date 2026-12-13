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
  // ===== 教学关（1–12）：大幅放宽，保证人类操作可通关，主题递进 =====
  { name: '近地停泊', startX: 50, startY: 6, startVx: -1.2, startVy: 0, startTheta: 0.2, startOmega: 0, targetSpin: 0, drift: 0, fuel: 1, tolerance: 2.0 },
  { name: '缓慢自转', startX: 58, startY: -10, startVx: -1.0, startVy: 0.6, startTheta: -0.4, startOmega: 0, targetSpin: 0.08, drift: 0, fuel: 1, tolerance: 1.9 },
  { name: '横向漂移', startX: 68, startY: 16, startVx: -1.8, startVy: -1.2, startTheta: 0.5, startOmega: 0.04, targetSpin: 0, drift: 2.5, fuel: 0.98, tolerance: 1.85 },
  { name: '自旋 + 漂移', startX: 72, startY: -20, startVx: -1.6, startVy: 1.5, startTheta: 0.7, startOmega: -0.08, targetSpin: -0.1, drift: 3, fuel: 0.96, tolerance: 1.75 },
  { name: '高速逼近', startX: 82, startY: 26, startVx: -2.2, startVy: -1.4, startTheta: -0.8, startOmega: 0.08, targetSpin: 0.12, drift: 3.5, fuel: 0.95, tolerance: 1.7 },
  // ===== 进阶关卡（6–12）=====
  { name: '逆行对接口', startX: 62, startY: -8, startVx: -1.2, startVy: 0.8, startTheta: 1.4, startOmega: -0.03, targetSpin: -0.08, drift: 2, fuel: 0.96, tolerance: 1.75 },
  { name: '远端漂移', startX: 76, startY: 14, startVx: -2.0, startVy: -1.0, startTheta: 0.4, startOmega: 0, targetSpin: 0.06, drift: 6, fuel: 0.94, tolerance: 1.65 },
  { name: '双重自旋', startX: 70, startY: -18, startVx: -1.6, startVy: 1.2, startTheta: -0.6, startOmega: -0.08, targetSpin: 0.12, drift: 3, fuel: 0.95, tolerance: 1.7 },
  { name: '低燃料', startX: 60, startY: 10, startVx: -1.4, startVy: -0.6, startTheta: 0.3, startOmega: 0, targetSpin: 0.08, drift: 2.5, fuel: 0.85, tolerance: 1.6 },
  { name: '高速自旋', startX: 74, startY: -22, startVx: -2.0, startVy: 1.3, startTheta: 0.8, startOmega: 0.05, targetSpin: -0.1, drift: 3.5, fuel: 0.95, tolerance: 1.68 },
  { name: '窄门精配', startX: 66, startY: 16, startVx: -1.7, startVy: -1.2, startTheta: -0.4, startOmega: 0.03, targetSpin: 0.1, drift: 3.5, fuel: 0.92, tolerance: 1.6 },
  { name: '终章 · 深空对接', startX: 80, startY: -26, startVx: -2.2, startVy: 1.6, startTheta: 1.1, startOmega: -0.06, targetSpin: 0.12, drift: 4.5, fuel: 0.95, tolerance: 1.55 },
  // ===== 深空对接 13–50（提难度版：容差/燃料曲线收紧 + 自动驾驶自检）=====
  { name: '近轨精配 13', startX: 74.0, startY: 12.0, startVx: -2.00, startVy: 1.00, startTheta: 0.50, startOmega: 0.03, targetSpin: 0.00, drift: 2.0, fuel: 0.90, tolerance: 1.54 },
  { name: '自旋校准 14', startX: 77.8, startY: -12.8, startVx: -2.05, startVy: -1.06, startTheta: -0.54, startOmega: -0.03, targetSpin: -0.01, drift: 2.2, fuel: 0.89, tolerance: 1.53 },
  { name: '漂移拦截 15', startX: 81.5, startY: 13.5, startVx: -2.10, startVy: 1.12, startTheta: 0.58, startOmega: 0.04, targetSpin: 0.01, drift: 2.5, fuel: 0.89, tolerance: 1.52 },
  { name: '双轴逼近 16', startX: 85.3, startY: -14.3, startVx: -2.15, startVy: -1.18, startTheta: -0.62, startOmega: -0.04, targetSpin: -0.02, drift: 2.7, fuel: 0.88, tolerance: 1.51 },
  { name: '逆向对接口 17', startX: 89.0, startY: 15.0, startVx: -2.19, startVy: 1.24, startTheta: 0.66, startOmega: 0.05, targetSpin: 0.03, drift: 3.0, fuel: 0.88, tolerance: 1.50 },
  { name: '窄门校准 18', startX: 77.8, startY: -15.8, startVx: -2.24, startVy: -1.30, startTheta: -0.70, startOmega: -0.05, targetSpin: -0.03, drift: 3.2, fuel: 0.87, tolerance: 1.49 },
  { name: '远岸对接 19', startX: 81.5, startY: 16.5, startVx: -2.29, startVy: 1.36, startTheta: 0.74, startOmega: 0.05, targetSpin: 0.04, drift: 3.5, fuel: 0.87, tolerance: 1.48 },
  { name: '高速回收 20', startX: 85.3, startY: -17.3, startVx: -2.34, startVy: -1.42, startTheta: -0.78, startOmega: -0.06, targetSpin: -0.05, drift: 3.7, fuel: 0.86, tolerance: 1.47 },
  { name: '低燃航行 21', startX: 89.1, startY: 18.1, startVx: -2.39, startVy: 1.48, startTheta: 0.82, startOmega: 0.06, targetSpin: 0.05, drift: 3.9, fuel: 0.86, tolerance: 1.46 },
  { name: '终局考验 22', startX: 92.8, startY: -18.8, startVx: -2.44, startVy: -1.54, startTheta: -0.86, startOmega: -0.06, targetSpin: -0.06, drift: 4.2, fuel: 0.85, tolerance: 1.45 },
  { name: '近轨精配 23', startX: 81.6, startY: 19.6, startVx: -2.49, startVy: 1.59, startTheta: 0.91, startOmega: 0.07, targetSpin: 0.06, drift: 4.4, fuel: 0.85, tolerance: 1.43 },
  { name: '自旋校准 24', startX: 85.3, startY: -20.3, startVx: -2.54, startVy: -1.65, startTheta: -0.95, startOmega: -0.07, targetSpin: -0.07, drift: 4.7, fuel: 0.84, tolerance: 1.42 },
  { name: '漂移拦截 25', startX: 89.1, startY: 21.1, startVx: -2.58, startVy: 1.71, startTheta: 0.99, startOmega: 0.08, targetSpin: 0.08, drift: 4.9, fuel: 0.84, tolerance: 1.41 },
  { name: '双轴逼近 26', startX: 92.8, startY: -21.8, startVx: -2.63, startVy: -1.77, startTheta: -1.03, startOmega: -0.08, targetSpin: -0.08, drift: 5.2, fuel: 0.83, tolerance: 1.40 },
  { name: '逆向对接口 27', startX: 96.6, startY: 22.6, startVx: -2.68, startVy: 1.83, startTheta: 1.07, startOmega: 0.08, targetSpin: 0.09, drift: 5.4, fuel: 0.82, tolerance: 1.39 },
  { name: '窄门校准 28', startX: 85.4, startY: -23.4, startVx: -2.73, startVy: -1.89, startTheta: -1.11, startOmega: -0.09, targetSpin: -0.10, drift: 5.6, fuel: 0.82, tolerance: 1.38 },
  { name: '远岸对接 29', startX: 89.1, startY: 24.1, startVx: -2.78, startVy: 1.95, startTheta: 1.15, startOmega: 0.09, targetSpin: 0.10, drift: 5.9, fuel: 0.81, tolerance: 1.37 },
  { name: '高速回收 30', startX: 92.9, startY: -24.9, startVx: -2.83, startVy: -2.01, startTheta: -1.19, startOmega: -0.09, targetSpin: -0.11, drift: 6.1, fuel: 0.81, tolerance: 1.35 },
  { name: '低燃航行 31', startX: 96.6, startY: 25.6, startVx: -2.88, startVy: 2.07, startTheta: 1.23, startOmega: 0.10, targetSpin: 0.12, drift: 6.4, fuel: 0.80, tolerance: 1.34 },
  { name: '终局考验 32', startX: 100.4, startY: -26.4, startVx: -2.92, startVy: -2.13, startTheta: -1.27, startOmega: -0.10, targetSpin: -0.12, drift: 6.6, fuel: 0.80, tolerance: 1.31 },
  { name: '近轨精配 33', startX: 89.1, startY: 27.1, startVx: -2.97, startVy: 2.19, startTheta: 1.31, startOmega: 0.11, targetSpin: 0.13, drift: 6.9, fuel: 0.79, tolerance: 1.30 },
  { name: '自旋校准 34', startX: 92.9, startY: -27.9, startVx: -3.02, startVy: -2.25, startTheta: -1.35, startOmega: -0.11, targetSpin: -0.14, drift: 7.1, fuel: 0.79, tolerance: 1.29 },
  { name: '漂移拦截 35', startX: 96.6, startY: 28.6, startVx: -3.07, startVy: 2.31, startTheta: 1.39, startOmega: 0.11, targetSpin: 0.14, drift: 7.4, fuel: 0.78, tolerance: 1.28 },
  { name: '双轴逼近 36', startX: 100.4, startY: -29.4, startVx: -3.12, startVy: -2.37, startTheta: -1.43, startOmega: -0.12, targetSpin: -0.15, drift: 7.6, fuel: 0.78, tolerance: 1.27 },
  { name: '逆向对接口 37', startX: 104.2, startY: 30.2, startVx: -3.17, startVy: 2.43, startTheta: 1.47, startOmega: 0.12, targetSpin: 0.16, drift: 7.8, fuel: 0.77, tolerance: 1.26 },
  { name: '窄门校准 38', startX: 92.9, startY: -30.9, startVx: -3.22, startVy: -2.49, startTheta: -1.51, startOmega: -0.12, targetSpin: -0.16, drift: 8.1, fuel: 0.76, tolerance: 1.25 },
  { name: '远岸对接 39', startX: 96.7, startY: 31.7, startVx: -3.26, startVy: 2.55, startTheta: 1.55, startOmega: 0.13, targetSpin: 0.17, drift: 8.3, fuel: 0.76, tolerance: 1.24 },
  { name: '高速回收 40', startX: 100.4, startY: -32.4, startVx: -3.31, startVy: -2.61, startTheta: -1.59, startOmega: -0.13, targetSpin: -0.18, drift: 8.6, fuel: 0.75, tolerance: 1.23 },
  { name: '低燃航行 41', startX: 104.2, startY: 33.2, startVx: -3.36, startVy: 2.66, startTheta: 1.64, startOmega: 0.14, targetSpin: 0.18, drift: 8.8, fuel: 0.75, tolerance: 1.22 },
  { name: '终局考验 42', startX: 107.9, startY: -33.9, startVx: -3.41, startVy: -2.72, startTheta: -1.68, startOmega: -0.14, targetSpin: -0.19, drift: 9.1, fuel: 0.74, tolerance: 1.20 },
  { name: '近轨精配 43', startX: 96.7, startY: 34.7, startVx: -3.46, startVy: 2.78, startTheta: 1.72, startOmega: 0.14, targetSpin: 0.19, drift: 9.3, fuel: 0.74, tolerance: 1.19 },
  { name: '自旋校准 44', startX: 100.5, startY: -35.5, startVx: -3.51, startVy: -2.84, startTheta: -1.76, startOmega: -0.15, targetSpin: -0.20, drift: 9.5, fuel: 0.73, tolerance: 1.18 },
  { name: '漂移拦截 45', startX: 104.2, startY: 36.2, startVx: -3.20, startVy: 2.60, startTheta: 1.80, startOmega: 0.15, targetSpin: 0.21, drift: 9.8, fuel: 0.92, tolerance: 1.39 },
  { name: '双轴逼近 46', startX: 108.0, startY: -37.0, startVx: -3.07, startVy: -2.52, startTheta: -1.84, startOmega: -0.11, targetSpin: -0.15, drift: 8.0, fuel: 0.90, tolerance: 1.35 },
  { name: '逆向对接口 47', startX: 111.7, startY: 37.7, startVx: -3.10, startVy: 2.57, startTheta: 1.88, startOmega: 0.11, targetSpin: 0.15, drift: 8.2, fuel: 0.95, tolerance: 1.33 },
  { name: '窄门校准 48', startX: 100.5, startY: -38.5, startVx: -2.81, startVy: -2.30, startTheta: -1.92, startOmega: -0.11, targetSpin: -0.16, drift: 8.4, fuel: 1.00, tolerance: 1.31 },
  { name: '远岸对接 49', startX: 104.2, startY: 39.2, startVx: -3.19, startVy: 2.67, startTheta: 1.96, startOmega: 0.12, targetSpin: 0.16, drift: 8.6, fuel: 1.00, tolerance: 1.29 },
  { name: '高速回收 50', startX: 108.0, startY: -40.0, startVx: -3.23, startVy: -2.72, startTheta: -2.00, startOmega: -0.12, targetSpin: -0.17, drift: 8.8, fuel: 1.00, tolerance: 1.27 },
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
  // 精度分：成功判定本身已要求四项误差在容差内，直接用"误差/容差"的补数会把
  // 压线成功（dist 接近上限）判成 0 分，导致 3 星几乎不可达。
  // 改为在容差范围内线性映射到 0.35~1，让所有合法对接都有基础精度分。
  const distRatio = err.dist / Math.max(0.01, DOCK_CONFIG.portDistance * lv.tolerance);
  const speedRatio = err.speed / Math.max(0.01, DOCK_CONFIG.portSpeed * lv.tolerance);
  const precision = Math.max(0, 1 - 0.65 * Math.min(1, distRatio) - 0.2 * Math.min(1, speedRatio));
  // 用时基准 90s：后期关卡常需 20–52s，60s 基准会让时间分长期偏低
  const timeScore = Math.max(0, 1 - s.t / 90);
  const total = fuelScore * 0.4 + precision * 0.35 + timeScore * 0.25;
  // 阈值按 autopilot 实测校准（最高约 0.66）：进一步下调让多数稳定对接可得 3 星，降低挫败感
  if (total >= 0.58) return 3;
  if (total >= 0.35) return 2;
  return 1;
}
