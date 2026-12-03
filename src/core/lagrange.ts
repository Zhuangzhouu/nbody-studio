/**
 * fun(500) 第四轮：共转系拉格朗日点求解。
 *
 * 两体系统（质量 M1 ≥ M2，间距 a）在共转坐标系中有 5 个平衡点：
 * - L1/L2/L3 在连线上，需数值求解共转势梯度为零；
 * - L4/L5 与两体构成等边三角形（解析解）。
 *
 * 纯函数、零依赖；坐标原点在质心，x 轴指向次天体 m2。
 */

export interface LagrangePoint {
  id: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  x: number;
  y: number;
  /** 共转势梯度的模长，越接近 0 越精确。 */
  residual: number;
}

/** 无量纲质量比 μ = m2/(m1+m2)，约定 μ ∈ (0, 0.5]。 */
export function massRatio(m1: number, m2: number): number {
  if (!(m1 > 0) || !(m2 > 0)) return NaN;
  return m2 / (m1 + m2);
}

/**
 * 共转系有效势沿 x 轴的梯度：
 * f(x) = x − (1−μ)(x+μ)/|x+μ|³ − μ(x−1+μ)/|x−1+μ|³
 * 其中距离以 a 归一化，主天体位于 x=−μ，次天体位于 x=1−μ。
 */
function colinearGradient(x: number, mu: number): number {
  const d1 = x + mu;
  const d2 = x - 1 + mu;
  const a1 = Math.abs(d1), a2 = Math.abs(d2);
  if (a1 < 1e-12 || a2 < 1e-12) return NaN;
  return x - (1 - mu) * d1 / (a1 ** 3) - mu * d2 / (a2 ** 3);
}

/** 二分法求梯度零点。 */
function bisect(lo: number, hi: number, mu: number): number {
  let flo = colinearGradient(lo, mu);
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = colinearGradient(mid, mu);
    if (!Number.isFinite(fm)) break;
    if ((flo < 0) === (fm < 0)) { lo = mid; flo = fm; }
    else hi = mid;
    if (hi - lo < 1e-14) break;
  }
  return (lo + hi) / 2;
}

/**
 * 求全部 5 个拉格朗日点（以间距 a=1 归一化；调用方乘 a 得实际距离）。
 * μ 非法时返回空数组。
 */
export function lagrangePoints(mu: number): LagrangePoint[] {
  if (!(mu > 0) || !(mu <= 0.5)) return [];
  const out: LagrangePoint[] = [];
  // L1 在主次天体之间：(−μ, 1−μ)
  const l1 = bisect(-mu + 1e-9, 1 - mu - 1e-9, mu);
  // L2 在次天体外侧：(1−μ, +∞)，取 2 为上界足够
  const l2 = bisect(1 - mu + 1e-9, 3, mu);
  // L3 在主天体另一侧：(−∞, −μ)，取 −3 为下界
  const l3 = bisect(-3, -mu - 1e-9, mu);
  for (const [id, x] of [['L1', l1], ['L2', l2], ['L3', l3]] as const) {
    const r = Math.abs(colinearGradient(x, mu));
    if (Number.isFinite(r)) out.push({ id, x, y: 0, residual: r });
  }
  // L4/L5：等边三角形，质心系坐标
  out.push({ id: 'L4', x: 0.5 - mu, y: Math.sqrt(3) / 2, residual: 0 });
  out.push({ id: 'L5', x: 0.5 - mu, y: -Math.sqrt(3) / 2, residual: 0 });
  return out;
}
