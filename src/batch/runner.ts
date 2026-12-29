/**
 * 二、单个批量任务执行器（纯逻辑，供 Worker 与 Node 测试共享）。
 * 复用现有 World 与 Run Manifest，不改动主物理 Worker 协议。
 */

import { validateConfig } from '../core/config/validate';
import type { MetricsSample } from '../core/types';
import { World } from '../core/world';
import { createRunManifest } from '../workspace/manifest';
import { resultHashOf } from '../workspace/repro';
import type { BatchTaskSpec } from './design';
import { summarizeMetrics, type BatchTaskResult } from './metrics';
import { checkStopConditions, type StopConditions } from './stop';

export interface BatchRunnerOptions {
  steps: number;
  stop: StopConditions;
  project_id?: string;
  project_version?: number;
  onProgress?: (step: number) => void;
}

/** 执行单个任务；失败与提前停止均返回结构化结果，不影响其他任务。 */
export async function executeBatchTask(
  task: BatchTaskSpec,
  options: BatchRunnerOptions,
): Promise<BatchTaskResult> {
  const startedAt = performance.now();
  const base: BatchTaskResult = {
    task_id: task.task_id,
    parameters: task.parameters,
    seed: task.seed,
    status: 'failed',
    result: null,
    metrics: null,
    error: null,
    duration: 0,
    manifest: null,
    stopReason: null,
    attempts: 1,
  };
  const checked = validateConfig(task.config);
  if (!checked.ok || !checked.config) {
    return { ...base, error: `配置无效：${checked.errors.join('；')}`, duration: performance.now() - startedAt };
  }
  let world: World;
  try {
    world = new World(checked.config);
  } catch (err) {
    return { ...base, error: `World 初始化失败：${err instanceof Error ? err.message : String(err)}`, duration: performance.now() - startedAt };
  }

  const samples: MetricsSample[] = [world.metricsSample()];
  let stopReason: string | null = null;
  let status: BatchTaskResult['status'] = 'success';
  const stepLimit = Math.max(0, Math.min(options.steps, options.stop.maxSteps ?? options.steps));
  for (let s = 0; s < stepLimit; s++) {
    try {
      world.step();
    } catch (err) {
      status = 'failed';
      stopReason = `第 ${s + 1} 步计算异常`;
      base.error = `${stopReason}：${err instanceof Error ? err.message : String(err)}`;
      break;
    }
    const sample = world.metricsSample();
    samples.push(sample);
    options.onProgress?.(s + 1);
    const diag = world.diagnostics();
    const decision = checkStopConditions(diag, samples, performance.now() - startedAt, options.stop);
    if (decision.stopped) {
      stopReason = decision.reason;
      status = !Number.isFinite(diag.totalEnergy) ? 'failed' : 'stopped';
      if (status === 'failed') base.error = stopReason;
      break;
    }
  }
  const d = world.diagnostics();
  const metrics = summarizeMetrics(samples, d.collisions, d.escapeCount);
  const resultHash = await resultHashOf(world);
  const manifest = await createRunManifest({
    project_id: options.project_id ?? 'batch',
    project_version: options.project_version ?? 1,
    config: checked.config,
    result_hash: resultHash,
    start_time: new Date(startedAt).toISOString(),
    duration: performance.now() - startedAt,
    status: status === 'failed' ? 'failed' : 'success',
    error: status === 'failed' ? base.error : null,
  });
  return {
    ...base,
    status,
    result: { finalEnergy: d.totalEnergy, step: world.stepCount, time: world.time },
    metrics,
    stopReason,
    manifest,
    duration: performance.now() - startedAt,
  };
}
