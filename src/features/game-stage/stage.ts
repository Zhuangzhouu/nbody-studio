/**
 * 游戏大屏舞台（DOM 层）：把游戏面板从 352px 侧栏提升到全屏覆盖层。
 *
 * 关键：用 appendChild 移动 DOM 节点而非重建——事件监听、canvas 2D 上下文、
 * requestAnimationFrame 循环全部保留。指针换算基于 getBoundingClientRect，
 * CSS 放大后自动正确；键盘控制在 window 上，不受影响。
 */

import { el } from '../../ui/widgets';
import { fitCanvas } from './sim';

interface Mounted {
  panel: HTMLElement;
  canvas: HTMLCanvasElement | null;
  parent: HTMLElement;
  next: Node | null;
  title: string;
  /** 进入前的 inline 画布尺寸，退出时恢复（否则回退到 HTML 属性默认宽度） */
  canvasW: string;
  canvasH: string;
}

class StageManager {
  private overlay: HTMLElement;
  private bar: HTMLElement;
  private titleEl: HTMLElement;
  private body: HTMLElement;
  private mounted: Mounted | null = null;
  private onKey: ((e: KeyboardEvent) => void) | null = null;
  private onResize: (() => void) | null = null;

  constructor() {
    this.overlay = el('div', 'gs-overlay');
    this.overlay.id = 'game-stage-overlay';
    this.overlay.style.display = 'none';

    this.bar = el('div', 'gs-bar');
    this.titleEl = el('span', 'gs-title', '');
    this.titleEl.id = 'gs-title';
    const tip = el('span', 'gs-tip', 'ESC 返回');
    const exitBtn = el('button', 'chip gs-exit', '✕ 退出大屏') as HTMLButtonElement;
    exitBtn.type = 'button';
    exitBtn.id = 'gs-exit';
    exitBtn.addEventListener('click', () => this.exit());
    this.bar.append(this.titleEl, tip, exitBtn);

    this.body = el('div', 'gs-body');
    this.body.id = 'gs-body';
    this.overlay.append(this.bar, this.body);
    document.body.append(this.overlay);
  }

  get active(): boolean { return this.mounted !== null; }

  /** 进入大屏：移动面板节点并放大画布 */
  enter(panel: HTMLElement, title: string): void {
    if (this.mounted) this.exit();
    const canvas = panel.querySelector('canvas');
    const parent = panel.parentElement;
    if (!parent) return;
    this.mounted = {
      panel, canvas, parent, next: panel.nextSibling, title,
      canvasW: canvas?.style.width ?? '',
      canvasH: canvas?.style.height ?? '',
    };
    this.titleEl.textContent = `⛶ ${title} · 大屏模式`;

    // 移动节点（保留所有监听/上下文/动画循环）
    this.body.append(panel);
    this.overlay.style.display = '';
    document.body.classList.add('game-stage-open');
    this.applySize();

    this.onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); this.exit(); }
    };
    this.onResize = () => this.applySize();
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', this.onResize);
  }

  exit(): void {
    if (!this.mounted) return;
    const { panel, canvas, parent, next, canvasW, canvasH } = this.mounted;
    // 恢复进入前的 inline 尺寸（通常是 width:100% / height:xxx px）
    if (canvas) { canvas.style.width = canvasW; canvas.style.height = canvasH; }
    // 移回原位
    if (next && next.parentNode === parent) parent.insertBefore(panel, next);
    else parent.append(panel);
    panel.classList.remove('gs-mounted');

    this.mounted = null;
    this.overlay.style.display = 'none';
    this.body.replaceChildren();
    document.body.classList.remove('game-stage-open');
    if (this.onKey) window.removeEventListener('keydown', this.onKey, true);
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.onKey = null;
    this.onResize = null;
  }

  private applySize(): void {
    if (!this.mounted) return;
    const { panel, canvas } = this.mounted;
    panel.classList.add('gs-mounted');
    if (!canvas) return;
    const logicalW = canvas.width || 1000;
    const logicalH = canvas.height || 600;
    const barH = this.bar.getBoundingClientRect().height || 44;
    const compact = window.innerHeight < 620;
    // 扣除全屏顶栏与面板内控件空间，避免画布溢出或被挤压变形
    const reserveV = barH + (compact ? 118 : 168);
    const size = fitCanvas(logicalW, logicalH, window.innerWidth, window.innerHeight, reserveV, compact ? 0.98 : 0.96);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
  }
}

let singleton: StageManager | null = null;
export function gameStage(): StageManager {
  if (!singleton) singleton = new StageManager();
  return singleton;
}

/**
 * 给游戏面板挂一个"⛶ 大屏"按钮。
 * 优先插到面板的 head 行（若找到），否则置顶。
 */
export function attachStageButton(panel: HTMLElement, title: string): void {
  if (panel.dataset.gsAttached === '1') return;
  panel.dataset.gsAttached = '1';
  const btn = el('button', 'chip gs-btn', '⛶ 大屏') as HTMLButtonElement;
  btn.type = 'button';
  btn.id = `gs-btn-${panel.id || 'game'}`;
  btn.addEventListener('click', () => {
    const st = gameStage();
    if (st.active) st.exit();
    st.enter(panel, title);
  });
  const head = panel.querySelector('[class$="-head"]');
  if (head) {
    head.append(btn);
  } else {
    panel.insertBefore(btn, panel.firstChild);
  }
}
