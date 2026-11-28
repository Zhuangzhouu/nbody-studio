import { describe, expect, it } from 'vitest';
import {
  buildEvolutionTimeline,
  fmtMyrShort,
  hrToView,
  phaseAt,
  phaseProgress,
} from '../src/core/evolution-timeline';
import { PRESETS, presetById, singleStarConfig } from '../src/core/presets';
import { mainSequenceLifespan, SPECTRAL_TABLE } from '../src/core/stellar';
import { World } from '../src/core/world';

describe('恒星演化时间轴 · 完整阶段谱系', () => {
  it('低质量恒星（<0.8 M☉）永驻主序', () => {
    const m = buildEvolutionTimeline(0.5);
    expect(m.stable).toBe(true);
    expect(m.remnant).toBeNull();
    expect(m.phases).toHaveLength(1);
    expect(m.phases[0].key).toBe('stable');
    expect(Number.isFinite(m.totalMyr)).toBe(false);
    expect(m.hrPoints).toHaveLength(0);
  });

  it('1 M☉ 太阳：8 个阶段，含 RGB / HB / AGB / 行星状星云 → 白矮星', () => {
    const m = buildEvolutionTimeline(1);
    expect(m.stable).toBe(false);
    expect(m.spectral).toBe('G');
    expect(m.spectralLabel).toContain('G 型');
    expect(m.tempK).toBe(5800);
    expect(m.remnant).toBe('whiteDwarf');
    const keys = m.phases.map((p) => p.key);
    expect(keys).toEqual([
      'protostar', 'ms', 'subgiant', 'rgb', 'hb', 'agb', 'pnebula', 'remnant',
    ]);
    expect(keys.length).toBeGreaterThanOrEqual(8);
  });

  it('HR 轨迹：RGB 冷而亮，HB 热而暗，AGB 更亮；折返可见', () => {
    const m = buildEvolutionTimeline(1);
    const rgb = m.phases.find((p) => p.key === 'rgb')!;
    const hb = m.phases.find((p) => p.key === 'hb')!;
    const agb = m.phases.find((p) => p.key === 'agb')!;
    expect(rgb.tempK).toBeLessThan(hb.tempK);       // RGB 更冷
    expect(hb.luminosity).toBeLessThan(rgb.luminosity); // HB 更暗
    expect(agb.luminosity).toBeGreaterThan(rgb.luminosity); // AGB 更亮
    // HR 坐标：HB 比 RGB 更靠左（更热）
    const hpV = hrToView(Math.log10(hb.tempK), Math.log10(hb.luminosity));
    const rgbV = hrToView(Math.log10(rgb.tempK), Math.log10(rgb.luminosity));
    expect(hpV.x).toBeLessThan(rgbV.x);
  });

  it('10 M☉：红超巨星 → 蓝回圈 → 超新星 → 中子星（蓝回圈温度大幅回升）', () => {
    const m = buildEvolutionTimeline(10);
    expect(m.remnant).toBe('neutronStar');
    const keys = m.phases.map((p) => p.key);
    expect(keys).toEqual(['protostar', 'ms', 'rsg', 'blueLoop', 'supernova', 'remnant']);
    const rsg = m.phases.find((p) => p.key === 'rsg')!;
    const loop = m.phases.find((p) => p.key === 'blueLoop')!;
    expect(loop.blueLoop).toBe(true);
    expect(loop.spectral).toBe('B');
    expect(loop.tempK).toBeGreaterThan(rsg.tempK * 4); // 3500 K → 18000 K
    expect(loop.color).not.toBe(rsg.color);
    expect(m.hrPoints.length).toBe(m.phases.length);
  });

  it('30 M☉：蓝回圈 + 沃尔夫-拉叶 → 黑洞', () => {
    const m = buildEvolutionTimeline(30);
    expect(m.remnant).toBe('blackHole');
    expect(m.spectral).toBe('O');
    const keys = m.phases.map((p) => p.key);
    expect(keys).toEqual(['protostar', 'ms', 'rsg', 'blueLoop', 'wolfRayet', 'supernova', 'remnant']);
    expect(m.phases.some((p) => p.blueLoop)).toBe(true);
    const sup = m.phases.find((p) => p.key === 'supernova')!;
    expect(sup.luminosity).toBeGreaterThan(1e6);
  });

  it('相位首尾相接、时长来自 tMS 比例', () => {
    const m = buildEvolutionTimeline(2);
    const tMs = mainSequenceLifespan(2);
    const ms = m.phases.find((p) => p.key === 'ms')!;
    expect(ms.endMyr - ms.startMyr).toBeCloseTo(tMs, 6);
    for (let i = 1; i < m.phases.length; i++) {
      if (!Number.isFinite(m.phases[i].endMyr)) continue;
      expect(m.phases[i].startMyr).toBeCloseTo(m.phases[i - 1].endMyr, 6);
    }
  });

  it('相位查找与进度映射', () => {
    const m = buildEvolutionTimeline(1);
    expect(phaseAt(m, 0).key).toBe('protostar');
    expect(phaseAt(m, m.phases[1].endMyr + 1).key).toBe('subgiant');
    expect(phaseAt(m, m.totalMyr * 2).key).toBe('remnant');
    expect(phaseProgress(m.phases[1], (m.phases[1].startMyr + m.phases[1].endMyr) / 2)).toBeCloseTo(0.5, 6);
    expect(phaseProgress(buildEvolutionTimeline(0.5).phases[0], 1e6)).toBe(0);
  });

  it('光谱表真源：每个相位光谱型都能在 SPECTRAL_TABLE 找到（O/B/A/F/G/K/M）', () => {
    const types = new Set(SPECTRAL_TABLE.map((b) => b.type));
    for (const mass of [0.5, 1, 5, 10, 30]) {
      for (const p of buildEvolutionTimeline(mass).phases) {
        // M 可显式指定（RGB/AGB），遗骸用 WD/NS/BH 专属标签，都不在自动推导表里
        if (p.spectral === 'M' || ['WD', 'NS', 'BH'].includes(p.spectral)) continue;
        expect(types.has(p.spectral as never)).toBe(true);
      }
    }
  });

  it('HR 坐标归一化在 [0,1]', () => {
    for (const [lt, ll] of [[4.5, 8], [3.4, -2], [3.8, 1]] as Array<[number, number]>) {
      const v = hrToView(lt, ll);
      expect(v.x).toBeGreaterThanOrEqual(0);
      expect(v.x).toBeLessThanOrEqual(1);
      expect(v.y).toBeGreaterThanOrEqual(0);
      expect(v.y).toBeLessThanOrEqual(1);
    }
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
    const cfg = presetById('pythagorean')!.build();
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

  it('全部预设均可构建，恒星类预设带 stellar', () => {
    for (const p of PRESETS) expect(p.build().bodies!.length).toBeGreaterThan(0);
    for (const id of ['solar-system', 'supernova-rain', 'wd-binary', 'single-star-evolution']) {
      expect(presetById(id)!.build().stellar).toBeDefined();
    }
  });

  it('新增二体/三体预设：6 个新场景均可构建且体数正确', () => {
    const cases: Array<[string, number, 2 | 3]> = [
      ['binary-circular', 2, 2],
      ['binary-elliptic', 2, 2],
      ['binary-collision', 2, 2],
      ['euler-collinear', 3, 2],
      ['butterfly', 3, 2],
      ['lagrange-3d', 3, 3],
    ];
    for (const [id, count, dim] of cases) {
      const p = presetById(id);
      expect(p, `预设 ${id} 应存在`).toBeDefined();
      const cfg = p!.build();
      expect(cfg.bodies, id).toHaveLength(count);
      expect(cfg.dimensions, id).toBe(dim);
    }
    expect(PRESETS.length).toBeGreaterThanOrEqual(18);
  });

  it('双星圆轨道：质心为零、速度满足 v=sqrt(Gm/2d)', () => {
    const cfg = presetById('binary-circular')!.build();
    const [a, b] = cfg.bodies!;
    expect(a.x + b.x).toBe(0);
    expect(a.vy + b.vy).toBe(0);
    expect(Math.abs(a.vy)).toBeCloseTo(Math.sqrt(2 / 12), 9);
  });

  it('Butterfly I 三体：动量守恒（质心速度为零）', () => {
    const cfg = presetById('butterfly')!.build();
    const px = cfg.bodies!.reduce((s, b) => s + b.mass * b.vx, 0);
    const py = cfg.bodies!.reduce((s, b) => s + b.mass * b.vy, 0);
    expect(Math.abs(px)).toBeLessThan(1e-9);
    expect(Math.abs(py)).toBeLessThan(1e-9);
  });

  it('Butterfly I 三体数值稳定：dt=0.0005 下 2000 步不飞散', () => {
    const cfg = presetById('butterfly')!.build();
    const w = new World(cfg);
    const r0 = Math.hypot(cfg.bodies![0].x, cfg.bodies![0].y);
    for (let s = 0; s < 2000; s++) w.step();
    const b = w.bodies;
    let maxR = 0;
    for (let i = 0; i < b.n; i++) maxR = Math.max(maxR, Math.hypot(b.x[i], b.y[i]));
    expect(b.n).toBe(3);
    expect(maxR / r0).toBeLessThan(3);
    expect(Number.isFinite(maxR)).toBe(true);
  });

  it('单体演化配置：一颗恒星、dt 使生命线约 400 步走完', () => {
    const cfg = singleStarConfig(10);
    expect(cfg.bodies).toHaveLength(1);
    expect(cfg.bodies![0].mass).toBe(10);
    expect(cfg.stellar?.timeUnit).toBe(1);
    expect(mainSequenceLifespan(10) / cfg.physics.dt).toBeCloseTo(400, 5);
    // 颜色/大小变化的根因：必须启用恒星光谱配色，渲染层才会读取 starTypes
    expect(cfg.view.colorMode).toBe('stellar');
  });

  it('演化时 starType 真正变化（颜色/大小随之改变的前提）', () => {
    const cfg = singleStarConfig(15);
    const w = new World(cfg);
    const seen = new Set<string>([w.bodies.starAt(0)]);
    for (let i = 0; i < 600; i++) {
      w.step();
      seen.add(w.bodies.starAt(0));
    }
    expect(seen.has('supergiant')).toBe(true);
    expect(seen.has('neutronStar')).toBe(true);
    expect(w.stellarEvents.length).toBeGreaterThan(0);
  });
});
