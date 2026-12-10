/**
 * 黑洞吞噬模拟 UI：黑核亮环 + 吸积盘 + 恒星粒子 + 撕裂闪光。
 * 独立命名空间 bh-*；Canvas2D 渲染，视觉风格匹配主应用深空配色。
 */

import { el } from '../../ui/widgets';
import { resetState, step, type BlackHoleState } from './sim';

export class BlackHolePanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private massInput!: HTMLInputElement;
  private countInput!: HTMLInputElement;
  private state!: BlackHoleState;
  private frame = 0;
  private running = true;
  private massVal!: HTMLElement;
  private countVal!: HTMLElement;
  private statEl!: HTMLElement;
  private scale = 16;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'bh-panel');
    this.root.id = 'blackhole-panel';
    parent.append(this.root);
    this.render();
    this.rebuild();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private render(): void {
    this.root.append(el('div', 'bh-head', '● 黑洞吞噬模拟 · 潮汐撕裂与吸积盘'));

    this.canvas = el('canvas', 'bh-canvas') as HTMLCanvasElement;
    this.canvas.id = 'bh-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 560;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '250px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'bh-controls');
    this.massInput = el('input') as HTMLInputElement;
    this.massInput.type = 'range';
    this.massInput.min = '20'; this.massInput.max = '600';
    this.massInput.step = '10'; this.massInput.value = '120';
    this.massInput.id = 'bh-mass';
    this.massVal = el('span', 'bh-val', '120');
    const massLabel = el('label', 'bh-label', '黑洞质量');
    massLabel.append(this.massInput, this.massVal);
    this.massInput.addEventListener('input', () => { this.massVal.textContent = this.massInput.value; });

    this.countInput = el('input') as HTMLInputElement;
    this.countInput.type = 'range';
    this.countInput.min = '40'; this.countInput.max = '400';
    this.countInput.step = '20'; this.countInput.value = '160';
    this.countInput.id = 'bh-count';
    this.countVal = el('span', 'bh-val', '160');
    const countLabel = el('label', 'bh-label', '恒星粒子');
    countLabel.append(this.countInput, this.countVal);
    this.countInput.addEventListener('input', () => { this.countVal.textContent = this.countInput.value; this.rebuild(); });
    controls.append(massLabel, countLabel);
    this.root.append(controls);

    const actions = el('div', 'chips');
    const pause = el('button', 'chip', '⏸ 暂停') as HTMLButtonElement;
    pause.type = 'button'; pause.id = 'bh-pause';
    pause.addEventListener('click', () => {
      this.running = !this.running;
      pause.textContent = this.running ? '⏸ 暂停' : '▶ 继续';
    });
    const reset = el('button', 'chip', '↺ 重置') as HTMLButtonElement;
    reset.type = 'button'; reset.id = 'bh-reset';
    reset.addEventListener('click', () => this.rebuild());
    const wide = el('button', 'chip', '⊹ 全景') as HTMLButtonElement;
    wide.type = 'button'; wide.id = 'bh-wide';
    wide.addEventListener('click', () => { this.scale = 10; });
    const close = el('button', 'chip', '⊕ 近观') as HTMLButtonElement;
    close.type = 'button'; close.id = 'bh-close';
    close.addEventListener('click', () => { this.scale = 26; });
    actions.append(pause, reset, wide, close);
    this.root.append(actions);

    this.statEl = el('div', 'bh-stat', '');
    this.statEl.id = 'bh-stat';
    this.root.append(this.statEl);
  }

  private rebuild(): void {
    this.state = resetState(Number(this.countInput.value), 12345);
  }

  private loop(): void {
    const tick = () => {
      if (this.running) {
        const mass = Number(this.massInput.value);
        const radius = Math.max(0.5, Math.sqrt(mass) * 0.12);
        // 多步积分提升稳定性
        for (let i = 0; i < 3; i++) step(this.state, mass, radius, 0.016);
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
    const cx = w / 2, cy = h / 2, s = this.scale;
    const X = (x: number) => cx + x * s, Y = (y: number) => cy - y * s;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, w, h);
    // 背景星点
    for (let i = 0; i < 100; i++) {
      const sx = (i * 223.7) % w, sy = (i * 97.3) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.06 + (i % 5) * 0.03})`;
      ctx.fillRect(sx, sy, 1.2, 1.2);
    }

    const mass = Number(this.massInput.value);
    const radius = Math.max(0.5, Math.sqrt(mass) * 0.12);
    const rp = radius * s;

    // 吸积盘（旋转椭圆环）
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 7);
    const acc = Math.min(1, this.state.accretion);
    for (let k = 0; k < 5; k++) {
      const rr = rp * (1.5 + k * 0.55);
      ctx.strokeStyle = `rgba(251,191,36,${0.16 - k * 0.02 + acc * 0.12})`;
      ctx.lineWidth = 7 - k;
      ctx.beginPath();
      ctx.ellipse(0, 0, rr, rr * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 粒子
    for (const p of this.state.particles) {
      if (!p.alive) continue;
      const px = X(p.x), py = Y(p.y);
      if (px < -20 || px > w + 20 || py < -20 || py > h + 20) continue;
      const heat = p.heat;
      const color = heat > 0.6 ? '#f87171' : heat > 0.3 ? '#fbbf24' : '#a5b4fc';
      const glow = ctx.createRadialGradient(px, py, 0, px, py, 6 + heat * 8);
      glow.addColorStop(0, color); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py, 6 + heat * 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, py, 1.8, 0, Math.PI * 2); ctx.fill();
    }

    // 撕裂闪光
    for (const t of this.state.tears) {
      const alpha = 1 - t.age / 1.2;
      const rr = (6 + t.age * 40) * alpha;
      ctx.strokeStyle = `rgba(255,220,150,${alpha * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(t.x), Y(t.y), rr, 0, Math.PI * 2); ctx.stroke();
    }

    // 黑洞：光环 + 黑核
    const halo = ctx.createRadialGradient(cx, cy, rp * 0.8, cx, cy, rp * 2.4);
    halo.addColorStop(0, 'rgba(251,191,36,0.9)');
    halo.addColorStop(0.4, 'rgba(249,115,22,0.35)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, rp * 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, rp, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, rp, 0, Math.PI * 2); ctx.stroke();

    this.statEl.textContent = `已吞噬 ${this.state.consumed} 颗 · 吸积亮度 ${(acc * 100).toFixed(0)}% · 视角 ${this.scale}`;
    void this.frame;
  }
}
