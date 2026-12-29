/**
 * 二、批量实验 Worker：独立线程执行单任务，崩溃不会冻结主线程。
 */

import type { BatchTaskSpec } from './design';
import type { BatchTaskResult } from './metrics';
import { executeBatchTask } from './runner';
import type { StopConditions } from './stop';

export interface BatchWorkerRequest {
  type: 'run';
  task: BatchTaskSpec;
  steps: number;
  stop: StopConditions;
  project_id?: string;
  project_version?: number;
}

export type BatchWorkerResponse =
  | { type: 'progress'; task_id: string; step: number }
  | { type: 'result'; result: BatchTaskResult };

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<BatchWorkerRequest>) => void) | null;
  postMessage: (m: BatchWorkerResponse) => void;
};

ctx.onmessage = (e: MessageEvent<BatchWorkerRequest>) => {
  const msg = e.data;
  if (msg.type !== 'run') return;
  void executeBatchTask(msg.task, {
    steps: msg.steps,
    stop: msg.stop,
    project_id: msg.project_id,
    project_version: msg.project_version,
    onProgress: (step) => ctx.postMessage({ type: 'progress', task_id: msg.task.task_id, step }),
  }).then((result) => {
    ctx.postMessage({ type: 'result', result });
  }).catch((err) => {
    const result: BatchTaskResult = {
      task_id: msg.task.task_id,
      parameters: msg.task.parameters,
      seed: msg.task.seed,
      status: 'failed',
      result: null,
      metrics: null,
      error: err instanceof Error ? err.message : String(err),
      duration: 0,
      manifest: null,
      stopReason: null,
      attempts: 1,
    };
    ctx.postMessage({ type: 'result', result });
  });
};
