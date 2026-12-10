/**
 * 陨石拦截 UI：点击画布发射拦截脉冲，保护中心行星。
 * 波次/连击/计分/生命 HUD，冷却指示，game over 重开，最高分持久化。
 * 独立命名空间 md-*；逻辑由 sim.ts 提供。
 */

import { el } from '../../ui/widgets';
import {
  awardWave, firePulse, step,
  DEFENSE_STAGES, createStageState, spawnStageWave, stageCleared,
  advanceStage, allStagesCleared, type GameState,
} from './sim';

const BEST_KEY = 'nbody.meteor-defense.best';
const COOLDOWN = 0.45;

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

export class MeteorDefensePanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private s: GameState = createStageState(0);
  private hud!: HTMLElement;
  private status!: HTMLElement;
  private bestEl!: HTMLElement;
  private best = loadBest();
  private running = true;
  private frame = 0;
  private lastTs = 0;
  private cooldown = 0;
  private pulses: Array<{ x: number; y: number; t: number }> = [];
  private flashes: Array<{ x: number; y: number; t: number }> = [];
  private seed = 20261210;
  private stageIdx = 0;
  private levelChips!: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'md-panel');
    this.root.id = 'meteor-defense-panel';
    parent.append(this.root);
    this.render();
    this.reset();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void { this.running = false; }

  private renderLevels(): void {
    this.levelChips.replaceChildren();
    DEFENSE_STAGES.forEach((st, i) => {
      const b = el('button', 'chip md-level', `${i + 1}. ${st.name}`) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.defenseStage = String(i);
      b.title = `${st.desc} · ${st.waves} 波`;
      b.classList.toggle('is-active', i === this.stageIdx);
      b.addEventListener('click', () => { this.stageIdx = i; this.renderLevels(); this.reset(); });
      this.levelChips.append(b);
    });
  }

  private render(): void {
    this.root.append(el('div', 'md-head', '☄️ 陨石拦截 · 点击空白处发射脉冲，保护行星'));

    this.levelChips = el('div', 'chips md-levels');
    this.levelChips.id = 'md-levels';
    this.root.append(this.levelChips);
    this.renderLevels();

    this.canvas = el('canvas', 'md-canvas') as HTMLCanvasElement;
    this.canvas.id = 'md-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 620;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '340px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const actions = el('div', 'chips md-actions');
    const startBtn = el('button', 'btn btn--apply', '▶ 开始游戏') as HTMLButtonElement;
    startBtn.type = 'button'; startBtn.id = 'md-start';
    startBtn.addEventListener('click', () => {
      if (this.s.status === 'gameover' || (this.s.stage ?? 0) !== this.stageIdx) this.reset();
      if (this.s.status === 'ready') this.s = spawnStageWave(this.s, this.seed);
    });
    const pauseBtn = el('button', 'chip', '⏸ 暂停/继续') as HTMLButtonElement;
    pauseBtn.type = 'button'; pauseBtn.id = 'md-pause';
    pauseBtn.addEventListener('click', () => {
      if (this.s.status === 'playing') this.s = { ...this.s, status: 'ready' };
      else if (this.s.status === 'ready') this.s = { ...this.s, status: 'playing' };
    });
    const resetBtn = el('button', 'chip', '↺ 重新开始') as HTMLButtonElement;
    resetBtn.type = 'button'; resetBtn.id = 'md-reset';
    resetBtn.addEventListener('click', () => this.reset());
    actions.append(startBtn, pauseBtn, resetBtn);
    this.root.append(actions);

    this.hud = el('div', 'md-hud'); this.hud.id = 'md-hud';
    this.status = el('div', 'md-status'); this.status.id = 'md-status';
    this.bestEl = el('div', 'md-best'); this.bestEl.id = 'md-best';
    this.root.append(this.hud, this.status, this.bestEl);
    this.updateBest();

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.s.status !== 'playing' || this.cooldown > 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width * this.canvas.width;
      const py = (e.clientY - rect.top) / rect.height * this.canvas.height;
      const r = firePulse(this.s, px, py, 70);
      this.cooldown = COOLDOWN;
      this.pulses.push({ x: px, y: py, t: 0 });
      if (r.destroyed > 0) {
        this.flashes.push({ x: px, y: py, t: 0 });
        this.status.textContent = `💥 拦截 ${r.destroyed} 颗 · +${r.gained} 分${r.state.combo > 1 ? ` · ${r.state.combo} 连击` : ''}`;
        this.status.dataset.status = 'hit';
        this.s = r.state;
        if (this.s.score > this.best) {
          this.best = this.s.score;
          try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
          this.updateBest();
        }
      } else {
        this.status.textContent = '脉冲落空 · 冷却中';
        this.status.dataset.status = 'miss';
      }
    });
  }

  private reset(): void {
    this.s = createStageState(this.stageIdx);
    this.cooldown = 0;
    this.pulses = [];
    this.flashes = [];
    const st = DEFENSE_STAGES[this.stageIdx];
    this.status.textContent = `第 ${this.stageIdx + 1} 关 · ${st.name}：守住 ${st.waves} 波（${st.desc}）`;
    this.status.dataset.status = '';
  }

  private loop(): void {
    const tick = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 1 / 60;
      this.lastTs = ts;
      this.cooldown = Math.max(0, this.cooldown - dt);

      if (this.s.status === 'playing') {
        const out = step(this.s, dt);
        this.s = out.state;
        if (out.hitPlanet > 0) {
          this.status.textContent = `⚠️ ${out.hitPlanet} 颗陨石撞击行星 · 剩余生命 ${this.s.lives}`;
          this.status.dataset.status = 'hurt';
        }
        if (this.s.status === 'gameover') {
          this.status.textContent = `🛑 游戏结束 · 最终得分 ${this.s.score} · 最高连击 ${this.s.bestCombo}`;
          this.status.dataset.status = 'gameover';
          if (this.s.score > this.best) {
            this.best = this.s.score;
            try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
            this.updateBest();
          }
        } else if (stageCleared(this.s)) {
          if (allStagesCleared(this.s)) {
            this.s = { ...this.s, status: 'gameover' };
            this.status.textContent = `🏆 全部 ${DEFENSE_STAGES.length} 关通关！最终得分 ${this.s.score}`;
            this.status.dataset.status = 'ok';
            if (this.s.score > this.best) {
              this.best = this.s.score;
              try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
              this.updateBest();
            }
          } else {
            const prev = this.stageIdx;
            this.s = advanceStage(this.s);
            this.stageIdx = this.s.stage ?? 0;
            this.renderLevels();
            this.s = spawnStageWave(this.s, this.seed);
            this.status.textContent = `✅ 第 ${prev + 1} 关通关 · 进入第 ${this.stageIdx + 1} 关「${DEFENSE_STAGES[this.stageIdx].name}」`;
            this.status.dataset.status = 'wave';
          }
        } else if (this.s.meteors.length === 0 && (this.s.stageWave ?? 0) < DEFENSE_STAGES[this.stageIdx].waves) {
          // 本关波数未到，继续下一波
          this.s = awardWave(this.s);
          this.s = spawnStageWave(this.s, this.seed);
          this.status.textContent = `✅ 第 ${this.s.wave - 1} 波清空 · 本关进度 ${this.s.stageWave}/${DEFENSE_STAGES[this.stageIdx].waves}`;
          this.status.dataset.status = 'wave';
        }
      }

      for (const p of this.pulses) p.t += dt;
      for (const f of this.flashes) f.t += dt;
      this.pulses = this.pulses.filter((p) => p.t < 0.5);
      this.flashes = this.flashes.filter((f) => f.t < 0.4);

      this.draw();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private updateBest(): void {
    this.bestEl.textContent = this.best > 0 ? `最高分：${this.best}` : '最高分：暂无，开始游戏即记录';
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.fillStyle = '#050912'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 130; i++) {
      const sx = (i * 137.5) % w, sy = (i * 71.3) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.06 + (i % 7) * 0.025})`;
      ctx.fillRect(sx, sy, 1.3, 1.3);
    }

    // 行星
    const gx = this.s.cx, gy = this.s.cy;
    const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, this.s.planetR * 2.4);
    glow.addColorStop(0, 'rgba(94,234,212,0.35)');
    glow.addColorStop(1, 'rgba(94,234,212,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(gx, gy, this.s.planetR * 2.4, 0, Math.PI * 2); ctx.fill();
    const pg = ctx.createRadialGradient(gx - 12, gy - 14, 4, gx, gy, this.s.planetR);
    pg.addColorStop(0, '#67e8f9'); pg.addColorStop(0.5, '#0e7490'); pg.addColorStop(1, '#083344');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(gx, gy, this.s.planetR, 0, Math.PI * 2); ctx.fill();

    // 陨石
    for (const m of this.s.meteors) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.x * 0.02 + m.y * 0.01);
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const ang = k / 7 * Math.PI * 2;
        const rr = m.r * (0.75 + (k % 3) * 0.12);
        const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath(); ctx.arc(-m.r * 0.6, -m.r * 0.3, m.r * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 脉冲圈
    for (const p of this.pulses) {
      const prog = p.t / 0.5;
      ctx.strokeStyle = `rgba(125,211,252,${0.8 * (1 - prog)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 20 + prog * 70, 0, Math.PI * 2); ctx.stroke();
    }
    for (const f of this.flashes) {
      const prog = f.t / 0.4;
      ctx.strokeStyle = `rgba(253,224,71,${0.9 * (1 - prog)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(f.x, f.y, 10 + prog * 90, 0, Math.PI * 2); ctx.stroke();
    }

    // 冷却指示（左下角小条）
    const ratio = 1 - this.cooldown / COOLDOWN;
    ctx.fillStyle = 'rgba(148,163,184,0.25)';
    ctx.fillRect(16, h - 24, 100, 8);
    ctx.fillStyle = ratio >= 1 ? '#5eead4' : '#f59e0b';
    ctx.fillRect(16, h - 24, 100 * ratio, 8);

    this.hud.textContent =
      `第 ${this.stageIdx + 1}/${DEFENSE_STAGES.length} 关「${DEFENSE_STAGES[this.stageIdx].name}」 · `
      + `本关 ${this.s.stageWave ?? 0}/${DEFENSE_STAGES[this.stageIdx].waves} 波 · 得分 ${this.s.score} · `
      + `生命 ${'❤️'.repeat(Math.max(0, this.s.lives))} · 连击 ${this.s.combo} · 陨石 ${this.s.meteors.length} · `
      + `${this.s.status === 'playing' ? (ratio >= 1 ? '脉冲就绪' : '冷却中') : this.s.status === 'gameover' ? '已结束' : '待机'}`;
  }
}
