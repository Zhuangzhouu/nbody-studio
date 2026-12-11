import { describe, it, expect } from 'vitest';
import { CONSTELLATIONS, starColor } from '../src/features/constellation/data';

describe('星座连线 · 数据完整性', () => {
  it('提供 51 个星座且 id 唯一', () => {
    expect(CONSTELLATIONS).toHaveLength(51);
    expect(new Set(CONSTELLATIONS.map((c) => c.id)).size).toBe(51);
  });

  it('每个星座的星点/边/提示合法', () => {
    for (const c of CONSTELLATIONS) {
      const n = c.stars.length;
      expect(n).toBeGreaterThanOrEqual(5);
      expect(c.edges.length).toBeGreaterThanOrEqual(4);
      for (const [a, b] of c.edges) {
        expect(a).toBeGreaterThanOrEqual(0);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(n);
        expect(b).toBeLessThan(n);
      }
      for (const h of c.hintStars) {
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(n);
      }
      expect(c.knowledge.length).toBeGreaterThan(10);
      expect(c.name.length).toBeGreaterThan(0);
    }
  });

  it('每个星座的连线图连通（无孤立星）', () => {
    for (const c of CONSTELLATIONS) {
      const n = c.stars.length;
      const adj = Array.from({ length: n }, () => [] as number[]);
      for (const [a, b] of c.edges) { adj[a].push(b); adj[b].push(a); }
      const seen = new Set([0]);
      const q = [0];
      while (q.length) {
        for (const nb of adj[q.shift()!]) if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
      }
      expect(seen.size, `${c.name} 应连通`).toBe(n);
    }
  });

  it('星点坐标在画布归一化范围内', () => {
    for (const c of CONSTELLATIONS) {
      for (const [x, y] of c.stars) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(1);
      }
    }
  });

  it('光谱色映射覆盖 OBAFGKM', () => {
    for (const t of ['O', 'B', 'A', 'F', 'G', 'K', 'M']) {
      expect(starColor(t)).toMatch(/^#/);
    }
    expect(starColor('?')).toMatch(/^#/); // 未知类型回退
  });
});
