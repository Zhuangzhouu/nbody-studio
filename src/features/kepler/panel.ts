/**
 * 开普勒实验室 UI：椭圆轨道 + 等面积扇形 + 实时三定律读数。
 * 独立命名空间 kp-*；Canvas2D，深空配色，零外部素材。
 */

import { el } from '../../ui/widgets';
import {
  KEPLER_LAWS, equalTimeSectors, normalizeOrbit, orbitMetrics,
  positionAtTime, speedAt, sweptAreaFraction, type KeplerOrbit,
} from './sim';

export class KeplerLabPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private aInput!: HTMLInputElement;
  private eInput!: HTMLInputElement;
  private speedInput!: HTMLInputElement;
  private aVal!: HTMLElement;
  private eVal!: HTMLElement;
  private speedVal!: HTMLElement;
  private statEl!: HTMLElement;
  private lawEl!: HTMLElement;
  private t = 0;
  private running = true;
  private frame = 0;
  private speed = 1;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'kp-panel');
    this.root.id = 'kepler-panel';
    parent.append(this.root);
    this.render();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private orbit(): KeplerOrbit {
    return normalizeOrbit(Number(this.aInput.value), Number(this.eInput.value), 1);
  }

  private render(): void {
    this.root.append(el('div', 'bh-head', '◉ 开普勒实验室 · 椭圆轨道三定律'));

    this.canvas = el('canvas', 'bh-canvas') as HTMLCanvasElement;
    this.canvas.id = 'kp-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 520;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '260px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'bh-controls');

    this.aInput = el('input') as HTMLInputElement;
    this.aInput.type = 'range';
    this.aInput.min = '1'; this.aInput.max = '5';
    this.aInput.step = '0.1'; this.aInput.value = '3';
    this.aInput.id = 'kp-a';
    this.aVal = el('span', 'bh-val', '3.0');
    const aLabel = el('label', 'bh-label', '半长轴 a');
    aLabel.append(this.aInput, this.aVal);

    this.eInput = el('input') as HTMLInputElement;
    this.eInput.type = 'range';
    this.eInput.min = '0'; this.eInput.max = '0.9';
    this.eInput.step = '0.01'; this.eInput.value = '0.5';
    this.eInput.id = 'kp-e';
    this.eVal = el('span', 'bh-val', '0.50');
    const eLabel = el('label', 'bh-label', '偏心率 e');
    eLabel.append(this.eInput, this.eVal);
    this.eInput.addEventListener('input', () => { this.t = 0; });

    this.speedInput = el('input') as HTMLInputElement;
    this.speedInput.type = 'range';
    this.speedInput.min = '0'; this.speedInput.max = '4';
    this.speedInput.step = '0.5'; this.speedInput.value = '1';
    this.speedInput.id = 'kp-speed';
    this.speedVal = el('span', 'bh-val', '1.0×');
    const speedLabel = el('label', 'bh-label', '时间流速');
    speedLabel.append(this.speedInput, this.speedVal);

    controls.append(aLabel, eLabel, speedLabel);
    this.root.append(controls);

    const actions = el('div', 'chips');
    const pause = el('button', 'chip', '⏸ 暂停') as HTMLButtonElement;
    pause.type = 'button'; pause.id = 'kp-pause';
    pause.addEventListener('click', () => {
      this.running = !this.running;
      pause.textContent = this.running ? '⏸ 暂停' : '▶ 继续';
    });
    const reset = el('button', 'chip', '↺ 复位') as HTMLButtonElement;
    reset.type = 'button'; reset.id = 'kp-reset';
    reset.addEventListener('click', () => { this.t = 0; });
    actions.append(pause, reset);
    this.root.append(actions);

    this.statEl = el('div', 'bh-stat', '');
    this.statEl.id = 'kp-stat';
    this.root.append(this.statEl);

    this.lawEl = el('div', 'kp-laws');
    this.lawEl.id = 'kp-laws';
    for (const law of KEPLER_LAWS) {
      const card = el('div', 'kp-law');
      card.append(el('div', 'kp-law-title', law.title), el('div', 'kp-law-text', law.text));
      this.lawEl.append(card);
    }
    this.root.append(this.lawEl);
  }

  private loop(): void {
    const tick = () => {
      const o = this.orbit();
      const { period } = orbitMetrics(o);
      if (this.running) {
        this.speed = Number(this.speedInput.value);
        this.t += 0.016 * this.speed * (period / 6);
      }
      this.draw();
      this.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const o = this.orbit();
    const m = orbitMetrics(o);
    const cx = w / 2, cy = h / 2;
    // 自动缩放：让远日点完整落在画布内
    const s = Math.min((w * 0.42) / Math.max(0.5, m.apoapsis), (h * 0.42) / Math.max(0.5, m.semiMinor));
    const X = (x: number) => cx + x * s;
    const Y = (y: number) => cy - y * s;
    // 焦点（恒星）位置：椭圆中心在 +ae 反向处，焦点在原点 → 中心画在 -ae
    const centerX = X(-m.focalDistance), centerY = Y(0);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const sx = (i * 311.7) % w, sy = (i * 173.3) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.05 + (i % 6) * 0.025})`;
      ctx.fillRect(sx, sy, 1.1, 1.1);
    }

    // 等面积扇形（等时间扫过）
    const sectors = equalTimeSectors(o, 12);
    for (let i = 0; i < sectors.length; i += 2) {
      const [ax, ay, bx, by] = sectors[i];
      ctx.fillStyle = 'rgba(94,234,212,0.09)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(X(ax), Y(ay));
      ctx.lineTo(X(bx), Y(by));
      ctx.closePath();
      ctx.fill();
    }

    // 椭圆轨道
    ctx.strokeStyle = 'rgba(148,163,184,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, o.a * s, m.semiMinor * s, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 中心辅助十字 + 另一焦点
    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(X(-m.apoapsis), cy); ctx.lineTo(X(m.periapsis), cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(196,181,253,0.5)';
    ctx.beginPath(); ctx.arc(X(-2 * m.focalDistance), cy, 3, 0, Math.PI * 2); ctx.fill();

    // 恒星（焦点）
    const starGlow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 26);
    starGlow.addColorStop(0, 'rgba(253,224,71,0.95)');
    starGlow.addColorStop(0.35, 'rgba(251,146,60,0.45)');
    starGlow.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = starGlow; ctx.beginPath(); ctx.arc(cx, cy, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();

    // 行星（当前位置）+ 恒星-行星连线
    const pos = positionAtTime(o, this.t);
    const px = X(pos.x), py = Y(pos.y);
    ctx.strokeStyle = 'rgba(125,211,252,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
    const pglow = ctx.createRadialGradient(px, py, 0, px, py, 14);
    pglow.addColorStop(0, 'rgba(125,211,252,0.9)');
    pglow.addColorStop(1, 'rgba(125,211,252,0)');
    ctx.fillStyle = pglow; ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dd3fc'; ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill();

    const frac = sweptAreaFraction(o, pos.E);
    const v = speedAt(o, pos.r);
    this.aVal.textContent = o.a.toFixed(1);
    this.eVal.textContent = o.e.toFixed(2);
    this.speedVal.textContent = `${this.speed.toFixed(1)}×`;
    this.statEl.textContent =
      `T = ${m.period.toFixed(2)} · a³/T² = ${(o.a ** 3 / (m.period * m.period)).toFixed(4)} · `
      + `扫过面积 ${(frac * 100).toFixed(1)}% · 当前速度 ${v.toFixed(2)} · 近/远日点 ${m.periapsis.toFixed(2)}/${m.apoapsis.toFixed(2)}`;
    void this.frame;
  }
}
