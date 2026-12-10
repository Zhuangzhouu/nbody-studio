/**
 * 原创趣味功能 · 引力透镜核心（纯函数、零依赖）。
 *
 * 点质量薄透镜近似：
 *  - 爱因斯坦半径 θ_E = √( 4GM/c² · D_LS/(D_L·D_S) )
 *  - 透镜方程 β = θ − θ_E²/θ，一个背景源成两个像
 *  - 光线经过透镜平面时偏折 α = θ_E²/θ
 *
 * 真实单位口径：M 用太阳质量 M☉，距离用 Gpc，θ_E 用角秒。
 * G=c 取 SI 常量保证数量级准确；可视化部分再归一化到画布。
 */

const GPC_M = 3.0856775814913673e25;   // 1 Gpc 的米数
const GM_SUN_C2 = 1476.625;            // GM☉/c²，米
const RAD_TO_ARCSEC = 206264.806247;

export interface LensConfig {
  /** 透镜质量（太阳质量 M☉） */
  massSun: number;
  /** 观测者→透镜距离（Gpc） */
  dL: number;
  /** 观测者→源距离（Gpc） */
  dS: number;
}

/** 归一化透镜配置，非法值回退。 */
export function normalizeLens(massSun: number, dL: number, dS: number): LensConfig {
  const m = Number.isFinite(massSun) && massSun > 0 ? massSun : 1e11;
  const l = Number.isFinite(dL) && dL > 0 ? dL : 1;
  const s = Number.isFinite(dS) && dS > 0 ? Math.max(dS, l * 1.001) : 2;
  return { massSun: m, dL: l, dS: s };
}

/** 透镜→源距离 D_LS（Gpc），平坦宇宙的视线几何。 */
export function lensSourceDistance(c: LensConfig): number {
  return Math.max(1e-6, c.dS - c.dL);
}

/** 爱因斯坦半径（角秒）。 */
export function einsteinRadius(c: LensConfig): number {
  const k = normalizeLens(c.massSun, c.dL, c.dS);
  const dLS = lensSourceDistance(k);
  const term = (4 * GM_SUN_C2 * k.massSun) * (dLS * GPC_M) / ((k.dL * GPC_M) * (k.dS * GPC_M));
  return RAD_TO_ARCSEC * Math.sqrt(Math.max(0, term));
}

/** 透镜方程：给定源角 β（角秒）求两个像 θ±（角秒）。β=0 时退化为爱因斯坦环。 */
export function imageAngles(thetaE: number, beta: number): [number, number] {
  const b = Math.abs(beta);
  const s = Math.sqrt(b * b + 4 * thetaE * thetaE);
  return [0.5 * (b + s), 0.5 * (-b + s)];
}

/** 点质量透镜的放大率（绝对值），按像角计算。 */
export function magnification(thetaE: number, theta: number): number {
  const t = Math.max(1e-9, Math.abs(theta));
  const x = thetaE / t;
  // μ = 1 / (1 − (θ_E/θ)^4)，取绝对值
  const denom = 1 - x ** 4;
  return Math.abs(1 / (Math.abs(denom) < 1e-9 ? 1e-9 : denom));
}

/**
 * 追踪一条水平入射光线 b（impact parameter，画布归一化单位），
 * 在透镜平面（x=0）按 α = k²/b 偏折，返回折线路径。
 * k 为归一化的爱因斯坦半径（与 b 同单位）。
 */
export function traceRay(b: number, k: number, x0 = -6, x1 = 6): number[] {
  const impact = Math.abs(b) < 1e-3 ? (b < 0 ? -1e-3 : 1e-3) : b;
  const deflect = (k * k) / impact; // 偏折角（弧度近似）
  // 入射水平段到 x=0，之后方向斜率 = -deflect * sign(y)
  const yAtLens = impact;
  const slope = -deflect * Math.sign(impact);
  const yEnd = yAtLens + slope * x1;
  return [x0, yAtLens, 0, yAtLens, x1, yEnd];
}

/** 确定性背景星场（种子可复现），坐标归一化到 [-1,1]。 */
export function backgroundStars(seed: number, count: number): Array<{ x: number; y: number; mag: number }> {
  let s = (seed | 0) || 1;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const stars: Array<{ x: number; y: number; mag: number }> = [];
  for (let i = 0; i < count; i++) {
    stars.push({ x: rand() * 2 - 1, y: rand() * 2 - 1, mag: 0.3 + rand() * 0.7 });
  }
  return stars;
}

/** 透镜质量对比预设（星系 / 星系团 / 恒星级）。 */
export const LENS_PRESETS = [
  { name: '恒星级', mass: 10, dL: 0.001, dS: 0.008 },
  { name: '星系透镜', mass: 1e11, dL: 1, dS: 3 },
  { name: '星系团', mass: 1e15, dL: 1.5, dS: 4 },
  { name: '微透镜', mass: 1e-3, dL: 0.0004, dS: 0.004 },
] as const;

export const LENS_KNOWLEDGE = [
  { title: '时空的透镜', text: '大质量天体弯曲周围时空，经过它附近的光线也会偏折。爱因斯坦在 1915 年预言，1919 年日食观测首次证实。' },
  { title: '爱因斯坦环', text: '当透镜、源与观测者几乎共线时，背景源的光被弯成完整的环，半径即爱因斯坦半径 θ_E。' },
  { title: '引力微透镜', text: '恒星级透镜虽看不出形变，却会短暂放大背景星亮度。系外行星搜索常用这一效应探测遥远行星。' },
] as const;
