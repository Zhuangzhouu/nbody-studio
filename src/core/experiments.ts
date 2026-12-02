/**
 * 交互式物理实验（fun(500) E 组）：可验证的定律数据生成器。
 * 纯函数、零副作用，供 UI 展示实验目标与判据，也可直接被测试调用。
 */

export interface KeplerSample {
  radius: number;
  period: number;
  /** T² / a³ —— 开普勒第三定律在 G·M 固定时应为常数。 */
  ratio: number;
}

export interface KeplerExperiment {
  title: string;
  goal: string;
  samples: KeplerSample[];
  /** 相对离散度；越小越符合 T² ∝ a³。 */
  spread: number;
  passed: boolean;
}

/**
 * 生成开普勒第三定律实验数据。
 * 中心质量 M、引力常数 G 固定，半径取等比数列；周期 T = 2π√(a³/(G·M))。
 * 判据：T²/a³ 的相对离散度 < tol（默认 1e-9，纯理论值应完全相同）。
 */
export function keplerThirdLaw(
  centralMass = 1,
  G = 1,
  radii: number[] = [0.5, 1, 2, 4, 8],
  tol = 1e-9,
): KeplerExperiment {
  const mu = G * centralMass;
  const samples = radii.map((r) => {
    const a = Math.max(1e-9, r);
    const period = 2 * Math.PI * Math.sqrt((a * a * a) / mu);
    return { radius: a, period, ratio: (period * period) / (a * a * a) };
  });
  const ratios = samples.map((s) => s.ratio);
  const mean = ratios.reduce((a, b) => a + b, 0) / Math.max(1, ratios.length);
  const spread = mean > 0
    ? Math.max(...ratios.map((v) => Math.abs(v - mean) / mean))
    : Infinity;
  return {
    title: '开普勒第三定律',
    goal: '验证行星公转周期平方与轨道半长轴立方之比为常数（T² ∝ a³）',
    samples,
    spread,
    passed: Number.isFinite(spread) && spread < tol,
  };
}

export interface EnergyCheck {
  title: string;
  goal: string;
  initial: number;
  final: number;
  drift: number;
  passed: boolean;
}

/** 能量守恒判据：|ΔE/E₀| < tol。 */
export function checkEnergyConservation(initial: number, final: number, tol = 1e-3): EnergyCheck {
  const drift = initial !== 0 ? Math.abs((final - initial) / initial) : Infinity;
  return {
    title: '能量守恒',
    goal: '验证孤立系统在辛积分下的总能量漂移足够小',
    initial,
    final,
    drift,
    passed: Number.isFinite(drift) && drift < tol,
  };
}
