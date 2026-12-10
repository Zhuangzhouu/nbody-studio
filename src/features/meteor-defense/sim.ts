/**
 * 陨石拦截核心：确定性（seeded）波次生成 + 脉冲拦截 + 行星碰撞 + 连击计分。
 * 纯函数/类，零 DOM 依赖。世界为 1000×620 画布，行星在中心。
 */

export interface Meteor {
  id: number;
  x: number; y: number;
  vx: number; vy: number;
  r: number;
  spin: number;
}

export interface GameState {
  meteors: Meteor[];
  planetR: number;
  cx: number; cy: number;
  lives: number;
  score: number;
  combo: number;
  bestCombo: number;
  wave: number;
  cleared: number;
  status: 'ready' | 'playing' | 'gameover';
  nextId: number;
}

/** 确定性 PRNG（mulberry32），保证同 seed 同波次，可测试。 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createState(): GameState {
  return {
    meteors: [], planetR: 46, cx: 500, cy: 310,
    lives: 5, score: 0, combo: 0, bestCombo: 0,
    wave: 0, cleared: 0, status: 'ready', nextId: 1,
  };
}

/** 生成第 wave 波（wave 从 1 起）：数量与速度随波次递增。 */
export function spawnWave(s: GameState, seed: number): GameState {
  const rng = makeRng(seed + s.wave * 7919);
  const count = 4 + s.wave * 2;
  const speed = 26 + s.wave * 3;
  const meteors: Meteor[] = [];
  let id = s.nextId;
  for (let i = 0; i < count; i++) {
    // 从画布边缘外生成，朝中心附近飞
    const edge = Math.floor(rng() * 4);
    let x = 0, y = 0;
    if (edge === 0) { x = rng() * 1000; y = -20; }
    else if (edge === 1) { x = rng() * 1000; y = 640; }
    else if (edge === 2) { x = -20; y = rng() * 620; }
    else { x = 1020; y = rng() * 620; }
    const jitterX = (rng() - 0.5) * 120;
    const jitterY = (rng() - 0.5) * 120;
    const dx = s.cx + jitterX - x, dy = s.cy + jitterY - y;
    const d = Math.hypot(dx, dy) || 1;
    const sp = speed * (0.8 + rng() * 0.5);
    meteors.push({
      id: id++, x, y,
      vx: dx / d * sp, vy: dy / d * sp,
      r: 7 + rng() * 10,
      spin: (rng() - 0.5) * 3,
    });
  }
  return { ...s, meteors, nextId: id, wave: s.wave + 1, status: 'playing' };
}

/**
 * 推进一帧：陨石移动；撞击行星扣命并中断连击；飞出边界移除。
 * 返回 { state, hitPlanet, escaped } 供 UI 触发特效。
 */
export function step(
  s: GameState,
  dt: number,
): { state: GameState; hitPlanet: number; escaped: number } {
  if (s.status !== 'playing') return { state: s, hitPlanet: 0, escaped: 0 };
  const keep: Meteor[] = [];
  let hit = 0, escaped = 0, lives = s.lives;
  for (const m of s.meteors) {
    const x = m.x + m.vx * dt, y = m.y + m.vy * dt;
    if (Math.hypot(x - s.cx, y - s.cy) <= s.planetR + m.r) {
      hit++; lives--; continue;
    }
    if (x < -60 || x > 1060 || y < -60 || y > 680) { escaped++; continue; }
    keep.push({ ...m, x, y });
  }
  let combo = s.combo;
  if (hit > 0) combo = 0;
  const status = lives <= 0 ? 'gameover' : s.status;
  return {
    state: { ...s, meteors: keep, lives, combo, status },
    hitPlanet: hit,
    escaped,
  };
}

/**
 * 发射拦截脉冲：摧毁半径内所有陨石，返回 { state, destroyed, gained }。
 * 连击递增，得分 = 基础分 × 连击系数；有冷却由 UI 控制。
 */
export function firePulse(
  s: GameState,
  px: number,
  py: number,
  radius = 70,
): { state: GameState; destroyed: number; gained: number } {
  if (s.status !== 'playing') return { state: s, destroyed: 0, gained: 0 };
  const keep: Meteor[] = [];
  let destroyed = 0;
  for (const m of s.meteors) {
    if (Math.hypot(m.x - px, m.y - py) <= radius + m.r) destroyed++;
    else keep.push(m);
  }
  if (destroyed === 0) return { state: s, destroyed: 0, gained: 0 };
  const combo = s.combo + destroyed;
  const bestCombo = Math.max(s.bestCombo, combo);
  const gained = destroyed * 100 + (combo - destroyed) * 25;
  return {
    state: {
      ...s, meteors: keep, combo, bestCombo,
      score: s.score + gained, cleared: s.cleared + destroyed,
    },
    destroyed,
    gained,
  };
}

/** 一波是否清空（用于 UI 推进下一波）。 */
export function waveCleared(s: GameState): boolean {
  return s.status === 'playing' && s.meteors.length === 0;
}

/** 结算：波次清空奖励分。 */
export function awardWave(s: GameState): GameState {
  return { ...s, score: s.score + s.wave * 50 };
}
