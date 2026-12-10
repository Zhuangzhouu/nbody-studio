import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { STAR_ROUTE_ENABLED, ATTRIBUTION } from '../src/features/star-route/feature-flag';
import { DESTINATIONS, byId } from '../src/features/star-route/catalog';
import { planRoute, leaderboard, formatLy } from '../src/features/star-route/planner';

describe('星途导航（二创功能）', () => {
  it('默认开启且署名完整', () => {
    expect(STAR_ROUTE_ENABLED).toBe(true);
    expect(ATTRIBUTION.author).toBe('空格行进中');
    expect(ATTRIBUTION.originalUrl).toBe('https://www.starroutex.com/');
    expect(ATTRIBUTION.derivative).toContain('二创');
  });

  it('功能完全独立于核心，开关可控', () => {
    const flag = readFileSync(new URL('../src/features/star-route/feature-flag.ts', import.meta.url), 'utf8');
    expect(flag).toContain('STAR_ROUTE_ENABLED');
    expect(flag).toContain('回滚方式');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('import { STAR_ROUTE_ENABLED }');
    expect(app).toContain('await import(\'../features/star-route/panel\')');
  });

  it('天体目录覆盖 11 类且距离可查', () => {
    expect(DESTINATIONS.length).toBeGreaterThan(30);
    const cats = new Set(DESTINATIONS.map((d) => d.category));
    expect(cats.size).toBe(11);
    expect(byId('earth')?.ly).toBe(0);
    expect(byId('alpha-cen')?.ly).toBeCloseTo(4.37, 2);
  });

  it('航线规划返回距离与航行时间', () => {
    const r = planRoute('earth', 'alpha-cen', 1000);
    expect(r).not.toBeNull();
    expect(r!.ly).toBeGreaterThan(4);
    expect(r!.speech).toContain('半人马座');
    expect(r!.speech).toContain('曲速');
    expect(planRoute('earth', 'earth')).toBeNull();
  });

  it('扫星榜按距离排序，格式正确', () => {
    const top = leaderboard(DESTINATIONS, 3);
    expect(top[0].id).toBe('earth');
    expect(top[1].ly).toBeLessThanOrEqual(top[2].ly);
    expect(formatLy(2.5)).toContain('光年');
    expect(formatLy(2.537e6)).toContain('百万光年');
  });

  it('署名横幅在 UI 中置顶且不可移除', () => {
    const src = readFileSync(new URL('../src/features/star-route/panel.ts', import.meta.url), 'utf8');
    expect(src).toContain('sr-attribution');
    expect(src).toContain('ATTRIBUTION.author');
    expect(src).toContain('ATTRIBUTION.originalUrl');
    // 横幅在 render 的第一步就 append
    expect(src.indexOf('sr-attribution')).toBeLessThan(src.indexOf('sr-head'));
  });
});
