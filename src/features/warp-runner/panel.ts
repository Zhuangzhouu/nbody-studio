/**
 * 曲速穿行 UI：透视隧道 + 键盘/鼠标/触控操控飞船。
 * 接入全局 SoundEngine 的音效（收集/撞击/护盾/结束），命中屏幕震动 + 粒子 + 飘字。
 * 独立命名空间 wr-*；逻辑由 sim.ts 提供。
 */

import { el } from '../../ui/widgets';
import { SoundEngine } from '../../core/audio';
import {
  createRunner, stepRunner, speedAt, finalScore, RUNNER_CONFIG,
  milestoneLevel, milestoneRemain,
  type RunnerState, type RunnerInput, type RunnerEvent,
} from './sim';

const BEST_KEY = 'nbody.warp-runner.best';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Floater { x: number; y: number; text: string; life: number; color: string }

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

export class WarpRunnerPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private hud!: HTMLElement;
  private status!: HTMLElement;
  private bestEl!: HTMLElement;
  private s: RunnerState = createRunner();
  private sfx = new SoundEngine();
  private best = loadBest();
  private running = true;
  private frame = 0;
  private lastTs = 0;
  private input: RunnerInput = 0;
  private keyLeft = false;
  private keyRight = false;
  private shake = 0;
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private starfield: Array<{ x: number; y: number; r: number }> = [];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'wr-panel');
    this.root.id = 'warp-runner-panel';
    parent.append(this.root);
    this.render();
    this.reset();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void {
    this.running = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') { this.keyLeft = true; e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') { this.keyRight = true; e.preventDefault(); }
    if (e.key === ' ' && this.s.status !== 'playing') { this.start(); e.preventDefault(); }
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') this.keyLeft = false;
    if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') this.keyRight = false;
  };

  private render(): void {
    this.root.append(el('div', 'wr-head', '🚀 曲速穿行 · ← → / A D 移动，躲小行星、收集晶体，空格开始'));

    this.canvas = el('canvas', 'wr-canvas') as HTMLCanvasElement;
    this.canvas.id = 'wr-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 640;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '380px';
    this.canvas.setAttribute('tabindex', '0');
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    for (let i = 0; i < 90; i++) {
      this.starfield.push({ x: Math.random(), y: Math.random(), r: 0.5 + Math.random() * 1.4 });
    }

    const actions = el('div', 'chips wr-actions');
    const startBtn = el('button', 'btn btn--apply', '▶ 开始穿行') as HTMLButtonElement;
    startBtn.type = 'button'; startBtn.id = 'wr-start';
    startBtn.addEventListener('click', () => this.start());
    const pauseBtn = el('button', 'chip', '⏸ 暂停/继续') as HTMLButtonElement;
    pauseBtn.type = 'button'; pauseBtn.id = 'wr-pause';
    pauseBtn.addEventListener('click', () => {
      if (this.s.status === 'playing') this.s = { ...this.s, status: 'ready' };
      else if (this.s.status === 'ready') this.s = { ...this.s, status: 'playing' };
    });
    const resetBtn = el('button', 'chip', '↺ 重新开始') as HTMLButtonElement;
    resetBtn.type = 'button'; resetBtn.id = 'wr-reset';
    resetBtn.addEventListener('click', () => this.reset());
    actions.append(startBtn, pauseBtn, resetBtn);
    this.root.append(actions);

    this.hud = el('div', 'wr-hud'); this.hud.id = 'wr-hud';
    this.status = el('div', 'wr-status'); this.status.id = 'wr-status';
    this.bestEl = el('div', 'wr-best'); this.bestEl.id = 'wr-best';
    this.root.append(this.hud, this.status, this.bestEl);
    this.updateBest();

    // 触控/鼠标：按住画布左右半区移动
    const pointer = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const rel = (e.clientX - rect.left) / rect.width;
      this.s = { ...this.s, shipX: Math.max(0.05, Math.min(0.95, rel)) };
    };
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.buttons === 1 || e.pointerType === 'touch') pointer(e);
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      pointer(e);
      if (this.s.status !== 'playing') this.start();
    });

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private start(): void {
    if (this.s.status === 'gameover') this.reset();
    this.s = { ...this.s, status: 'playing' };
    this.status.textContent = '穿行中：躲开橙红小行星，收集青色晶体，连击越高分越多';
    this.status.dataset.status = '';
  }

  private reset(): void {
    this.s = createRunner(Date.now() >>> 0);
    this.input = 0;
    this.shake = 0;
    this.particles = [];
    this.floaters = [];
    this.status.textContent = '点击「开始穿行」或按空格；← → / A D 控制左右，也可直接按住拖动飞船';
    this.status.dataset.status = '';
  }

  private onEvents(events: RunnerEvent[]): void {
    const w = this.canvas.width, h = this.canvas.height;
    const sy = h * 0.84;
    for (const e of events) {
      const px = e.lane * w;
      if (e.type === 'collect') {
        this.sfx.play('create');
        this.floaters.push({ x: px, y: sy - 20, text: `+${e.points}`, life: 0.9, color: '#5eead4' });
        for (let k = 0; k < 10; k++) {
          const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 90;
          this.particles.push({ x: px, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5, color: '#67e8f9' });
        }
        if (this.s.combo > 0 && this.s.combo % 10 === 0) {
          this.sfx.play('success');
          this.status.textContent = `🔥 ${this.s.combo} 连击！速度提升，保持住`;
          this.status.dataset.status = 'combo';
        }
      } else if (e.type === 'hit') {
        this.sfx.play('error');
        this.shake = 0.28;
        this.floaters.push({ x: px, y: sy - 20, text: '💥 护盾 -1', life: 0.9, color: '#f87171' });
        for (let k = 0; k < 16; k++) {
          const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140;
          this.particles.push({ x: px, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.7, color: '#fb923c' });
        }
        this.status.textContent = `⚠️ 撞击！剩余护盾 ${this.s.shield}`;
        this.status.dataset.status = 'hurt';
      } else if (e.type === 'shield') {
        this.sfx.play('success');
        this.floaters.push({ x: px, y: sy - 20, text: '🛡 护盾 +1', life: 0.9, color: '#a78bfa' });
      }
    }
  }

  private loop(): void {
    const tick = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 1 / 60;
      this.lastTs = ts;

      if (this.s.status === 'playing') {
        this.input = this.keyLeft && !this.keyRight ? -1 : this.keyRight && !this.keyLeft ? 1 : 0;
        const before = this.s.status;
        const r = stepRunner(this.s, this.input, dt);
        this.s = r.state;
        if (r.events.length) this.onEvents(r.events);
        if (before === 'playing' && this.s.status === 'gameover') {
          this.sfx.play('phase');
          const final = finalScore(this.s);
          this.status.textContent = `🛑 护盾耗尽 · 飞行 ${this.s.distance.toFixed(0)} 光年 · 最终 ${final} 分`;
          this.status.dataset.status = 'gameover';
          if (final > this.best) {
            this.best = final;
            try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
            this.updateBest();
          }
        }
      }

      this.shake = Math.max(0, this.shake - dt);
      for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
      this.particles = this.particles.filter((p) => p.life > 0);
      for (const f of this.floaters) { f.y -= 26 * dt; f.life -= dt; }
      this.floaters = this.floaters.filter((f) => f.life > 0);

      this.draw(dt);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private updateBest(): void {
    const lv = milestoneLevel(this.best) + 1;
    const remain = milestoneRemain(this.best);
    const progress = lv >= 50
      ? `🏆 里程碑 ${lv}/50 · 全部达成`
      : `🏁 里程碑 ${lv}/50 · 距下一关还差 ${remain} 分`;
    this.bestEl.textContent = `${progress} · 最高分：${this.best > 0 ? this.best : '暂无'}`;
  }

  private draw(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const cx = w / 2, cy = h * 0.42;
    const jitter = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 44 : 0;

    ctx.save();
    ctx.translate(jitter, jitter * 0.6);
    ctx.fillStyle = '#050912'; ctx.fillRect(-20, -20, w + 40, h + 40);

    // 透视隧道网格
    const speed = this.s.status === 'playing' ? speedAt(this.s.elapsed) : RUNNER_CONFIG.baseSpeed;
    for (const st of this.starfield) {
      const depth = (st.y + this.s.elapsed * speed * 0.12) % 1;
      const scale = 0.15 + depth * 1.4;
      const px = w / 2 + (st.x - 0.5) * w * scale;
      const py = cy + (st.y - 0.5) * h * scale;
      ctx.fillStyle = `rgba(180,205,240,${0.1 + depth * 0.5})`;
      ctx.fillRect(px, py, st.r * scale, st.r * scale);
    }
    ctx.strokeStyle = 'rgba(94,234,212,0.07)';
    for (let k = 0; k < 8; k++) {
      const rr = ((k / 8 + this.s.elapsed * 0.06) % 1) * w * 0.7;
      ctx.beginPath(); ctx.ellipse(w / 2, h * 0.42, rr, rr * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
    }

    // 障碍/晶体：随 z 从远到近放大
    const sorted = [...this.s.obstacles].sort((a, b) => b.z - a.z);
    for (const o of sorted) {
      const z = Math.max(0.02, o.z);
      const scale = 0.12 + (1 - z) * 1.5;
      const px = w / 2 + (o.lane - 0.5) * w * scale * 0.92;
      const py = cy + (1 - z) * (h * 0.42);
      const r = (o.kind === 'crystal' ? 8 : 14) * scale * 1.6;
      if (o.kind === 'rock') {
        ctx.fillStyle = `rgba(251,146,60,${0.5 + (1 - z) * 0.5})`;
        ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = k / 7 * Math.PI * 2;
          const rr = r * (0.8 + (k % 3) * 0.14);
          const xx = px + Math.cos(a + o.id) * rr, yy = py + Math.sin(a + o.id) * rr;
          if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (o.kind === 'crystal') {
        ctx.fillStyle = '#5eead4';
        ctx.shadowColor = '#5eead4'; ctx.shadowBlur = 14 * scale;
        ctx.beginPath();
        ctx.moveTo(px, py - r); ctx.lineTo(px + r * 0.7, py);
        ctx.lineTo(px, py + r); ctx.lineTo(px - r * 0.7, py);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 3 * scale;
        ctx.beginPath(); ctx.moveTo(px - r, py); ctx.lineTo(px + r, py);
        ctx.moveTo(px, py - r * 0.6); ctx.lineTo(px, py + r * 0.6); ctx.stroke();
        ctx.strokeStyle = 'rgba(167,139,250,0.5)';
        ctx.beginPath(); ctx.arc(px, py, r * 1.3, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 飞船（近平面）
    const shipX = w / 2 + (this.s.shipX - 0.5) * w * 0.92;
    const shipY = h * 0.84;
    ctx.fillStyle = '#e2e8f0';
    ctx.shadowColor = '#7dd3fc'; ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(shipX, shipY - 20); ctx.lineTo(shipX + 14, shipY + 14);
    ctx.lineTo(shipX, shipY + 7); ctx.lineTo(shipX - 14, shipY + 14);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    // 尾焰
    const flame = 10 + Math.sin(performance.now() * 0.02) * 5;
    ctx.fillStyle = 'rgba(125,211,252,0.7)';
    ctx.beginPath(); ctx.moveTo(shipX - 5, shipY + 12);
    ctx.lineTo(shipX, shipY + 12 + flame); ctx.lineTo(shipX + 5, shipY + 12); ctx.closePath(); ctx.fill();

    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life * 1.6);
      ctx.fillRect(p.x, p.y, 3, 3);
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center';
    for (const f of this.floaters) {
      ctx.fillStyle = f.color;
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 速度线（不随震动）
    if (this.s.status === 'playing') {
      ctx.strokeStyle = `rgba(125,211,252,${0.05 + (speed / RUNNER_CONFIG.maxSpeed) * 0.12})`;
      ctx.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        const xx = ((k * 173 + this.s.elapsed * speed * 320) % (w + 100)) - 50;
        ctx.beginPath(); ctx.moveTo(xx, 0); ctx.lineTo(xx - 30, h); ctx.stroke();
      }
    }

    this.hud.textContent =
      `得分 ${this.s.score} · 护盾 ${'🛡'.repeat(this.s.shield)}${'·'.repeat(Math.max(0, this.s.maxShield - this.s.shield))} · `
      + `连击 ${this.s.combo}（最高 ${this.s.bestCombo}）· 距离 ${this.s.distance.toFixed(0)} 光年 · 速度 ${speed.toFixed(2)} · `
      + `${this.s.status === 'playing' ? '飞行中' : this.s.status === 'gameover' ? '已结束' : '待机'}`;
  }
}
