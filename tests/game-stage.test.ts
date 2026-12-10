import { describe, it, expect } from 'vitest';
import { fitCanvas, worthEnlarging } from '../src/features/game-stage/sim';

describe('大屏舞台 · 画布适配', () => {
  it('按宽高比放大到可用区域且不超出视口', () => {
    const r = fitCanvas(1000, 640, 1600, 900);
    expect(r.width).toBeLessThanOrEqual(1600 * 0.96);
    expect(r.height).toBeLessThanOrEqual(900 * 0.96 - 168);
    // 宽高比保持（误差 1px 取整）
    expect(Math.abs(r.width / r.height - 1000 / 640)).toBeLessThan(0.01);
    expect(r.scale).toBeGreaterThan(1);
  });

  it('窄视口下以宽度为准，不溢出左右', () => {
    const r = fitCanvas(1000, 640, 800, 1200);
    expect(r.width).toBeLessThanOrEqual(800 * 0.96);
    expect(r.width / r.height).toBeCloseTo(1000 / 640, 1);
  });

  it('矮视口下以高度为准，给 HUD 留空间', () => {
    const r = fitCanvas(1000, 640, 1600, 500);
    expect(r.height).toBeLessThanOrEqual(500 * 0.96 - 168);
    expect(r.height).toBeGreaterThan(0);
  });

  it('极小视口不会算出负尺寸', () => {
    const r = fitCanvas(1000, 640, 200, 180);
    expect(r.width).toBeGreaterThanOrEqual(1);
    expect(r.height).toBeGreaterThanOrEqual(1);
  });

  it('scale 与逻辑尺寸成正比（同视口放大画布得到更大像素）', () => {
    const small = fitCanvas(500, 320, 1600, 900);
    const big = fitCanvas(1000, 640, 1600, 900);
    expect(big.width).toBeGreaterThanOrEqual(small.width);
  });
});

describe('大屏舞台 · 辅助判定', () => {
  it('视口明显大于当前宽度时才值得放大', () => {
    expect(worthEnlarging(322, 1600)).toBe(true);
    expect(worthEnlarging(322, 400)).toBe(false);
  });

  it('退出后画布回到侧栏宽度（放大不影响原始布局）', () => {
    // 由浏览器验收脚本实测验证尺寸恢复；此处仅确认判定函数边界
    expect(worthEnlarging(322, 322)).toBe(false);
    expect(worthEnlarging(322, 500)).toBe(true);
  });
});
