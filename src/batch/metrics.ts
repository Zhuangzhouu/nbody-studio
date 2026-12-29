/**
 * 二、批量结果：指标汇总、参数敏感性、最优/最差筛选与 CSV/JSON 导出。
 */

import type { MetricsSample } from '../core/types';
import type { RunManifest } from '../workspace/manifest';

export type BatchTaskStatus = 'pending' | 'running' | 'success' | 'stopped' | 'failed' | 'cancelled';

export interface BatchMetrics {
  finalEnergy: number;
  maxEnergyDrift: number;
  meanEnergyDrift: number;
  collisions: number;
  escapes: number;
  minAngularMomentum: number;
  samples: number;
  /** 综合评分：越低越好（优先低漂移、少碰撞、少逃逸）。 */
  score: number;
}

export interface BatchTaskResult {
  task_id: string;
  parameters: Record<string, number | string>;
  seed: number;
  status: BatchTaskStatus;
  result: { finalEnergy: number; step: number; time: number } | null;
  metrics: BatchMetrics | null;
  error: string | null;
  duration: number;
  manifest: RunManifest | null;
  stopReason: string | null;
  attempts: number;
}

export function summarizeMetrics(samples: readonly MetricsSample[], collisions: number, escapes: number): BatchMetrics {
  if (!samples.length) {
    return { finalEnergy: NaN, maxEnergyDrift: 0, meanEnergyDrift: 0, collisions, escapes, minAngularMomentum: 0, samples: 0, score: Number.POSITIVE_INFINITY };
  }
  const drifts = samples.map((s) => Math.abs(s.drift ?? 0)).filter(Number.isFinite);
  const maxEnergyDrift = drifts.length ? Math.max(...drifts) : 0;
  const meanEnergyDrift = drifts.length ? drifts.reduce((a, b) => a + b, 0) / drifts.length : 0;
  const final = samples.at(-1)!;
  const minAngularMomentum = Math.min(...samples.map((s) => Math.abs(s.angularMomentum)));
  const score = maxEnergyDrift + collisions * 0.01 + escapes * 0.05;
  return {
    finalEnergy: final.total,
    maxEnergyDrift,
    meanEnergyDrift,
    collisions,
    escapes,
    minAngularMomentum,
    samples: samples.length,
    score,
  };
}

export function findBestTask(results: readonly BatchTaskResult[]): BatchTaskResult | null {
  const ok = results.filter((r) => r.status === 'success' && r.metrics && Number.isFinite(r.metrics.score));
  return ok.sort((a, b) => a.metrics!.score - b.metrics!.score)[0] ?? null;
}

export function findWorstTask(results: readonly BatchTaskResult[]): BatchTaskResult | null {
  const ok = results.filter((r) => r.status !== 'failed' && r.metrics && Number.isFinite(r.metrics.score));
  return ok.sort((a, b) => b.metrics!.score - a.metrics!.score)[0] ?? null;
}

export function filterFailed(results: readonly BatchTaskResult[]): BatchTaskResult[] {
  return results.filter((r) => r.status === 'failed' || r.status === 'cancelled');
}

export interface SensitivityItem {
  parameter: string;
  correlation: number;
  minScore: number;
  maxScore: number;
}

function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

/** 参数敏感性：计算各参数与评分的皮尔逊相关系数。 */
export function sensitivityAnalysis(results: readonly BatchTaskResult[]): SensitivityItem[] {
  const ok = results.filter((r) => r.metrics && Number.isFinite(r.metrics.score));
  if (!ok.length) return [];
  const keys = [...new Set(ok.flatMap((r) => Object.keys(r.parameters)))];
  return keys.map((key) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of ok) {
      const v = r.parameters[key];
      if (typeof v === 'number') { xs.push(v); ys.push(r.metrics!.score); }
    }
    const scores = ys.length ? ys : ok.map((r) => r.metrics!.score);
    return {
      parameter: key,
      correlation: pearson(xs, ys),
      minScore: Math.min(...scores),
      maxScore: Math.max(...scores),
    };
  }).sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
}

export function resultsToCSV(results: readonly BatchTaskResult[]): string {
  const keys = [...new Set(results.flatMap((r) => Object.keys(r.parameters)))];
  const head = [
    'task_id', 'status', 'seed', 'duration_ms', 'score', 'max_energy_drift', 'collisions', 'escapes',
    'final_energy', 'stop_reason', 'error', ...keys.map((k) => `param.${k}`),
  ];
  const esc = (v: unknown): string => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.join(',')];
  for (const r of results) {
    lines.push([
      r.task_id, r.status, r.seed, r.duration.toFixed(2), r.metrics?.score ?? '',
      r.metrics?.maxEnergyDrift ?? '', r.metrics?.collisions ?? '', r.metrics?.escapes ?? '',
      r.metrics?.finalEnergy ?? '', r.stopReason ?? '', r.error ?? '',
      ...keys.map((k) => r.parameters[k] ?? ''),
    ].map(esc).join(','));
  }
  return lines.join('\n');
}

/** 批量报告（Markdown）：最佳/最差/失败/敏感性。 */
export function batchReport(results: readonly BatchTaskResult[], title = '批量实验报告'): string {
  const best = findBestTask(results);
  const worst = findWorstTask(results);
  const failed = filterFailed(results);
  const sens = sensitivityAnalysis(results);
  const lines = [
    `# ${title}`,
    '',
    `- 任务总数：${results.length}`,
    `- 成功：${results.filter((r) => r.status === 'success').length}`,
    `- 提前停止：${results.filter((r) => r.status === 'stopped').length}`,
    `- 失败/取消：${failed.length}`,
    `- 最佳任务：${best ? `${best.task_id}（score=${best.metrics!.score.toExponential(3)}）` : '无'}`,
    `- 最差任务：${worst ? `${worst.task_id}（score=${worst.metrics!.score.toExponential(3)}）` : '无'}`,
    '',
    '## 参数敏感性（|相关系数| 降序）',
    ...sens.map((s) => `- ${s.parameter}: r=${s.correlation.toFixed(3)}，评分范围 [${s.minScore.toExponential(2)}, ${s.maxScore.toExponential(2)}]`),
    '',
    '## 失败任务',
    ...(failed.length ? failed.map((f) => `- ${f.task_id}：${f.error ?? f.stopReason ?? f.status}`) : ['- 无']),
  ];
  return lines.join('\n');
}
