import { describe, expect, it } from 'vitest';
import {
  buildEvolutionTimeline,
  fmtMyrShort,
  phaseAt,
  phaseProgress,
} from '../src/core/evolution-timeline';
import { PRESETS, presetById, singleStarConfig } from '../src/core/presets';
import { mainSequenceLifespan } from '../src/core/stellar';

describe('恒星演化时间轴模型', () => {
  it('低质量恒星（<0.8 M☉）永驻主序', () => {
    const m = buildEvolutionTimeline(0.5);
    expect(m.stable).toBe(true);
    expect(m.remnant).toBeNull();
    expect(m.phases).toHaveLength(1);
    expect(m.phases[0].key).toBe('stable');
    expect(Number.isFinite(m.totalMyr)).toBe(false);
    expect(m.phases[0].label).toBe('主序（永驻）');
  });

  it('1 M☉ 恒星：主序 → 红巨星 → 白矮星', () => {
    const m = buildEvolutionTimeline(1);
    expect(m.stable).toBe(false);
    expect(m.remnant).toBe('whiteDwarf');
    expect(m.phases.map((p) => p.key)).toEqual(['ms', 'giant']);
    const tMs = mainSequenceLifespan(1);
    expect(m.phases[0].endMyr).toBeCloseTo(tMs, 6);
    expect(m.phases[1].endMyr).toBeCloseTo(tMs * 1.1, 6);
    expect(m.totalMyr).toBeCloseTo(tMs * 1.1, 6);
  });

  it('10 M☉ 恒星：主序 → 超巨星 → 中子星', () => {
    const m = buildEvolutionTimeline(10);
    expect(m.remnant).toBe('neutronStar');
    expect(m.phases.map((p) => p.key)).toEqual(['ms', 'supergiant']);
  });

  it('30 M☉ 恒星：主序 → 超巨星 → WR → 黑洞', () => {
    const m = buildEvolutionTimeline(30);
    expect(m.remnant).toBe('blackHole');
    expect(m.phases.map((p) => p.key)).toEqual(['ms', 'supergiant', 'wolfRayet']);
    // 相位首尾相接，无空洞
    for (let i = 1; i < m.phases.length; i++) {
      expect(m.phases[i].startMyr).toBeCloseTo(m.phases[i - 1].endMyr, 6);
    }
  });

  it('相位查找与进度映射', () => {
    const m = buildEvolutionTimeline(1);
    expect(phaseAt(m, 0).key).toBe('ms');
    expect(phaseAt(m, m.phases[0].endMyr + 1).key).toBe('giant');
    expect(phaseAt(m, m.totalMyr * 2).key).toBe('giant');
    expect(phaseProgress(m.phases[0], m.phases[0].endMyr / 2)).toBeCloseTo(0.5, 6);
    expect(phaseProgress(buildEvolutionTimeline(0.5).phases[0], 1e6)).toBe(0);
  });

  it('时间格式：yr / Myr / 科学计数 / 无限', () => {
    expect(fmtMyrShort(0.0005)).toBe('500 yr');
    expect(fmtMyrShort(12.34)).toBe('12.34 Myr');
    expect(fmtMyrShort(1e6)).toContain('e');
    expect(fmtMyrShort(Infinity)).toBe('∞');
  });
});

describe('新增预设与单体演化模式', () => {
  it('毕达哥拉斯三体：3 体、质量 3:4:5、质心归零', () => {
    const p = presetById('pythagorean');
    expect(p).toBeDefined();
    const cfg = p!.build();
    expect(cfg.bodies).toHaveLength(3);
    expect(cfg.bodies!.map((b) => b.mass)).toEqual([3, 4, 5]);
    const mt = 12;
    const cx = cfg.bodies!.reduce((s, b) => s + b.mass * b.x, 0) / mt;
    const cy = cfg.bodies!.reduce((s, b) => s + b.mass * b.y, 0) / mt;
    expect(Math.abs(cx)).toBeLessThan(1e-9);
    expect(Math.abs(cy)).toBeLessThan(1e-9);
  });

  it('层级三体：内侧双星 + 远处第三星', () => {
    const cfg = presetById('hierarchical-triple')!.build();
    expect(cfg.bodies).toHaveLength(3);
    expect(cfg.bodies![2].y).toBeGreaterThan(cfg.bodies![1].x * 5);
  });

  it('全部预设均可构建，新增预设已注册', () => {
    for (const p of PRESETS) {
      const cfg = p.build();
      expect(cfg.bodies!.length).toBeGreaterThan(0);
    }
    expect(PRESETS.some((p) => p.id === 'single-star-evolution')).toBe(true);
    // 恒星演化类预设必须带 stellar 配置
    for (const id of ['solar-system', 'supernova-rain', 'wd-binary', 'single-star-evolution']) {
      expect(presetById(id)!.build().stellar).toBeDefined();
    }
  });

  it('单体演化配置：一颗恒星、质量正确、dt 使生命线约 400 步走完', () => {
    const cfg = singleStarConfig(10);
    expect(cfg.bodies).toHaveLength(1);
    expect(cfg.bodies![0].mass).toBe(10);
    expect(cfg.bodies![0].star?.type).toBe('auto');
    expect(cfg.stellar?.timeUnit).toBe(1);
    const tMs = mainSequenceLifespan(10);
    expect(tMs / cfg.physics.dt).toBeCloseTo(400, 5);
  });

  it('单体重质量封顶 dt，避免步长过大', () => {
    expect(singleStarConfig(0.5).physics.dt).toBeLessThanOrEqual(5);
    expect(singleStarConfig(60).physics.dt).toBeGreaterThanOrEqual(0.01);
  });
});
