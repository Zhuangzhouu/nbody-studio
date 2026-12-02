import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(500) 第三轮：实验工作台与连续配色', () => {
  it('实验面板接到了 keplerThirdLaw 与 checkEnergyConservation', () => {
    const src = readFileSync(new URL('../src/ui/experiments-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain('keplerThirdLaw()');
    expect(src).toContain('checkEnergyConservation(');
    expect(src).toContain('experiment-kepler');
    expect(src).toContain('experiment-energy');
  });

  it('分析区挂载了实验面板', () => {
    const src = readFileSync(new URL('../src/ui/controls.ts', import.meta.url), 'utf8');
    expect(src).toContain('new ExperimentsPanel(body)');
  });

  it('黑体色温函数被实现且范围钳制', () => {
    const src = readFileSync(new URL('../src/core/stellar.ts', import.meta.url), 'utf8');
    expect(src).toContain('export function kelvinToRgb');
    expect(src).toContain('Math.min(40_000, Math.max(1000');
  });
});
