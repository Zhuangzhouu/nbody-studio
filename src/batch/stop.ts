/**
 * 二、批量实验停止条件：能量漂移、碰撞、逃逸、轨道不稳定、超时、步数上限、数值异常。
 */

import type { Diagnostics, MetricsSample } from '../core/types';

export interface StopConditions {
  maxEnergyDrift?: number;
  stopOnCollision?: boolean;
  stopOnEscape?: boolean;
  stopOnOrbitInstability?: boolean;
  maxDurationMs?: number;
  maxSteps?: number;
  stopOnNaN?: boolean;
}

export interface StopDecision {
  stopped: boolean;
  reason: string | null;
}

/** 轨道不稳定判定：最近窗口内能量漂移斜率放大或逃逸计数增长。 */
export function isOrbitUnstable(metrics: readonly MetricsSample[], window = 8): boolean {
  if (metrics.length < window + 1) return false;
  const tail = metrics.slice(-window);
  const drifts = tail.map((m) => Math.abs(m.drift ?? 0));
  const max = Math.max(...drifts);
  const min = Math.min(...drifts);
  return max > 0.05 && max - min > 0.02;
}

/** 检查诊断采样是否触发任一停止条件；按优先级返回明确原因。 */
export function checkStopConditions(
  diag: Diagnostics,
  metrics: readonly MetricsSample[],
  elapsedMs: number,
  cond: StopConditions,
): StopDecision {
  if (cond.stopOnNaN !== false && (!Number.isFinite(diag.totalEnergy) || !Number.isFinite(diag.time))) {
    return { stopped: true, reason: '数值异常：NaN/Infinity' };
  }
  if (cond.maxEnergyDrift !== undefined && diag.energyDrift !== null && Math.abs(diag.energyDrift) > cond.maxEnergyDrift) {
    return { stopped: true, reason: `能量漂移 ${diag.energyDrift.toExponential(2)} 超过阈值 ${cond.maxEnergyDrift}` };
  }
  if (cond.stopOnCollision && diag.collisions > 0) {
    return { stopped: true, reason: `发生碰撞 ${diag.collisions} 次` };
  }
  if (cond.stopOnEscape && diag.escapeCount > 0) {
    return { stopped: true, reason: `天体逃逸 ${diag.escapeCount} 个` };
  }
  if (cond.stopOnOrbitInstability && isOrbitUnstable(metrics)) {
    return { stopped: true, reason: '轨道不稳定（能量漂移波动超阈值）' };
  }
  if (cond.maxSteps !== undefined && diag.step >= cond.maxSteps) {
    return { stopped: true, reason: `达到步数上限 ${cond.maxSteps}` };
  }
  if (cond.maxDurationMs !== undefined && elapsedMs >= cond.maxDurationMs) {
    return { stopped: true, reason: `运行超时 ${cond.maxDurationMs} ms` };
  }
  return { stopped: false, reason: null };
}
