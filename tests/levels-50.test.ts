import { describe, it, expect } from 'vitest';
import { LEVELS } from '../src/features/slingshot/levels';
import { simulate } from '../src/features/slingshot/sim';
import { DOCK_LEVELS } from '../src/features/docking/sim';
import { LANDER_LEVELS, runAutoLevel } from '../src/features/lunar-lander/sim';
import { DEFENSE_STAGES, createStageState } from '../src/features/meteor-defense/sim';
import { CONSTELLATIONS } from '../src/features/constellation/data';
import { VOYAGE_CONFIG, createVoyage } from '../src/features/rogue-voyage/sim';
import { milestoneScore, milestoneLevel, milestoneRemain } from '../src/features/warp-runner/sim';

describe('50 关扩充 · 结构完整性', () => {
  it('五个关卡游戏均达到 50 关', () => {
    expect(LEVELS).toHaveLength(50);
    expect(DOCK_LEVELS).toHaveLength(50);
    expect(LANDER_LEVELS).toHaveLength(50);
    expect(DEFENSE_STAGES).toHaveLength(50);
    expect(CONSTELLATIONS.length).toBeGreaterThanOrEqual(50);
  });

  it('引力弹弓每个生成关都有参数扫描可通关解', () => {
    for (const lv of LEVELS.slice(11)) {
      let wins = 0;
      const [a0, a1] = lv.angleRange, [s0, s1] = lv.speedRange;
      for (let a = a0; a <= a1 && wins === 0; a += 3) {
        for (let s = s0; s <= s1; s += 0.4) {
          if (simulate(lv, a, s).status === 'win') { wins++; break; }
        }
      }
      expect(wins, `${lv.name} 应可通关`).toBeGreaterThan(0);
    }
  });

  it('着陆器所有关卡自动驾驶可软着陆', () => {
    for (let i = 0; i < LANDER_LEVELS.length; i++) {
      expect(runAutoLevel(i).final.status, `着陆器第 ${i + 1} 关`).toBe('landed');
    }
  });

  it('陨石 50 阶段参数合法', () => {
    for (let i = 0; i < DEFENSE_STAGES.length; i++) {
      const st = DEFENSE_STAGES[i];
      expect(st.waves).toBeGreaterThanOrEqual(3);
      expect(st.lives).toBeGreaterThanOrEqual(3);
      expect(st.planetR).toBeGreaterThan(0);
      expect(st.speedMul).toBeGreaterThan(0);
      expect(createStageState(i).stage).toBe(i);
    }
  });

  it('星座 50+ 数据自洽（索引/坐标/连通）', () => {
    for (const c of CONSTELLATIONS) {
      const n = c.stars.length;
      for (const [a, b] of c.edges) { expect(a).toBeLessThan(n); expect(b).toBeLessThan(n); }
      for (const [x, y] of c.stars) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1); }
      const adj = Array.from({ length: n }, () => [] as number[]);
      for (const [a, b] of c.edges) { adj[a].push(b); adj[b].push(a); }
      const seen = new Set([0]), q = [0];
      while (q.length) for (const nb of adj[q.shift()!]) if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
      expect(seen.size, `${c.name} 连通`).toBe(n);
    }
  });

  it('深空远征 50 层且初始状态合法', () => {
    expect(VOYAGE_CONFIG.layers).toBe(50);
    const s = createVoyage();
    expect(s.layer).toBe(0);
    expect(s.resources.fuel).toBeGreaterThan(0);
  });

  it('曲速穿行 50 里程碑目标分单调递增', () => {
    expect(milestoneScore(0)).toBeGreaterThan(0);
    for (let i = 1; i < 50; i++) expect(milestoneScore(i)).toBeGreaterThan(milestoneScore(i - 1));
    expect(milestoneLevel(0)).toBe(0);
    expect(milestoneLevel(1e9)).toBe(49);
    expect(milestoneRemain(1e9)).toBe(0);
  });
});
