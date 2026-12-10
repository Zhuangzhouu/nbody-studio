/**
 * 宇宙尺度尺 UI：对数刻度，拖动/滚轮缩放，锚点卡片，与当前模拟尺度联动。
 * 独立命名空间 sruler-*，不污染主应用样式。
 */

import { el } from '../../ui/widgets';
import { ANCHORS, MAX_LOG, MIN_LOG, humanMeters, decadeLabel } from './data';

export interface ScaleRulerOptions {
  /** 当前模拟的特征半径（世界单位），可选，用于联动标注。 */
  getSimRadius?: () => number | null;
}

export class ScaleRulerPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private centerLog = 0;
  private spanLog = 12;
  private infoEl!: HTMLElement;
  private anchorEl!: HTMLElement;
  private simEl!: HTMLElement;
  private readonly opts: ScaleRulerOptions;

  constructor(parent: HTMLElement, opts: ScaleRulerOptions = {}) {
    this.opts = opts;
    this.root = el('div', 'sruler-panel');
    this.root.id = 'scale-ruler-panel';
    parent.append(this.root);
    this.render();
    this.draw();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private render(): void {
    this.root.append(el('div', 'sruler-head', '⊕ 宇宙尺度尺 · 从普朗克长度到可观测宇宙'));

    this.canvas = el('canvas', 'sruler-canvas') as HTMLCanvasElement;
    this.canvas.id = 'sruler-canvas';
    this.canvas.width = 1200;
    this.canvas.height = 140;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '96px';
    this.canvas.style.cursor = 'grab';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'sruler-controls');
    const zoomIn = el('button', 'chip', '＋ 放大') as HTMLButtonElement;
    zoomIn.type = 'button';
    zoomIn.id = 'sruler-zoom-in';
    zoomIn.addEventListener('click', () => this.zoom(0.6));
    const zoomOut = el('button', 'chip', '－ 缩小') as HTMLButtonElement;
    zoomOut.type = 'button';
    zoomOut.id = 'sruler-zoom-out';
    zoomOut.addEventListener('click', () => this.zoom(1.6));
    const reset = el('button', 'chip', '↺ 全景') as HTMLButtonElement;
    reset.type = 'button';
    reset.id = 'sruler-reset';
    reset.addEventListener('click', () => { this.centerLog = 0; this.spanLog = MAX_LOG - MIN_LOG; this.draw(); });
    controls.append(zoomIn, zoomOut, reset);
    this.root.append(controls);

    this.infoEl = el('div', 'sruler-info', '滚轮缩放 · 拖动平移 · 点击锚点跳到该尺度');
    this.infoEl.id = 'sruler-info';
    this.root.append(this.infoEl);

    this.simEl = el('div', 'sruler-sim', '');
    this.simEl.id = 'sruler-sim';
    this.root.append(this.simEl);

    this.root.append(el('div', 'sruler-sub', '▸ 尺度锚点'));
    this.anchorEl = el('div', 'sruler-anchors');
    this.anchorEl.id = 'sruler-anchors';
    for (const a of ANCHORS) {
      const card = el('button', 'sruler-anchor') as HTMLButtonElement;
      card.type = 'button';
      card.dataset.anchor = a.id;
      const icon = el('span', 'sruler-anchor-icon', a.icon);
      icon.style.color = a.color;
      card.append(
        icon,
        el('span', 'sruler-anchor-name', a.name),
        el('span', 'sruler-anchor-scale', humanMeters(a.meters)),
        el('span', 'sruler-anchor-desc', a.desc),
      );
      card.addEventListener('click', () => {
        this.centerLog = Math.log10(a.meters);
        this.spanLog = Math.min(this.spanLog, 8);
        this.draw();
        this.infoEl.textContent = `${a.name} · ${humanMeters(a.meters)} · ${a.desc}`;
      });
      this.anchorEl.append(card);
    }
    this.root.append(this.anchorEl);

    // 交互：拖动平移
    let dragging = false;
    let lastX = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true; lastX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.centerLog -= (dx / this.canvas.clientWidth) * this.spanLog;
      this.clamp();
      this.draw();
    });
    const endDrag = () => { dragging = false; this.canvas.style.cursor = 'grab'; };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    // 滚轮缩放（以光标位置为中心）
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const frac = (e.clientX - rect.left) / rect.width - 0.5;
      const anchorLog = this.centerLog + frac * this.spanLog;
      this.zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, anchorLog, frac);
    }, { passive: false });
  }

  private zoom(factor: number, anchorLog?: number, frac?: number): void {
    const oldSpan = this.spanLog;
    this.spanLog = Math.max(2, Math.min(MAX_LOG - MIN_LOG + 2, oldSpan * factor));
    if (anchorLog !== undefined && frac !== undefined) {
      this.centerLog = anchorLog - frac * this.spanLog;
    }
    this.clamp();
    this.draw();
  }

  private clamp(): void {
    this.centerLog = Math.max(MIN_LOG, Math.min(MAX_LOG, this.centerLog));
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    const bg = ctx.createLinearGradient(0, 0, w, 0);
    bg.addColorStop(0, '#0a0f1a'); bg.addColorStop(0.5, '#111827'); bg.addColorStop(1, '#0a0f1a');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    const toX = (log: number) => ((log - this.centerLog) / this.spanLog + 0.5) * w;
    const leftLog = this.centerLog - this.spanLog / 2;
    const rightLog = this.centerLog + this.spanLog / 2;

    // 主刻度（每整数数量级）
    const step = this.spanLog > 30 ? 5 : this.spanLog > 15 ? 2 : 1;
    for (let n = Math.ceil(leftLog / step) * step; n <= rightLog; n += step) {
      const x = toX(n);
      ctx.strokeStyle = 'rgba(140,170,220,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, 24); ctx.lineTo(x, h - 22); ctx.stroke();
      ctx.fillStyle = '#8ea0be'; ctx.font = '13px monospace'; ctx.textAlign = 'center';
      ctx.fillText(decadeLabel(n), x, h - 6);
    }

    // 锚点
    for (const a of ANCHORS) {
      const log = Math.log10(a.meters);
      const x = toX(log);
      if (x < -40 || x > w + 40) continue;
      ctx.strokeStyle = a.color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, 32); ctx.lineTo(x, h - 30); ctx.stroke();
      ctx.fillStyle = a.color; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(a.icon, x, 20);
      ctx.fillStyle = '#cbd5e1'; ctx.font = '11px sans-serif';
      ctx.fillText(a.name, x, h - 38);
    }

    // 当前模拟尺度标注
    const simR = this.opts.getSimRadius?.();
    if (simR && simR > 0) {
      const log = Math.log10(simR * 2);
      const x = toX(log);
      if (x >= 0 && x <= w) {
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(x, 26); ctx.lineTo(x, h - 24); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('当前模拟', Math.min(x + 6, w - 70), 40);
      }
      this.simEl.textContent = `当前模拟特征尺度：${humanMeters(simR * 2)}（黄色虚线）`;
    } else {
      this.simEl.textContent = '当前模拟：世界单位为抽象单位，未标注物理尺度';
    }
  }
}
