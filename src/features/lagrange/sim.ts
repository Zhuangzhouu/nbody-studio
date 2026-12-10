/**
 * 原创趣味功能 · 拉格朗日点探索核心。
 *
 * 复用 src/core/lagrange.ts 的平衡点求解（共转系），再加：
 *  - CR3BP（圆型限制性三体）运动方程的 RK4 积分，模拟测试粒子；
 *  - 稳定性判定：L4/L5 仅在 μ < μ_Routh 时稳定，L1/L2/L3 恒不稳定；
 *  - 质量比 → 真实天体系统预设。
 *
 * 无量纲单位：两体间距 a=1、总质量=1、G=1、角速度 ω=1。
 */

import { lagrangePoints, massRatio, type LagrangePoint } from '../../core/lagrange';

/** Routh 稳定判据：μ < (1−√(23/27))/2 ≈ 0.03852 时 L4/L5 线性稳定。 */
export const ROUTH_MU = (1 - Math.sqrt(23 / 27)) / 2;

export interface Vec2 { x: number; y: number }

export interface LagrangeSystem {
  mu: number;
  /** 主天体 (-μ, 0)、次天体 (1−μ, 0) */
  primary: Vec2;
  secondary: Vec2;
  points: LagrangePoint[];
}

/** 建立共转系系统。mu ∈ (0, 0.5]，非法回退 1e-3。 */
export function buildSystem(mu: number): LagrangeSystem {
  const m = Number.isFinite(mu) && mu > 0 && mu <= 0.5 ? mu : 1e-3;
  return {
    mu: m,
    primary: { x: -m, y: 0 },
    secondary: { x: 1 - m, y: 0 },
    points: lagrangePoints(m),
  };
}

/** 由两体质量求质量比（约定 m1 ≥ m2，返回 μ=m2/(m1+m2)）。 */
export function ratioFromMasses(m1: number, m2: number): number {
  const hi = Math.max(m1, m2), lo = Math.min(m1, m2);
  return massRatio(hi, lo);
}

/** 某个平衡点是否线性稳定。 */
export function isStable(id: LagrangePoint['id'], mu: number): boolean {
  if (id === 'L4' || id === 'L5') return mu < ROUTH_MU;
  return false;
}

/** CR3BP 状态 [x, y, vx, vy] 的导数。 */
export function deriv(s: readonly number[], mu: number): [number, number, number, number] {
  const [x, y, vx, vy] = s;
  const dx1 = x + mu, dx2 = x - 1 + mu;
  const r1 = Math.max(1e-8, (dx1 * dx1 + y * y) ** 1.5);
  const r2 = Math.max(1e-8, (dx2 * dx2 + y * y) ** 1.5);
  const ax = 2 * vy + x - (1 - mu) * dx1 / r1 - mu * dx2 / r2;
  const ay = -2 * vx + y - (1 - mu) * y / r1 - mu * y / r2;
  return [vx, vy, ax, ay];
}

/** RK4 单步推进测试粒子。 */
export function step(s: readonly number[], mu: number, dt: number): [number, number, number, number] {
  const add = (a: readonly number[], b: readonly number[], h: number): number[] =>
    [a[0] + b[0] * h, a[1] + b[1] * h, a[2] + b[2] * h, a[3] + b[3] * h];
  const k1 = deriv(s, mu);
  const k2 = deriv(add(s, k1, dt / 2), mu);
  const k3 = deriv(add(s, k2, dt / 2), mu);
  const k4 = deriv(add(s, k3, dt), mu);
  return [
    s[0] + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
    s[1] + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
    s[2] + (dt / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
    s[3] + (dt / 6) * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]),
  ];
}

export interface SimResult {
  /** 轨迹采样 [x,y,...] */
  path: number[];
  /** 最终与平衡点的距离 */
  finalDist: number;
  /** 是否逃逸（飞离系统 > 3） */
  escaped: boolean;
  /** 轨迹相对平衡点的最大偏离 */
  maxDeviation: number;
}

/**
 * 在平衡点附近放置一个带小扰动的测试粒子并积分。
 * perturb 为初始偏移半径；绕行圈数由 steps×dt 决定。
 */
export function simulateParticle(
  point: LagrangePoint, mu: number, perturb = 0.02, steps = 2400, dt = 0.02,
): SimResult {
  let s: number[] = [point.x + perturb, point.y + perturb * 0.3, 0, 0];
  const path: number[] = [s[0], s[1]];
  let maxDev = 0;
  let escaped = false;
  for (let i = 0; i < steps; i++) {
    s = step(s, mu, dt);
    const d = Math.hypot(s[0] - point.x, s[1] - point.y);
    maxDev = Math.max(maxDev, d);
    if (i % 6 === 0) path.push(s[0], s[1]);
    if (Math.hypot(s[0], s[1]) > 3) { escaped = true; break; }
  }
  return {
    path,
    finalDist: Math.hypot(s[0] - point.x, s[1] - point.y),
    escaped,
    maxDeviation: maxDev,
  };
}

/** 真实系统预设：显示用质量比。 */
export const SYSTEM_PRESETS = [
  { name: '日–地', mu: 3.003e-6 },
  { name: '地–月', mu: 0.01215 },
  { name: '日–木', mu: 9.545e-4 },
  { name: '冥–卡戎', mu: 0.1085 },
  { name: '等质量双星', mu: 0.5 },
] as const;

/** 知识卡。 */
export const LAGRANGE_KNOWLEDGE = [
  { title: '什么是拉格朗日点', text: '在两个天体的引力与离心力恰好平衡的位置，一个小天体可以与它们保持相对静止。共转系中共有 5 个这样的点。' },
  { title: 'L1 / L2 / L3', text: '三个共线点，位于两体连线上。它们是不稳定平衡 —— 稍有扰动就会远离，需要探测器不断修正轨道。' },
  { title: 'L4 / L5', text: '与两体构成等边三角形的两个点。当质量比 μ 小于约 0.0385（Routh 判据）时稳定，行星会自然聚集形成"特洛伊群"。' },
] as const;
