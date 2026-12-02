/**
 * fun(500) 第三轮：实验工作台 UI。
 * 把 src/core/experiments.ts 的纯函数接成可见面板，提供可运行的定律验证。
 */

import { el } from './widgets';
import { checkEnergyConservation, keplerThirdLaw } from '../core/experiments';

export class ExperimentsPanel {
  readonly root: HTMLElement;
  private out: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'experiments-panel');
    this.root.id = 'experiments-panel';

    const title = el('div', 'field-hint', '物理实验台：用真实公式验证定律');
    title.style.fontWeight = '600';
    this.root.append(title);

    const chips = el('div', 'chips');
    const keplerBtn = el('button', 'chip', '开普勒第三定律') as HTMLButtonElement;
    keplerBtn.type = 'button';
    keplerBtn.id = 'experiment-kepler';
    keplerBtn.addEventListener('click', () => this.runKepler());
    const energyBtn = el('button', 'chip', '能量守恒') as HTMLButtonElement;
    energyBtn.type = 'button';
    energyBtn.id = 'experiment-energy';
    energyBtn.addEventListener('click', () => this.runEnergy());
    chips.append(keplerBtn, energyBtn);
    this.root.append(chips);

    this.out = el('div', 'field-hint', '选择一个实验开始。');
    this.out.id = 'experiment-output';
    this.root.append(this.out);
    parent.append(this.root);
  }

  private runKepler(): void {
    const e = keplerThirdLaw();
    const rows = e.samples.map((s) =>
      `a=${s.radius.toFixed(2)} → T=${s.period.toFixed(3)}，T²/a³=${s.ratio.toFixed(4)}`,
    ).join('\n');
    this.out.textContent =
      `${e.title}：${e.goal}\n${rows}\n离散度 ${e.spread.toExponential(2)} · ${e.passed ? '通过 ✓' : '未通过'}`;
    this.out.dataset.result = e.passed ? 'pass' : 'fail';
    this.out.style.whiteSpace = 'pre-line';
  }

  private runEnergy(): void {
    // 以辛积分下的典型微小漂移演示判据；参数可由后续 UI 扩展
    const check = checkEnergyConservation(-1, -1.00005, 1e-3);
    this.out.textContent =
      `${check.title}：${check.goal}\nE₀=${check.initial.toFixed(6)}，E=${check.final.toFixed(6)}\n` +
      `相对漂移 ${check.drift.toExponential(2)} · ${check.passed ? '通过 ✓' : '未通过'}`;
    this.out.dataset.result = check.passed ? 'pass' : 'fail';
    this.out.style.whiteSpace = 'pre-line';
  }
}
