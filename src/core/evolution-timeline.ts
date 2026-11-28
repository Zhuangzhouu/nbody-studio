/**
 * 恒星演化时间轴：把「质量 → 相位寿命」的公式变成一条可见的生命线。
 * 纯函数模块，不依赖 DOM，便于单测；UI 层只负责把节点画成条与时间指针。
 */

import {
  GIANT_LIFETIME_FRACTION,
  SUPERGIANT_LIFETIME_FRACTION,
  WOLF_RAYET_LIFETIME_FRACTION,
  mainSequenceLifespan,
  neverEvolves,
  spectralClass,
} from './stellar';

export type PhaseKey = 'ms' | 'giant' | 'supergiant' | 'wolfRayet' | 'remnant' | 'stable';

export interface TimelinePhase {
  key: PhaseKey;
  label: string;
  startMyr: number;
  endMyr: number;
  /** 相位颜色（CSS 十六进制），与 STELLAR_COLORS 风格一致。 */
  color: string;
}

export interface EvolutionTimelineModel {
  /** 恒星物理质量（M☉）。 */
  mass: number;
  /** 光谱型（auto 已解析）。 */
  spectral: string;
  /** 是否永不演化（<0.8 M☉）。 */
  stable: boolean;
  /** 整条生命线长度（遗骸相位为 Infinity，取有限段之和）。 */
  totalMyr: number;
  /** 遗骸类型（whiteDwarf / neutronStar / blackHole），永驻星为 null。 */
  remnant: string | null;
  phases: TimelinePhase[];
}

const PHASE_INFO: Record<PhaseKey, { label: string; color: string }> = {
  ms: { label: '主序', color: '#7dd3fc' },
  giant: { label: '红巨星', color: '#fb923c' },
  supergiant: { label: '超巨星', color: '#f97316' },
  wolfRayet: { label: '沃尔夫-拉叶', color: '#c084fc' },
  remnant: { label: '遗骸', color: '#fbbf24' },
  stable: { label: '主序（永驻）', color: '#7dd3fc' },
};

/**
 * 按恒星演化公式构造时间轴。
 *  - <0.8 M☉：单段永驻主序；
 *  - 0.8–8 M☉：MS → 红巨星 → 白矮星；
 *  - 8–20 M☉：MS → 超巨星 → II 型超新星 → 中子星；
 *  - ≥20 M☉：MS → 超巨星 → WR → 超新星 → 黑洞。
 */
export function buildEvolutionTimeline(mass: number): EvolutionTimelineModel {
  const spectral = spectralClass(mass);
  if (!(mass > 0) || neverEvolves(mass)) {
    return {
      mass,
      spectral,
      stable: true,
      totalMyr: Infinity,
      remnant: null,
      phases: [{ key: 'stable', ...PHASE_INFO.stable, startMyr: 0, endMyr: Infinity }],
    };
  }

  const tMs = mainSequenceLifespan(mass);
  const phases: TimelinePhase[] = [];
  let cursor = 0;
  const add = (key: PhaseKey, endMyr: number) => {
    phases.push({ key, ...PHASE_INFO[key], startMyr: cursor, endMyr });
    cursor = endMyr;
  };

  add('ms', tMs);
  let remnant: string;
  if (mass < 8) {
    add('giant', cursor + tMs * GIANT_LIFETIME_FRACTION);
    remnant = 'whiteDwarf';
  } else if (mass < 20) {
    add('supergiant', cursor + tMs * SUPERGIANT_LIFETIME_FRACTION);
    remnant = 'neutronStar';
  } else {
    add('supergiant', cursor + tMs * SUPERGIANT_LIFETIME_FRACTION);
    add('wolfRayet', cursor + tMs * WOLF_RAYET_LIFETIME_FRACTION);
    remnant = 'blackHole';
  }

  return { mass, spectral, stable: false, totalMyr: cursor, remnant, phases };
}

/** 时间轴上某一物理时刻落在哪个相位（遗骸段无限延伸）。 */
export function phaseAt(model: EvolutionTimelineModel, myr: number): TimelinePhase {
  for (const p of model.phases) {
    if (myr < p.endMyr) return p;
  }
  return model.phases[model.phases.length - 1];
}

/** 相位进度 0–1；无限段恒为 0。 */
export function phaseProgress(phase: TimelinePhase, myr: number): number {
  if (!Number.isFinite(phase.endMyr)) return 0;
  const span = phase.endMyr - phase.startMyr;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (myr - phase.startMyr) / span));
}

/** 人类可读的 Myr 数值。 */
export function fmtMyrShort(v: number): string {
  if (!Number.isFinite(v)) return '∞';
  if (v < 1e-3) return `${(v * 1e6).toFixed(0)} yr`;
  if (v < 1e4) return `${v.toFixed(2)} Myr`;
  return `${v.toExponential(1)} Myr`;
}
