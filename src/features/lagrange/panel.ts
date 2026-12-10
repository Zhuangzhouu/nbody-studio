/**
 * 拉格朗日点探索 UI：共转系双星 + 5 个平衡点 + 测试粒子轨迹。
 * 独立命名空间 lg-*；Canvas2D 深空配色。
 */

import { el } from '../../ui/widgets';
import {
  buildSystem, isStable, ROUTH_MU, simulateParticle,
  SYSTEM_PRESETS, LAGRANGE_KNOWLEDGE, type LagrangeSystem,
} from './sim';
import type { LagrangePoint } from '../../core/lagrange';

export class LagrangePanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private muInput!: HTMLInputElement;
  private muVal!: HTMLElement;
  private statEl!: HTMLElement;
  private chipRow!: HTMLElement;
  private sys: LagrangeSystem = buildSystem(1e-3);
  private selected: LagrangePoint['id'] = 'L4';
  private result = simulateParticle(
    this.sys.points.find((p) => p.id === 'L4')!, 1e-3,
  );
  private anim = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'lg-panel');
    this.root.id = 'lagrange-panel';
    parent.append(this.root);
    this.rebuild();
    this.render();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private rebuild(): void {
    const mu = Number(this.muInput?.value ?? 1e-3);
    this.sys = buildSystem(mu);
    const p = this.sys.points.find((q) => q.id === this.selected) ?? this.sys.points[0];
    if (p) this.result = simulateParticle(p, this.sys.mu);
  }

  private render(): void {
    this.root.append(el('div', 'bh-head', '⌖ 拉格朗日点探索 · 共转系的五个平衡点'));

    this.canvas = el('canvas', 'bh-canvas') as HTMLCanvasElement;
    this.canvas.id = 'lg-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 540;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '270px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'bh-controls');
    this.muInput = el('input') as HTMLInputElement;
    this.muInput.type = 'range';
    // 对数刻度滑杆：滑块 0..1000 → μ = 1e-5 .. 0.5
    this.muInput.min = '0'; this.muInput.max = '1000';
    this.muInput.step = '1'; this.muInput.value = String(logSlider(1e-3));
    this.muInput.id = 'lg-mu';
    this.muVal = el('span', 'bh-val', '0.00100');
    const muLabel = el('label', 'bh-label', '质量比 μ');
    muLabel.append(this.muInput, this.muVal);
    this.muInput.addEventListener('input', () => {
      const mu = muFromSlider(Number(this.muInput.value));
      this.muVal.textContent = mu.toFixed(5);
      const preset = SYSTEM_PRESETS.find((p) => Math.abs(p.mu - mu) / mu < 0.15);
      if (preset) this.muVal.textContent = `${mu.toFixed(5)} (${preset.name})`;
      this.rebuild();
      this.renderChips();
    });
    controls.append(muLabel);

    const presetRow = el('div', 'chips');
    presetRow.id = 'lg-presets';
    for (const p of SYSTEM_PRESETS) {
      const b = el('button', 'chip', p.name) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => {
        this.muInput.value = String(logSlider(p.mu));
        this.muVal.textContent = `${p.mu.toFixed(5)} (${p.name})`;
        this.rebuild();
        this.renderChips();
      });
      presetRow.append(b);
    }
    controls.append(presetRow);
    this.root.append(controls);

    this.chipRow = el('div', 'chips');
    this.chipRow.id = 'lg-chips';
    this.root.append(this.chipRow);
    this.renderChips();

    this.statEl = el('div', 'bh-stat', '');
    this.statEl.id = 'lg-stat';
    this.root.append(this.statEl);

    const know = el('div', 'kp-laws');
    for (const k of LAGRANGE_KNOWLEDGE) {
      const card = el('div', 'kp-law');
      card.append(el('div', 'kp-law-title', k.title), el('div', 'kp-law-text', k.text));
      know.append(card);
    }
    this.root.append(know);
  }

  private renderChips(): void {
    this.chipRow.replaceChildren();
    for (const p of this.sys.points) {
      const stable = isStable(p.id, this.sys.mu);
      const b = el('button', 'chip', `${p.id} · ${stable ? '稳定' : '不稳定'}`) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.point = p.id;
      if (p.id === this.selected) b.classList.add('active');
      b.addEventListener('click', () => {
        this.selected = p.id;
        const q = this.sys.points.find((v) => v.id === p.id)!;
        this.result = simulateParticle(q, this.sys.mu);
        this.renderChips();
      });
      this.chipRow.append(b);
    }
  }

  private loop(): void {
    const tick = () => {
      this.anim = (this.anim + 1) % 100000;
      this.draw();
      requestAnimationFrame(tick);
    };
    tick();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const s = 250, cx = w / 2 - 30, cy = h / 2;
    const X = (x: number) => cx + x * s, Y = (y: number) => cy - y * s;
    const mu = this.sys.mu;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 100; i++) {
      const sx = (i * 271.3) % w, sy = (i * 151.7) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.05 + (i % 6) * 0.025})`;
      ctx.fillRect(sx, sy, 1.1, 1.1);
    }

    // 连线（两体连线 + 等边三角形参考）
    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke();
    ctx.setLineDash([]);

    // 测试粒子轨迹
    const path = this.result.path;
    ctx.strokeStyle = this.isCurrentStable() ? 'rgba(94,234,212,0.7)' : 'rgba(248,113,113,0.7)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < path.length; i += 2) {
      const px = X(path[i]), py = Y(path[i + 1]);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 运动中的测试粒子
    const pts = path.length / 2;
    if (pts > 1) {
      const idx = Math.floor(this.anim) % pts;
      const px = X(path[idx * 2]), py = Y(path[idx * 2 + 1]);
      ctx.fillStyle = '#5eead4';
      ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
    }

    // 两体
    const drawBody = (x: number, y: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(X(x), Y(y), 1, X(x), Y(y), r * 3);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X(x), Y(y), r * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(X(x), Y(y), r, 0, Math.PI * 2); ctx.fill();
    };
    drawBody(this.sys.primary.x, 0, 11, 'rgba(253,224,71,0.9)');
    drawBody(this.sys.secondary.x, 0, 6, 'rgba(251,146,60,0.9)');

    // 五个平衡点
    for (const p of this.sys.points) {
      const stable = isStable(p.id, mu);
      const isSel = p.id === this.selected;
      const color = stable ? '#4ade80' : '#f87171';
      ctx.strokeStyle = color; ctx.lineWidth = isSel ? 2.5 : 1.2;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), isSel ? 9 : 6, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = isSel ? color : 'rgba(148,163,184,0.75)';
      ctx.font = '13px system-ui';
      ctx.fillText(p.id, X(p.x) + 11, Y(p.y) - 8);
    }

    const deviation = this.result.maxDeviation;
    const fate = this.result.escaped ? '测试粒子已逃逸'
      : deviation > 0.5 ? '大幅偏离平衡点'
      : '在平衡点附近振荡';
    this.statEl.textContent =
      `μ = ${mu.toFixed(5)} · Routh 判据 ${ROUTH_MU.toFixed(5)} · ${this.selected} ${this.isCurrentStable() ? '稳定' : '不稳定'} · `
      + `最大偏离 ${deviation.toFixed(3)} · ${fate}`;
  }

  private isCurrentStable(): boolean {
    return isStable(this.selected, this.sys.mu);
  }
}

/** 滑杆 0..1000 ↔ μ 1e-5..0.5（对数映射）。 */
function muFromSlider(v: number): number {
  const t = Math.max(0, Math.min(1, v / 1000));
  return 1e-5 * Math.pow(5e4, t);
}
function logSlider(mu: number): number {
  const m = Math.max(1e-5, Math.min(0.5, mu));
  return Math.round((Math.log(m / 1e-5) / Math.log(5e4)) * 1000);
}
