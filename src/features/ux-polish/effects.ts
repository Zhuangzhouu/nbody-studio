/**
 * 体验增强 DOM 效果层：按钮波纹 / HUD 增减箭头 / 暂停呼吸灯。
 *
 * 全部通过事件委托 + MutationObserver 实现，零侵入业务代码：
 *  - 波纹：document 级 click 委托，只处理 .btn / .chip / .module-card；
 *  - HUD：监听 .hud-v 文本节点变化，比较数值显示 ▲/▼ 徽标与高亮；
 *  - 呼吸灯：观察 #btn-play 文本，暂停态加 .ux-paused 类触发 CSS 呼吸动画。
 * dispose() 移除所有监听与注入节点，配合 flag 可完全回滚。
 */

import { deltaDirection, type UxState } from './state';

/** 监听所有 .hud-v（HUD 数值 + 面板演示区），固定 ID 之外仍能生效。 */
const hudNodes = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.hud-v'));

export class UxEffects {
  private state: UxState;
  private rippleHandler = (e: Event) => this.onClick(e);
  private hudObserver: MutationObserver | null = null;
  private playObserver: MutationObserver | null = null;
  private prevHud = new Map<Element, string>();
  private arrowTimers = new Map<Element, number>();
  private attached = false;

  constructor(state: UxState) {
    this.state = { ...state };
  }

  /** 应用新状态：开关切换即时生效，无需重建。 */
  setState(s: UxState): void {
    this.state = { ...s };
    if (!this.attached) return;
    if (s.hudDelta) this.setupHud(); else this.teardownHud();
    if (s.pausePulse) this.setupPlay(); else this.teardownPlay();
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    document.addEventListener('click', this.rippleHandler, true);
    if (this.state.hudDelta) this.setupHud();
    if (this.state.pausePulse) this.setupPlay();
  }

  dispose(): void {
    document.removeEventListener('click', this.rippleHandler, true);
    this.teardownHud();
    this.teardownPlay();
    for (const t of this.arrowTimers.values()) window.clearTimeout(t);
    this.arrowTimers.clear();
    this.prevHud.clear();
    for (const arrow of document.querySelectorAll('.ux-arrow')) arrow.remove();
    document.getElementById('btn-play')?.classList.remove('ux-paused');
    this.attached = false;
  }

  /** 点击波纹：在按钮内生成绝对定位的 span，动画结束后自清理。 */
  private onClick(e: Event): void {
    if (!this.state.ripple) return;
    if (document.body.classList.contains('reduce-motion')) return;
    const target = (e.target as Element | null)?.closest?.('.btn, .chip, .module-card, .btn--primary');
    if (!(target instanceof HTMLElement)) return;
    if (target.hasAttribute('disabled')) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2;
    const span = document.createElement('span');
    span.className = 'ux-ripple';
    span.style.width = span.style.height = `${size}px`;
    span.style.left = `${(e as MouseEvent).clientX - rect.left - size / 2}px`;
    span.style.top = `${(e as MouseEvent).clientY - rect.top - size / 2}px`;
    // 保证按钮为定位上下文，且不影响原布局
    const prevPos = target.style.position;
    if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
    target.append(span);
    span.addEventListener('animationend', () => {
      span.remove();
      target.style.position = prevPos;
    }, { once: true });
  }

  /** HUD 增减箭头：比较文本数值，插入 ▲/▼ 并短暂高亮。 */
  private setupHud(): void {
    if (this.hudObserver) return;
    const nodes = hudNodes();
    for (const n of nodes) this.prevHud.set(n, n.textContent ?? '');
    this.hudObserver = new MutationObserver((mutations) => {
      if (document.body.classList.contains('reduce-motion')) return;
      for (const m of mutations) {
        const node = m.target as HTMLElement;
        const before = this.prevHud.get(node) ?? '';
        const after = node.textContent ?? '';
        const dir = deltaDirection(before, after);
        if (dir !== 0) this.flashArrow(node, dir);
        this.prevHud.set(node, after);
      }
    });
    for (const n of nodes) {
      this.hudObserver.observe(n, { childList: true, characterData: true, subtree: true });
    }
  }

  private flashArrow(node: HTMLElement, dir: 1 | -1): void {
    const cls = dir > 0 ? 'ux-up' : 'ux-down';
    // 高频刷新节流：同一节点 900ms 内已有箭头时不重复闪烁
    if (this.arrowTimers.has(node)) return;
    node.parentElement?.querySelector('.ux-arrow')?.remove();
    node.classList.remove('ux-flash-up', 'ux-flash-down');
    // 强制重排以重启动画
    void node.offsetWidth;
    node.classList.add(dir > 0 ? 'ux-flash-up' : 'ux-flash-down');
    const arrow = document.createElement('span');
    arrow.className = `ux-arrow ${cls}`;
    arrow.textContent = dir > 0 ? '▲' : '▼';
    node.parentElement?.append(arrow);
    this.arrowTimers.set(node, window.setTimeout(() => {
      arrow.remove();
      node.classList.remove('ux-flash-up', 'ux-flash-down');
      this.arrowTimers.delete(node);
    }, 900));
  }

  private teardownHud(): void {
    this.hudObserver?.disconnect();
    this.hudObserver = null;
    this.prevHud.clear();
    for (const t of this.arrowTimers.values()) window.clearTimeout(t);
    this.arrowTimers.clear();
    for (const arrow of document.querySelectorAll('.ux-arrow')) arrow.remove();
    for (const n of document.querySelectorAll('.ux-flash-up, .ux-flash-down')) {
      n.classList.remove('ux-flash-up', 'ux-flash-down');
    }
  }

  /** 暂停呼吸灯：观察播放按钮文本，暂停态（含"继续/播放"字样）加类。 */
  private setupPlay(): void {
    if (this.playObserver) return;
    const btn = document.getElementById('btn-play');
    if (!btn) return;
    const sync = () => {
      const text = btn.textContent ?? '';
      const paused = /播放|继续|▶/.test(text);
      btn.classList.toggle('ux-paused', paused);
    };
    sync();
    this.playObserver = new MutationObserver(sync);
    this.playObserver.observe(btn, { childList: true, characterData: true, subtree: true });
  }

  private teardownPlay(): void {
    this.playObserver?.disconnect();
    this.playObserver = null;
    document.getElementById('btn-play')?.classList.remove('ux-paused');
  }
}
