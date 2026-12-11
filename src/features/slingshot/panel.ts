/**
 * 引力弹弓挑战 UI：关卡选择、角度/速度旋钮、轨迹画布、命中判定与成绩。
 * 独立命名空间 sling-*，物理由 sim.ts 提供，与全局模拟状态完全隔离。
 */

import { el } from '../../ui/widgets';
import { LEVELS } from './levels';
import { simulate, type SimResult } from './sim';

const BEST_KEY = 'nbody.slingshot.best';

type BestMap = Record<string, { steps: number; angle: number; speed: number }>;

function loadBest(): BestMap {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    // 脏数据兜底：JSON.parse 可能返回 null/数字/数组（旧版格式或损坏），
    // 直接当对象用会在写入 this.best[lv.id] 时抛错导致面板崩溃。
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as BestMap;
  } catch { return {}; }
}

export class SlingshotPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private levelIdx = 0;
  private angleInput!: HTMLInputElement;
  private speedInput!: HTMLInputElement;
  private angleVal!: HTMLElement;
  private speedVal!: HTMLElement;
  private statusEl!: HTMLElement;
  private bestEl!: HTMLElement;
  private result: SimResult | null = null;
  private best: BestMap = loadBest();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'sling-panel');
    this.root.id = 'slingshot-panel';
    parent.append(this.root);
    this.render();
    this.loadLevel(0);
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private render(): void {
    this.root.append(el('div', 'sling-head', '🎯 引力弹弓挑战 · 借引力抵达目标'));

    const levelRow = el('div', 'chips sling-levels');
    levelRow.id = 'sling-levels';
    LEVELS.forEach((lv, i) => {
      const btn = el('button', 'chip', `${i + 1}. ${lv.name}`) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.slingLevel = String(i);
      btn.addEventListener('click', () => this.loadLevel(i));
      levelRow.append(btn);
    });
    this.root.append(levelRow);

    this.canvas = el('canvas', 'sling-canvas') as HTMLCanvasElement;
    this.canvas.id = 'sling-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 500;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '220px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'sling-controls');
    this.angleInput = el('input') as HTMLInputElement;
    this.angleInput.type = 'range';
    this.angleInput.id = 'sling-angle';
    this.angleInput.className = 'sling-range';
    this.angleVal = el('span', 'sling-val', '');
    this.angleVal.id = 'sling-angle-val';
    const angleLabel = el('label', 'sling-label', '发射角度');
    angleLabel.append(this.angleInput, this.angleVal);
    this.angleInput.addEventListener('input', () => {
      this.angleVal.textContent = `${Number(this.angleInput.value).toFixed(0)}°`;
      this.run();
    });

    this.speedInput = el('input') as HTMLInputElement;
    this.speedInput.type = 'range';
    this.speedInput.id = 'sling-speed';
    this.speedInput.className = 'sling-range';
    this.speedVal = el('span', 'sling-val', '');
    this.speedVal.id = 'sling-speed-val';
    const speedLabel = el('label', 'sling-label', '发射速度');
    speedLabel.append(this.speedInput, this.speedVal);
    this.speedInput.addEventListener('input', () => {
      this.speedVal.textContent = Number(this.speedInput.value).toFixed(1);
      this.run();
    });
    controls.append(angleLabel, speedLabel);
    this.root.append(controls);

    const actions = el('div', 'chips');
    const fire = el('button', 'btn btn--apply', '🚀 发射') as HTMLButtonElement;
    fire.type = 'button';
    fire.id = 'sling-fire';
    fire.addEventListener('click', () => this.run());
    const reset = el('button', 'chip', '↺ 重置参数') as HTMLButtonElement;
    reset.type = 'button';
    reset.id = 'sling-reset';
    reset.addEventListener('click', () => {
      const lv = LEVELS[this.levelIdx];
      this.angleInput.value = String(lv.defaultAngle);
      this.speedInput.value = String(lv.defaultSpeed);
      this.angleVal.textContent = `${lv.defaultAngle}°`;
      this.speedVal.textContent = lv.defaultSpeed.toFixed(1);
      this.run();
    });
    actions.append(fire, reset);
    this.root.append(actions);

    this.statusEl = el('div', 'sling-status', '');
    this.statusEl.id = 'sling-status';
    this.root.append(this.statusEl);
    this.bestEl = el('div', 'sling-best', '');
    this.bestEl.id = 'sling-best';
    this.root.append(this.bestEl);
  }

  private loadLevel(i: number): void {
    this.levelIdx = i;
    const lv = LEVELS[i];
    this.angleInput.min = String(lv.angleRange[0]);
    this.angleInput.max = String(lv.angleRange[1]);
    this.angleInput.step = '1';
    this.angleInput.value = String(lv.defaultAngle);
    this.speedInput.min = String(lv.speedRange[0]);
    this.speedInput.max = String(lv.speedRange[1]);
    this.speedInput.step = '0.1';
    this.speedInput.value = String(lv.defaultSpeed);
    this.angleVal.textContent = `${lv.defaultAngle}°`;
    this.speedVal.textContent = lv.defaultSpeed.toFixed(1);
    for (const b of Array.from(this.root.querySelectorAll('[data-sling-level]')) as HTMLElement[]) {
      b.classList.toggle('is-current', b.dataset.slingLevel === String(i));
      b.classList.toggle('is-active', b.dataset.slingLevel === String(i));
    }
    // 描述 + 提示
    let desc = this.root.querySelector('.sling-desc') as HTMLElement | null;
    if (!desc) {
      desc = el('div', 'sling-desc');
      desc.id = 'sling-desc';
      this.root.insertBefore(desc, this.root.querySelector('#sling-levels'));
    }
    desc.textContent = `${lv.desc} 提示：${lv.hint}`;
    this.updateBest();
    this.run();
  }

  private run(): void {
    const lv = LEVELS[this.levelIdx];
    const angle = Number(this.angleInput.value);
    const speed = Number(this.speedInput.value);
    this.result = simulate(lv, angle, speed);
    this.draw();
    const labels: Record<SimResult['status'], string> = {
      win: '✅ 命中目标！飞行成功',
      crash: '💥 撞上天体，任务失败',
      lost: '🛰️ 飞出边界，未抵达目标',
      timeout: '⏳ 超时，未能抵达目标',
    };
    this.statusEl.textContent = `${labels[this.result.status]} · 用时 ${this.result.steps} 步`;
    this.statusEl.dataset.status = this.result.status;
    if (this.result.status === 'win') {
      const prev = this.best[lv.id];
      if (!prev || this.result.steps < prev.steps) {
        this.best[lv.id] = { steps: this.result.steps, angle, speed };
        try { localStorage.setItem(BEST_KEY, JSON.stringify(this.best)); } catch { /* 忽略 */ }
        this.updateBest();
        this.statusEl.textContent += ' · 🎉 新纪录！';
      }
    }
  }

  private updateBest(): void {
    const lv = LEVELS[this.levelIdx];
    const b = this.best[lv.id];
    this.bestEl.textContent = b
      ? `最佳纪录：${b.steps} 步（角度 ${b.angle}° · 速度 ${b.speed.toFixed(1)}）`
      : '最佳纪录：暂无，完成本关即可记录';
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const lv = LEVELS[this.levelIdx];
    const w = this.canvas.width, h = this.canvas.height;
    const scale = 22, cx = w / 2, cy = h / 2;
    const X = (x: number) => cx + x * scale;
    const Y = (y: number) => cy - y * scale;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, w, h);

    // 星点背景（确定性）
    for (let i = 0; i < 90; i++) {
      const sx = (i * 137.5) % w, sy = (i * 89.3) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.1 + (i % 5) * 0.04})`;
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }

    // 天体
    for (const [x, y, , radius] of lv.bodies) {
      const px = X(x), py = Y(y), pr = Math.max(4, radius * scale);
      const grad = ctx.createRadialGradient(px, py, 0, px, py, pr * 3);
      grad.addColorStop(0, '#fbbf24'); grad.addColorStop(0.3, '#f59e0b'); grad.addColorStop(1, 'rgba(245,158,11,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(px, py, pr * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff7ed'; ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }

    // 目标区
    const [tx, ty, tr] = lv.target;
    ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(X(tx), Y(ty), tr * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#5eead4'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('目标', X(tx), Y(ty) - tr * scale - 8);

    // 发射点
    ctx.fillStyle = '#93c5fd'; ctx.beginPath(); ctx.arc(X(lv.start[0]), Y(lv.start[1]), 5, 0, Math.PI * 2); ctx.fill();

    // 轨迹
    if (this.result) {
      const p = this.result.path;
      ctx.strokeStyle = this.result.status === 'win' ? '#5eead4' : this.result.status === 'crash' ? '#f87171' : '#7dd3fc';
      ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        const px = X(p[i]), py = Y(p[i + 1]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      // 终点
      if (p.length >= 2) {
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath(); ctx.arc(X(p[p.length - 2]), Y(p[p.length - 1]), 4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
