import type { BodySet } from '../bodies';
import type { EngineKind, PhysicsParams } from '../types';

/** 所有求解器的统一契约：给定天体集合，填充 ax/ay。 */
export interface ForceSolver {
  readonly kind: EngineKind;
  compute(bodies: BodySet, params: PhysicsParams): void;
  /** 引擎自检信息（精度损失、越界粒子等），供 HUD 展示。 */
  report(): { escaped: number; note: string | null };
}

/**
 * 软化核：(r² + ε²)^(-3/2)。ε→0 时退化为牛顿奇点。
 * 当两体完全重合且 softening=0 时 r²+ε²=0，1/0=Infinity，
 * 再乘 dx=0 会得到 NaN 并污染整场加速度。此处返回 0（巧合天体不产生自力）。
 */
export function invR3(r2: number, eps2: number): number {
  const s = r2 + eps2;
  if (!(s > 0)) return 0;
  return 1 / (s * Math.sqrt(s));
}
