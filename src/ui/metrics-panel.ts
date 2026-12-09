/** C1：能量 / 动量 / 角动量曲线（原生 2D canvas，零依赖）。 */

import { el } from './widgets';
import { downloadBlob } from '../core/config/serialize';
import type { MetricsSample } from '../core/types';

const SERIES = [
  { key: 'kinetic', label: '动能', color: '#5eead4' },
  { key: 'potential', label: '势能', color: '#f472b6' },
  { key: 'total', label: '总能量', color: '#fbbf24' },
  { key: 'angularMomentum', label: '|L|', color: '#a78bfa' },
] as const;

export class MetricsPanel {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private driftEl: HTMLElement;
  private samples: MetricsSample[] = [];
  private visible = new Set<string>(SERIES.map((s) => s.key));
  /** fun(250) 第七轮：悬停采样索引（null = 未悬停）。 */
  private hoverIndex: number | null = null;
  private readoutEl: HTMLElement;

  constructor(root: HTMLElement) {
    const title = el('div', 'field-hint', '最近 300 次采样 · 勾选显示曲线');
    root.append(title);

    this.canvas = el('canvas');
    this.canvas.width = 640;
    this.canvas.height = 240;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '120px';
    root.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // 悬停读数：十字线 + 数值气泡，提升图表可读性
    this.canvas.id = 'metrics-canvas';
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.samples.length < 2) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      const idx = Math.round((x / this.canvas.width) * (this.samples.length - 1));
      this.hoverIndex = Math.max(0, Math.min(this.samples.length - 1, idx));
      this.draw();
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverIndex = null;
      this.draw();
    });

    const chips = el('div', 'chips');
    for (const s of SERIES) {
      const btn = el('button', 'chip', s.label);
      btn.type = 'button';
      btn.dataset.key = s.key;
      btn.style.borderColor = s.color;
      btn.id = `metric-chip-${s.key}`;
      btn.addEventListener('click', () => {
        if (this.visible.has(s.key)) this.visible.delete(s.key);
        else this.visible.add(s.key);
        btn.style.opacity = this.visible.has(s.key) ? '1' : '0.4';
        this.draw();
      });
      chips.append(btn);
    }
    root.append(chips);

    this.readoutEl = el('div', 'field-hint', '悬停曲线查看采样值');
    this.readoutEl.id = 'metrics-readout';
    root.append(this.readoutEl);

    this.driftEl = el('div', 'field-hint', '能量漂移：—');
    this.driftEl.id = 'metrics-drift';
    root.append(this.driftEl);

    // fun(500)：把已有的 exportCsv 暴露为可见入口
    const actions = el('div', 'chips');
    const btn = el('button', 'chip', '导出 CSV');
    btn.type = 'button';
    btn.id = 'metrics-export-csv';
    btn.addEventListener('click', () => this.exportCsv());
    actions.append(btn);
    root.append(actions);
    this.draw();
  }

  /** T36：导出诊断曲线为 CSV。 */
  exportCsv(): void {
    if (!this.samples.length) return;
    const head = 'step,time,kinetic,potential,total,angularMomentum,momentum,drift,virial';
    const lines = this.samples.map((s) => [
      s.step, s.time, s.kinetic, s.potential, s.total, s.angularMomentum, s.momentum, s.drift ?? '', s.virial ?? '',
    ].map((v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(8) : '')).join(','));
    downloadBlob(`nbody-metrics-${Date.now()}.csv`, [head, ...lines].join('\n'));
  }

  clear(): void {
    this.samples.length = 0;
    this.hoverIndex = null;
    this.driftEl.textContent = '能量漂移：—（世界已重建）';
    this.readoutEl.textContent = '悬停曲线查看采样值';
    this.draw();
  }

  push(s: MetricsSample): void {
    this.samples.push(s);
    if (this.samples.length > 300) this.samples.shift();
    const drift = s.drift;
    // X37：图例按钮 title 显示当前值
    for (const series of SERIES) {
      const chip = document.getElementById(`metric-chip-${series.key}`);
      if (chip) chip.title = `当前 ${series.label}: ${Number(s[series.key]).toExponential(3)}`;
    }
    this.driftEl.textContent = Number.isFinite(drift)
      ? `能量漂移：${((drift as number) * 100).toExponential(2)}% · 维里 Q=${s.virial?.toFixed(3) ?? '—'} · 逃逸 ${s.escapeCount}`
      : `能量漂移：样本过大不可用 · 维里 Q=${s.virial?.toFixed(3) ?? '—'} · 逃逸 ${s.escapeCount}`;
    this.draw();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6,11,20,0.85)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(125,170,230,0.15)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, (h * i) / 4);
      ctx.lineTo(w, (h * i) / 4);
      ctx.stroke();
    }
    if (this.samples.length < 2) return;

    for (const series of SERIES) {
      if (!this.visible.has(series.key)) continue;
      let min = Infinity;
      let max = -Infinity;
      for (const s of this.samples) {
        const v = s[series.key];
        if (!Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      if (!Number.isFinite(min)) continue;
      const span = max - min || 1;
      ctx.strokeStyle = series.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < this.samples.length; i++) {
        const v = this.samples[i][series.key];
        if (!Number.isFinite(v)) { started = false; continue; }
        const x = (i / (this.samples.length - 1)) * w;
        const y = h - ((v - min) / span) * (h - 12) - 6;
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 悬停十字线 + 读数气泡
    if (this.hoverIndex !== null) {
      const i = this.hoverIndex;
      const s = this.samples[i];
      const x = (i / (this.samples.length - 1)) * w;
      ctx.strokeStyle = 'rgba(220,235,255,0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.setLineDash([]);
      // 各可见曲线在该点的圆点
      for (const series of SERIES) {
        if (!this.visible.has(series.key)) continue;
        const v = s[series.key];
        if (!Number.isFinite(v)) continue;
        let min = Infinity, max = -Infinity;
        for (const q of this.samples) {
          const qv = q[series.key];
          if (!Number.isFinite(qv)) continue;
          if (qv < min) min = qv;
          if (qv > max) max = qv;
        }
        const span = max - min || 1;
        const y = h - ((v - min) / span) * (h - 12) - 6;
        ctx.fillStyle = series.color;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      this.readoutEl.textContent = `步 ${s.step} · t=${s.time.toFixed(2)} · ` +
        SERIES.filter((q) => this.visible.has(q.key))
          .map((q) => `${q.label} ${Number(s[q.key]).toExponential(3)}`).join(' · ');
    }
  }
}
