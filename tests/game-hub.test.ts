import { describe, it, expect } from 'vitest';
import {
  GAME_RECORDS, ACHIEVEMENTS, RANKS, rankOf, dailySeed,
  readAllScores, unlockedAchievements, totalScore,
} from '../src/features/game-hub/state';

/** 模拟 localStorage */
function store(data: Record<string, string>): Pick<Storage, 'getItem'> {
  return { getItem: (k: string) => data[k] ?? null };
}

describe('游戏厅 · 成绩读取', () => {
  it('覆盖八个计分游戏的存储 key', () => {
    expect(GAME_RECORDS).toHaveLength(8);
    const ids = GAME_RECORDS.map((g) => g.id);
    expect(ids).toContain('warp-runner');
    expect(ids).toContain('docking');
    expect(ids).toContain('rogue-voyage');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('无数据时全部为 0', () => {
    const s = readAllScores(store({}));
    expect(Object.values(s).every((v) => v === 0)).toBe(true);
  });

  it('正确解析普通数字与星级数组', () => {
    const s = readAllScores(store({
      'nbody.warp-runner.best': '5200',
      'nbody.docking.stars': '[3,2,3,0,0]',
      'nbody.slingshot.best': 'not-a-number',
    }));
    expect(s['warp-runner']).toBe(5200);
    expect(s['docking']).toBe(8);
    expect(s['slingshot']).toBe(0);
  });

  it('非法星级数组安全降级', () => {
    const s = readAllScores(store({ 'nbody.docking.stars': '{bad json' }));
    expect(s['docking']).toBe(0);
  });
});

describe('游戏厅 · 总积分与段位', () => {
  it('星级按每星 200 折算', () => {
    const total = totalScore({ docking: 9, 'warp-runner': 100 });
    expect(total).toBe(9 * 200 + 100);
  });

  it('段位随积分递进且有上限', () => {
    expect(rankOf(0).name).toBe(RANKS[0].name);
    expect(rankOf(600).name).toBe(RANKS[1].name);
    expect(rankOf(99999).index).toBe(RANKS.length - 1);
    expect(rankOf(99999).nextMin).toBeNull();
  });

  it('下一段位差值正确', () => {
    expect(rankOf(450).nextMin).toBe(500);
    expect(rankOf(600).nextMin).toBe(1500);
  });
});

describe('游戏厅 · 成就判定', () => {
  it('空成绩不解锁任何成就', () => {
    expect(unlockedAchievements({})).toEqual([]);
  });

  it('第一条成绩解锁初航', () => {
    const u = unlockedAchievements({ 'warp-runner': 12 });
    expect(u).toContain('first-flight');
    expect(u).not.toContain('all-rounder');
  });

  it('高分成就按阈值解锁', () => {
    const u = unlockedAchievements({
      'warp-runner': 5200, 'rogue-voyage': 950, docking: 9, 'slingshot': 1200, 'stellar-quiz': 800,
    });
    expect(u).toContain('warp-ace');
    expect(u).toContain('voyager');
    expect(u).toContain('perfect-dock');
    expect(u).toContain('sharpshooter');
    expect(u).toContain('star-reader');
  });

  it('全成就需要八个游戏都有成绩', () => {
    const all = Object.fromEntries(GAME_RECORDS.map((g) => [g.id, 1]));
    expect(unlockedAchievements(all)).toContain('all-rounder');
    const seven = { ...all };
    delete seven[GAME_RECORDS[0].id];
    expect(unlockedAchievements(seven)).not.toContain('all-rounder');
  });

  it('成就定义 id 唯一', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
});

describe('游戏厅 · 每日种子', () => {
  it('同日期得到同一种子', () => {
    const d = new Date(2026, 11, 10);
    expect(dailySeed(d)).toBe(dailySeed(new Date(2026, 11, 10)));
  });

  it('不同日期种子不同且为 uint32', () => {
    const a = dailySeed(new Date(2026, 11, 10));
    const b = dailySeed(new Date(2026, 11, 11));
    expect(a).not.toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(0xffffffff);
  });
});
