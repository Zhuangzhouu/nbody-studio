/**
 * 二、批量实验 UI：扫描/MC 编辑、任务预览、并发与进度、结果表、导出报告。
 */

import { downloadBlob } from '../core/config/serialize';
import type { SimulationConfig } from '../core/types';
import {
  DEFAULT_MAX_TASKS,
  PARAM_LABELS,
  estimateSweepCount,
  expandSweep,
  generateMonteCarlo,
  type BatchTaskSpec,
  type MonteCarloAxis,
  type ParamKey,
  type SweepAxis,
} from '../batch/design';
import { batchReport, filterFailed, findBestTask, findWorstTask, resultsToCSV, sensitivityAnalysis, type BatchTaskResult } from '../batch/metrics';
import { BatchPool, inlineRunnerFactory } from '../batch/pool';
import type { StopConditions } from '../batch/stop';
import { el, clear } from './widgets';
import { createWorkbenchOverlay } from './workbench-overlay';

export interface BatchPanelCallbacks {
  getCurrentConfig: () => SimulationConfig;
  applyConfig: (cfg: SimulationConfig, label: string) => void;
  toast: (msg: string, level?: 'info' | 'warn' | 'critical' | 'ok') => void;
}

const PARAM_KEYS = Object.keys(PARAM_LABELS) as ParamKey[];

export class BatchPanel {
  private overlay = createWorkbenchOverlay('wb-batch', '批量实验', '参数扫描 · 蒙特卡洛 · Worker Pool · 停止条件 · 敏感性分析');
  private mode: 'sweep' | 'mc' = 'sweep';
  private sweepAxes: SweepAxis[] = [
    { key: 'dt', mode: 'linspace', min: 0.005, max: 0.02, count: 4 },
  ];
  private mc: { seed: number; samples: number; repeats: number; axes: MonteCarloAxis[] } = {
    seed: 2026, samples: 6, repeats: 1,
    axes: [{ key: 'G', distribution: 'uniform', min: 0.8, max: 1.2 }],
  };
  private stop: StopConditions = { maxEnergyDrift: 0.2, maxSteps: 80, stopOnNaN: true, stopOnCollision: false, stopOnEscape: false };
  private steps = 60;
  private concurrency = 2;
  private maxTasks = DEFAULT_MAX_TASKS;
  private tasks: BatchTaskSpec[] = [];
  private results: BatchTaskResult[] = [];
  private pool: BatchPool | null = null;
  private sortKey: 'score' | 'duration' | 'task_id' = 'score';
  private filter: 'all' | 'success' | 'failed' | 'best' = 'all';

  constructor(private cb: BatchPanelCallbacks) {
    this.render();
  }

  show(): void {
    this.render();
    this.overlay.show();
  }

  hide(): void {
    this.overlay.hide();
  }

  /** 供分析工作室读取批量实验结果。 */
  getResults(): BatchTaskResult[] {
    return [...this.results];
  }

  private render(): void {
    const root = this.overlay.body;
    clear(root);

    const tabs = el('div', 'wb-tabs');
    for (const [k, label] of [['sweep', '参数扫描'], ['mc', 'Monte Carlo']] as const) {
      const b = el('button', `btn${this.mode === k ? ' active' : ''}`, label) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => { this.mode = k; this.render(); });
      tabs.append(b);
    }
    root.append(tabs);

    if (this.mode === 'sweep') this.renderSweepEditor(root);
    else this.renderMCEditor(root);

    const grid = el('div', 'wb-grid');
    const left = el('div', 'wb-col');
    const right = el('div', 'wb-col');
    this.renderControls(left);
    this.renderResults(right);
    grid.append(left, right);
    root.append(grid);
  }

  private renderSweepEditor(root: HTMLElement): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '扫描轴（笛卡尔组合）'));
    const table = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['参数', '模式', 'min / start', 'max / end', 'step / count', '离散值', '操作']) th.append(el('th', '', h));
    table.append(th);
    this.sweepAxes.forEach((axis, i) => {
      const tr = el('tr');
      const keySel = el('select', 'wb-select') as HTMLSelectElement;
      for (const k of PARAM_KEYS) {
        const o = el('option', '', PARAM_LABELS[k]) as HTMLOptionElement;
        o.value = k;
        keySel.append(o);
      }
      keySel.value = axis.key;
      keySel.addEventListener('change', () => { this.sweepAxes[i].key = keySel.value as ParamKey; });

      const modeSel = el('select', 'wb-select') as HTMLSelectElement;
      for (const [v, label] of [['linspace', '等差'], ['range', '区间'], ['values', '离散']] as const) {
        const o = el('option', '', label) as HTMLOptionElement;
        o.value = v;
        modeSel.append(o);
      }
      modeSel.value = axis.mode;
      modeSel.addEventListener('change', () => { this.sweepAxes[i].mode = modeSel.value as SweepAxis['mode']; this.render(); });

      const mkNum = (field: 'min' | 'max' | 'step' | 'count', val: number | undefined): HTMLInputElement => {
        const inp = el('input', 'wb-input') as HTMLInputElement;
        inp.type = 'number';
        inp.step = 'any';
        inp.value = val === undefined ? '' : String(val);
        inp.style.width = '80px';
        inp.addEventListener('change', () => { this.sweepAxes[i][field] = inp.value === '' ? undefined : Number(inp.value); });
        return inp;
      };
      const vals = el('input', 'wb-input') as HTMLInputElement;
      vals.value = (axis.values ?? []).join(', ');
      vals.placeholder = '1, 2, 3';
      vals.addEventListener('change', () => {
        this.sweepAxes[i].values = vals.value.split(',').map((s) => Number(s.trim())).filter(Number.isFinite);
      });
      const del = el('button', 'btn', '删除') as HTMLButtonElement;
      del.type = 'button';
      del.addEventListener('click', () => { this.sweepAxes.splice(i, 1); this.render(); });
      tr.append(keySel, modeSel, mkNum('min', axis.min), mkNum('max', axis.max), mkNum(axis.mode === 'linspace' ? 'count' : 'step', axis.mode === 'linspace' ? axis.count : axis.step), vals, del);
      table.append(tr);
    });
    card.append(table);
    const row = el('div', 'wb-row');
    const add = el('button', 'btn', '+ 添加参数轴') as HTMLButtonElement;
    add.type = 'button';
    add.addEventListener('click', () => { this.sweepAxes.push({ key: 'seed', mode: 'values', values: [1, 2, 3] }); this.render(); });
    const preview = el('button', 'btn btn--primary', '预览组合') as HTMLButtonElement;
    preview.type = 'button';
    preview.addEventListener('click', () => this.preview());
    row.append(add, preview);
    card.append(row);
    root.append(card);
  }

  private renderMCEditor(root: HTMLElement): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '蒙特卡洛采样设置'));
    const topRow = el('div', 'wb-row');
    const mk = (label: string, key: 'seed' | 'samples' | 'repeats', val: number): HTMLElement => {
      const l = el('label', 'wb-label', label);
      const inp = el('input', 'wb-input') as HTMLInputElement;
      inp.type = 'number';
      inp.value = String(val);
      inp.addEventListener('change', () => { this.mc[key] = Math.round(Number(inp.value) || 1); });
      l.append(inp);
      return l;
    };
    topRow.append(mk('随机种子', 'seed', this.mc.seed), mk('采样次数', 'samples', this.mc.samples), mk('重复次数', 'repeats', this.mc.repeats));
    card.append(topRow);

    const table = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['参数', '分布', 'mean', 'std', 'min', 'max', '操作']) th.append(el('th', '', h));
    table.append(th);
    this.mc.axes.forEach((axis, i) => {
      const tr = el('tr');
      const keySel = el('select', 'wb-select') as HTMLSelectElement;
      for (const k of PARAM_KEYS) {
        const o = el('option', '', PARAM_LABELS[k]) as HTMLOptionElement;
        o.value = k; keySel.append(o);
      }
      keySel.value = axis.key;
      keySel.addEventListener('change', () => { this.mc.axes[i].key = keySel.value as ParamKey; });
      const dist = el('select', 'wb-select') as HTMLSelectElement;
      for (const [v, label] of [['uniform', '均匀'], ['normal', '正态'], ['loguniform', '对数均匀']] as const) {
        const o = el('option', '', label) as HTMLOptionElement;
        o.value = v; dist.append(o);
      }
      dist.value = axis.distribution;
      dist.addEventListener('change', () => { this.mc.axes[i].distribution = dist.value as MonteCarloAxis['distribution']; });
      const mkNum = (field: 'mean' | 'std' | 'min' | 'max', val?: number): HTMLInputElement => {
        const inp = el('input', 'wb-input') as HTMLInputElement;
        inp.type = 'number'; inp.step = 'any';
        inp.value = val === undefined ? '' : String(val);
        inp.style.width = '75px';
        inp.addEventListener('change', () => { this.mc.axes[i][field] = inp.value === '' ? undefined : Number(inp.value); });
        return inp;
      };
      const del = el('button', 'btn', '删除') as HTMLButtonElement;
      del.type = 'button';
      del.addEventListener('click', () => { this.mc.axes.splice(i, 1); this.render(); });
      tr.append(keySel, dist, mkNum('mean', axis.mean), mkNum('std', axis.std), mkNum('min', axis.min), mkNum('max', axis.max), del);
      table.append(tr);
    });
    card.append(table);
    const row = el('div', 'wb-row');
    const add = el('button', 'btn', '+ 添加随机轴') as HTMLButtonElement;
    add.type = 'button';
    add.addEventListener('click', () => { this.mc.axes.push({ key: 'G', distribution: 'uniform', min: 0.9, max: 1.1 }); this.render(); });
    const preview = el('button', 'btn btn--primary', '预览组合') as HTMLButtonElement;
    preview.type = 'button';
    preview.addEventListener('click', () => this.preview());
    row.append(add, preview);
    card.append(row);
    root.append(card);
  }

  private renderControls(root: HTMLElement): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '执行与停止条件'));
    const mk = (label: string, value: number, onCommit: (v: number) => void): HTMLElement => {
      const l = el('label', 'wb-label', label);
      const inp = el('input', 'wb-input') as HTMLInputElement;
      inp.type = 'number'; inp.value = String(value);
      inp.addEventListener('change', () => onCommit(Number(inp.value)));
      l.append(inp);
      return l;
    };
    const row1 = el('div', 'wb-row');
    row1.append(
      mk('每任务步数', this.steps, (v) => { this.steps = Math.max(1, Math.round(v)); }),
      mk('Worker 并发', this.concurrency, (v) => { this.concurrency = Math.max(1, Math.min(8, Math.round(v))); }),
      mk('最大任务数', this.maxTasks, (v) => { this.maxTasks = Math.max(1, Math.round(v)); }),
      mk('能量漂移阈值', this.stop.maxEnergyDrift ?? 0.2, (v) => { this.stop.maxEnergyDrift = v; }),
    );
    card.append(row1);
    const checks = el('div', 'wb-row');
    for (const [label, key] of [
      ['碰撞即停', 'stopOnCollision'], ['逃逸即停', 'stopOnEscape'],
      ['轨道不稳定即停', 'stopOnOrbitInstability'], ['NaN/Infinity 即停', 'stopOnNaN'],
    ] as const) {
      const l = el('label', 'wb-label', label);
      const c = el('input') as HTMLInputElement;
      c.type = 'checkbox';
      c.checked = this.stop[key] === true;
      c.addEventListener('change', () => { this.stop[key] = c.checked; });
      l.append(c);
      checks.append(l);
    }
    card.append(checks);

    const actions = el('div', 'wb-row');
    const run = el('button', 'btn btn--primary', '开始批量运行') as HTMLButtonElement;
    run.type = 'button'; run.id = 'wb-batch-run';
    run.addEventListener('click', () => void this.start());
    const pause = el('button', 'btn', '暂停') as HTMLButtonElement;
    pause.type = 'button';
    pause.addEventListener('click', () => this.pool?.pause());
    const resume = el('button', 'btn', '继续') as HTMLButtonElement;
    resume.type = 'button';
    resume.addEventListener('click', () => this.pool?.resume());
    const cancel = el('button', 'btn', '取消') as HTMLButtonElement;
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.pool?.cancel());
    const retry = el('button', 'btn', '重试失败') as HTMLButtonElement;
    retry.type = 'button';
    retry.addEventListener('click', () => this.pool?.retry());
    actions.append(run, pause, resume, cancel, retry);
    card.append(actions);

    const done = this.results.length;
    const pct = this.tasks.length ? Math.round((done / this.tasks.length) * 100) : 0;
    const bar = el('div', 'wb-progress');
    const fill = el('i');
    fill.style.width = `${pct}%`;
    bar.append(fill);
    card.append(bar, el('div', 'wb-item-meta', `进度 ${done}/${this.tasks.length} (${pct}%)`));
    root.append(card);
  }

  private preview(): void {
    const cfg = this.cb.getCurrentConfig();
    const res = this.mode === 'sweep'
      ? expandSweep(cfg, this.sweepAxes, this.maxTasks)
      : generateMonteCarlo(cfg, this.mc, this.maxTasks);
    if (!res.ok) {
      this.overlay.setStatus(res.errors.join('；'), 'error');
      this.cb.toast(res.errors[0], 'critical');
      return;
    }
    this.tasks = res.tasks;
    this.results = [];
    this.overlay.setStatus(`预览 ${res.tasks.length} 个任务：${res.tasks.slice(0, 3).map((t) => `${t.task_id}(${Object.entries(t.parameters).map(([k, v]) => `${k}=${v}`).join(',')})`).join(' | ')}`, 'ok');
    this.render();
  }

  private async start(): Promise<void> {
    const cfg = this.cb.getCurrentConfig();
    const res = this.mode === 'sweep'
      ? expandSweep(cfg, this.sweepAxes, this.maxTasks)
      : generateMonteCarlo(cfg, this.mc, this.maxTasks);
    if (!res.ok) {
      this.overlay.setStatus(res.errors.join('；'), 'error');
      return;
    }
    this.tasks = res.tasks;
    this.results = [];
    // 浏览器使用真实 Worker；Node/无 Worker 环境显式使用同构执行器并提示
    const hasWorker = typeof Worker !== 'undefined';
    this.pool = new BatchPool({
      tasks: res.tasks,
      steps: this.steps,
      stop: this.stop,
      concurrency: this.concurrency,
      factory: hasWorker ? undefined : inlineRunnerFactory,
      onUpdate: () => {
        this.results = this.pool?.getResults() ?? [];
        const p = this.pool?.progress;
        this.overlay.setStatus(`运行中：${p?.done ?? 0}/${p?.total ?? 0}（成功 ${p?.success ?? 0} / 失败 ${p?.failed ?? 0}）`);
        if (p && p.done === p.total) {
          this.overlay.setStatus(`批量完成：成功 ${p.success}，停止 ${p.stopped}，失败 ${p.failed}`, p.failed ? 'warn' : 'ok');
        }
        this.render();
      },
    });
    this.overlay.setStatus(`已启动 ${res.tasks.length} 个任务（并发 ${this.concurrency}）`);
    void this.pool.start();
    this.render();
  }

  private visibleResults(): BatchTaskResult[] {
    let list = [...this.results];
    if (this.filter === 'success') list = list.filter((r) => r.status === 'success');
    else if (this.filter === 'failed') list = filterFailed(list);
    else if (this.filter === 'best') { const b = findBestTask(list); list = b ? [b] : []; }
    list.sort((a, b) => {
      if (this.sortKey === 'task_id') return a.task_id.localeCompare(b.task_id);
      if (this.sortKey === 'duration') return b.duration - a.duration;
      return (a.metrics?.score ?? Infinity) - (b.metrics?.score ?? Infinity);
    });
    return list;
  }

  private renderResults(root: HTMLElement): void {
    const card = el('div', 'wb-card');
    card.append(el('h3', '', '批量结果表'));
    const row = el('div', 'wb-row');
    const sortSel = el('select', 'wb-select') as HTMLSelectElement;
    for (const [v, label] of [['score', '按评分'], ['duration', '按耗时'], ['task_id', '按 ID']] as const) {
      const o = el('option', '', label) as HTMLOptionElement; o.value = v; sortSel.append(o);
    }
    sortSel.value = this.sortKey;
    sortSel.addEventListener('change', () => { this.sortKey = sortSel.value as typeof this.sortKey; this.render(); });
    const filterSel = el('select', 'wb-select') as HTMLSelectElement;
    for (const [v, label] of [['all', '全部'], ['success', '成功'], ['failed', '失败'], ['best', '最佳']] as const) {
      const o = el('option', '', label) as HTMLOptionElement; o.value = v; filterSel.append(o);
    }
    filterSel.value = this.filter;
    filterSel.addEventListener('change', () => { this.filter = filterSel.value as typeof this.filter; this.render(); });
    const expCsv = el('button', 'btn', '导出 CSV') as HTMLButtonElement;
    expCsv.type = 'button';
    expCsv.addEventListener('click', () => downloadBlob('batch-results.csv', resultsToCSV(this.results)));
    const expJson = el('button', 'btn', '导出 JSON') as HTMLButtonElement;
    expJson.type = 'button';
    expJson.addEventListener('click', () => downloadBlob('batch-results.json', JSON.stringify(this.results, null, 2)));
    const expReport = el('button', 'btn', '批量报告') as HTMLButtonElement;
    expReport.type = 'button';
    expReport.addEventListener('click', () => downloadBlob('batch-report.md', batchReport(this.results)));
    row.append(sortSel, filterSel, expCsv, expJson, expReport);
    card.append(row);

    if (this.results.length) {
      const best = findBestTask(this.results);
      const worst = findWorstTask(this.results);
      const sens = sensitivityAnalysis(this.results);
      card.append(el('div', 'wb-item-meta',
        `最佳 ${best?.task_id ?? '—'} (${best?.metrics?.score.toExponential(2) ?? '—'}) · 最差 ${worst?.task_id ?? '—'} · 最敏感参数 ${sens[0]?.parameter ?? '—'} (r=${sens[0]?.correlation.toFixed(2) ?? '—'})`));
    }

    const table = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['task_id', '状态', '评分', '最大漂移', '碰撞', '耗时ms', '操作']) th.append(el('th', '', h));
    table.append(th);
    for (const r of this.visibleResults()) {
      const tr = el('tr');
      const badge = el('span', 'wb-badge', r.status);
      badge.dataset.level = r.status === 'success' ? 'ok' : (r.status === 'failed' ? 'error' : 'warn');
      tr.append(
        el('td', 'wb-mono', r.task_id),
        el('td', '', ''),
        el('td', '', r.metrics ? r.metrics.score.toExponential(2) : '—'),
        el('td', '', r.metrics ? r.metrics.maxEnergyDrift.toExponential(2) : '—'),
        el('td', '', String(r.metrics?.collisions ?? '—')),
        el('td', '', r.duration.toFixed(1)),
      );
      tr.children[1].append(badge);
      const ops = el('td');
      const detail = el('button', 'btn', '详情') as HTMLButtonElement;
      detail.type = 'button';
      detail.addEventListener('click', () => {
        this.overlay.setStatus(`${r.task_id}：${r.error ?? r.stopReason ?? '正常完成'} · 参数 ${JSON.stringify(r.parameters)}`, r.status === 'failed' ? 'error' : 'info');
      });
      const rerun = el('button', 'btn', '重跑') as HTMLButtonElement;
      rerun.type = 'button';
      rerun.addEventListener('click', () => this.rerunSingle(r));
      ops.append(detail, rerun);
      tr.append(ops);
      table.append(tr);
    }
    card.append(table);
    root.append(card);
  }

  private rerunSingle(r: BatchTaskResult): void {
    const task = this.tasks.find((t) => t.task_id === r.task_id);
    if (!task) { this.overlay.setStatus(`找不到任务 ${r.task_id}`, 'error'); return; }
    const pool = new BatchPool({
      tasks: [task], steps: this.steps, stop: this.stop, concurrency: 1,
      factory: typeof Worker === 'undefined' ? inlineRunnerFactory : undefined,
      onUpdate: () => {
        const next = pool.getResults()[0];
        if (next) this.results = this.results.map((x) => x.task_id === next.task_id ? next : x);
        this.render();
      },
    });
    void pool.start();
  }
}
