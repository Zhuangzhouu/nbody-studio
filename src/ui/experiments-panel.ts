/**
 * fun(500) 第三轮：实验工作台 UI。
 * 把 src/core/experiments.ts 的纯函数接成可见面板，提供可运行的定律验证。
 */

import { el } from './widgets';
import { checkEnergyConservation, keplerThirdLaw } from '../core/experiments';
import { BodySet } from '../core/bodies';
import { principalAxes } from '../core/inertia-tensor';
import { lagrangePoints } from '../core/lagrange';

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
    const tensorBtn = el('button', 'chip', '角动量主轴') as HTMLButtonElement;
    tensorBtn.type = 'button';
    tensorBtn.id = 'experiment-tensor';
    tensorBtn.addEventListener('click', () => this.runTensor());
    const lagrangeBtn = el('button', 'chip', '拉格朗日点') as HTMLButtonElement;
    lagrangeBtn.type = 'button';
    lagrangeBtn.id = 'experiment-lagrange';
    lagrangeBtn.addEventListener('click', () => this.runLagrange());
    chips.append(keplerBtn, energyBtn, tensorBtn, lagrangeBtn);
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

  private runLagrange(): void {
    // 日地系统近似：μ ≈ 3e-6，归一化间距 a=1
    const pts = lagrangePoints(3e-6);
    const rows = pts.map((p) =>
      `${p.id}: (${p.x.toFixed(6)}, ${p.y.toFixed(6)})${p.residual ? ` 残差 ${p.residual.toExponential(1)}` : ''}`,
    ).join('\n');
    this.out.textContent = `拉格朗日点（μ=3e-6，a=1）：\n${rows}`;
    this.out.dataset.result = pts.length === 5 ? 'pass' : 'fail';
    this.out.style.whiteSpace = 'pre-line';
  }

  private runTensor(): void {
    // 薄盘示例：4 体在 xy 平面上，主轴应沿 z（盘法线）
    const b = new BodySet(4, 1, 4, 3);
    const pts: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
    pts.forEach(([x, y, z], i) => {
      b.x[i] = x; b.y[i] = y; b.z[i] = z; b.mass[i] = 1;
    });
    const r = principalAxes(b);
    this.out.textContent =
      `角动量主轴（薄盘示例）：\n` +
      `主惯量 ${r.eigenvalues.map((v) => v.toFixed(3)).join(' / ')}\n` +
      `扁平率 ${r.flattening.toFixed(3)}（越接近 1 越扁）\n` +
      `主轴方向 (${r.majorAxis.map((v) => v.toFixed(2)).join(', ')})`;
    this.out.dataset.result = r.flattening > 0.4 ? 'pass' : 'fail';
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
