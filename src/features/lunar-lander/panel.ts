/**
 * 月面着陆器 UI：Canvas2D 实时渲染 + 推力/倾角双滑杆 + 自动演示 + 计分。
 * 独立命名空间 ll-*；物理由 sim.ts 提供，与全局状态完全隔离。
 */

import { el } from '../../ui/widgets';
import {
  LANDER_LEVELS, SAFE_VX, SAFE_VY, autopilot, createLevelState, step,
  type LanderState, type LanderConfig,
} from './sim';

const BEST_KEY = 'nbody.lunar-lander.best';
const STAR_KEY = 'nbody.lunar-lander.stars';

function loadBest(): number {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

function loadStars(): number[] {
  try {
    const raw = localStorage.getItem(STAR_KEY);
    if (raw) {
      const a = JSON.parse(raw);
      if (Array.isArray(a)) return LANDER_LEVELS.map((_, i) => Math.max(0, Math.min(3, Number(a[i]) || 0)));
    }
  } catch { /* 忽略 */ }
  return LANDER_LEVELS.map(() => 0);
}

export class LunarLanderPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private s: LanderState = createLevelState(0);
  private thrustInput!: HTMLInputElement;
  private angleInput!: HTMLInputElement;
  private thrustVal!: HTMLElement;
  private angleVal!: HTMLElement;
  private hud!: HTMLElement;
  private status!: HTMLElement;
  private bestEl!: HTMLElement;
  private best = loadBest();
  private running = true;
  private frame = 0;
  private auto = false;
  private lastTs = 0;
  private history: Array<{ x: number; y: number }> = [];
  private levelIdx = 0;
  private stars = loadStars();
  private levelChips!: HTMLElement;

  /** 当前关卡配置 */
  private get cfg(): LanderConfig { return LANDER_LEVELS[this.levelIdx].config; }

  constructor(parent: HTMLElement) {
    this.root = el('div', 'll-panel');
    this.root.id = 'lunar-lander-panel';
    parent.append(this.root);
    this.render();
    this.reset();
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void { this.running = false; }

  private renderLevels(): void {
    this.levelChips.replaceChildren();
    LANDER_LEVELS.forEach((lv, i) => {
      const b = el('button', 'chip ll-level', `${i + 1}. ${lv.name} ${'★'.repeat(this.stars[i])}${'☆'.repeat(3 - this.stars[i])}`) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.landerLevel = String(i);
      b.classList.toggle('is-active', i === this.levelIdx);
      b.title = lv.desc;
      b.addEventListener('click', () => { this.levelIdx = i; this.renderLevels(); this.reset(); });
      this.levelChips.append(b);
    });
  }

  private render(): void {
    this.root.append(el('div', 'll-head', '🚀 月面着陆器 · 控制推力与倾角，软着陆到坪区'));

    this.levelChips = el('div', 'chips ll-levels');
    this.levelChips.id = 'll-levels';
    this.root.append(this.levelChips);
    this.renderLevels();

    this.canvas = el('canvas', 'll-canvas') as HTMLCanvasElement;
    this.canvas.id = 'll-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 620;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '300px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'll-controls');
    this.thrustInput = el('input') as HTMLInputElement;
    this.thrustInput.type = 'range';
    this.thrustInput.min = '0'; this.thrustInput.max = '100';
    this.thrustInput.step = '1'; this.thrustInput.value = '0';
    this.thrustInput.id = 'll-thrust';
    this.thrustVal = el('span', 'll-val', '0%');
    const tl = el('label', 'll-label', '推力');
    tl.append(this.thrustInput, this.thrustVal);
    this.thrustInput.addEventListener('input', () => {
      this.auto = false;
      this.thrustInput.classList.remove('is-auto');
      this.angleInput.classList.remove('is-auto');
      this.thrustVal.textContent = `${this.thrustInput.value}%`;
    });

    this.angleInput = el('input') as HTMLInputElement;
    this.angleInput.type = 'range';
    this.angleInput.min = '-60'; this.angleInput.max = '60';
    this.angleInput.step = '1'; this.angleInput.value = '0';
    this.angleInput.id = 'll-angle';
    this.angleVal = el('span', 'll-val', '0°');
    const al = el('label', 'll-label', '倾角');
    al.append(this.angleInput, this.angleVal);
    this.angleInput.addEventListener('input', () => {
      this.auto = false;
      this.thrustInput.classList.remove('is-auto');
      this.angleInput.classList.remove('is-auto');
      this.angleVal.textContent = `${this.angleInput.value}°`;
    });
    controls.append(tl, al);
    this.root.append(controls);

    const actions = el('div', 'chips ll-actions');
    const autoBtn = el('button', 'btn btn--apply', '🤖 自动演示') as HTMLButtonElement;
    autoBtn.type = 'button'; autoBtn.id = 'll-auto';
    autoBtn.addEventListener('click', () => { this.auto = true; if (this.s.status !== 'flying') this.reset(); });
    const resetBtn = el('button', 'chip', '↺ 重新开始') as HTMLButtonElement;
    resetBtn.type = 'button'; resetBtn.id = 'll-reset';
    resetBtn.addEventListener('click', () => this.reset());
    actions.append(autoBtn, resetBtn);
    this.root.append(actions);

    this.hud = el('div', 'll-hud'); this.hud.id = 'll-hud';
    this.status = el('div', 'll-status'); this.status.id = 'll-status';
    this.bestEl = el('div', 'll-best'); this.bestEl.id = 'll-best';
    this.root.append(this.hud, this.status, this.bestEl);
    this.updateBest();
  }

  private reset(): void {
    this.s = createLevelState(this.levelIdx);
    this.history = [{ x: this.s.x, y: this.s.y }];
    this.auto = false;
    this.thrustInput.classList.remove('is-auto');
    this.angleInput.classList.remove('is-auto');
    this.thrustInput.value = '0';
    this.angleInput.value = '0';
    this.thrustVal.textContent = '0%';
    this.angleVal.textContent = '0°';
    this.status.textContent = `第 ${this.levelIdx + 1} 关 · ${LANDER_LEVELS[this.levelIdx].name}：${LANDER_LEVELS[this.levelIdx].hint}`;
    this.status.dataset.status = '';
  }

  private loop(): void {
    const tick = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 1 / 60;
      this.lastTs = ts;
      if (this.s.status === 'flying') {
        let thrust = Number(this.thrustInput.value) / 100;
        let angle = Number(this.angleInput.value);
        if (this.auto) {
          const a = autopilot(this.s, this.cfg);
          thrust = a.thrust; angle = a.angle;
          // 自动演示时实时拉动滑杆展示正解操作，并高亮以便观察
          this.thrustInput.value = String(Math.round(thrust * 100));
          this.angleInput.value = String(Math.round(angle));
          this.thrustVal.textContent = `${Math.round(thrust * 100)}%`;
          this.angleVal.textContent = `${Math.round(angle)}°`;
          this.thrustInput.classList.add('is-auto');
          this.angleInput.classList.add('is-auto');
        }
        this.s = step(this.s, this.cfg, thrust, angle, dt);
        if (this.history.length === 0 || Math.hypot(
          this.s.x - this.history[this.history.length - 1].x,
          this.s.y - this.history[this.history.length - 1].y) > 4) {
          this.history.push({ x: this.s.x, y: this.s.y });
          if (this.history.length > 600) this.history.shift();
        }
        if (this.s.status !== 'flying') this.onFinish();
      }
      this.draw();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private onFinish(): void {
    this.status.textContent = this.s.message;
    this.status.dataset.status = this.s.status;
    if (this.s.status === 'landed') {
      // 分数：剩余燃料越多越高
      const score = Math.round(1000 + this.s.fuel * 100);
      // 星级：按剩余燃料占该关初始燃料的比例
      const ratio = this.s.fuel / this.cfg.fuel;
      const stars = ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
      const improved = stars > this.stars[this.levelIdx];
      if (improved) {
        this.stars[this.levelIdx] = stars;
        try { localStorage.setItem(STAR_KEY, JSON.stringify(this.stars)); } catch { /* 忽略 */ }
        this.renderLevels();
      }
      if (score > this.best) {
        this.best = score;
        try { localStorage.setItem(BEST_KEY, String(score)); } catch { /* 忽略 */ }
        this.status.textContent += ` · 得分 ${score} 🎉 新纪录`;
      } else {
        this.status.textContent += ` · 得分 ${score}`;
      }
      this.status.textContent += ` · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}${improved ? ' 关卡新纪录！' : ''}`;
      this.updateBest();
    }
  }

  private updateBest(): void {
    this.bestEl.textContent = this.best > 0
      ? `最佳着陆得分：${this.best}（剩余燃料越多分越高）`
      : '最佳着陆得分：暂无，成功软着陆即可记录';
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const SX = w / 1000, SY = h / 620;
    const X = (x: number) => x * SX;
    const Y = (y: number) => h - y * SY;
    const cfg = this.cfg;

    ctx.fillStyle = '#050912'; ctx.fillRect(0, 0, w, h);
    // 星空
    for (let i = 0; i < 120; i++) {
      const sx = (i * 137.5) % w, sy = (i * 53.7) % (h - 40);
      ctx.fillStyle = `rgba(200,215,240,${0.08 + (i % 6) * 0.03})`;
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }
    // 月面
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, Y(18));
    for (let x = 0; x <= w; x += 40) {
      const wx = x / SX;
      const bump = 14 * Math.sin(wx * 0.02) + 8 * Math.sin(wx * 0.061);
      ctx.lineTo(x, Y(12 + bump));
    }
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    // 着陆坪
    const px = X(cfg.padX - cfg.padHalf), pw = cfg.padHalf * 2 * SX;
    ctx.fillStyle = '#0f766e'; ctx.fillRect(px, Y(12) - 6, pw, 8);
    ctx.fillStyle = '#5eead4'; ctx.fillRect(px, Y(12) - 6, pw, 2);
    ctx.fillStyle = '#5eead4'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('着陆坪', X(cfg.padX), Y(12) - 14);

    // 轨迹
    if (this.history.length > 1) {
      ctx.strokeStyle = 'rgba(125,211,252,0.4)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      this.history.forEach((p, i) => {
        if (i === 0) ctx.moveTo(X(p.x), Y(p.y)); else ctx.lineTo(X(p.x), Y(p.y));
      });
      ctx.stroke();
    }

    // 着陆器：机身与火焰一起旋转。
    // 物理约定：angle>0 → ax>0（向右推），推力方向 (sin a, cos a)。
    // canvas 的 y 轴向下，头部默认朝上 (0,-1)；ctx.rotate(+a) 顺时针旋转后头部指向
    // (sin a, -cos a)，与屏幕上的推力方向一致。火焰在机身坐标系里恒向尾部（+y）喷。
    const lx = X(this.s.x), ly = Y(this.s.y);
    const thrust = this.auto ? autopilot(this.s, cfg).thrust : Number(this.thrustInput.value) / 100;
    const angle = this.auto ? autopilot(this.s, cfg).angle : Number(this.angleInput.value);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle * Math.PI / 180);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-6, -10, 12, 14);
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.moveTo(-6, -10); ctx.lineTo(0, -18); ctx.lineTo(6, -10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(-9, 2, 5, 3); ctx.fillRect(4, 2, 5, 3);
    // 火焰从尾部（canvas 下方）喷出，与推力方向相反——符合反作用力直觉
    if (thrust > 0.02 && this.s.fuel > 0 && this.s.status === 'flying') {
      const flame = 8 + thrust * 22 + Math.random() * 8;
      ctx.fillStyle = 'rgba(251,146,60,0.9)';
      ctx.beginPath(); ctx.moveTo(-4, 5); ctx.lineTo(0, 5 + flame); ctx.lineTo(4, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(253,224,71,0.9)';
      ctx.beginPath(); ctx.moveTo(-2, 5); ctx.lineTo(0, 5 + flame * 0.6); ctx.lineTo(2, 5); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // HUD：横速带方向（此前用 abs 隐藏了方向，玩家无法判断该往哪边修正）
    const vxDir = this.s.vx > 0.5 ? '→' : this.s.vx < -0.5 ? '←' : '·';
    const vyDir = this.s.vy > 0.5 ? '↑' : this.s.vy < -0.5 ? '↓' : '·';
    this.hud.textContent =
      `高度 ${Math.max(0, this.s.y).toFixed(0)} · 升降 ${vyDir}${Math.abs(this.s.vy).toFixed(0)}/${SAFE_VY} · `
      + `横速 ${vxDir}${Math.abs(this.s.vx).toFixed(0)}/${SAFE_VX} · 燃料 ${this.s.fuel.toFixed(1)} · ${this.s.t.toFixed(1)}s`;
  }
}
