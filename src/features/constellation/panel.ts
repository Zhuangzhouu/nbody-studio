/**
 * 星座连线游戏 UI：点击两颗星连线，匹配正确边则得分，含提示、计时与知识卡。
 * 独立命名空间 cons-*，Canvas2D 绘制星空，复用 SPECTRAL_TABLE 色口径。
 */

import { el } from '../../ui/widgets';
import { CONSTELLATIONS, starColor, type Constellation } from './data';

const BEST_KEY = 'nbody.constellation.best';

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

type Edge = [number, number];

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export class ConstellationPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private idx = 0;
  private drawn = new Set<string>();
  private wrong = new Set<string>();
  private selected: number | null = null;
  private hints = 0;
  private completed = false;
  private startTime = 0;
  private timer: number | null = null;
  private statusEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private knowEl!: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'cons-panel');
    this.root.id = 'constellation-panel';
    parent.append(this.root);
    this.render();
    this.load(0);
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private get constellation(): Constellation { return CONSTELLATIONS[this.idx]; }

  private render(): void {
    this.root.append(el('div', 'cons-head', '✧ 星座连线 · 把亮星连成图案'));

    const row = el('div', 'chips cons-levels');
    row.id = 'cons-levels';
    CONSTELLATIONS.forEach((c, i) => {
      const btn = el('button', 'chip', c.name) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.constellation = String(i);
      btn.addEventListener('click', () => this.load(i));
      row.append(btn);
    });
    this.root.append(row);

    this.canvas = el('canvas', 'cons-canvas') as HTMLCanvasElement;
    this.canvas.id = 'cons-canvas';
    this.canvas.width = 900;
    this.canvas.height = 520;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '230px';
    this.canvas.style.cursor = 'crosshair';
    this.ctx = this.canvas.getContext('2d');
    this.canvas.addEventListener('click', (e) => this.onClick(e));
    this.root.append(this.canvas);

    this.statusEl = el('div', 'cons-status', '');
    this.statusEl.id = 'cons-status';
    this.timeEl = el('div', 'cons-time', '');
    this.timeEl.id = 'cons-time';
    const actions = el('div', 'chips');
    const hint = el('button', 'chip', '💡 提示一条') as HTMLButtonElement;
    hint.type = 'button';
    hint.id = 'cons-hint';
    hint.addEventListener('click', () => this.useHint());
    const reset = el('button', 'chip', '↺ 重来') as HTMLButtonElement;
    reset.type = 'button';
    reset.id = 'cons-reset';
    reset.addEventListener('click', () => this.load(this.idx));
    actions.append(hint, reset);
    this.root.append(this.statusEl, this.timeEl, actions);

    this.knowEl = el('div', 'cons-knowledge', '');
    this.knowEl.id = 'cons-knowledge';
    this.root.append(this.knowEl);
  }

  private load(i: number): void {
    this.idx = i;
    this.drawn.clear();
    this.wrong.clear();
    this.selected = null;
    this.hints = 0;
    this.completed = false;
    const c = this.constellation;
    for (const b of Array.from(this.root.querySelectorAll('[data-constellation]')) as HTMLElement[]) {
      b.classList.toggle('is-current', b.dataset.constellation === String(i));
    }
    this.knowEl.textContent = `${c.latin} · ${c.season}星座｜完成连线后显示知识卡`;
    this.startTime = performance.now();
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.updateTime(), 200);
    this.updateTime();
    this.updateStatus();
    this.draw();
  }

  private updateTime(): void {
    const sec = (performance.now() - this.startTime) / 1000;
    this.timeEl.textContent = `用时 ${sec.toFixed(1)} 秒 · 提示 ${this.hints} 次`;
  }

  private onClick(e: MouseEvent): void {
    if (this.completed) return; // 完成后锁定交互，避免重复结算/改分
    const rect = this.canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    let hit: number | null = null;
    this.constellation.stars.forEach(([x, y], i) => {
      if (Math.hypot(px - x, py - y) < 0.045) hit = i;
    });
    if (hit === null) { this.selected = null; this.draw(); return; }
    if (this.selected === null) {
      this.selected = hit;
    } else if (this.selected === hit) {
      this.selected = null;
    } else {
      const a = this.selected, b = hit;
      const key = edgeKey(a, b);
      const correct = this.constellation.edges.some(([u, v]) => edgeKey(u, v) === key);
      if (correct) this.drawn.add(key); else this.wrong.add(key);
      this.selected = null;
      this.updateStatus();
    }
    this.draw();
  }

  private useHint(): void {
    if (this.completed) return;
    const next = this.constellation.edges.find(([u, v]) => !this.drawn.has(edgeKey(u, v)));
    if (!next) return;
    this.drawn.add(edgeKey(next[0], next[1]));
    this.hints++;
    this.updateStatus();
    this.draw();
  }

  private updateStatus(): void {
    const total = this.constellation.edges.length;
    const done = this.drawn.size;
    if (done === total) {
      if (this.completed) return; // 幂等：结算只执行一次
      this.completed = true;
      const sec = (performance.now() - this.startTime) / 1000;
      const score = Math.max(0, Math.round(1000 - sec * 10 - this.hints * 80));
      const prevBest = loadBest();
      if (score > prevBest) {
        try { localStorage.setItem(BEST_KEY, String(score)); } catch { /* 忽略 */ }
      }
      const best = Math.max(prevBest, score);
      this.statusEl.textContent = `✅ 完成！得分 ${score}（用时 ${sec.toFixed(1)}s · 提示 ${this.hints} 次）· 最高 ${best}`;
      this.statusEl.dataset.status = 'win';
      this.knowEl.textContent = `📖 ${this.constellation.name}：${this.constellation.knowledge}`;
      if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    } else {
      this.statusEl.textContent = `进度 ${done}/${total} 条连线 · 连错 ${this.wrong.size} 次`;
      this.statusEl.dataset.status = '';
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const c = this.constellation;
    const w = this.canvas.width, h = this.canvas.height;
    const X = (x: number) => x * w, Y = (y: number) => y * h;
    ctx.clearRect(0, 0, w, h);
    const bg = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w);
    bg.addColorStop(0, '#0f1a2e'); bg.addColorStop(1, '#050810');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // 背景星点
    for (let i = 0; i < 120; i++) {
      const sx = (i * 197.3) % w, sy = (i * 83.7) % h;
      ctx.fillStyle = `rgba(200,215,240,${0.08 + (i % 6) * 0.035})`;
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }
    // 已连正确线
    for (const key of this.drawn) {
      const [a, b] = key.split('-').map(Number);
      const s1 = c.stars[a], s2 = c.stars[b];
      ctx.strokeStyle = 'rgba(94,234,212,0.85)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(X(s1[0]), Y(s1[1])); ctx.lineTo(X(s2[0]), Y(s2[1])); ctx.stroke();
    }
    // 连错的线（短暂显示）
    for (const key of this.wrong) {
      const [a, b] = key.split('-').map(Number);
      const s1 = c.stars[a], s2 = c.stars[b];
      ctx.strokeStyle = 'rgba(248,113,113,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(s1[0]), Y(s1[1])); ctx.lineTo(X(s2[0]), Y(s2[1])); ctx.stroke();
    }
    // 选中星到光标的提示线略过；画星点
    c.stars.forEach(([x, y, type], i) => {
      const px = X(x), py = Y(y), color = starColor(type);
      const isHint = c.hintStars.includes(i);
      const glow = ctx.createRadialGradient(px, py, 0, px, py, 18);
      glow.addColorStop(0, color); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py, 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
      if (isHint) {
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 11, 0, Math.PI * 2); ctx.stroke();
      }
      if (this.selected === i) {
        ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = '#94a3b8'; ctx.font = '12px monospace'; ctx.textAlign = 'left';
      ctx.fillText(String(i + 1), px + 9, py - 9);
    });
  }
}
