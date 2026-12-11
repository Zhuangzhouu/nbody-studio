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
  /** 关卡阶段（0-based）；缺省视为 0，兼容旧存档/测试。 */
  stage?: number;
  stageWave?: number;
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

// ===== 关卡阶段（每关 N 波 + 场景参数）=====
export interface DefenseStage {
  id: string;
  name: string;
  desc: string;
  waves: number;          // 本关需要的波数
  lives: number;          // 本关生命
  speedMul: number;       // 陨石速度倍率
  planetR: number;        // 行星半径（越小越难守）
  countMul: number;       // 陨石数量倍率
}

export const DEFENSE_STAGES: readonly DefenseStage[] = [
  // ===== 50 阶段（波数/生命/速度/行星半径/数量递进）=====
  { id: 'stage-1', name: '近地轨道', desc: '第 1 关：守住 3 波陨石。', waves: 3, lives: 6, speedMul: 1.00, planetR: 46, countMul: 1.00 },
  { id: 'stage-2', name: '碎片加速', desc: '第 2 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.01, planetR: 46, countMul: 1.01 },
  { id: 'stage-3', name: '迷你行星', desc: '第 3 关：守住 3 波陨石。', waves: 3, lives: 6, speedMul: 1.03, planetR: 46, countMul: 1.02 },
  { id: 'stage-4', name: '流星暴雨', desc: '第 4 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.04, planetR: 46, countMul: 1.04 },
  { id: 'stage-5', name: '最后防线', desc: '第 5 关：守住 3 波陨石。', waves: 3, lives: 6, speedMul: 1.06, planetR: 45, countMul: 1.05 },
  { id: 'stage-6', name: '极光守卫', desc: '第 6 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.07, planetR: 45, countMul: 1.06 },
  { id: 'stage-7', name: '轨道清扫', desc: '第 7 关：守住 3 波陨石。', waves: 3, lives: 6, speedMul: 1.09, planetR: 45, countMul: 1.07 },
  { id: 'stage-8', name: '双子星门', desc: '第 8 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.10, planetR: 44, countMul: 1.09 },
  { id: 'stage-9', name: '彗星走廊', desc: '第 9 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.11, planetR: 44, countMul: 1.10 },
  { id: 'stage-10', name: '深空哨站', desc: '第 10 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.13, planetR: 44, countMul: 1.11 },
  { id: 'stage-11', name: '引力井沿', desc: '第 11 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.14, planetR: 43, countMul: 1.12 },
  { id: 'stage-12', name: '碎石带', desc: '第 12 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.16, planetR: 43, countMul: 1.13 },
  { id: 'stage-13', name: '脉冲防线', desc: '第 13 关：守住 4 波陨石。', waves: 4, lives: 6, speedMul: 1.17, planetR: 43, countMul: 1.15 },
  { id: 'stage-14', name: '暗物质潮', desc: '第 14 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.19, planetR: 42, countMul: 1.16 },
  { id: 'stage-15', name: '周日守望', desc: '第 15 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.20, planetR: 42, countMul: 1.17 },
  { id: 'stage-16', name: '晨星壁垒', desc: '第 16 关：守住 6 波陨石。', waves: 6, lives: 6, speedMul: 1.21, planetR: 42, countMul: 1.18 },
  { id: 'stage-17', name: '逆行拦截', desc: '第 17 关：守住 5 波陨石。', waves: 5, lives: 6, speedMul: 1.23, planetR: 41, countMul: 1.20 },
  { id: 'stage-18', name: '星尘屏障', desc: '第 18 关：守住 6 波陨石。', waves: 6, lives: 5, speedMul: 1.24, planetR: 41, countMul: 1.21 },
  { id: 'stage-19', name: '离子风暴', desc: '第 19 关：守住 5 波陨石。', waves: 5, lives: 5, speedMul: 1.26, planetR: 41, countMul: 1.22 },
  { id: 'stage-20', name: '陨石深渊', desc: '第 20 关：守住 6 波陨石。', waves: 6, lives: 5, speedMul: 1.27, planetR: 40, countMul: 1.23 },
  { id: 'stage-21', name: '轨道巡弋', desc: '第 21 关：守住 5 波陨石。', waves: 5, lives: 5, speedMul: 1.29, planetR: 40, countMul: 1.24 },
  { id: 'stage-22', name: '双环守卫', desc: '第 22 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.30, planetR: 40, countMul: 1.26 },
  { id: 'stage-23', name: '红巨星缘', desc: '第 23 关：守住 6 波陨石。', waves: 6, lives: 5, speedMul: 1.31, planetR: 39, countMul: 1.27 },
  { id: 'stage-24', name: '冰晶航道', desc: '第 24 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.33, planetR: 39, countMul: 1.28 },
  { id: 'stage-25', name: '回旋镖', desc: '第 25 关：守住 6 波陨石。', waves: 6, lives: 5, speedMul: 1.34, planetR: 39, countMul: 1.29 },
  { id: 'stage-26', name: '潮汐防线', desc: '第 26 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.36, planetR: 38, countMul: 1.31 },
  { id: 'stage-27', name: '孤星守望', desc: '第 27 关：守住 6 波陨石。', waves: 6, lives: 5, speedMul: 1.37, planetR: 38, countMul: 1.32 },
  { id: 'stage-28', name: '高速走廊', desc: '第 28 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.39, planetR: 38, countMul: 1.33 },
  { id: 'stage-29', name: '窄轨守卫', desc: '第 29 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.40, planetR: 37, countMul: 1.34 },
  { id: 'stage-30', name: '终结序曲', desc: '第 30 关：守住 8 波陨石。', waves: 8, lives: 5, speedMul: 1.41, planetR: 37, countMul: 1.36 },
  { id: 'stage-31', name: '星海屏障', desc: '第 31 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.43, planetR: 37, countMul: 1.37 },
  { id: 'stage-32', name: '引力锚点', desc: '第 32 关：守住 8 波陨石。', waves: 8, lives: 5, speedMul: 1.44, planetR: 36, countMul: 1.38 },
  { id: 'stage-33', name: '碎片洪流', desc: '第 33 关：守住 7 波陨石。', waves: 7, lives: 5, speedMul: 1.46, planetR: 36, countMul: 1.39 },
  { id: 'stage-34', name: '静默深空', desc: '第 34 关：守住 8 波陨石。', waves: 8, lives: 4, speedMul: 1.47, planetR: 36, countMul: 1.40 },
  { id: 'stage-35', name: '极地哨所', desc: '第 35 关：守住 7 波陨石。', waves: 7, lives: 4, speedMul: 1.49, planetR: 35, countMul: 1.42 },
  { id: 'stage-36', name: '光年巡逻', desc: '第 36 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.50, planetR: 35, countMul: 1.43 },
  { id: 'stage-37', name: '陨落之墙', desc: '第 37 关：守住 8 波陨石。', waves: 8, lives: 4, speedMul: 1.51, planetR: 35, countMul: 1.44 },
  { id: 'stage-38', name: '最后防线Ⅱ', desc: '第 38 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.53, planetR: 34, countMul: 1.45 },
  { id: 'stage-39', name: '虚空守卫', desc: '第 39 关：守住 8 波陨石。', waves: 8, lives: 4, speedMul: 1.54, planetR: 34, countMul: 1.47 },
  { id: 'stage-40', name: '银河边缘', desc: '第 40 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.56, planetR: 34, countMul: 1.48 },
  { id: 'stage-41', name: '超时空', desc: '第 41 关：守住 8 波陨石。', waves: 8, lives: 4, speedMul: 1.57, planetR: 33, countMul: 1.49 },
  { id: 'stage-42', name: '终章前夜', desc: '第 42 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.59, planetR: 33, countMul: 1.50 },
  { id: 'stage-43', name: '深空回响', desc: '第 43 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.60, planetR: 33, countMul: 1.51 },
  { id: 'stage-44', name: '星辰壁垒', desc: '第 44 关：守住 10 波陨石。', waves: 10, lives: 4, speedMul: 1.61, planetR: 32, countMul: 1.53 },
  { id: 'stage-45', name: '宇宙尘暴', desc: '第 45 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.63, planetR: 32, countMul: 1.54 },
  { id: 'stage-46', name: '临界时刻', desc: '第 46 关：守住 10 波陨石。', waves: 10, lives: 4, speedMul: 1.64, planetR: 32, countMul: 1.55 },
  { id: 'stage-47', name: '最后一道', desc: '第 47 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.66, planetR: 31, countMul: 1.56 },
  { id: 'stage-48', name: '无尽之后', desc: '第 48 关：守住 10 波陨石。', waves: 10, lives: 4, speedMul: 1.67, planetR: 31, countMul: 1.58 },
  { id: 'stage-49', name: '永恒守望', desc: '第 49 关：守住 9 波陨石。', waves: 9, lives: 4, speedMul: 1.69, planetR: 31, countMul: 1.59 },
  { id: 'stage-50', name: '终极防线', desc: '第 50 关：守住 11 波陨石。', waves: 11, lives: 3, speedMul: 1.70, planetR: 30, countMul: 1.60 },
];

/** 创建某关的初始状态（stage 从 0 起）。 */
export function createStageState(stageIdx: number): GameState {
  const st = DEFENSE_STAGES[Math.max(0, Math.min(DEFENSE_STAGES.length - 1, stageIdx))];
  return {
    ...createState(),
    lives: st.lives,
    planetR: st.planetR,
    stage: stageIdx,
    stageWave: 0,
  };
}

/** 生成某关的一波：应用该关的速度/数量倍率。 */
export function spawnStageWave(s: GameState, seed: number): GameState {
  const stageIdx = s.stage ?? 0;
  const st = DEFENSE_STAGES[stageIdx] ?? DEFENSE_STAGES[0];
  const rng = makeRng(seed + s.wave * 7919 + stageIdx * 104729);
  const count = Math.round((4 + s.wave * 2) * st.countMul);
  const speed = (26 + s.wave * 3) * st.speedMul;
  const meteors: Meteor[] = [];
  let id = s.nextId;
  for (let i = 0; i < count; i++) {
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
  return {
    ...s, meteors, nextId: id, wave: s.wave + 1, stage: stageIdx, stageWave: (s.stageWave ?? 0) + 1, status: 'playing',
  };
}

/** 本关是否已清空目标波数（可进入下一关）。 */
export function stageCleared(s: GameState): boolean {
  const st = DEFENSE_STAGES[s.stage ?? 0] ?? DEFENSE_STAGES[0];
  return s.status === 'playing' && (s.stageWave ?? 0) >= st.waves && s.meteors.length === 0;
}

/** 进入下一关（保留分数，重置生命/行星/波次）。 */
export function advanceStage(s: GameState): GameState {
  const next = Math.min(DEFENSE_STAGES.length - 1, (s.stage ?? 0) + 1);
  return { ...createStageState(next), score: s.score, bestCombo: s.bestCombo, nextId: s.nextId };
}

/** 全部关卡通关。 */
export function allStagesCleared(s: GameState): boolean {
  return stageCleared(s) && (s.stage ?? 0) >= DEFENSE_STAGES.length - 1;
}
