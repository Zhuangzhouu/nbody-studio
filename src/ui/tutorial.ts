/**
 * 新手教程：分步引导，首次打开自动出现；可跳过、可从顶栏重开。
 * 不依赖任何库，DOM 高亮目标元素 + 定位气泡。
 */

import { el } from './widgets';

export interface TutorialStep {
  id: string;
  title: string;
  text: string;
  /** 要高亮的元素选择器（可选）。 */
  target?: string;
}

const STEPS: TutorialStep[] = [
  {
    id: 'welcome', title: '欢迎来到 N-Body Studio',
    text: '浏览器里的多体引力实验室：1 到 21 亿天体、2D/3D、恒星演化。这个教程用 7 步带你上手，随时可跳过。',
  },
  {
    id: 'canvas', title: '① 画布与相机',
    text: '中央是模拟视口。拖拽平移、滚轮缩放、双击自适应；3D 下拖拽可旋转视角。按 F 让相机自适应全部天体。',
    target: '#stage',
  },
  {
    id: 'presets', title: '② 一键载入场景',
    text: '面板「预设场景」里有 figure-8 三体、双星、星系对撞、太阳系、单体演化等 18 个场景。选一个，点「载入预设」。',
    target: '#preset-select',
  },
  {
    id: 'evolution', title: '③ 恒星演化时间轴',
    text: '面板顶部是恒星生命线：点 O/B/A/F/G/K/M 色带选恒星质量，或点紫矮星等假想天体；拖 Z 滑块调元素比例，点「开始单体演化」看颜色大小随相位变化。',
    target: '#evo-timeline',
  },
  {
    id: 'controls', title: '④ 运行与快捷键',
    text: '底部播放/单步/重置控制模拟；速度滑块调倍速。空格暂停、R 重置、方向键单步。按 ? 打开全部 63 项快捷键。',
    target: '.transport',
  },
  {
    id: 'hud', title: '⑤ 读懂数据',
    text: '底部 HUD 显示天体数、物理时间、能量、维里比率、引擎与积分器。开启「 stellar 光谱」配色后，恒星颜色会随演化变。',
    target: '#hud',
  },
  {
    id: 'done', title: '⑥ 开始探索',
    text: '还可以登录开发者账户解锁更多控制权、加入多人协作房间共享同一星系。祝玩得开心！点「完成」关闭教程。',
  },
];

const DONE_KEY = 'nbody.tutorial.done';

export class Tutorial {
  private overlay: HTMLElement;
  private card: HTMLElement;
  private titleEl: HTMLElement;
  private textEl: HTMLElement;
  private stepEl: HTMLElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private index = 0;
  private highlight: HTMLElement | null = null;

  constructor(private onFinish?: () => void) {
    this.overlay = el('div', 'tutorial-overlay');
    this.overlay.id = 'tutorial-overlay';
    this.card = el('div', 'tutorial-card');
    this.card.id = 'tutorial-card';

    const head = el('div', 'tutorial-head');
    this.stepEl = el('span', 'tutorial-step', '');
    const skip = el('button', 'tutorial-skip', '跳过');
    skip.type = 'button';
    skip.id = 'tutorial-skip';
    skip.addEventListener('click', () => this.finish());
    head.append(this.stepEl, skip);

    this.titleEl = el('div', 'tutorial-title', '');
    this.titleEl.id = 'tutorial-title';
    this.textEl = el('div', 'tutorial-text', '');
    this.textEl.id = 'tutorial-text';

    const actions = el('div', 'tutorial-actions');
    this.prevBtn = el('button', 'btn', '上一步');
    this.prevBtn.type = 'button';
    this.prevBtn.id = 'tutorial-prev';
    this.prevBtn.addEventListener('click', () => this.go(this.index - 1));
    this.nextBtn = el('button', 'btn btn--primary', '下一步');
    this.nextBtn.type = 'button';
    this.nextBtn.id = 'tutorial-next';
    this.nextBtn.addEventListener('click', () => this.go(this.index + 1));
    actions.append(this.prevBtn, this.nextBtn);

    this.card.append(head, this.titleEl, this.textEl, actions);
    this.overlay.append(this.card);
    document.body.append(this.overlay);
    this.overlay.style.display = 'none';
  }

  /** 是否首次（未完成过）。 */
  static shouldAutoStart(): boolean {
    try { return localStorage.getItem(DONE_KEY) !== '1'; } catch { return true; }
  }

  start(): void {
    this.index = 0;
    this.overlay.style.display = 'block';
    this.render();
  }

  private go(i: number): void {
    if (i < 0 || i >= STEPS.length) { this.finish(); return; }
    this.index = i;
    this.render();
  }

  next(): void { this.go(this.index + 1); }

  private render(): void {
    const s = STEPS[this.index];
    this.stepEl.textContent = `${this.index + 1} / ${STEPS.length}`;
    this.titleEl.textContent = s.title;
    this.textEl.textContent = s.text;
    this.prevBtn.disabled = this.index === 0;
    this.nextBtn.textContent = this.index === STEPS.length - 1 ? '完成' : '下一步';

    // 清除旧高亮
    if (this.highlight) {
      this.highlight.classList.remove('tutorial-highlight');
      this.highlight = null;
    }
    if (s.target) {
      const target = document.querySelector(s.target) as HTMLElement | null;
      if (target) {
        target.classList.add('tutorial-highlight');
        this.highlight = target;
        const r = target.getBoundingClientRect();
        // 卡片放在目标右侧；空间不足则放左侧，再不行居中
        const cardW = 320;
        let left = r.right + 18;
        if (left + cardW > window.innerWidth - 12) left = Math.max(12, r.left - cardW - 18);
        if (left < 12) left = Math.max(12, (window.innerWidth - cardW) / 2);
        const top = Math.min(Math.max(12, r.top), window.innerHeight - 240);
        this.card.style.left = `${left}px`;
        this.card.style.top = `${top}px`;
      } else {
        this.centerCard();
      }
    } else {
      this.centerCard();
    }
  }

  private centerCard(): void {
    this.card.style.left = `${Math.max(12, (window.innerWidth - 340) / 2)}px`;
    this.card.style.top = `${Math.max(12, (window.innerHeight - 220) / 2)}px`;
  }

  private finish(): void {
    if (this.highlight) this.highlight.classList.remove('tutorial-highlight');
    this.highlight = null;
    this.overlay.style.display = 'none';
    try { localStorage.setItem(DONE_KEY, '1'); } catch { /* 忽略 */ }
    this.onFinish?.();
  }

  get isVisible(): boolean { return this.overlay.style.display !== 'none'; }
}
