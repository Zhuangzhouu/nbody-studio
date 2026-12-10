/**
 * 体验增强面板（第六期）：集中开关 + 实时演示。
 * 独立命名空间 uxp-*；所有开关即时生效并持久化。
 */

import { el } from '../../ui/widgets';
import { UxEffects } from './effects';
import {
  applyState, clampSpeed, DEFAULT_UX, loadState, saveState, type UxState,
} from './state';

const OPTIONS: Array<{ key: keyof Pick<UxState, 'ripple' | 'hudDelta' | 'pausePulse' | 'reduceMotion'>; label: string; hint: string }> = [
  { key: 'ripple', label: '按钮点击波纹', hint: 'AI8 · 点按钮时水波扩散反馈' },
  { key: 'hudDelta', label: 'HUD 变化箭头', hint: 'AK9/10 · 数值增减闪 ▲▼ 并高亮' },
  { key: 'pausePulse', label: '暂停呼吸灯', hint: 'AL32 · 暂停时播放键柔和呼吸' },
  { key: 'reduceMotion', label: '减少动效', hint: 'AL59 · 关闭装饰动画与波纹' },
];

export class UxPolishPanel {
  readonly root: HTMLElement;
  private state: UxState;
  private effects: UxEffects;
  private toggles = new Map<string, HTMLInputElement>();
  private speedInput!: HTMLInputElement;
  private speedVal!: HTMLElement;
  private statusEl!: HTMLElement;

  constructor(parent: HTMLElement) {
    this.state = loadState();
    this.effects = new UxEffects(this.state);
    this.root = el('div', 'uxp-panel');
    this.root.id = 'ux-polish-panel';
    parent.append(this.root);
    this.render();
    this.commit();
    this.effects.attach();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /** 销毁时移除所有 DOM 监听（配合 flag 回滚）。 */
  dispose(): void { this.effects.dispose(); }

  private render(): void {
    this.root.append(el('div', 'bh-head', '✦ 体验增强 · 看得见的交互反馈'));
    this.root.append(el('div', 'uxp-hint', '对应「增强用户体验」提示词：按钮反馈 / 数值可读 / 动效手感。开关即时生效并自动保存。'));

    const list = el('div', 'uxp-list');
    for (const opt of OPTIONS) {
      const row = el('label', 'uxp-row');
      const input = el('input') as HTMLInputElement;
      input.type = 'checkbox';
      input.checked = this.state[opt.key];
      input.id = `uxp-${opt.key}`;
      input.addEventListener('change', () => {
        this.state[opt.key] = input.checked;
        if (opt.key === 'reduceMotion' && input.checked) {
          // 减少动效开启时同步关掉装饰性效果，符合无障碍预期
          this.state.ripple = false;
          this.state.hudDelta = false;
          this.toggles.get('ripple')!.checked = false;
          this.toggles.get('hudDelta')!.checked = false;
        }
        this.commit();
      });
      this.toggles.set(opt.key, input);
      const text = el('span', 'uxp-row-text');
      text.append(el('span', 'uxp-row-label', opt.label), el('span', 'uxp-row-hint', opt.hint));
      row.append(input, text);
      list.append(row);
    }
    this.root.append(list);

    const speedRow = el('label', 'uxp-speed');
    this.speedInput = el('input') as HTMLInputElement;
    this.speedInput.type = 'range';
    this.speedInput.min = '0.25'; this.speedInput.max = '2';
    this.speedInput.step = '0.05';
    this.speedInput.value = String(this.state.motionSpeed);
    this.speedInput.id = 'uxp-speed';
    this.speedVal = el('span', 'uxp-row-label', `${this.state.motionSpeed.toFixed(2)}×`);
    this.speedInput.addEventListener('input', () => {
      this.state.motionSpeed = clampSpeed(Number(this.speedInput.value));
      this.speedVal.textContent = `${this.state.motionSpeed.toFixed(2)}×`;
      this.commit();
    });
    const speedText = el('span', 'uxp-row-text');
    speedText.append(el('span', 'uxp-row-label', '动效速度'), el('span', 'uxp-row-hint', 'AL60 · 统一缩放过渡/呼吸/波纹时长'));
    speedRow.append(this.speedInput, speedText, this.speedVal);
    this.root.append(speedRow);

    // 实时演示区
    const demo = el('div', 'uxp-demo');
    demo.id = 'uxp-demo';
    const demoBtn = el('button', 'chip', '点我试试波纹') as HTMLButtonElement;
    demoBtn.type = 'button';
    demoBtn.id = 'uxp-demo-btn';
    const demoNum = el('span', 'hud-v', '1000') as HTMLElement;
    demoNum.id = 'uxp-demo-num';
    const bump = el('button', 'chip', '数值 +42') as HTMLButtonElement;
    bump.type = 'button'; bump.id = 'uxp-demo-bump';
    let n = 1000;
    bump.addEventListener('click', () => { n += 42; demoNum.textContent = String(n); });
    const demoItem = el('div', 'hud-item');
    demoItem.append(el('span', 'hud-k', '演示数值'), demoNum);
    demo.append(demoBtn, demoItem, bump);
    this.root.append(demo);

    const actions = el('div', 'chips');
    const reset = el('button', 'chip', '↺ 恢复默认') as HTMLButtonElement;
    reset.type = 'button'; reset.id = 'uxp-reset';
    reset.addEventListener('click', () => { this.state = { ...DEFAULT_UX }; this.syncInputs(); this.commit(); });
    actions.append(reset);
    this.root.append(actions);

    this.statusEl = el('div', 'bh-stat', '');
    this.statusEl.id = 'uxp-status';
    this.root.append(this.statusEl);
  }

  private syncInputs(): void {
    for (const [key, input] of this.toggles) input.checked = this.state[key as keyof UxState] as boolean;
    this.speedInput.value = String(this.state.motionSpeed);
    this.speedVal.textContent = `${this.state.motionSpeed.toFixed(2)}×`;
  }

  private commit(): void {
    applyState(this.state);
    saveState(this.state);
    this.effects.setState(this.state);
    const on = (k: keyof UxState) => this.state[k] ? '开' : '关';
    this.statusEl.textContent =
      `波纹 ${on('ripple')} · 变化箭头 ${on('hudDelta')} · 呼吸灯 ${on('pausePulse')} · 减少动效 ${on('reduceMotion')} · 速度 ${this.state.motionSpeed.toFixed(2)}×`;
  }
}
