/**
 * 轨道对接 UI：键盘 WASD/箭头操控飞船，空格主推、Shift 后退、Q/E 姿态。
 * 目标空间站缓慢旋转/漂移，HUD 显示距离/速度/姿态/角速度四项对接读数。
 * 关卡选择与星级持久化；独立命名空间 dk-*；逻辑由 sim.ts 提供。
 */

import { el } from '../../ui/widgets';
import { SoundEngine } from '../../core/audio';
import {
  createDock, stepDock, dockErrors, dockStars, portPosition, targetCenter,
  DOCK_LEVELS, DOCK_CONFIG, type DockState, type DockControls,
} from './sim';

const STARS_KEY = 'nbody.docking.stars';

/** 当前关卡的对接容差倍率 */
function tolScale(s: DockState): number {
  return (DOCK_LEVELS[s.level] ?? DOCK_LEVELS[0]).tolerance;
}

function loadStars(): number[] {
  try {
    const raw = localStorage.getItem(STARS_KEY);
    if (raw) {
      const a = JSON.parse(raw);
      if (Array.isArray(a)) return DOCK_LEVELS.map((_, i) => Math.max(0, Math.min(3, Number(a[i]) || 0)));
    }
  } catch { /* 忽略 */ }
  return DOCK_LEVELS.map(() => 0);
}

export class DockingPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private hud!: HTMLElement;
  private status!: HTMLElement;
  private levelChips!: HTMLElement;
  private s: DockState = createDock();
  private stars = loadStars();
  private sfx = new SoundEngine();
  private running = true;
  private frame = 0;
  private lastTs = 0;
  private keys = new Set<string>();
  private flash = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'dk-panel');
    this.root.id = 'docking-panel';
    parent.append(this.root);
    this.render();
    this.reset(0);
    this.loop();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void {
    this.running = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.key.toLowerCase());
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.key.toLowerCase()); };

  private controls(): DockControls {
    const k = this.keys;
    return {
      thrust: (k.has(' ') || k.has('arrowup') || k.has('w') ? 1 : 0) - (k.has('shift') || k.has('arrowdown') || k.has('s') ? 1 : 0),
      strafe: (k.has('arrowright') ? 1 : 0) - (k.has('arrowleft') ? 1 : 0),
      rotate: (k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0),
    };
  }

  private render(): void {
    this.root.append(el('div', 'dk-head', '🛰️ 轨道对接 · 空格/W 主推 · S/Shift 后退 · ←→ 侧推 · Q/E 旋转，靠近并对准端口'));

    this.canvas = el('canvas', 'dk-canvas') as HTMLCanvasElement;
    this.canvas.id = 'dk-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 640;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '380px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    this.levelChips = el('div', 'chips dk-levels'); this.levelChips.id = 'dk-levels';
    this.root.append(this.levelChips);

    const actions = el('div', 'chips dk-actions');
    const resetBtn = el('button', 'chip', '↺ 重新开始本关') as HTMLButtonElement;
    resetBtn.type = 'button'; resetBtn.id = 'dk-reset';
    resetBtn.addEventListener('click', () => this.reset(this.s.level));
    const nextBtn = el('button', 'chip', '下一关 →') as HTMLButtonElement;
    nextBtn.type = 'button'; nextBtn.id = 'dk-next';
    nextBtn.addEventListener('click', () => this.reset(Math.min(DOCK_LEVELS.length - 1, this.s.level + 1)));
    actions.append(resetBtn, nextBtn);
    this.root.append(actions);

    this.hud = el('div', 'dk-hud'); this.hud.id = 'dk-hud';
    this.status = el('div', 'dk-status'); this.status.id = 'dk-status';
    this.root.append(this.hud, this.status);
    this.renderLevels();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private renderLevels(): void {
    this.levelChips.replaceChildren();
    DOCK_LEVELS.forEach((lv, i) => {
      const chip = el('button', 'chip dk-level', `${String(i + 1)}. ${lv.name} ${'★'.repeat(this.stars[i])}${'☆'.repeat(3 - this.stars[i])}`) as HTMLButtonElement;
      chip.type = 'button';
      chip.dataset.level = String(i);
      chip.classList.toggle('is-active', i === this.s.level);
      chip.addEventListener('click', () => this.reset(i));
      this.levelChips.append(chip);
    });
  }

  private reset(level: number): void {
    this.s = createDock(level);
    this.keys.clear();
    this.flash = 0;
    this.status.textContent = `${DOCK_LEVELS[level].name}：靠近旋转的对接端口，距离/速度/角度/角速度四项同时达标即成功`;
    this.status.dataset.status = '';
    this.renderLevels();
  }

  private loop(): void {
    const tick = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 1 / 60;
      this.lastTs = ts;
      if (this.s.status === 'flying') {
        const before = this.s.status;
        this.s = stepDock(this.s, this.controls(), dt);
        if (before === 'flying' && this.s.status !== 'flying') this.finish();
      }
      this.flash = Math.max(0, this.flash - dt);
      this.draw();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private finish(): void {
    this.flash = 1;
    if (this.s.status === 'docked') {
      const n = dockStars(this.s);
      this.stars[this.s.level] = Math.max(this.stars[this.s.level], n);
      try { localStorage.setItem(STARS_KEY, JSON.stringify(this.stars)); } catch { /* 忽略 */ }
      this.sfx.play('success');
      this.status.textContent = `✅ 对接成功 · ${'★'.repeat(n)}${'☆'.repeat(3 - n)} · 用时 ${this.s.t.toFixed(1)}s · 剩余燃料 ${(this.s.fuel * 100).toFixed(0)}%`;
      this.status.dataset.status = 'ok';
      this.renderLevels();
    } else if (this.s.status === 'crashed') {
      this.sfx.play('supernova');
      this.status.textContent = '💥 撞击过猛 · 船体损毁 · 请降低接近速度';
      this.status.dataset.status = 'bad';
    } else {
      this.sfx.play('error');
      this.status.textContent = '🛑 燃料耗尽并漂离 · 请更省着用推进器';
      this.status.dataset.status = 'bad';
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const cx = w * 0.5, cy = h * 0.5;
    const scale = 3.2; // 世界单位 → 像素
    ctx.fillStyle = '#050912'; ctx.fillRect(0, 0, w, h);
    // 星空
    for (let i = 0; i < 120; i++) {
      const sx = (i * 137.5) % w, sy = (i * 71.3) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.05 + (i % 7) * 0.022})`;
      ctx.fillRect(sx, sy, 1.3, 1.3);
    }

    const c = targetCenter(this.s);
    const ccx = cx + c.x * scale, ccy = cy - c.y * scale;
    // 空间站本体
    const halo = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, 70);
    halo.addColorStop(0, 'rgba(94,234,212,0.28)'); halo.addColorStop(1, 'rgba(94,234,212,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(ccx, ccy, 70, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(ccx, ccy); ctx.rotate(-this.s.targetAngle);
    ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 3;
    ctx.strokeRect(-22, -22, 44, 44);
    ctx.fillStyle = '#0e7490'; ctx.fillRect(-16, -16, 32, 32);
    // 太阳能板
    ctx.fillStyle = '#1e3a5f'; ctx.fillRect(-70, -8, 46, 16); ctx.fillRect(24, -8, 46, 16);
    ctx.strokeStyle = 'rgba(125,211,252,0.5)'; ctx.lineWidth = 1;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath(); ctx.moveTo(-70 + k * 11, -8); ctx.lineTo(-70 + k * 11, 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(24 + k * 11, -8); ctx.lineTo(24 + k * 11, 8); ctx.stroke();
    }
    // 端口指示（对着飞船的一侧）
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(20, -5, 12, 10);
    ctx.restore();

    const port = portPosition(this.s);
    const ppx = cx + port.x * scale, ppy = cy - port.y * scale;
    const err = dockErrors(this.s);
    ctx.strokeStyle = err.ok ? '#4ade80' : 'rgba(251,191,36,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ppx, ppy, DOCK_CONFIG.portDistance * tolScale(this.s), 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = err.ok ? '#4ade80' : '#fbbf24';
    ctx.beginPath(); ctx.arc(ppx, ppy, 4, 0, Math.PI * 2); ctx.fill();

    // 飞船
    const sx = cx + this.s.x * scale, sy = cy - this.s.y * scale;
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(-this.s.theta);
    ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, 0); ctx.lineTo(-12, -10); ctx.lineTo(-6, 0); ctx.lineTo(-12, 10);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 推进火焰（按当前输入）
    const ctrl = this.controls();
    if (ctrl.thrust > 0) {
      ctx.fillStyle = 'rgba(251,146,60,0.85)';
      ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-22 - Math.random() * 8, 0); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // 速度矢量
    ctx.strokeStyle = 'rgba(248,113,113,0.6)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + this.s.vx * scale * 1.2, sy - this.s.vy * scale * 1.2); ctx.stroke();

    // 成功/失败闪光
    if (this.flash > 0) {
      ctx.fillStyle = this.s.status === 'docked'
        ? `rgba(74,222,128,${this.flash * 0.16})`
        : `rgba(248,113,113,${this.flash * 0.16})`;
      ctx.fillRect(0, 0, w, h);
    }

    // HUD：四项读数带达标标记
    const mark = (ok: boolean) => ok ? '✓' : '✗';
    const tol = tolScale(this.s);
    this.hud.textContent =
      `距离 ${err.dist.toFixed(1)} ${mark(err.dist <= DOCK_CONFIG.portDistance * tol)} · `
      + `相对速度 ${err.speed.toFixed(2)} ${mark(err.speed <= DOCK_CONFIG.portSpeed * tol)} · `
      + `姿态差 ${(err.angle * 180 / Math.PI).toFixed(0)}° ${mark(err.angle <= DOCK_CONFIG.portAngle * tol)} · `
      + `角速度差 ${err.omega.toFixed(2)} ${mark(err.omega <= DOCK_CONFIG.portOmega * tol)} · `
      + `燃料 ${(this.s.fuel * 100).toFixed(0)}% · 用时 ${this.s.t.toFixed(1)}s`;
    this.hud.dataset.ready = err.ok ? '1' : '0';
  }
}
