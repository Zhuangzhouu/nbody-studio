/**
 * 三、分析工作室 UI：数据源/图表/统计/事件时间轴/联动/导出/配置持久化。
 */

import { downloadBlob } from '../core/config/serialize';
import type { MetricsSample, StellarEvent } from '../core/types';
import type { BatchTaskResult } from '../batch/metrics';
import { renderEventTimeline, renderLineChart, renderPhaseChart, renderRelativeOrbitChart, renderScatterChart, renderTrajectoryChart } from '../analytics/charts';
import { EVENT_LABELS, classifyStellarEvent, makeAnnotation, mergeEvents, type AnalysisEvent } from '../analytics/events';
import { analysisReport, analysisToJSON, canvasToPdf, dataUrlToBytes, eventsToCSV, reproducibleScript, seriesToCSV } from '../analytics/export';
import { SERIES_LABELS, compareRuns, computeStatistics, extractSeries, trajectoriesFromSnapshot, type AnalysisRun, type DataSeries, type SeriesKind } from '../analytics/series';
import { el, clear } from './widgets';
import { createWorkbenchOverlay } from './workbench-overlay';

export interface AnalyticsPanelCallbacks {
  getMetrics: () => MetricsSample[];
  getEvents: () => StellarEvent[];
  getSnapshot: () => import('../core/types').Snapshot | null;
  getBatchResults: () => BatchTaskResult[];
  seekTime: (time: number) => void;
  toast: (msg: string, level?: 'info' | 'warn' | 'critical' | 'ok') => void;
}

interface AnalysisConfig {
  chart: string;
  kind: SeriesKind;
  bodyIndex: number;
  hidden: string[];
}

const CONFIG_KEY = 'nbody.analytics.config.v1';

export class AnalyticsPanel {
  private overlay = createWorkbenchOverlay('wb-analytics', '分析工作室', '时间序列 · 多运行比较 · 事件时间轴 · 联动与报告导出');
  private runs: AnalysisRun[] = [];
  private events: AnalysisEvent[] = [];
  private chart = 'energy';
  private kind: SeriesKind = 'totalEnergy';
  private bodyIndex = 0;
  private timeRange: [number, number] | null = null;
  private hidden = new Set<string>();
  private selectedSeries = 'all';
  private config: AnalysisConfig;

  constructor(private cb: AnalyticsPanelCallbacks) {
    this.config = this.loadConfig();
    this.chart = this.config.chart;
    this.kind = this.config.kind;
    this.bodyIndex = this.config.bodyIndex;
    this.hidden = new Set(this.config.hidden);
    this.importCurrent();
    this.render();
  }

  private loadConfig(): AnalysisConfig {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) {
        const c = JSON.parse(raw) as AnalysisConfig;
        return { chart: c.chart || 'energy', kind: c.kind || 'totalEnergy', bodyIndex: c.bodyIndex ?? 0, hidden: Array.isArray(c.hidden) ? c.hidden : [] };
      }
    } catch { /* 配置损坏时使用默认 */ }
    return { chart: 'energy', kind: 'totalEnergy', bodyIndex: 0, hidden: [] };
  }

  private saveConfig(): void {
    this.config = { chart: this.chart, kind: this.kind, bodyIndex: this.bodyIndex, hidden: [...this.hidden] };
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config)); }
    catch (err) { this.overlay.setStatus(`分析配置保存失败：${err instanceof Error ? err.message : String(err)}`, 'warn'); }
  }

  show(): void {
    this.importCurrent();
    this.render();
    this.overlay.show();
  }

  hide(): void {
    this.overlay.hide();
  }

  /** 从当前 App 会话导入实时指标与演化事件；不覆盖已导入的外部运行。 */
  importCurrent(): void {
    const metrics = this.cb.getMetrics();
    const events = this.cb.getEvents();
    const hasCurrent = this.runs.some((r) => r.id === 'current');
    if (!metrics.length && hasCurrent) return;
    const run: AnalysisRun = {
      id: 'current', label: '当前运行', manifest: null, metrics: [...metrics],
      diagnostics: null,
    };
    this.runs = [run, ...this.runs.filter((r) => r.id !== 'current')];
    const native: AnalysisEvent[] = events.map((e, i) => ({
      id: `stellar-${i}`, runId: 'current', time: e.t, step: 0,
      kind: classifyStellarEvent(e.text), bodyId: e.bodyId, text: e.text,
    }));
    this.events = mergeEvents([...native, ...this.events.filter((e) => e.runId !== 'current')]);
  }

  /** 导入外部分析数据集（JSON：{runs:[...], events:[...]} 或批量结果数组）。 */
  async importFile(file: File): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (Array.isArray(parsed)) {
        const batch = parsed as BatchTaskResult[];
        const runs: AnalysisRun[] = batch.filter((r) => r.manifest && Array.isArray(r.result)).map((r) => ({
          id: r.task_id, label: r.task_id, manifest: r.manifest, metrics: [],
        }));
        if (!runs.length) throw new Error('批量结果中没有可用于分析的指标');
        this.runs.push(...runs);
        this.overlay.setStatus(`导入 ${runs.length} 个批量运行`, 'ok');
      } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { runs?: unknown }).runs)) {
        const obj = parsed as { runs: AnalysisRun[]; events?: AnalysisEvent[] };
        this.runs.push(...obj.runs);
        if (Array.isArray(obj.events)) this.events.push(...obj.events);
        this.overlay.setStatus(`导入 ${obj.runs.length} 个运行`, 'ok');
      } else throw new Error('JSON 必须是 AnalysisRun 数组或含 runs 字段的对象');
      this.render();
    } catch (err) {
      const msg = `分析数据导入失败：${err instanceof Error ? err.message : String(err)}`;
      this.overlay.setStatus(msg, 'error');
      this.cb.toast(msg, 'critical');
    }
  }

  private allSeries(): DataSeries[] {
    const runs = this.selectedSeries === 'all' ? this.runs : this.runs.filter((r) => r.id === this.selectedSeries);
    const out: DataSeries[] = [];
    const kinds: SeriesKind[] = this.chart === 'energy-k'
      ? ['totalEnergy', 'kinetic', 'potential']
      : this.chart === 'drift'
        ? ['energyDrift']
        : this.chart === 'orbit'
          ? ['bodyDistance']
          : [this.kind];
    for (const k of kinds) out.push(...compareRuns(runs, k, this.bodyIndex));
    return out;
  }

  private render(): void {
    const root = this.overlay.body;
    clear(root);
    const series = this.allSeries();
    const statsMap: Record<string, ReturnType<typeof computeStatistics>> = {};
    for (const s of series) statsMap[s.label] = computeStatistics(s.points.map((p) => p.y));

    // 顶部工具栏
    const bar = el('div', 'wb-row');
    const chartSel = el('select', 'wb-select') as HTMLSelectElement;
    for (const [v, label] of [
      ['energy', '能量曲线'], ['energy-k', '动能 / 势能'], ['angularMomentum', '角动量'],
      ['orbit', '轨道距离'], ['phase', '相位图'], ['relative', '相对轨道'],
      ['trajectory', '天体轨迹'], ['drift', '能量漂移'], ['multi', '多运行叠加'], ['scatter', '参数-结果散点'],
    ] as const) {
      const o = el('option', '', label) as HTMLOptionElement; o.value = v; chartSel.append(o);
    }
    chartSel.value = this.chart;
    chartSel.addEventListener('change', () => { this.chart = chartSel.value; this.saveConfig(); this.render(); });

    const kindSel = el('select', 'wb-select') as HTMLSelectElement;
    for (const k of Object.keys(SERIES_LABELS) as SeriesKind[]) {
      const o = el('option', '', SERIES_LABELS[k]) as HTMLOptionElement; o.value = k; kindSel.append(o);
    }
    kindSel.value = this.kind;
    kindSel.addEventListener('change', () => { this.kind = kindSel.value as SeriesKind; this.saveConfig(); this.render(); });

    const runSel = el('select', 'wb-select') as HTMLSelectElement;
    const allOpt = el('option', '', '全部运行') as HTMLOptionElement; allOpt.value = 'all'; runSel.append(allOpt);
    for (const r of this.runs) {
      const o = el('option', '', r.label) as HTMLOptionElement; o.value = r.id; runSel.append(o);
    }
    runSel.value = this.selectedSeries;
    runSel.addEventListener('change', () => { this.selectedSeries = runSel.value; this.render(); });

    const bodyInput = el('input', 'wb-input') as HTMLInputElement;
    bodyInput.type = 'number'; bodyInput.min = '0'; bodyInput.value = String(this.bodyIndex);
    bodyInput.title = '选中天体编号（逐体分析）';
    bodyInput.addEventListener('change', () => { this.bodyIndex = Math.max(0, Math.round(Number(bodyInput.value) || 0)); this.saveConfig(); this.render(); });

    const zoomIn = el('button', 'btn', '放大') as HTMLButtonElement;
    zoomIn.type = 'button';
    zoomIn.addEventListener('click', () => this.zoom(0.7));
    const zoomOut = el('button', 'btn', '缩小') as HTMLButtonElement;
    zoomOut.type = 'button';
    zoomOut.addEventListener('click', () => this.zoom(1.4));
    const resetView = el('button', 'btn', '全览') as HTMLButtonElement;
    resetView.type = 'button';
    resetView.addEventListener('click', () => { this.timeRange = null; this.render(); });

    const importInput = el('input') as HTMLInputElement;
    importInput.type = 'file'; importInput.accept = '.json'; importInput.style.display = 'none';
    importInput.addEventListener('change', () => { const f = importInput.files?.[0]; if (f) void this.importFile(f); importInput.value = ''; });
    const importBtn = el('button', 'btn', '导入运行') as HTMLButtonElement;
    importBtn.type = 'button'; importBtn.addEventListener('click', () => importInput.click());

    bar.append(chartSel, kindSel, runSel, bodyInput, zoomIn, zoomOut, resetView, importBtn, importInput);
    root.append(bar);

    // 图表面板
    const chartHost = el('div', 'wb-card');
    chartHost.id = 'wb-chart-host';
    const svg = this.buildChartSvg(series);
    chartHost.innerHTML = svg;
    this.bindChartInteraction(chartHost);
    root.append(chartHost);

    // 时间轴 + 事件列表
    const timeRange = this.timeRange ?? this.rangeOf(series);
    const eventCard = el('div', 'wb-card');
    eventCard.append(el('h3', '', '事件时间轴与标注'));
    const timeline = el('div');
    timeline.innerHTML = renderEventTimeline(this.events, timeRange);
    timeline.addEventListener('click', (e) => {
      const target = e.target as Element;
      const t = target.getAttribute('data-time');
      if (t !== null) this.cb.seekTime(Number(t));
    });
    eventCard.append(timeline);
    const annRow = el('div', 'wb-row');
    const annText = el('input', 'wb-input') as HTMLInputElement;
    annText.placeholder = '添加时间点标注…';
    const annBtn = el('button', 'btn', '标注') as HTMLButtonElement;
    annBtn.type = 'button';
    annBtn.addEventListener('click', () => {
      if (!annText.value.trim()) return;
      this.events.push(makeAnnotation(this.selectedSeries === 'all' ? 'current' : this.selectedSeries, timeRange[0], 0, annText.value));
      annText.value = '';
      this.render();
    });
    annRow.append(annText, annBtn);
    eventCard.append(annRow);
    const evTable = el('table', 'wb-table');
    for (const ev of this.events.slice(-40)) {
      const tr = el('tr');
      const t = el('td', '', ev.time.toFixed(3));
      t.style.cursor = 'pointer';
      t.addEventListener('click', () => this.cb.seekTime(ev.time));
      tr.append(t, el('td', '', EVENT_LABELS[ev.kind]), el('td', '', ev.text));
      evTable.append(tr);
    }
    eventCard.append(evTable);
    root.append(eventCard);

    // 统计摘要 + 图例开关
    const grid = el('div', 'wb-split');
    const statCard = el('div', 'wb-card');
    statCard.append(el('h3', '', '统计摘要'));
    const stTable = el('table', 'wb-table');
    const th = el('tr');
    for (const h of ['系列', '均值', '标准差', '中位数', '最小', '最大', 'Q1/Q3']) th.append(el('th', '', h));
    stTable.append(th);
    for (const [label, s] of Object.entries(statsMap)) {
      const tr = el('tr');
      for (const v of [label, fmt(s.mean), fmt(s.std), fmt(s.median), fmt(s.min), fmt(s.max), `${fmt(s.q1)}/${fmt(s.q3)}`]) tr.append(el('td', '', v));
      stTable.append(tr);
    }
    statCard.append(stTable);
    const legendCard = el('div', 'wb-card');
    legendCard.append(el('h3', '', '曲线显示 / 隐藏'));
    for (const s of series) {
      const l = el('label', 'wb-row');
      const c = el('input') as HTMLInputElement;
      c.type = 'checkbox'; c.checked = !this.hidden.has(s.id);
      c.addEventListener('change', () => {
        if (c.checked) this.hidden.delete(s.id); else this.hidden.add(s.id);
        this.saveConfig(); this.render();
      });
      l.append(c, el('span', '', s.label));
      legendCard.append(l);
    }
    grid.append(statCard, legendCard);
    root.append(grid);

    // 导出
    const exp = el('div', 'wb-row');
    const mk = (label: string, fn: () => void): HTMLButtonElement => {
      const b = el('button', 'btn', label) as HTMLButtonElement;
      b.type = 'button'; b.addEventListener('click', fn); return b;
    };
    exp.append(
      mk('CSV', () => downloadBlob('analysis.csv', seriesToCSV(series))),
      mk('事件 CSV', () => downloadBlob('events.csv', eventsToCSV(this.events))),
      mk('JSON', () => downloadBlob('analysis.json', analysisToJSON(this.runs, series, this.events, statsMap))),
      mk('SVG', () => downloadBlob('analysis.svg', svg, 'image/svg+xml')),
      mk('PNG', () => void this.exportPng(svg)),
      mk('PDF 报告', () => void this.exportPdf(series, statsMap)),
      mk('可复现脚本', () => downloadBlob('analyze.mjs', reproducibleScript(this.runs, [this.chart]))),
      mk('批量报告', () => downloadBlob('analysis-report.md', analysisReport(this.runs, statsMap, this.events))),
    );
    root.append(exp);
  }

  private rangeOf(series: readonly DataSeries[]): [number, number] {
    let min = Infinity, max = -Infinity;
    for (const s of series) for (const p of s.points) { min = Math.min(min, p.x); max = Math.max(max, p.x); }
    if (!Number.isFinite(min)) return [0, 1];
    return min === max ? [min - 0.5, max + 0.5] : [min, max];
  }

  private zoom(factor: number): void {
    const r = this.timeRange ?? this.rangeOf(this.allSeries());
    const mid = (r[0] + r[1]) / 2;
    const half = ((r[1] - r[0]) * factor) / 2;
    this.timeRange = [mid - half, mid + half];
    this.render();
  }

  private buildChartSvg(series: DataSeries[]): string {
    const tr = this.timeRange;
    switch (this.chart) {
      case 'phase': {
        const src = series[0];
        if (!src) {
          const empty = { id: '', label: '', kind: 'bodyPosition' as const, runId: '', points: [] };
          return renderPhaseChart(empty, empty);
        }
        const x = extractSeries(this.runs.find((r) => r.id === src.runId) ?? this.runs[0], 'bodyPosition', this.bodyIndex);
        const y = extractSeries(this.runs.find((r) => r.id === src.runId) ?? this.runs[0], 'bodyVelocity', this.bodyIndex);
        return renderPhaseChart(x, y);
      }
      case 'relative': {
        const pts = this.runs[0]?.frames?.map((f) => {
          const b = f.bodies[this.bodyIndex];
          const c = f.bodies[0] ?? b;
          return { x: b ? b.x - c.x : 0, y: b ? b.y - c.y : 0 };
        }) ?? [];
        return renderRelativeOrbitChart(pts);
      }
      case 'trajectory': {
        const trajs = this.cb.getSnapshot() ? trajectoriesFromSnapshot(this.cb.getSnapshot()!) : [];
        return renderTrajectoryChart(trajs);
      }
      case 'scatter': {
        const br = this.cb.getBatchResults();
        const keys = [...new Set(br.flatMap((r) => Object.keys(r.parameters)))];
        const k = keys[0];
        const pts = k ? br.filter((r) => r.metrics && typeof r.parameters[k] === 'number')
          .map((r) => ({ x: Number(r.parameters[k]), y: r.metrics!.score })) : [];
        return renderScatterChart(pts, { title: k ? `${k} vs 评分` : '参数散点（暂无批量结果）' });
      }
      default:
        return renderLineChart(series, { title: '时间序列分析', timeRange: tr, hidden: this.hidden });
    }
  }

  private bindChartInteraction(host: HTMLElement): void {
    const svg = host.querySelector('svg');
    if (!svg) return;
    const ch = svg.querySelector('.wb-crosshair') as SVGGElement | null;
    svg.addEventListener('mousemove', (e) => {
      if (!ch) return;
      const rect = svg.getBoundingClientRect();
      const scale = 720 / (rect.width || 720);
      const x = (e.clientX - rect.left) * scale;
      const v = ch.querySelector('.wb-ch-v') as SVGLineElement | null;
      const h = ch.querySelector('.wb-ch-h') as SVGLineElement | null;
      if (v) { v.setAttribute('x1', String(x)); v.setAttribute('x2', String(x)); }
      if (h) { h.setAttribute('y1', String((e.clientY - rect.top) * scale)); h.setAttribute('y2', String((e.clientY - rect.top) * scale)); }
      ch.style.display = '';
    });
    svg.addEventListener('mouseleave', () => { if (ch) ch.style.display = 'none'; });
    svg.addEventListener('click', (e) => {
      const target = e.target as Element;
      const t = target.getAttribute('data-time');
      if (t !== null && Number.isFinite(Number(t))) {
        this.cb.seekTime(Number(t));
        this.overlay.setStatus(`已联动画布跳转至 t=${Number(t).toFixed(3)}`, 'ok');
      }
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY > 0 ? 1.15 : 0.87);
    }, { passive: false });
  }

  private async exportPng(svg: string): Promise<void> {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG 转 PNG 失败'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 1440; canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建 2D 画布');
      ctx.fillStyle = '#04070e'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      downloadBlob('analysis.png', dataUrlToBase64Bytes(canvas.toDataURL('image/png')), 'image/png');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.overlay.setStatus(`PNG 导出失败：${msg}`, 'error');
      this.cb.toast(msg, 'critical');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private async exportPdf(series: DataSeries[], stats: Record<string, ReturnType<typeof computeStatistics>>): Promise<void> {
    const canvas = document.createElement('canvas');
    canvas.width = 1240; canvas.height = 1754;
    const ctx = canvas.getContext('2d');
    if (!ctx) { this.overlay.setStatus('无法创建 PDF 画布', 'error'); return; }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 30px sans-serif';
    ctx.fillText('N-Body Studio 分析报告', 60, 70);
    ctx.font = '18px sans-serif';
    ctx.fillText(`生成时间：${new Date().toLocaleString('zh-CN')}`, 60, 110);
    let y = 160;
    for (const [label, s] of Object.entries(stats)) {
      ctx.fillText(`${label}: 均值 ${fmt(s.mean)}  标准差 ${fmt(s.std)}  中位数 ${fmt(s.median)}  范围 [${fmt(s.min)}, ${fmt(s.max)}]`, 60, y);
      y += 32;
      if (y > 1200) break;
    }
    ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 22px sans-serif';
    ctx.fillText(`事件数：${this.events.length} · 系列数：${series.length}`, 60, y + 30);
    try {
      const pdf = canvasToPdf(dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.9)), canvas.width, canvas.height);
      downloadBlob('analysis-report.pdf', pdf, 'application/pdf');
      this.overlay.setStatus('PDF 报告已生成', 'ok');
    } catch (err) {
      this.overlay.setStatus(`PDF 导出失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }
}

function fmt(v: number): string {
  return Number.isFinite(v) ? (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(2) : v.toFixed(4)) : '—';
}

function dataUrlToBase64Bytes(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
