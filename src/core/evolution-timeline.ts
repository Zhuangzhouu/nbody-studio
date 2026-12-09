/**
 * 恒星演化时间轴：完整的阶段谱系 + 赫罗图（HR）轨迹。
 *
 * 阶段（按质量分岔）：
 *   低质量 <0.8       : 原恒星 → 主序（永驻）
 *   0.8–8  M☉        : 原恒星 → 主序 → 次巨星 → 红巨星(RGB) → 水平分支(HB) →
 *                      渐近巨星分支(AGB) → 行星状星云 → 白矮星
 *   8–20  M☉         : 原恒星 → 主序 → 红超巨星 → [蓝回圈] → 超新星 → 中子星
 *   ≥20   M☉         : 原恒星 → 主序 → 红超巨星 → [蓝回圈] → 沃尔夫-拉叶 → 超新星 → 黑洞
 *
 * 每个相位带「光谱型 / 表面温度 K / 光度 L☉」，可在 HR 图上画出真实轨迹：
 * 蓝回圈即 RSG（冷、亮）→ 回摆到蓝（热、亮）→ 再爆炸的折返段。
 *
 * 纯函数，不依赖 DOM，便于单测。
 */

import {
  SPECTRAL_TABLE,
  SOLAR_METALLICITY,
  mainSequenceLifespan,
  metallicityFactors,
  neverEvolves,
  spectralClass,
} from './stellar';

export { SOLAR_METALLICITY };

export type PhaseKey =
  | 'protostar' | 'ms' | 'subgiant' | 'rgb' | 'hb' | 'agb' | 'pnebula'
  | 'rsg' | 'blueLoop' | 'wolfRayet' | 'supernova' | 'remnant' | 'stable';

export interface TimelinePhase {
  key: PhaseKey;
  label: string;
  /** 天文通名（如 RGB / HB / AGB）。 */
  code: string;
  startMyr: number;
  endMyr: number;
  /** 相位颜色（CSS 十六进制）。 */
  color: string;
  /** 光谱型 O/B/A/F/G/K/M（HR 图横轴）。 */
  spectral: string;
  /** 表面温度（K，HR 图横轴用 log）。 */
  tempK: number;
  /** 光度（L☉，HR 图纵轴用 log）。 */
  luminosity: number;
  /** 是否为蓝回圈折返段。 */
  blueLoop?: boolean;
}

export interface EvolutionTimelineModel {
  mass: number;
  spectral: string;
  /** 主序光谱型中文标签。 */
  spectralLabel: string;
  /** 特殊/假想天体的名称；普通恒星省略。 */
  name?: string;
  /** 主序表面温度 K。 */
  tempK: number;
  stable: boolean;
  totalMyr: number;
  remnant: string | null;
  phases: TimelinePhase[];
  /** HR 图轨迹点（与 phases 一一对应，取相位中点）。 */
  hrPoints: Array<{ key: PhaseKey; logT: number; logL: number; tempK: number; luminosity: number }>;
}

interface PhaseSpec {
  key: PhaseKey;
  label: string;
  code: string;
  color: string;
  spectral: string;
  tempK: number;
  luminosity: number;
  /** 相位时长 = tMS × frac（主序段 frac=1）。 */
  frac: number;
  blueLoop?: boolean;
}

/** 从 SPECTRAL_TABLE 取温度与颜色（唯一真源），缺省用近似值。 */
function specOf(spectral: string, fallbackTemp: number, fallbackColor: string) {
  const band = SPECTRAL_TABLE.find((b) => b.type === spectral);
  // M 型在 SPECTRAL_TABLE 中被褐矮星段替代，但显式指定与 RGB/AGB 用得到，取 STELLAR_COLORS 真源
  if (spectral === 'M') return { tempK: 3000, color: '#ffcc6f' };
  return { tempK: band?.tempK ?? fallbackTemp, color: band?.color ?? fallbackColor };
}

/** 温度越高越蓝；光度越高越亮。用于 HR 图与相位配色。 */
const S = {
  protostar: (spectral: string): PhaseSpec => {
    const s = specOf(spectral, 5800, '#fff4ea');
    return { key: 'protostar', label: '原恒星', code: 'Protostar', color: '#ffb27a', spectral, tempK: s.tempK, luminosity: 2, frac: 0.01 };
  },
  ms: (spectral: string): PhaseSpec => {
    const s = specOf(spectral, 5800, '#fff4ea');
    return { key: 'ms', label: '主序', code: 'MS', color: s.color, spectral, tempK: s.tempK, luminosity: 1, frac: 1 };
  },
  subgiant: (): PhaseSpec => ({ key: 'subgiant', label: '次巨星', code: 'Subgiant', color: '#ffc98a', spectral: 'G', tempK: 5200, luminosity: 8, frac: 0.04 }),
  rgb: (): PhaseSpec => ({ key: 'rgb', label: '红巨星分支', code: 'RGB', color: '#ff9a6f', spectral: 'M', tempK: 3200, luminosity: 120, frac: 0.1 }),
  hb: (): PhaseSpec => ({ key: 'hb', label: '水平分支', code: 'HB', color: '#ffd9a0', spectral: 'A', tempK: 8000, luminosity: 60, frac: 0.02 }),
  agb: (): PhaseSpec => ({ key: 'agb', label: '渐近巨星分支', code: 'AGB', color: '#ff8f5f', spectral: 'M', tempK: 2800, luminosity: 800, frac: 0.04 }),
  pnebula: (): PhaseSpec => ({ key: 'pnebula', label: '行星状星云', code: 'PNe', color: '#7dd3fc', spectral: 'O', tempK: 25000, luminosity: 30, frac: 0.005 }),
  rsg: (): PhaseSpec => ({ key: 'rsg', label: '红超巨星', code: 'RSG', color: '#ff8f5f', spectral: 'M', tempK: 3500, luminosity: 50000, frac: 0.04 }),
  blueLoop: (): PhaseSpec => ({ key: 'blueLoop', label: '蓝回圈', code: 'Blue Loop', color: '#7a9cff', spectral: 'B', tempK: 18000, luminosity: 30000, frac: 0.02, blueLoop: true }),
  wolfRayet: (): PhaseSpec => ({ key: 'wolfRayet', label: '沃尔夫-拉叶', code: 'WR', color: '#9bb0ff', spectral: 'O', tempK: 30000, luminosity: 100000, frac: 0.03 }),
  supernova: (): PhaseSpec => ({ key: 'supernova', label: '超新星', code: 'SN II', color: '#fff1a8', spectral: 'O', tempK: 10000, luminosity: 1e8, frac: 0.001 }),
  // 遗骸不是恒星光谱型：WD=白矮星谱(D)、NS=中子星、BH=黑洞，均不属于 OBAFGKM
  remnant: (remnant: string): PhaseSpec => ({
    key: 'remnant', label: '遗骸', code: remnant, color: '#fbbf24',
    spectral: remnant === 'whiteDwarf' ? 'WD' : remnant === 'neutronStar' ? 'NS' : 'BH',
    tempK: remnant === 'whiteDwarf' ? 12000 : remnant === 'neutronStar' ? 6e5 : 0,
    luminosity: 0.01, frac: Infinity,
  }),
  stable: (spectral: string): PhaseSpec => {
    const s = specOf(spectral, 5800, '#fff4ea');
    return { key: 'stable', label: '主序（永驻）', code: 'MS', color: s.color, spectral, tempK: s.tempK, luminosity: 1, frac: Infinity };
  },
};

/** 按物理质量选阶段序列。 */
function phaseSequence(mass: number, spectral: string): { specs: PhaseSpec[]; remnant: string } {
  const seq: PhaseSpec[] = [S.protostar(spectral), S.ms(spectral)];
  if (mass < 0.8) {
    seq[1].frac = Infinity;
    return { specs: [S.stable(spectral)], remnant: '' };
  }
  if (mass < 8) {
    seq.push(S.subgiant(), S.rgb(), S.hb(), S.agb(), S.pnebula());
    return { specs: seq, remnant: 'whiteDwarf' };
  }
  if (mass < 20) {
    seq.push(S.rsg(), S.blueLoop(), S.supernova());
    return { specs: seq, remnant: 'neutronStar' };
  }
  seq.push(S.rsg(), S.blueLoop(), S.wolfRayet(), S.supernova());
  return { specs: seq, remnant: 'blackHole' };
}

// 金属丰度因子真源已移至 stellar.ts，世界层与时间轴共用；此处重导出保持兼容。
export { metallicityFactors } from './stellar';

export function buildEvolutionTimeline(
  mass: number,
  metallicity = SOLAR_METALLICITY,
  /** 显式光谱型：'M' 等 auto 不推导的类型走这里，不修改既有 auto 口径。 */
  explicitType?: string,
): EvolutionTimelineModel {
  // M 型红矮星：auto 规则把 0.013–0.45 归褐矮星，显式指定时强制走 M
  const spectral = explicitType === 'M' ? 'M' : spectralClass(mass);
  const band = explicitType === 'M'
    ? { label: 'M 型红矮星', tempK: 3000, color: '#ffcc6f', min: 0, max: Infinity, type: 'M' as never }
    : SPECTRAL_TABLE.find((b) => b.type === spectral);
  const mf = metallicityFactors(metallicity);

  // M 型红矮星：寿命 >> 宇宙年龄，永驻主序，不进演化状态机
  if (spectral === 'M') {
    return {
      mass, spectral, spectralLabel: 'M 型红矮星', tempK: Math.round(3000 * mf.temp),
      stable: true, totalMyr: Infinity, remnant: null,
      phases: [{
        key: 'stable', label: 'M 型红矮星（永驻）', code: 'M dwarf',
        startMyr: 0, endMyr: Infinity, color: '#ffcc6f', spectral: 'M',
        tempK: Math.round(3000 * mf.temp), luminosity: mass * mass * 0.01,
      }],
      hrPoints: [],
    };
  }

  const { specs, remnant } = phaseSequence(mass, spectral);

  if (specs.length === 1 && !Number.isFinite(specs[0].frac)) {
    return {
      mass, spectral, spectralLabel: band?.label ?? spectral, tempK: specs[0].tempK,
      stable: true, totalMyr: Infinity, remnant: null,
      phases: [{ key: 'stable', label: specs[0].label, code: specs[0].code, startMyr: 0, endMyr: Infinity, color: specs[0].color, spectral, tempK: specs[0].tempK, luminosity: specs[0].luminosity }],
      hrPoints: [],
    };
  }

  const tMs = mainSequenceLifespan(mass) * mf.life;
  // 金属丰度越高表面越冷（金属线遮罩），但低温赤红巨星温度变化更小
  const tempScale = mf.temp;
  const phases: TimelinePhase[] = [];
  let cursor = 0;
  for (const sp of specs) {
    const isLast = sp.key === 'remnant';
    const end = isLast ? Infinity : cursor + tMs * sp.frac;
    phases.push({
      key: sp.key, label: sp.label, code: sp.code, startMyr: cursor, endMyr: end,
      color: sp.color, spectral: sp.spectral,
      tempK: Math.round(sp.tempK * (sp.spectral === 'M' || sp.spectral === 'WD' || sp.spectral === 'NS' || sp.spectral === 'BH' ? 1 : tempScale)),
      luminosity: sp.luminosity,
      ...(sp.blueLoop ? { blueLoop: true } : {}),
    });
    if (!isLast) cursor = end;
  }
  // 遗骸段（无限延伸）
  if (remnant) {
    const r = S.remnant(remnant);
    phases.push({
      key: 'remnant', label: r.label, code: remnant, startMyr: cursor, endMyr: Infinity,
      color: r.color, spectral: r.spectral, tempK: r.tempK, luminosity: r.luminosity,
    });
  }

  const hrPoints = phases.map((p) => ({
    key: p.key,
    logT: Math.log10(Math.max(2000, p.tempK)),
    logL: Math.log10(Math.max(1e-4, p.luminosity)),
    tempK: p.tempK,
    luminosity: p.luminosity,
  }));

  return {
    mass, spectral, spectralLabel: band?.label ?? spectral,
    tempK: Math.round((band?.tempK ?? 5800) * tempScale),
    stable: false, totalMyr: cursor, remnant: remnant || null, phases, hrPoints,
  };
}

/** 某一物理时刻落在哪个相位（遗骸段无限延伸）。 */
export function phaseAt(model: EvolutionTimelineModel, myr: number): TimelinePhase {
  for (const p of model.phases) if (myr < p.endMyr) return p;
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

/** HR 图坐标：把 logT/logL 映射到 [0,1] 归一化坐标（供 UI 画 SVG）。 */
export function hrToView(logT: number, logL: number): { x: number; y: number } {
  // 横轴：温度高（logT≈4.5）在左，温度低（logT≈3.3）在右
  const x = Math.min(1, Math.max(0, (4.6 - logT) / 1.4));
  // 纵轴：光度高（logL≈6）在上，低（logL≈-2）在下
  const y = Math.min(1, Math.max(0, (6 - logL) / 8));
  return { x, y };
}

// ---------------------------------------------------------------- fun(250) 多星支持

/** 多星时间轴中的单个成员：模型 + 显示标签与颜色。 */
export interface MultiTimelineMember {
  model: EvolutionTimelineModel;
  label: string;
  color: string;
  /** 该星当前的物理年龄（Myr）；不传则用全局时钟。 */
  ageMyr?: number;
}

/** 多星组合模型：以最长寿命为共同时间轴，各行独立渲染相位。 */
export interface MultiTimelineModel {
  members: MultiTimelineMember[];
  /** 共同时间轴长度（Myr）。Infinity 时 UI 用对数/固定尺度。 */
  totalMyr: number;
}

/**
 * 由多颗恒星质量构造多星时间轴模型。
 * 共同尺度取有限寿命中的最大值；若有永驻星（M 型）则用其主序参考寿命。
 */
export function buildMultiTimeline(
  stars: Array<{ mass: number; name?: string; color?: string; ageMyr?: number }>,
  metallicity = SOLAR_METALLICITY,
): MultiTimelineModel {
  const palette = ['#7dd3fc', '#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#fb923c', '#86efac', '#f0abfc'];
  const members: MultiTimelineMember[] = stars.map((s, i) => ({
    model: buildEvolutionTimeline(s.mass, metallicity),
    label: s.name ?? `#${i + 1} ${s.mass.toFixed(2)} M☉`,
    color: s.color ?? palette[i % palette.length],
    ageMyr: s.ageMyr,
  }));
  let total = 0;
  for (const m of members) {
    if (Number.isFinite(m.model.totalMyr)) total = Math.max(total, m.model.totalMyr);
  }
  // 全部永驻：给一个参考尺度，避免 0 除
  if (!Number.isFinite(total) || total <= 0) total = 1e4;
  return { members, totalMyr: total };
}
