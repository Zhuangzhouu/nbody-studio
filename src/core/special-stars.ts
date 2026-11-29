/**
 * 特殊与假想天体库：真实特殊星 + 理论预测 + 纯假想天体。
 *
 * v3.3 起这些天体**也参与演化**：每颗星有独立的相位序列（时间轴 + 事件流），
 * 通过 specialStarConfig 生成可载入模拟的 BodyConfig（用 O/B/A/F/G/K/M 代理类型
 * 进入现有物理状态机，避免污染 STAR_TYPE_CODES 枚举与 G/H/J 口径）。
 *
 * 分类维度：
 *  - status: real / theoretical / hypothetical（观测状态）
 *  - category: degenerate（简并） / dwarf（矮星） / exotic（奇异） / compact（致密）
 */

import type { EvolutionTimelineModel, TimelinePhase } from './evolution-timeline';
import { buildEvolutionTimeline } from './evolution-timeline';
import type { BodyConfig } from './types';

export type SpecialCategory = 'degenerate' | 'dwarf' | 'exotic' | 'compact';

export interface SpecialPhaseSpec {
  label: string;
  code: string;
  color: string;
  tempK: number;
  luminosity: number;
  /** 相位时长 = totalMyr × frac。 */
  frac: number;
  /** 进入该相位时的事件文案。 */
  event: string;
  /** 代理光谱型（用于物理内核状态机），可选。 */
  proxy?: string;
}

export interface SpecialStar {
  id: string;
  name: string;
  subtitle: string;
  color: string;
  mass: number;
  radius: number;
  tempK: number;
  status: 'real' | 'theoretical' | 'hypothetical';
  category: SpecialCategory;
  note: string;
  /** 演化总时长（Myr）。 */
  totalMyr: number;
  /** 代理质量（M☉）：用于物理内核的 auto 演化，使假想星也能真正跑起来。 */
  proxyMass: number;
  phases: readonly SpecialPhaseSpec[];
}

/** 相位工厂：简化样板。 */
const P = (
  label: string, code: string, color: string, tempK: number, luminosity: number,
  frac: number, event: string, proxy?: string,
): SpecialPhaseSpec => ({ label, code, color, tempK, luminosity, frac, event, proxy });

export const SPECIAL_STARS: readonly SpecialStar[] = [
  {
    id: 'violetDwarf', name: '紫矮星', subtitle: '假想 · 紫色矮星', color: '#c084fc',
    mass: 0.6, radius: 0.55, tempK: 4200, status: 'hypothetical', category: 'dwarf',
    note: '假想紫色矮星。设定经历紫色主序 → 紫巨星 → 白矮星 → 冷却四阶段。',
    totalMyr: 9000, proxyMass: 0.9,
    phases: [
      P('紫色主序', 'V-MS', '#c084fc', 4200, 0.3, 0.88, '紫矮星点燃非标准辐射核'),
      P('紫巨星', 'V-G', '#d8b4fe', 3600, 40, 0.08, '紫矮星膨胀 → 紫巨星', 'G'),
      P('白矮星', 'WD', '#cfe0ff', 12000, 0.05, 0.03, '紫巨星抛射包层 → 白矮星'),
      P('冷矮星', 'CD', '#6b7280', 400, 0.001, 0.01, '白矮星冷却 → 冷矮星'),
    ],
  },
  {
    id: 'blueDwarf', name: '蓝矮星', subtitle: '理论 · 红矮星晚期', color: '#7dd3fc',
    mass: 0.2, radius: 0.3, tempK: 9000, status: 'theoretical', category: 'dwarf',
    note: '红矮星主序末期理论上升温变蓝，最后收缩为白矮星。',
    totalMyr: 1.5e6, proxyMass: 0.85,
    phases: [
      P('红矮星主序', 'R-MS', '#ffcc6f', 3200, 0.01, 0.9, '红矮星稳定燃烧'),
      P('蓝矮星', 'B-D', '#7dd3fc', 9000, 0.5, 0.08, '氦核收缩 → 蓝矮星阶段', 'A'),
      P('白矮星', 'WD', '#cfe0ff', 15000, 0.02, 0.02, '蓝矮星塌缩 → 白矮星'),
    ],
  },
  {
    id: 'blackDwarf', name: '黑矮星', subtitle: '理论 · 白矮星冷却终点', color: '#4b5563',
    mass: 0.6, radius: 0.01, tempK: 100, status: 'theoretical', category: 'degenerate',
    note: '白矮星冷却到不再发光后的假想残骸；宇宙年龄尚短，理论上还没有形成。',
    totalMyr: 5e4, proxyMass: 0.6,
    phases: [
      P('白矮星', 'WD', '#cfe0ff', 12000, 0.1, 0.2, '白矮星形成'),
      P('黄矮星冷却', 'Y-D', '#fde68a', 6000, 0.01, 0.3, '白矮星冷却至黄矮色'),
      P('红矮星冷却', 'R-D', '#ffcc6f', 3000, 0.001, 0.3, '继续冷却至红矮色'),
      P('黑矮星', 'BD', '#4b5563', 100, 0.0001, 0.2, '完全冷却 → 黑矮星'),
    ],
  },
  {
    id: 'magnetar', name: '磁星', subtitle: '真实 · 极端磁场中子星', color: '#e879f9',
    mass: 1.4, radius: 1.5e-5, tempK: 6e6, status: 'real', category: 'compact',
    note: '大质量星超新星后留下强磁场中子星，活跃期约 1 万年后磁场衰减。',
    totalMyr: 12, proxyMass: 18,
    phases: [
      P('大质量主序', 'MS', '#9bb0ff', 30000, 80000, 0.7, '大质量星主序燃烧', 'O'),
      P('红超巨星', 'RSG', '#ff8f5f', 3500, 50000, 0.2, '膨胀为红超巨星', 'B'),
      P('超新星', 'SN', '#fff1a8', 1e8, 1e8, 0.001, 'II 型超新星爆发'),
      P('磁星活跃', 'MG', '#e879f9', 6e6, 100, 0.09, '中子星形成，磁星耀发期'),
      P('磁星沉寂', 'M-Q', '#a78bfa', 1e5, 1, 0.009, '磁场衰减 → 磁星沉寂'),
    ],
  },
  {
    id: 'quarkStar', name: '夸克星', subtitle: '假想 · 奇异物质星', color: '#a78bfa',
    mass: 1.8, radius: 1.2e-5, tempK: 1e7, status: 'hypothetical', category: 'exotic',
    note: '假想由自由夸克构成的致密星，密度高于中子星；存在性尚无定论。',
    totalMyr: 8, proxyMass: 22,
    phases: [
      P('大质量主序', 'MS', '#9bb0ff', 30000, 100000, 0.75, '超大质量星主序', 'O'),
      P('沃尔夫-拉叶', 'WR', '#7a9cff', 30000, 1e5, 0.15, '星风剥离 → 沃尔夫-拉叶'),
      P('超新星', 'SN', '#fff1a8', 1e8, 1e8, 0.001, '超新星爆发'),
      P('夸克星', 'QS', '#a78bfa', 1e7, 50, 0.09, '中子星进一步压缩 → 夸克星'),
      P('夸克衰变', 'Q-D', '#c4b5fd', 1e4, 0.1, 0.009, '夸克星缓慢衰变'),
    ],
  },
  {
    id: 'mirrorStar', name: '镜物质星', subtitle: '假想 · 暗物质候选', color: '#818cf8',
    mass: 2, radius: 1.5, tempK: 3000, status: 'hypothetical', category: 'exotic',
    note: '假想由镜物质构成的恒星，理论上可解释部分暗物质；不与普通电磁辐射相互作用。',
    totalMyr: 6000, proxyMass: 1.5,
    phases: [
      P('镜物质云坍缩', 'M-C', '#818cf8', 100, 10, 0.05, '镜物质云引力坍缩'),
      P('镜主序', 'M-MS', '#a5b4fc', 5000, 2, 0.8, '镜恒星点燃（不可见）', 'F'),
      P('镜红巨星', 'M-RG', '#c7d2fe', 3000, 200, 0.1, '镜恒星膨胀为镜红巨星', 'K'),
      P('镜白矮星', 'M-WD', '#6366f1', 8000, 0.05, 0.05, '抛射镜包层 → 镜白矮星'),
    ],
  },
];

export const SPECIAL_CATEGORIES: Array<{ id: SpecialCategory; label: string }> = [
  { id: 'dwarf', label: '矮星' },
  { id: 'degenerate', label: '简并星' },
  { id: 'compact', label: '致密星' },
  { id: 'exotic', label: '奇异星' },
];

export function specialStarById(id: string): SpecialStar | undefined {
  return SPECIAL_STARS.find((s) => s.id === id);
}

/** 假想/特殊星的演化时间轴：按相位序列构造，与真实恒星同一模型。 */
export function specialStarTimeline(star: SpecialStar): EvolutionTimelineModel {
  const phases: TimelinePhase[] = [];
  let cursor = 0;
  for (const sp of star.phases) {
    const end = cursor + star.totalMyr * sp.frac;
    phases.push({
      key: sp.proxy ? 'ms' : 'stable',
      label: sp.label, code: sp.code, startMyr: cursor, endMyr: end,
      color: sp.color, spectral: sp.proxy ?? '特殊',
      tempK: sp.tempK, luminosity: sp.luminosity,
    });
    cursor = end;
  }
  const hrPoints = phases.map((p) => ({
    key: p.key, logT: Math.log10(Math.max(2000, p.tempK)),
    logL: Math.log10(Math.max(1e-4, p.luminosity)),
    tempK: p.tempK, luminosity: p.luminosity,
  }));
  return {
    mass: star.mass, name: star.name, spectral: '特殊', spectralLabel: star.subtitle,
    tempK: star.tempK, stable: false, totalMyr: cursor,
    remnant: star.phases[star.phases.length - 1].code, phases, hrPoints,
  };
}

/** 该星在某时刻应触发的事件文案（相位推进时打点）。 */
export function specialStarEventAt(star: SpecialStar, myr: number): string | null {
  let cursor = 0;
  for (const sp of star.phases) {
    cursor += star.totalMyr * sp.frac;
    if (myr < cursor) return sp.event;
  }
  return star.phases[star.phases.length - 1].event;
}

/** 假想星所有相位事件的时刻表（时间轴尺度，用于打点 + 日志）。 */
export function specialStarEvents(
  star: SpecialStar,
): Array<{ t: number; text: string; remnant?: string }> {
  const out: Array<{ t: number; text: string; remnant?: string }> = [];
  let cursor = 0;
  for (const sp of star.phases) {
    cursor += star.totalMyr * sp.frac;
    out.push({ t: cursor, text: `【${star.name}】${sp.event}` });
  }
  return out;
}

/** 代理质量在主序阶段的实际寿命（Myr），用于把物理时钟映射到假想时间轴。 */
export function specialStarProxyLifetime(star: SpecialStar, metallicity = 0.014): number {
  const proxy = specialStarProxyTimeline(star, metallicity);
  return Number.isFinite(proxy.totalMyr) && proxy.totalMyr > 0 ? proxy.totalMyr : 1;
}

/** 特殊星 → 可载入模拟的配置：用代理质量 + auto 类型进入物理内核演化。 */
export function specialStarConfig(star: SpecialStar, metallicity = 0.014): BodyConfig[] {
  // 代理质量让状态机真正跑起来（紫矮星 0.9 → 白矮星；磁星 18 → 中子星）
  const cfg: BodyConfig = {
    id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    mass: star.proxyMass, star: { type: 'auto', age: 0 },
  };
  void metallicity;
  return [cfg];
}

/** 供时间轴按代理质量生成"物理侧"参考模型（对比用）。 */
export function specialStarProxyTimeline(star: SpecialStar, metallicity = 0.014) {
  return buildEvolutionTimeline(star.proxyMass, metallicity);
}
