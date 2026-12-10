/**
 * 游戏厅统一状态（跨游戏成长）：读取各游戏成绩、成就判定、段位、每日挑战种子。
 * 纯函数为主，便于独立测试；storage 可注入以便测试。
 */

export interface GameRecord {
  id: string;
  name: string;
  icon: string;
  storageKey: string;
  parse: (raw: string | null) => number;
  unit: string;
  /** 星级记录按每星折算积分，避免 0–9 拉低总分 */
  stars?: boolean;
}

function parseNumber(raw: string | null): number {
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function parseStars(raw: string | null): number {
  if (!raw) return 0;
  try {
    const a = JSON.parse(raw);
    if (Array.isArray(a)) return a.reduce((s: number, v: unknown) => s + (Number(v) || 0), 0);
  } catch { /* 忽略 */ }
  return 0;
}

export const GAME_RECORDS: readonly GameRecord[] = [
  { id: 'slingshot', name: '引力弹弓', icon: '🎯', storageKey: 'nbody.slingshot.best', parse: parseNumber, unit: '分' },
  { id: 'constellation', name: '星座连线', icon: '✧', storageKey: 'nbody.constellation.best', parse: parseNumber, unit: '分' },
  { id: 'lunar-lander', name: '月面着陆器', icon: '🚀', storageKey: 'nbody.lunar-lander.best', parse: parseNumber, unit: '分' },
  { id: 'meteor-defense', name: '陨石拦截', icon: '☄️', storageKey: 'nbody.meteor-defense.best', parse: parseNumber, unit: '分' },
  { id: 'stellar-quiz', name: '光谱速配', icon: '🌈', storageKey: 'nbody.stellar-quiz.best', parse: parseNumber, unit: '分' },
  { id: 'warp-runner', name: '曲速穿行', icon: '🛩️', storageKey: 'nbody.warp-runner.best', parse: parseNumber, unit: '分' },
  { id: 'docking', name: '轨道对接', icon: '🛰️', storageKey: 'nbody.docking.stars', parse: parseStars, unit: '★', stars: true },
  { id: 'rogue-voyage', name: '深空远征', icon: '🛸', storageKey: 'nbody.rogue-voyage.best', parse: parseNumber, unit: '分' },
];

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
  check: (scores: Record<string, number>) => boolean;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-flight', name: '初次启航', desc: '在任意游戏留下第一条成绩', icon: '🚀',
    check: (s) => Object.values(s).some((v) => v > 0) },
  { id: 'perfect-dock', name: '完美对接', desc: '轨道对接累计 9 星', icon: '🛰️',
    check: (s) => (s['docking'] ?? 0) >= 9 },
  { id: 'warp-ace', name: '曲速王牌', desc: '曲速穿行单局 5000 分以上', icon: '🛩️',
    check: (s) => (s['warp-runner'] ?? 0) >= 5000 },
  { id: 'voyager', name: '深空旅行者', desc: '深空远征得分 900 以上', icon: '🛸',
    check: (s) => (s['rogue-voyage'] ?? 0) >= 900 },
  { id: 'sharpshooter', name: '神射手', desc: '引力弹弓最高分 1000 以上', icon: '🎯',
    check: (s) => (s['slingshot'] ?? 0) >= 1000 },
  { id: 'star-reader', name: '观星者', desc: '光谱速配最高分 800 以上', icon: '🌈',
    check: (s) => (s['stellar-quiz'] ?? 0) >= 800 },
  { id: 'collector', name: '满载而归', desc: '三个及以上游戏有成绩', icon: '🏅',
    check: (s) => Object.values(s).filter((v) => v > 0).length >= 3 },
  { id: 'all-rounder', name: '全能飞行员', desc: '八个游戏全部有成绩', icon: '👑',
    check: (s) => Object.values(s).filter((v) => v > 0).length >= 8 },
];

/** 段位：由总积分决定 */
export const RANKS: readonly { min: number; name: string }[] = [
  { min: 0, name: '见习学员' },
  { min: 500, name: '星际航员' },
  { min: 1500, name: '深空领航员' },
  { min: 3500, name: '引力大师' },
  { min: 7000, name: '星海传奇' },
  { min: 15000, name: '宇宙琥珀' },
];

export function rankOf(totalScore: number): { name: string; index: number; nextMin: number | null } {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (totalScore >= RANKS[i].min) idx = i;
  return {
    name: RANKS[idx].name,
    index: idx,
    nextMin: idx + 1 < RANKS.length ? RANKS[idx + 1].min : null,
  };
}

/** 每日挑战 seed：本地日期 YYYYMMDD → uint32 */
export function dailySeed(d = new Date()): number {
  return Number(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`) >>> 0;
}

/** 读取全部游戏成绩（storage 可注入；无 localStorage 时返回全 0） */
export function readAllScores(storage?: Pick<Storage, 'getItem'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of GAME_RECORDS) {
    let raw: string | null = null;
    try { raw = storage ? storage.getItem(g.storageKey) : (typeof localStorage !== 'undefined' ? localStorage.getItem(g.storageKey) : null); }
    catch { raw = null; }
    out[g.id] = g.parse(raw);
  }
  return out;
}

/** 已解锁成就 id 列表 */
export function unlockedAchievements(scores: Record<string, number>): string[] {
  return ACHIEVEMENTS.filter((a) => a.check(scores)).map((a) => a.id);
}

/** 总积分：星级按每星 200 折算 */
export function totalScore(scores: Record<string, number>): number {
  return GAME_RECORDS.reduce((sum, g) => {
    const v = scores[g.id] ?? 0;
    return sum + (g.stars ? v * 200 : v);
  }, 0);
}
