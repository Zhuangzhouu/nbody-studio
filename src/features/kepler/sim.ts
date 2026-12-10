/**
 * 原创趣味功能 · 开普勒实验室核心（纯函数、零依赖）。
 *
 * 演示开普勒三大定律：
 *  1. 轨道定律：所有行星绕恒星的轨道是椭圆，恒星位于一个焦点。
 *  2. 面积定律：等时扫过等面积 —— 用偏近点角 E 的参数式精确计算。
 *  3. 周期定律：T² ∝ a³ —— T = 2π√(a³/μ)。
 *
 * 单位自洽：a 用归一化单位，μ = GM，T 与 μ 保持同口径。
 * 不依赖主内核 BodySet，独立可回滚。
 */

export interface KeplerOrbit {
  /** 半长轴（归一化单位） */
  a: number;
  /** 偏心率 0 ≤ e < 1 */
  e: number;
  /** 标准引力参数 μ = GM > 0 */
  mu: number;
}

export interface OrbitMetrics {
  /** 周期 T = 2π√(a³/μ) */
  period: number;
  /** 近日点 r_min = a(1−e) */
  periapsis: number;
  /** 远日点 r_max = a(1+e) */
  apoapsis: number;
  /** 半短轴 b = a√(1−e²) */
  semiMinor: number;
  /** 焦距 c = ae（焦点到椭圆中心） */
  focalDistance: number;
  /** 椭圆总面积 πab */
  area: number;
  /** 比轨道能量 ε = −μ/(2a) */
  specificEnergy: number;
}

/** 归一化轨道参数：非法输入回退到安全值。 */
export function normalizeOrbit(a: number, e: number, mu: number): KeplerOrbit {
  const sa = Number.isFinite(a) && a > 0 ? a : 1;
  const se = Number.isFinite(e) ? Math.min(0.95, Math.max(0, e)) : 0;
  const sm = Number.isFinite(mu) && mu > 0 ? mu : 1;
  return { a: sa, e: se, mu: sm };
}

/** 开普勒第三定律 + 椭圆几何量。 */
export function orbitMetrics(o: KeplerOrbit): OrbitMetrics {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const b = k.a * Math.sqrt(Math.max(0, 1 - k.e * k.e));
  return {
    period: 2 * Math.PI * Math.sqrt((k.a ** 3) / k.mu),
    periapsis: k.a * (1 - k.e),
    apoapsis: k.a * (1 + k.e),
    semiMinor: b,
    focalDistance: k.a * k.e,
    area: Math.PI * k.a * b,
    specificEnergy: -k.mu / (2 * k.a),
  };
}

/**
 * 牛顿迭代解开普勒方程 M = E − e·sinE。
 * M 为平近点角（弧度，0..2π 自动归一），返回偏近点角 E。
 */
export function solveEccentricAnomaly(M: number, e: number): number {
  const k = Number.isFinite(e) ? Math.min(0.95, Math.max(0, e)) : 0;
  const m = Number.isFinite(M) ? M : 0;
  // 归一到 [0, 2π)，迭代更稳定
  const twoPi = 2 * Math.PI;
  let target = m % twoPi;
  if (target < 0) target += twoPi;
  let E = target + k * Math.sin(target); // 初值
  for (let i = 0; i < 32; i++) {
    const f = E - k * Math.sin(E) - target;
    const fp = 1 - k * Math.cos(E);
    if (Math.abs(fp) < 1e-12) break;
    const dE = f / fp;
    E -= dE;
    if (Math.abs(dE) < 1e-13) break;
  }
  return E;
}

/** 椭圆轨道上偏近点角 E 处的位置（焦点为原点，近日点沿 +x）。 */
export function positionAtE(o: KeplerOrbit, E: number): { x: number; y: number; r: number } {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const x = k.a * (cosE - k.e);
  const y = k.a * Math.sqrt(Math.max(0, 1 - k.e * k.e)) * sinE;
  return { x, y, r: Math.hypot(x, y) };
}

/** 由时间 t 求位置（先求平近点角 M，再解 E）。 */
export function positionAtTime(o: KeplerOrbit, t: number): { x: number; y: number; r: number; E: number; M: number } {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const { period } = orbitMetrics(k);
  const M = (2 * Math.PI * t) / Math.max(1e-12, period);
  const E = solveEccentricAnomaly(M, k.e);
  const p = positionAtE(k, E);
  return { ...p, E, M };
}

/**
 * 开普勒第二定律：从近日点（E=0）走到偏近点角 E 扫过的面积占比。
 * A(E)/A_total = (E − e·sinE) / (2π) —— 与 E 一一对应，等时等面积。
 */
export function sweptAreaFraction(o: KeplerOrbit, E: number): number {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const twoPi = 2 * Math.PI;
  let f = (E - k.e * Math.sin(E)) / twoPi;
  f = ((f % 1) + 1) % 1;
  return f;
}

/** 在指定 E 区间的轨道速度（活力公式 v = √(μ(2/r − 1/a))）。 */
export function speedAt(o: KeplerOrbit, r: number): number {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const term = 2 / Math.max(1e-12, r) - 1 / k.a;
  return Math.sqrt(Math.max(0, k.mu * term));
}

/** 采样整条轨道的等时分段（用于画等面积扇形）。 */
export function equalTimeSectors(o: KeplerOrbit, count: number): number[][] {
  const k = normalizeOrbit(o.a, o.e, o.mu);
  const n = Math.max(3, Math.min(24, Math.floor(count)));
  const Es: number[] = [];
  for (let i = 0; i <= n; i++) {
    const M = (2 * Math.PI * i) / n;
    Es.push(solveEccentricAnomaly(M, k.e));
  }
  const sectors: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = positionAtE(k, Es[i]);
    const b = positionAtE(k, Es[i + 1]);
    sectors.push([a.x, a.y, b.x, b.y]);
  }
  return sectors;
}

/** 三定律知识卡。 */
export const KEPLER_LAWS = [
  { id: 'orbit', title: '第一定律 · 轨道定律', text: '所有行星绕太阳运动的轨道都是椭圆，太阳位于椭圆的一个焦点上。' },
  { id: 'area', title: '第二定律 · 面积定律', text: '行星与太阳的连线在相同时间内扫过相同面积 —— 近日点快、远日点慢。' },
  { id: 'period', title: '第三定律 · 周期定律', text: '所有行星轨道半长轴三次方与周期平方之比都相等：a³/T² = μ/(4π²)。' },
] as const;
