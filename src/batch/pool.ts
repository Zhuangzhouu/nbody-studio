/**
 * 二、Worker Pool：并发调度、暂停/继续/取消、失败重试、任务超时、断点续跑。
 * 通过注入 RunnerFactory，浏览器使用真实 Worker，Node 测试使用同构执行器。
 */

import type { BatchWorkerRequest, BatchWorkerResponse } from './batch.worker';
import type { BatchTaskSpec } from './design';
import type { BatchTaskResult } from './metrics';
import { executeBatchTask } from './runner';
import type { StopConditions } from './stop';

export interface BatchTaskRunnerHandle {
  run(req: BatchWorkerRequest): Promise<BatchTaskResult>;
  dispose: () => void;
}

export type BatchRunnerFactory = () => BatchTaskRunnerHandle;

/** 默认浏览器 Worker 适配器（真实独立线程）。 */
export function browserWorkerFactory(): BatchTaskRunnerHandle {
  const worker = new Worker(new URL('./batch.worker.ts', import.meta.url), { type: 'module', name: 'nbody-batch' });
  const pending = new Map<string, { resolve: (r: BatchTaskResult) => void; reject: (e: Error) => void }>();
  worker.onmessage = (ev: MessageEvent<BatchWorkerResponse>) => {
    const msg = ev.data;
    if (msg.type !== 'result') return;
    const p = pending.get(msg.result.task_id);
    if (!p) return;
    pending.delete(msg.result.task_id);
    p.resolve(msg.result);
  };
  worker.onerror = (ev) => {
    const err = new Error(ev.message || '批量实验 Worker 异常');
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  return {
    run(req) {
      return new Promise<BatchTaskResult>((resolve, reject) => {
        pending.set(req.task.task_id, { resolve, reject });
        worker.postMessage(req);
      });
    },
    dispose() {
      for (const p of pending.values()) p.reject(new Error('Worker 已终止'));
      pending.clear();
      worker.terminate();
    },
  };
}

/** 同构直跑适配器（供 Node 测试与无 Worker 环境显式注入）。 */
export function inlineRunnerFactory(): BatchTaskRunnerHandle {
  return {
    run: (req) => executeBatchTask(req.task, { steps: req.steps, stop: req.stop, project_id: req.project_id, project_version: req.project_version }),
    dispose: () => undefined,
  };
}

export interface BatchPoolOptions {
  tasks: BatchTaskSpec[];
  steps: number;
  stop: StopConditions;
  concurrency?: number;
  timeoutMs?: number;
  maxRetries?: number;
  project_id?: string;
  project_version?: number;
  factory?: BatchRunnerFactory;
  onUpdate?: () => void;
}

export interface BatchProgress {
  done: number;
  total: number;
  running: number;
  success: number;
  stopped: number;
  failed: number;
  cancelled: number;
}

export interface BatchCheckpoint {
  version: 1;
  results: BatchTaskResult[];
  options: { steps: number; stop: StopConditions; concurrency: number; timeoutMs: number; maxRetries: number };
}

/**
 * 批量任务队列。规则：
 * - 暂停后不再派发新任务；继续后从断点恢复。
 * - 单个任务失败不影响其他任务；达到 maxRetries 后记录失败。
 * - 超时会终止并重建该 Worker，保证后续任务不受污染。
 */
export class BatchPool {
  private readonly tasks: BatchTaskSpec[];
  private readonly results = new Map<string, BatchTaskResult>();
  private readonly options: Required<Omit<BatchPoolOptions, 'tasks' | 'factory' | 'onUpdate'>>;
  private factory: BatchRunnerFactory;
  private worker: BatchTaskRunnerHandle | null = null;
  private cursor = 0;
  private active = 0;
  private paused = false;
  private cancelled = false;
  private started = false;

  constructor(opts: BatchPoolOptions) {
    this.tasks = [...opts.tasks];
    this.options = {
      steps: opts.steps,
      stop: opts.stop,
      concurrency: Math.max(1, Math.min(8, opts.concurrency ?? 2)),
      timeoutMs: Math.max(100, opts.timeoutMs ?? 30_000),
      maxRetries: Math.max(0, Math.min(5, opts.maxRetries ?? 1)),
      project_id: opts.project_id ?? 'batch',
      project_version: opts.project_version ?? 1,
    };
    this.factory = opts.factory ?? browserWorkerFactory;
    this.onUpdate = opts.onUpdate ?? (() => undefined);
  }

  private onUpdate: () => void;

  get progress(): BatchProgress {
    const all = this.results.values();
    const p: BatchProgress = { done: 0, total: this.tasks.length, running: this.active, success: 0, stopped: 0, failed: 0, cancelled: 0 };
    for (const r of all) {
      p.done++;
      if (r.status === 'success') p.success++;
      else if (r.status === 'stopped') p.stopped++;
      else if (r.status === 'failed') p.failed++;
      else if (r.status === 'cancelled') p.cancelled++;
    }
    return p;
  }

  getResults(): BatchTaskResult[] {
    return this.tasks.map((t) => this.results.get(t.task_id)).filter((r): r is BatchTaskResult => !!r);
  }

  setFactory(f: BatchRunnerFactory): void {
    this.factory = f;
  }

  private getWorker(): BatchTaskRunnerHandle {
    if (!this.worker) this.worker = this.factory();
    return this.worker;
  }

  private resetWorker(): void {
    this.worker?.dispose();
    this.worker = null;
  }

  async start(): Promise<BatchProgress> {
    if (this.started) return this.progress;
    this.started = true;
    this.cancelled = false;
    await this.pump();
    this.resetWorker();
    return this.progress;
  }

  pause(): void {
    this.paused = true;
    this.onUpdate();
  }

  resume(): void {
    if (this.cancelled) return;
    this.paused = false;
    void this.pump();
  }

  cancel(): void {
    this.cancelled = true;
    this.paused = false;
    for (let i = this.cursor; i < this.tasks.length; i++) {
      const t = this.tasks[i];
      if (!this.results.has(t.task_id)) {
        this.results.set(t.task_id, {
          task_id: t.task_id, parameters: t.parameters, seed: t.seed, status: 'cancelled',
          result: null, metrics: null, error: '用户取消', duration: 0, manifest: null, stopReason: '用户取消', attempts: 0,
        });
      }
    }
    this.cursor = this.tasks.length;
    this.resetWorker();
    this.onUpdate();
  }

  private async runOne(task: BatchTaskSpec): Promise<BatchTaskResult> {
    let lastError = '';
    let attempts = 0;
    for (; attempts <= this.options.maxRetries; attempts++) {
      if (this.cancelled) break;
      const req: BatchWorkerRequest = {
        type: 'run',
        task,
        steps: this.options.steps,
        stop: this.options.stop,
        project_id: this.options.project_id,
        project_version: this.options.project_version,
      };
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        const res = await Promise.race([
          this.getWorker().run(req),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`任务超时（${this.options.timeoutMs} ms）`)), this.options.timeoutMs);
          }),
        ]);
        return { ...res, attempts: attempts + 1 };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        this.resetWorker(); // 故障/超时隔离：重建 Worker
        if (attempts === this.options.maxRetries) break;
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    return {
      task_id: task.task_id,
      parameters: task.parameters,
      seed: task.seed,
      status: 'failed',
      result: null,
      metrics: null,
      error: lastError || '任务失败',
      duration: 0,
      manifest: null,
      stopReason: null,
      attempts: attempts + 1,
    };
  }

  private async pump(): Promise<void> {
    if (this.paused || this.cancelled) return;
    while (!this.paused && !this.cancelled && this.cursor < this.tasks.length) {
      const slots = this.options.concurrency - this.active;
      if (slots <= 0) { await Promise.resolve(); return; }
      const batch = this.tasks.slice(this.cursor, this.cursor + slots);
      this.cursor += batch.length;
      this.active += batch.length;
      for (const t of batch) {
        void this.runOne(t).then((res) => {
          if (!this.cancelled) this.results.set(t.task_id, res);
          this.active--;
          this.onUpdate();
          void this.pump();
        });
      }
    }
  }

  /** 等待队列结束（供自动化测试与顺序工作流使用）。 */
  wait(): Promise<BatchProgress> {
    const check = (): Promise<BatchProgress> => {
      if (this.active === 0 && (this.cursor >= this.tasks.length || this.cancelled || this.paused)) {
        return Promise.resolve(this.progress);
      }
      return new Promise<BatchProgress>((resolve) => {
        const prev = this.onUpdate;
        this.onUpdate = () => {
          prev();
          if (this.active === 0 && (this.cursor >= this.tasks.length || this.cancelled || this.paused)) {
            this.onUpdate = prev;
            resolve(this.progress);
          }
        };
      });
    };
    return check();
  }

  /** 导出断点：可写入本地存储，中断后恢复已完成结果。 */
  checkpoint(): BatchCheckpoint {
    return {
      version: 1,
      results: this.getResults(),
      options: {
        steps: this.options.steps,
        stop: this.options.stop,
        concurrency: this.options.concurrency,
        timeoutMs: this.options.timeoutMs,
        maxRetries: this.options.maxRetries,
      },
    };
  }

  /** 从断点恢复：仅重跑未完成任务。 */
  restore(cp: BatchCheckpoint): void {
    if (cp.version !== 1) throw new Error(`不支持的批量断点版本：${cp.version}`);
    for (const r of cp.results) if (r.status !== 'running') this.results.set(r.task_id, r);
    this.cursor = this.tasks.findIndex((t) => !this.results.has(t.task_id));
    if (this.cursor < 0) this.cursor = this.tasks.length;
  }

  /** 重试失败/取消任务（单个或全部）。 */
  retry(taskId?: string): void {
    const target = taskId ? [taskId] : this.tasks.filter((t) => {
      const r = this.results.get(t.task_id);
      return r?.status === 'failed' || r?.status === 'cancelled';
    }).map((t) => t.task_id);
    for (const id of target) this.results.delete(id);
    const minIdx = this.tasks.findIndex((t) => target.includes(t.task_id));
    if (minIdx >= 0 && minIdx < this.cursor) this.cursor = minIdx;
    this.cancelled = false;
    this.paused = false;
    this.onUpdate();
    void this.pump();
  }
}
