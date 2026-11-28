/**
 * 特殊与假想天体库：真实特殊星（磁星/沃尔夫-拉叶/褐矮星）+ 假想天体
 * （紫矮星 / 蓝矮星 / 黑矮星 / 夸克星 / 镜物质星）。
 *
 * 设计：这些类型不进入 auto 演化的状态机（避免破坏 G/H/J 组既定口径），
 * 只作为「单体展示模式」的可选天体，用显式 star.type 之外的独立配置生成。
 */

export interface SpecialStar {
  id: string;
  name: string;
  /** 中文副标题 / 物理解释。 */
  subtitle: string;
  /** 渲染色（CSS 十六进制）。 */
  color: string;
  /** 代表质量（M☉）；假想天体取理论值或 1 作占位。 */
  mass: number;
  /** 代表半径（R☉）。 */
  radius: number;
  /** 表面温度（K，假想天体为理论估计）。 */
  tempK: number;
  /** 'real' 已观测 / 'theoretical' 理论预测 / 'hypothetical' 纯假想。 */
  status: 'real' | 'theoretical' | 'hypothetical';
  /** 简短说明（悬停/信息卡）。 */
  note: string;
}

/** 紫矮星：假想的紫色恒星，常见于科幻设定；现实中无对应光谱型。 */
export const SPECIAL_STARS: readonly SpecialStar[] = [
  {
    id: 'violetDwarf', name: '紫矮星', subtitle: '假想 · 紫色矮星', color: '#c084fc',
    mass: 0.6, radius: 0.55, tempK: 4200, status: 'hypothetical',
    note: '纯假想天体，无观测证据。设定为发出紫色光的低质量矮星，用于探索非标准辐射谱。',
  },
  {
    id: 'blueDwarf', name: '蓝矮星', subtitle: '理论 · 红矮星晚期', color: '#7dd3fc',
    mass: 0.2, radius: 0.3, tempK: 9000, status: 'theoretical',
    note: '红矮星在主序末期理论上会升温变蓝（蓝矮星阶段），后收缩为白矮星；寿命超过宇宙年龄，尚未观测到。',
  },
  {
    id: 'blackDwarf', name: '黑矮星', subtitle: '理论 · 白矮星冷却终点', color: '#4b5563',
    mass: 0.6, radius: 0.01, tempK: 100, status: 'theoretical',
    note: '白矮星冷却到不再发光后的假想残骸。宇宙年龄尚短，理论上还没有黑矮星形成。',
  },
  {
    id: 'magnetar', name: '磁星', subtitle: '真实 · 极端磁场中子星', color: '#e879f9',
    mass: 1.4, radius: 1.5e-5, tempK: 6e6, status: 'real',
    note: '磁场达 10⁸–10¹¹ T 的中子星，磁星耀发可短暂超越超新星亮度。半径约 10 km。',
  },
  {
    id: 'quarkStar', name: '夸克星', subtitle: '假想 · 奇异物质星', color: '#a78bfa',
    mass: 1.8, radius: 1.2e-5, tempK: 1e7, status: 'hypothetical',
    note: '由自由夸克构成的假想致密星，密度高于中子星；存在性尚无定论。',
  },
  {
    id: 'mirrorStar', name: '镜物质星', subtitle: '假想 · 暗物质候选', color: '#818cf8',
    mass: 2, radius: 1.5, tempK: 3000, status: 'hypothetical',
    note: '假想由镜物质构成的恒星，理论上可解释部分暗物质；不与普通电磁辐射相互作用。',
  },
];

export function specialStarById(id: string): SpecialStar | undefined {
  return SPECIAL_STARS.find((s) => s.id === id);
}

/** 假想/特殊星体的展示用「生命线」：单段永驻，颜色即该天体代表色。 */
export function specialStarTimeline(star: SpecialStar) {
  return {
    mass: star.mass,
    spectral: '特殊',
    spectralLabel: star.subtitle,
    tempK: star.tempK,
    stable: true,
    totalMyr: Infinity,
    remnant: null,
    phases: [{
      key: 'stable' as const,
      label: star.name,
      code: star.id,
      startMyr: 0,
      endMyr: Infinity,
      color: star.color,
      spectral: '特殊',
      tempK: star.tempK,
      luminosity: star.mass * star.mass,
    }],
    hrPoints: [],
  };
}
