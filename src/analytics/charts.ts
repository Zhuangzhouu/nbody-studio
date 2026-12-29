/**
 * 三、原生 SVG 图表：折线、相位图、相对轨道、轨迹、散点、事件时间轴。
 * 支持缩放/平移（timeRange）、图例、隐藏曲线与十字准线数据点。
 */

import type { DataPoint, DataSeries } from './series';
import { downsample } from './series';
import { EVENT_LABELS, type AnalysisEvent } from './events';

const PALETTE = ['#38bdf8', '#fbbf24', '#5eead4', '#f472b6', '#a78bfa', '#fb923c', '#86efac', '#e2e8f0'];

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c] ?? c));
}

export interface ChartOptions {
  width?: number;
  height?: number;
  title?: string;
  timeRange?: [number, number] | null;
  hidden?: ReadonlySet<string>;
  colors?: readonly string[];
  maxPoints?: number;
  xLabel?: string;
  yLabel?: string;
}

function bounds(series: readonly DataSeries[], timeRange: [number, number] | null | undefined): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (timeRange && (p.x < timeRange[0] || p.x > timeRange[1])) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) { minX = 0; maxX = 1; }
  if (!Number.isFinite(minY)) { minY = -1; maxY = 1; }
  if (minX === maxX) { minX -= 0.5; maxX += 0.5; }
  if (minY === maxY) { minY -= 0.5; maxY += 0.5; }
  return { minX, maxX, minY, maxY };
}

function fmt(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0)) return v.toExponential(2);
  return v.toFixed(3);
}

/** 多系列折线图（含坐标轴、图例、可点击数据点）。 */
export function renderLineChart(series: readonly DataSeries[], opts: ChartOptions = {}): string {
  const W = opts.width ?? 720;
  const H = opts.height ?? 240;
  const pad = { l: 62, r: 18, t: opts.title ? 30 : 16, b: 34 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const visible = series.filter((s) => !opts.hidden?.has(s.id));
  const b = bounds(series, opts.timeRange);
  const tr = opts.timeRange ?? [b.minX, b.maxX];
  const sx = (x: number): number => pad.l + ((x - tr[0]) / (tr[1] - tr[0])) * iw;
  const sy = (y: number): number => pad.t + ih - ((y - b.minY) / (b.maxY - b.minY)) * ih;
  const cols = opts.colors ?? PALETTE;
  const parts: string[] = [];
  parts.push(`<svg class="wb-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" data-chart="line" data-xmin="${tr[0]}" data-xmax="${tr[1]}">`);
  if (opts.title) parts.push(`<text x="${pad.l}" y="19" fill="#7dd3fc" font-size="12">${escapeXml(opts.title)}</text>`);
  // 网格 + 刻度
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (ih * i) / 4;
    const val = b.maxY - ((b.maxY - b.minY) * i) / 4;
    parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-width="1"/>`);
    parts.push(`<text x="${pad.l - 6}" y="${(y + 3).toFixed(1)}" fill="#64748b" font-size="9" text-anchor="end">${fmt(val)}</text>`);
    const x = pad.l + (iw * i) / 4;
    const xv = tr[0] + ((tr[1] - tr[0]) * i) / 4;
    parts.push(`<text x="${x.toFixed(1)}" y="${H - 10}" fill="#64748b" font-size="9" text-anchor="middle">${fmt(xv)}</text>`);
  }
  parts.push(`<line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${pad.t + ih}" stroke="#334155"/>`);
  parts.push(`<line x1="${pad.l}" y1="${pad.t + ih}" x2="${W - pad.r}" y2="${pad.t + ih}" stroke="#334155"/>`);
  // 十字准线图层
  parts.push('<g class="wb-crosshair" style="display:none"><line class="wb-ch-v" y1="0" stroke="#94a3b8" stroke-dasharray="3 3"/><line class="wb-ch-h" x1="0" stroke="#94a3b8" stroke-dasharray="3 3"/></g>');
  visible.forEach((s, idx) => {
    const color = cols[idx % cols.length];
    const pts = downsample(s.points.filter((p) => p.x >= tr[0] && p.x <= tr[1]), opts.maxPoints ?? 600);
    if (!pts.length) return;
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" data-series="${escapeXml(s.id)}"/>`);
    // 可点击联动锚点（稀疏采样）
    const step = Math.max(1, Math.floor(pts.length / 40));
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      parts.push(`<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="3" fill="${color}" style="cursor:pointer" data-time="${p.x}" data-series="${escapeXml(s.id)}" data-run="${escapeXml(s.runId)}"><title>${escapeXml(s.label)}: t=${fmt(p.x)}, y=${fmt(p.y)}</title></circle>`);
    }
    const lx = W - pad.r - visible.length * 118 + idx * 118;
    parts.push(`<rect x="${lx}" y="${pad.t + 4}" width="10" height="10" fill="${color}"/><text x="${lx + 14}" y="${pad.t + 13}" fill="#cbd5e1" font-size="9">${escapeXml(s.label.slice(0, 14))}</text>`);
  });
  parts.push(`</svg>`);
  return parts.join('');
}

/** 相位图：同一运行的 x/y 两个系列按时间逐点连线。 */
export function renderPhaseChart(x: DataSeries, y: DataSeries, opts: ChartOptions = {}): string {
  const pts: DataPoint[] = [];
  const n = Math.min(x.points.length, y.points.length);
  for (let i = 0; i < n; i++) pts.push({ x: x.points[i].y, y: y.points[i].y });
  return renderXYChart(`${x.label} × ${y.label}`, pts, opts);
}

/** 相对轨道图（相对于中心天体）。 */
export function renderRelativeOrbitChart(pts: readonly DataPoint[], opts: ChartOptions = {}): string {
  return renderXYChart('相对轨道（x, y）', pts, opts);
}

/** 天体轨迹图。 */
export function renderTrajectoryChart(trajs: readonly { body: number; points: DataPoint[] }[], opts: ChartOptions = {}): string {
  const W = opts.width ?? 720, H = opts.height ?? 260;
  const all = trajs.flatMap((t) => t.points);
  if (!all.length) return renderXYChart('天体轨迹', [], opts);
  const b = bounds([{ id: 'traj', label: '轨迹', kind: 'bodyPosition', runId: '', points: all }], null);
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.1 || 1;
  const minX = b.minX - span, maxX = b.maxX + span, minY = b.minY - span, maxY = b.maxY + span;
  const sx = (x: number) => 24 + ((x - minX) / (maxX - minX)) * (W - 48);
  const sy = (y: number) => 16 + (maxY - y) / (maxY - minY) * (H - 32);
  const cols = opts.colors ?? PALETTE;
  const parts = [`<svg class="wb-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" data-chart="trajectory">`];
  parts.push(`<text x="24" y="14" fill="#7dd3fc" font-size="11">${escapeXml(opts.title ?? '天体轨迹')}</text>`);
  trajs.slice(0, 24).forEach((t, i) => {
    const d = downsample(t.points, 400).map((p, k) => `${k ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="${cols[i % cols.length]}" stroke-width="1.2" opacity="0.85" data-body="${t.body}"/>`);
  });
  parts.push('</svg>');
  return parts.join('');
}

/** 参数与结果散点图。 */
export function renderScatterChart(points: readonly DataPoint[], opts: ChartOptions = {}): string {
  return renderXYChart(opts.title ?? '参数 vs 结果', points, opts);
}

function renderXYChart(title: string, pts: readonly DataPoint[], opts: ChartOptions): string {
  const W = opts.width ?? 720, H = opts.height ?? 240;
  const pad = { l: 58, r: 20, t: 28, b: 30 };
  const b = bounds([{ id: 'xy', label: title, kind: 'bodyPosition', runId: '', points: [...pts] }], null);
  const sx = (x: number) => pad.l + ((x - b.minX) / (b.maxX - b.minX)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (H - pad.t - pad.b) - ((y - b.minY) / (b.maxY - b.minY)) * (H - pad.t - pad.b);
  const parts = [`<svg class="wb-chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" data-chart="xy">`];
  parts.push(`<text x="${pad.l}" y="18" fill="#7dd3fc" font-size="12">${escapeXml(title)}</text>`);
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + ((H - pad.t - pad.b) * i) / 4;
    parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="#1e293b"/>`);
    parts.push(`<text x="${pad.l - 5}" y="${(y + 3).toFixed(1)}" fill="#64748b" font-size="9" text-anchor="end">${fmt(b.maxY - ((b.maxY - b.minY) * i) / 4)}</text>`);
  }
  if (pts.length) {
    const d = downsample(pts, 600).map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="#5eead4" stroke-width="1.5"/>`);
    const step = Math.max(1, Math.floor(pts.length / 40));
    for (let i = 0; i < pts.length; i += step) {
      parts.push(`<circle cx="${sx(pts[i].x).toFixed(1)}" cy="${sy(pts[i].y).toFixed(1)}" r="2.5" fill="#38bdf8" data-time="${pts[i].x}"/>`);
    }
  }
  parts.push(`<text x="${W - pad.r}" y="${H - 8}" fill="#64748b" font-size="9" text-anchor="end">x: ${fmt(b.minX)} ~ ${fmt(b.maxX)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}

/** 事件时间轴 SVG。 */
export function renderEventTimeline(events: readonly AnalysisEvent[], timeRange: [number, number]): string {
  const W = 720, H = 74;
  const [t0, t1] = timeRange[1] > timeRange[0] ? timeRange : [0, 1];
  const x = (t: number) => 20 + ((t - t0) / (t1 - t0)) * (W - 40);
  const colors: Record<string, string> = {
    collision: '#fb923c', escape: '#f87171', stellar: '#a78bfa', supernova: '#fde047',
    remnant: '#38bdf8', parameter: '#94a3b8', control: '#64748b', annotation: '#5eead4',
  };
  const parts = [`<svg class="wb-chart" viewBox="0 0 ${W} ${H}" style="height:74px" xmlns="http://www.w3.org/2000/svg" data-chart="events">`];
  parts.push(`<line x1="20" y1="40" x2="${W - 20}" y2="40" stroke="#334155" stroke-width="2"/>`);
  parts.push(`<text x="20" y="16" fill="#94a3b8" font-size="9">${fmt(t0)}</text>`);
  parts.push(`<text x="${W - 20}" y="16" fill="#94a3b8" font-size="9" text-anchor="end">${fmt(t1)}</text>`);
  for (const e of events) {
    if (e.time < t0 || e.time > t1) continue;
    const px = x(e.time).toFixed(1);
    parts.push(`<circle cx="${px}" cy="40" r="5" fill="${colors[e.kind] ?? '#94a3b8'}" style="cursor:pointer" data-event="${escapeXml(e.id)}" data-time="${e.time}"><title>${escapeXml(EVENT_LABELS[e.kind])} @ ${fmt(e.time)}: ${escapeXml(e.text)}</title></circle>`);
  }
  parts.push('</svg>');
  return parts.join('');
}
