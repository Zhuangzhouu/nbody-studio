/**
 * fun(500) 第四轮：公式速查面板。
 * 把 src/core/physics-formulas.ts 的 20 个纯函数接成可搜索、可计算的 UI。
 * 数据驱动：元数据描述参数名与计算函数，渲染与计算逻辑共用一套。
 */

import { el } from './widgets';
import * as F from '../core/physics-formulas';

interface FormulaDef {
  id: string;
  label: string;
  expr: string;
  params: string[];
  defaults: number[];
  compute: (args: number[]) => number;
}

const DEFS: FormulaDef[] = [
  { id: 'period', label: '开普勒周期', expr: 'T = 2π√(a³/GM)', params: ['a', 'M', 'G'], defaults: [1, 1, 1], compute: (p) => F.orbitalPeriod(p[0], p[1], p[2]) },
  { id: 'escape', label: '逃逸速度', expr: 'v = √(2GM/r)', params: ['r', 'M', 'G'], defaults: [1, 1, 1], compute: (p) => F.escapeVelocity(p[0], p[1], p[2]) },
  { id: 'schwarzschild', label: '史瓦西半径', expr: 'rs = 2GM/c²', params: ['M', 'G', 'c'], defaults: [1, 1, 1], compute: (p) => F.schwarzschildRadius(p[0], p[1], p[2]) },
  { id: 'virial', label: '维里比率', expr: '2KE/|PE|', params: ['KE', 'PE'], defaults: [1, 1], compute: (p) => F.virialRatio(p[0], p[1]) },
  { id: 'specificEnergy', label: '比轨道能', expr: 'ε = v²/2 − μ/r', params: ['r', 'v', 'μ'], defaults: [1, 1, 1], compute: (p) => F.specificOrbitalEnergy(p[0], p[1], p[2]) },
  { id: 'eccentricity', label: '偏心率', expr: 'e = |v×h|/μ − 1', params: ['rx', 'ry', 'vx', 'vy', 'μ'], defaults: [1, 0, 0, 1, 1], compute: (p) => F.eccentricity(p[0], p[1], p[2], p[3], p[4]) },
  { id: 'semiMajor', label: '半长轴', expr: 'a = 1/(2/r − v²/μ)', params: ['r', 'v', 'μ'], defaults: [1, 1, 1], compute: (p) => F.semiMajorAxis(p[0], p[1], p[2]) },
  { id: 'hill', label: '希尔半径', expr: 'r_H = a·(m/3M)^⅓', params: ['a', 'm', 'M'], defaults: [1, 0.001, 1], compute: (p) => F.hillRadius(p[0], p[1], p[2]) },
  { id: 'roche', label: '洛希极限', expr: 'd ≈ 2.44·R(ρM/ρm)^⅓', params: ['R', 'ρM', 'ρm'], defaults: [1, 1, 1], compute: (p) => F.rocheLimit(p[0], p[1], p[2]) },
  { id: 'dynTime', label: '动力学时标', expr: 't = √(R³/GM)', params: ['R', 'M', 'G'], defaults: [1, 1, 1], compute: (p) => F.dynamicalTime(p[0], p[1], p[2]) },
  { id: 'orbitalSpeed', label: '活力公式速度', expr: 'v = √(μ(2/r − 1/a))', params: ['r', 'a', 'μ'], defaults: [1, 1, 1], compute: (p) => F.orbitalSpeedAt(p[0], p[1], p[2]) },
  { id: 'binding', label: '引力束缚能', expr: 'U = −GMm/r', params: ['M', 'm', 'r', 'G'], defaults: [1, 1, 1, 1], compute: (p) => F.gravitationalBindingEnergy(p[0], p[1], p[2], p[3]) },
  { id: 'rocheLobe', label: '洛希瓣半径', expr: 'Eggleton 近似', params: ['a', 'q'], defaults: [1, 1], compute: (p) => F.rocheLobeRadius(p[0], p[1]) },
  { id: 'freeFall', label: '自由落体时标', expr: 't = √(π²r³/8GM)', params: ['r', 'M', 'G'], defaults: [1, 1, 1], compute: (p) => F.freeFallTime(p[0], p[1], p[2]) },
  { id: 'surfaceGravity', label: '表面重力', expr: 'g = GM/R²', params: ['M', 'R', 'G'], defaults: [1, 1, 1], compute: (p) => F.surfaceGravity(p[0], p[1], p[2]) },
  { id: 'density', label: '平均密度', expr: 'ρ = 3M/(4πR³)', params: ['M', 'R'], defaults: [1, 1], compute: (p) => F.densityFromMassRadius(p[0], p[1]) },
  { id: 'keplerSolver', label: '开普勒方程', expr: 'E − e·sinE = M', params: ['M', 'e'], defaults: [1, 0.1], compute: (p) => F.keplerSolver(p[0], p[1]) },
  { id: 'lorentz', label: '洛伦兹因子', expr: 'γ = 1/√(1−β²)', params: ['v', 'c'], defaults: [0.1, 1], compute: (p) => F.lorentzFactor(p[0], p[1]) },
  { id: 'beta', label: '相对速度 β', expr: 'β = v/c', params: ['v', 'c'], defaults: [0.1, 1], compute: (p) => F.relativisticBeta(p[0], p[1]) },
  { id: 'angularFreq', label: '平均运动', expr: 'n = √(GM/a³)', params: ['a', 'M', 'G'], defaults: [1, 1, 1], compute: (p) => F.angularFrequency(p[0], p[1], p[2]) },
];

export class FormulaPanel {
  readonly root: HTMLElement;
  private list: HTMLElement;
  private output: HTMLElement;
  private search: HTMLInputElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'formula-panel');
    this.root.id = 'formula-panel';

    const title = el('div', 'field-hint', `公式速查（${DEFS.length} 项）· 输入参数实时计算`);
    title.style.fontWeight = '600';
    this.root.append(title);

    this.search = el('input') as HTMLInputElement;
    this.search.type = 'text';
    this.search.id = 'formula-search';
    this.search.placeholder = '搜索公式名';
    this.search.addEventListener('input', () => this.render());
    this.root.append(this.search);

    this.list = el('div', 'formula-list');
    this.list.id = 'formula-list';
    this.output = el('div', 'field-hint', '选择一个公式查看结果。');
    this.output.id = 'formula-output';
    this.root.append(this.list, this.output);
    parent.append(this.root);
    this.render();
  }

  private render(): void {
    this.list.textContent = '';
    const q = this.search.value.trim().toLowerCase();
    let shown = 0;
    for (const def of DEFS) {
      if (q && !def.label.toLowerCase().includes(q) && !def.id.includes(q)) continue;
      shown++;
      const row = el('div', 'formula-row');
      const name = el('button', 'chip', `${def.label} · ${def.expr}`) as HTMLButtonElement;
      name.type = 'button';
      name.dataset.formula = def.id;
      name.addEventListener('click', () => this.calculate(def, inputs));
      const inputs = def.params.map((p, i) => {
        const inp = el('input') as HTMLInputElement;
        inp.type = 'number';
        inp.value = String(def.defaults[i]);
        inp.title = p;
        inp.style.width = '58px';
        inp.dataset.param = p;
        return inp;
      });
      row.append(name, ...inputs);
      this.list.append(row);
    }
    if (!shown) this.list.append(el('div', 'field-hint', '无匹配公式'));
  }

  private calculate(def: FormulaDef, inputs: HTMLInputElement[]): void {
    const args = inputs.map((i) => Number(i.value));
    const value = def.compute(args);
    this.output.textContent =
      `${def.label}：${def.expr}\n` +
      `${def.params.map((p, i) => `${p}=${args[i]}`).join(', ')}\n` +
      `结果 = ${Number.isFinite(value) ? value.toPrecision(8) : 'NaN（非法输入）'}`;
    this.output.style.whiteSpace = 'pre-line';
    this.output.dataset.formula = def.id;
  }
}
