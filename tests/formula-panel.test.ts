import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(500) 第四轮：公式速查面板', () => {
  it('接入全部 20 个物理公式', () => {
    const src = readFileSync(new URL('../src/ui/formula-panel.ts', import.meta.url), 'utf8');
    const defs = [...src.matchAll(/\{ id: '[^']+', label:/g)].length;
    expect(defs).toBe(20);
  });

  it('公式面板挂到分析区', () => {
    const src = readFileSync(new URL('../src/ui/controls.ts', import.meta.url), 'utf8');
    expect(src).toContain('new FormulaPanel(body)');
  });

  it('复用 physics-formulas 而非重写公式', () => {
    const src = readFileSync(new URL('../src/ui/formula-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain("import * as F from '../core/physics-formulas'");
    expect(src).toContain('F.orbitalPeriod(');
    expect(src).toContain('F.keplerSolver(');
  });
});

describe('fun(250) 新增纯函数', () => {
  it('实验面板接入张量与拉格朗日点', () => {
    const src = readFileSync(new URL('../src/ui/experiments-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain('experiment-tensor');
    expect(src).toContain('experiment-lagrange');
    expect(src).toContain('principalAxes(');
    expect(src).toContain('lagrangePoints(');
  });

  it('张量模块提供主轴与扁平率', () => {
    const src = readFileSync(new URL('../src/core/inertia-tensor.ts', import.meta.url), 'utf8');
    expect(src).toContain('export function principalAxes');
    expect(src).toContain('flattening');
    expect(src).toContain('symmetricEigenvalues');
  });

  it('拉格朗日模块提供五点求解', () => {
    const src = readFileSync(new URL('../src/core/lagrange.ts', import.meta.url), 'utf8');
    expect(src).toContain("'L1' | 'L2' | 'L3' | 'L4' | 'L5'");
    expect(src).toContain('export function lagrangePoints');
  });
});
