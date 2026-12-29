/**
 * 三、分析工作室：时间序列提取、统计摘要与大数据降采样。
 * 数据源为现有 MetricsSample / Diagnostics / RunManifest，不改造物理内核。
 */

import type { BodyConfig, Diagnostics, MetricsSample, Snapshot } from '../core/types';
import type { RunManifest } from '../workspace/manifest';

export type SeriesKind =
  | 'totalEnergy' | 'kinetic' | 'potential' | 'angularMomentum'
  | 'comX' | 'comY' | 'comZ' | 'comSpeed'
  | 'maxDistance' | 'minDistance'
  | 'bodyDistance' | 'bodySpeed' | 'bodyAcceleration'
  | 'energyDrift' | 'bodyMass' | 'bodyPosition' | 'bodyVelocity';

export const SERIES_LABELS: Record<SeriesKind, string> = {
  totalEnergy: '总能量', kinetic: '动能', potential: '势能', angularMomentum: '角动量',
  comX: '质心 X', comY: '质心 Y', comZ: '质心 Z', comSpeed: '质心速度',
  maxDistance: '最大天体距离', minDistance: '最小天体距离',
  bodyDistance: '天体轨道距离', bodySpeed: '天体速度', bodyAcceleration: '天体加速度',
  energyDrift: '能量漂移', bodyMass: '天体质量', bodyPosition: '天体位置', bodyVelocity: '天体速度分量',
};

export interface DataPoint {
  x: number;
  y: number;
}

export interface DataSeries {
  id: string;
  label: string;
  kind: SeriesKind;
  runId: string;
  bodyIndex?: number;
  points: DataPoint[];
}

export interface AnalysisRun {
  id: string;
  label: string;
  manifest: RunManifest | null;
  metrics: MetricsSample[];
  /** 逐帧天体快照（可选，用于逐体距离/速度/加速度与轨迹分析）。 */
  frames?: Array<{ time: number; step: number; bodies: BodyConfig[] }>;
  diagnostics?: Diagnostics | null;
}

export interface Statistics {
  count: number;
  mean: number;
  variance: number;
  std: number;
  median: number;
  min: number;
  max: number;
  q1: number;
  q3: number;
}

function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeStatistics(values: readonly number[]): Statistics {
  const arr = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!arr.length) {
    return { count: 0, mean: NaN, variance: NaN, std: NaN, median: NaN, min: NaN, max: NaN, q1: NaN, q3: NaN };
  }
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((s, v) => s + (v - mean) ** 2, 0) / arr.length;
  return {
    count: arr.length,
    mean,
    variance,
    std: Math.sqrt(variance),
    median: quantile(arr, 0.5),
    min: arr[0],
    max: arr.at(-1)!,
    q1: quantile(arr, 0.25),
    q3: quantile(arr, 0.75),
  };
}

/** 提取单个运行的指定系列；逐体系列依赖 frames。 */
export function extractSeries(run: AnalysisRun, kind: SeriesKind, bodyIndex = 0): DataSeries {
  const points: DataPoint[] = [];
  if (kind === 'bodyDistance' || kind === 'bodySpeed' || kind === 'bodyAcceleration'
    || kind === 'bodyMass' || kind === 'bodyPosition' || kind === 'bodyVelocity') {
    const frames = run.frames ?? [];
    for (const f of frames) {
      const b = f.bodies[bodyIndex];
      if (!b) continue;
      const central = f.bodies[0] ?? b;
      const dx = b.x - central.x, dy = b.y - central.y, dz = (b.z ?? 0) - (central.z ?? 0);
      const r = Math.hypot(dx, dy, dz);
      const v = Math.hypot(b.vx, b.vy, b.vz ?? 0);
      const mu = central.grav ?? central.mass;
      const a = r > 0 ? mu / (r * r) : 0;
      let y = 0;
      switch (kind) {
        case 'bodyDistance': y = r; break;
        case 'bodySpeed': y = v; break;
        case 'bodyAcceleration': y = a; break;
        case 'bodyMass': y = b.mass; break;
        case 'bodyPosition': y = b.x; break;
        case 'bodyVelocity': y = b.vx; break;
        default: y = 0;
      }
      points.push({ x: f.time, y });
    }
  } else {
    for (const m of run.metrics) {
      let y = 0;
      switch (kind) {
        case 'totalEnergy': y = m.total; break;
        case 'kinetic': y = m.kinetic; break;
        case 'potential': y = m.potential; break;
        case 'angularMomentum': y = m.angularMomentum; break;
        case 'comX': y = 0; break; // MetricsSample 不含质心坐标，使用 diagnostics 补充
        case 'comY': y = 0; break;
        case 'comZ': y = 0; break;
        case 'comSpeed': y = m.comSpeed; break;
        case 'maxDistance': case 'minDistance': y = 0; break;
        case 'energyDrift': y = m.drift ?? 0; break;
      }
      points.push({ x: m.time, y });
    }
    // 质心与距离由当前诊断补充（若存在）
    if (run.diagnostics && (kind === 'comX' || kind === 'comY' || kind === 'comZ' || kind === 'maxDistance' || kind === 'minDistance')) {
      const d = run.diagnostics;
      if (kind === 'comX') points.push({ x: d.time, y: d.comX });
      if (kind === 'comY') points.push({ x: d.time, y: d.comY });
      if (kind === 'comZ') points.push({ x: d.time, y: d.comZ });
      if (kind === 'maxDistance' || kind === 'minDistance') {
        const ds = run.frames?.at(-1)?.bodies ?? [];
        if (ds.length > 1) {
          let max = 0, min = Infinity;
          for (let i = 1; i < ds.length; i++) {
            const r = Math.hypot(ds[i].x - ds[0].x, ds[i].y - ds[0].y, (ds[i].z ?? 0) - (ds[0].z ?? 0));
            max = Math.max(max, r); min = Math.min(min, r);
          }
          points.push({ x: d.time, y: kind === 'maxDistance' ? max : min });
        }
      }
    }
  }
  return {
    id: `${run.id}:${kind}${bodyIndex && kind.startsWith('body') ? `:${bodyIndex}` : ''}`,
    label: `${run.label} · ${SERIES_LABELS[kind]}${kind.startsWith('body') ? ` #${bodyIndex}` : ''}`,
    kind,
    runId: run.id,
    bodyIndex,
    points,
  };
}

/** 多运行叠加：同一 kind 的所有运行组成一个系列集合。 */
export function compareRuns(runs: readonly AnalysisRun[], kind: SeriesKind, bodyIndex = 0): DataSeries[] {
  return runs.map((r) => extractSeries(r, kind, bodyIndex));
}

/** 降采样：点数超过上限时按桶保留首尾与极值，用于大型图表渲染。 */
export function downsample(points: readonly DataPoint[], maxPoints = 800): DataPoint[] {
  if (points.length <= maxPoints) return [...points];
  const out: DataPoint[] = [];
  const bucket = points.length / maxPoints;
  for (let i = 0; i < maxPoints; i++) {
    const a = Math.floor(i * bucket);
    const b = Math.min(points.length, Math.floor((i + 1) * bucket));
    let min = points[a], max = points[a];
    for (let j = a; j < b; j++) {
      if (points[j].y < min.y) min = points[j];
      if (points[j].y > max.y) max = points[j];
    }
    out.push(min, max);
  }
  return out;
}

/** 从快照顶点数据提取天体轨迹（画布联动用）。 */
export function trajectoriesFromSnapshot(snap: Snapshot): Array<{ body: number; points: DataPoint[] }> {
  const out: Array<{ body: number; points: DataPoint[] }> = [];
  if (!snap.trajectories || !snap.trajectoryFilled) return out;
  const bodies = Math.min(snap.trajectoryCount, Math.floor(snap.trajectories.length / (3 * snap.trajectoryPoints)));
  for (let b = 0; b < bodies; b++) {
    const pts: DataPoint[] = [];
    const base = b * snap.trajectoryPoints * 3;
    for (let p = 0; p < snap.trajectoryFilled; p++) {
      const idx = ((snap.trajectoryHead - snap.trajectoryFilled + p + snap.trajectoryPoints) % snap.trajectoryPoints) * 3 + base;
      pts.push({ x: snap.trajectories[idx], y: snap.trajectories[idx + 1] });
    }
    out.push({ body: b, points: pts });
  }
  return out;
}
