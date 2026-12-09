import { describe, expect, it } from 'vitest';
import {
  buildEvolutionTimeline,
  metallicityFactors,
  SOLAR_METALLICITY,
} from '../src/core/evolution-timeline';
import {
  SOLAR_METALLICITY as Z_SOLAR,
  representativeMassFor,
  spectralClass,
  windMetallicityFactor,
} from '../src/core/stellar';
import { DEFAULT_STELLAR } from '../src/core/params';
import { singleStarConfig } from '../src/core/presets';
import { starLabel } from '../src/core/stellar';
import { validateConfig } from '../src/core/config/validate';
import {
  SPECIAL_STARS, SPECIAL_CATEGORIES, specialStarById, specialStarTimeline,
  specialStarEventAt, specialStarConfig, specialStarEvents, specialStarProxyLifetime,
} from '../src/core/special-stars';

describe('光谱型 bug 修复：遗骸与出生光谱', () => {
  it('60 M☉ 出生光谱是 O 型 30000 K，不是 M 型', () => {
    const m = buildEvolutionTimeline(60);
    expect(m.spectral).toBe('O');
    expect(m.tempK).toBe(30000);
    expect(m.phases[1].key).toBe('ms');
    expect(m.phases[1].spectral).toBe('O');
  });

  it('遗骸不再被错误标成 M 型光谱', () => {
    for (const [mass, want] of [[1, 'WD'], [10, 'NS'], [30, 'BH']] as Array<[number, string]>) {
      const m = buildEvolutionTimeline(mass);
      const rem = m.phases.find((p) => p.key === 'remnant')!;
      expect(rem.spectral).toBe(want);
      expect('OBAFGKM').not.toContain(rem.spectral);
    }
  });

  it('原恒星光谱跟随出生型（60 M☉ 为 O 而非硬编码 K）', () => {
    expect(buildEvolutionTimeline(60).phases[0].spectral).toBe('O');
    expect(buildEvolutionTimeline(1).phases[0].spectral).toBe('G');
  });
});

describe('金属丰度（元素比例）', () => {
  it('太阳丰度为基准，因子均为 1', () => {
    expect(SOLAR_METALLICITY).toBe(Z_SOLAR);
    expect(DEFAULT_STELLAR.metallicity).toBe(0.014);
    const f = metallicityFactors(0.014);
    expect(f.life).toBeCloseTo(1, 6);
    expect(f.temp).toBeCloseTo(1, 6);
    expect(f.wind).toBeCloseTo(1, 6);
  });

  it('高 Z：寿命缩短、表面更冷、星风更强', () => {
    const hi = metallicityFactors(0.05);
    expect(hi.life).toBeLessThan(1);
    expect(hi.temp).toBeLessThan(1);
    expect(hi.wind).toBeGreaterThan(1);
    expect(windMetallicityFactor(0.05)).toBeGreaterThan(1);
  });

  it('低 Z：寿命延长、表面更热、星风更弱', () => {
    const lo = metallicityFactors(0.0001);
    expect(lo.life).toBeGreaterThan(1);
    expect(lo.temp).toBeGreaterThan(1);
    expect(lo.wind).toBeLessThan(1);
  });

  it('金属丰度改变主序寿命与温度', () => {
    const solar = buildEvolutionTimeline(2, 0.014);
    const metalPoor = buildEvolutionTimeline(2, 0.0001);
    const metalRich = buildEvolutionTimeline(2, 0.05);
    expect(metalPoor.totalMyr).toBeGreaterThan(solar.totalMyr);
    expect(metalRich.totalMyr).toBeLessThan(solar.totalMyr);
    expect(metalPoor.tempK).toBeGreaterThan(metalRich.tempK);
  });

  it('配置校验接受并保留 metallicity，越界拒绝', () => {
    const r = validateConfig({ stellar: { metallicity: 0.02 } });
    expect(r.ok).toBe(true);
    expect(r.config!.stellar!.metallicity).toBe(0.02);
    expect(validateConfig({ stellar: { metallicity: -1 } }).ok).toBe(false);
    expect(validateConfig({ stellar: { metallicity: 2 } }).ok).toBe(false);
  });
});

describe('特殊与假想天体', () => {
  it('紫矮星存在且为紫色假想天体', () => {
    const v = specialStarById('violetDwarf');
    expect(v).toBeDefined();
    expect(v!.color).toBe('#c084fc');
    expect(v!.status).toBe('hypothetical');
    expect(v!.name).toBe('紫矮星');
  });

  it('包含真实/理论/假想三类，共 14 个', () => {
    expect(SPECIAL_STARS).toHaveLength(14);
    expect(new Set(SPECIAL_STARS.map((s) => s.status))).toEqual(
      new Set(['real', 'theoretical', 'hypothetical']),
    );
  });

  it('假想星现在有多相位演化（紫矮星 4 段），首段即天体代表色', () => {
    const v = specialStarById('violetDwarf')!;
    const m = specialStarTimeline(v);
    expect(m.phases).toHaveLength(4);
    expect(m.phases[0].color).toBe(v.color);
    expect(m.stable).toBe(false);
    expect(m.totalMyr).toBe(v.totalMyr);
    expect(m.name).toBe('紫矮星');
    expect(m.phases.some((p) => p.endMyr === Infinity)).toBe(false);
    // 相位首尾相接
    for (let i = 1; i < m.phases.length; i++) {
      expect(m.phases[i].startMyr).toBeCloseTo(m.phases[i - 1].endMyr, 6);
    }
    expect(m.hrPoints).toHaveLength(4);
  });

  it('每颗假想星都有事件、代理质量与分类', () => {
    for (const s of SPECIAL_STARS) {
      expect(s.phases.length).toBeGreaterThanOrEqual(3);
      expect(s.totalMyr).toBeGreaterThan(0);
      expect(s.proxyMass).toBeGreaterThan(0);
      expect(SPECIAL_CATEGORIES.some((c) => c.id === s.category)).toBe(true);
      expect(specialStarEventAt(s, 0)).toBe(s.phases[0].event);
      const cfg = specialStarConfig(s);
      expect(cfg).toHaveLength(1);
      expect(cfg[0].mass).toBe(s.proxyMass);
      expect(cfg[0].star?.type).toBe('auto');
    }
  });

  it('分类覆盖矮星/简并/致密/奇异四类', () => {
    expect(SPECIAL_CATEGORIES).toHaveLength(4);
    const cats = new Set(SPECIAL_STARS.map((s) => s.category));
    for (const c of SPECIAL_CATEGORIES) expect(cats.has(c.id)).toBe(true);
  });
});

describe('光谱型可选择性（F 型 bug 修复）', () => {
  it('代表质量反查覆盖 O/B/A/F/G/K，且都落在该型区间内', () => {
    for (const [type, mass] of Object.entries({ O: 20, B: 6, A: 1.75, F: 1.2, G: 0.9, K: 0.6 })) {
      expect(representativeMassFor(type)).toBe(mass);
      expect(spectralClass(mass)).toBe(type);
    }
    // M 型改为显式可选（代表质量 0.3），auto 仍不推导它
    expect(representativeMassFor('M')).toBe(0.3);
    expect(spectralClass(0.3)).toBe('brownDwarf');
    expect(representativeMassFor('planet')).toBeUndefined();
  });

  it('滑块步长 0.01 时每个光谱型都有可选值（旧版 0.5 漏掉 F）', () => {
    const vals: number[] = [];
    for (let i = 50; i <= 6000; i++) vals.push(i / 100);
    const reachable = new Set<string>(vals.map(spectralClass));
    for (const t of ['O', 'B', 'A', 'F', 'G', 'K']) {
      expect(reachable.has(t)).toBe(true);
    }
  });
});

describe('M 型红矮星可选（显式指定通道）', () => {
  it('M 型代表质量 0.3 M☉，且不再被禁用', () => {
    expect(representativeMassFor('M')).toBe(0.3);
  });

  it('buildEvolutionTimeline 显式 M：永驻、3000K、红矮星色、无遗骸', () => {
    const m = buildEvolutionTimeline(0.3, 0.014, 'M');
    expect(m.spectral).toBe('M');
    expect(m.spectralLabel).toBe('M 型红矮星');
    expect(m.stable).toBe(true);
    expect(m.remnant).toBeNull();
    expect(m.phases).toHaveLength(1);
    expect(m.phases[0].color).toBe('#ffcc6f');
    expect(m.phases[0].label).toContain('M 型红矮星');
    expect(m.totalMyr).toBe(Infinity);
  });

  it('不传显式类型时，0.3 M☉ 仍按原 auto 口径归褐矮星', () => {
    const auto = buildEvolutionTimeline(0.3);
    expect(auto.spectral).toBe('brownDwarf');
    expect(auto.phases[0].label).not.toContain('M 型');
  });

  it('单体配置显式 M 生成 star.type=M，auto 生成 type=auto', () => {
    expect(singleStarConfig(0.3, 'M').bodies![0].star!.type).toBe('M');
    expect(singleStarConfig(0.3).bodies![0].star!.type).toBe('auto');
  });

  it('starLabel 对 M 显示 M 型红矮星', () => {
    expect(starLabel('M')).toBe('M 型红矮星');
  });
});

describe('假想星演化事件与时间映射', () => {
  it('每个假想星都有完整事件时刻表，落在 [0,totalMyr]', () => {
    for (const s of SPECIAL_STARS) {
      const evs = specialStarEvents(s);
      expect(evs).toHaveLength(s.phases.length);
      expect(evs[0].t).toBeGreaterThan(0);
      expect(evs[evs.length - 1].t).toBeCloseTo(s.totalMyr, 6);
      for (const e of evs) expect(e.text).toContain(s.name);
    }
  });

  it('代理寿命为正，可把物理时间映射到假想时间轴', () => {
    for (const s of SPECIAL_STARS) {
      const life = specialStarProxyLifetime(s);
      expect(life).toBeGreaterThan(0);
      expect(Number.isFinite(life)).toBe(true);
    }
  });
});
