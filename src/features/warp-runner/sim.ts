/**
 * 曲速穿行核心逻辑（纯函数，可独立测试）。
 *
 * 飞船固定在近平面，障碍物从远处 z=1 沿隧道逼近到 z=0：
 *  - rock    小行星：撞上扣护盾、断连击
 *  - crystal 能量晶体：收集加分并累积连击
 *  - shield  护盾模块：回复一格护盾（稀有）
 *
 * 全部随机来自 state 内的 rng 状态（mulberry32），同 seed + 同输入可完全复现。
 * 透视只属于表现层；逻辑层的 lane 是归一化的水平位置 0..1。
 */

export type RunnerKind = 'rock' | 'crystal' | 'shield';
export type RunnerStatus = 'ready' | 'playing' | 'gameover';

export interface RunnerObstacle {
  id: number;
  lane: number;   // 0..1
  z: number;      // 1（远）→ 0（飞船平面）
  kind: RunnerKind;
}

export interface RunnerState {
  seed: number;
  rng: number;
  shipX: number;      // 0..1
  shield: number;
  maxShield: number;
  score: number;
  combo: number;
  bestCombo: number;
  distance: number;   // 光年（抽象单位）
  elapsed: number;
  spawnTimer: number;
  nextId: number;
  status: RunnerStatus;
  obstacles: readonly RunnerObstacle[];
  collected: number;
  hits: number;
}

export type RunnerInput = -1 | 0 | 1;

export interface RunnerEvent {
  type: 'collect' | 'hit' | 'shield' | 'miss';
  lane: number;
  points: number;
}

export interface RunnerStepResult {
  state: RunnerState;
  events: RunnerEvent[];
}

export const RUNNER_CONFIG = {
  baseSpeed: 0.42,     // z / 秒
  accel: 0.008,        // 每秒加速
  maxSpeed: 1.3,
  shipSpeed: 1.25,     // lane / 秒
  hitRadius: 0.085,    // 判定半径（lane 距离）
  startShield: 3,
  maxShield: 5,
  spawnBase: 0.95,     // 初始生成间隔（秒）
  spawnMin: 0.3,
} as const;

/** mulberry32：返回 [0,1) 与新 rng 状态。 */
function nextRandom(state: number): { v: number; rng: number } {
  let t = (state + 0x6d2b79f5) | 0;
  let x = t;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  const v = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  return { v, rng: t };
}

export function createRunner(seed = 20261210): RunnerState {
  return {
    seed: seed >>> 0,
    rng: seed >>> 0,
    shipX: 0.5,
    shield: RUNNER_CONFIG.startShield,
    maxShield: RUNNER_CONFIG.maxShield,
    score: 0,
    combo: 0,
    bestCombo: 0,
    distance: 0,
    elapsed: 0,
    spawnTimer: 0.6,
    nextId: 1,
    status: 'ready',
    obstacles: [],
    collected: 0,
    hits: 0,
  };
}

/** 当前速度：随存活时间线性提升并封顶。 */
export function speedAt(elapsed: number): number {
  return Math.min(RUNNER_CONFIG.maxSpeed, RUNNER_CONFIG.baseSpeed + elapsed * RUNNER_CONFIG.accel);
}

/** 生成间隔：随存活时间缩短并设下限。 */
export function spawnGapAt(elapsed: number): number {
  return Math.max(RUNNER_CONFIG.spawnMin, RUNNER_CONFIG.spawnBase - elapsed * 0.014);
}

/** 连击得分：基础分 × 连击倍率（倍率封顶 8）。 */
export function crystalPoints(comboAfter: number): number {
  return 12 * Math.min(8, Math.max(1, comboAfter));
}

/** 只推进随机数，用于生成一枚障碍（保持 state 纯函数）。 */
function spawnObstacle(s: RunnerState): RunnerState {
  const a = nextRandom(s.rng);
  const b = nextRandom(a.rng);
  const c = nextRandom(b.rng);
  const lane = 0.06 + a.v * 0.88;
  // 前 6 秒多给晶体，之后逐渐提高小行星比例，稀有护盾模块穿插
  const rockChance = Math.min(0.72, 0.34 + s.elapsed * 0.008);
  const kind: RunnerKind = c.v < 0.018 ? 'shield' : (b.v < rockChance ? 'rock' : 'crystal');
  const obstacle: RunnerObstacle = { id: s.nextId, lane, z: 1, kind };
  return {
    ...s,
    rng: c.rng,
    nextId: s.nextId + 1,
    obstacles: [...s.obstacles, obstacle],
  };
}

/**
 * 推进一帧。input 为 -1/0/1（左/停/右）。
 * 返回新 state 与本帧事件；不修改传入 state。
 */
export function stepRunner(s: RunnerState, input: RunnerInput, dtIn: number): RunnerStepResult {
  if (s.status !== 'playing') return { state: s, events: [] };
  const dt = Math.max(0, Math.min(0.05, dtIn));
  if (dt === 0) return { state: s, events: [] };

  const speed = speedAt(s.elapsed);
  const elapsed = s.elapsed + dt;
  const shipX = Math.max(0.05, Math.min(0.95, s.shield > 0 ? s.shipX + input * RUNNER_CONFIG.shipSpeed * dt : s.shipX));
  let score = s.score + Math.floor(speed * dt * 10); // 距离分
  let shield = s.shield;
  let combo = s.combo;
  let bestCombo = s.bestCombo;
  let collected = s.collected;
  let hits = s.hits;
  const events: RunnerEvent[] = [];

  const survivors: RunnerObstacle[] = [];
  for (const o of s.obstacles) {
    const z = o.z - speed * dt;
    if (z > 0) { survivors.push({ ...o, z }); continue; }
    // 到达飞船平面：结算碰撞
    const near = Math.abs(o.lane - shipX) <= RUNNER_CONFIG.hitRadius;
    if (!near) {
      if (o.kind === 'crystal' && combo > 0) combo = 0; // 漏掉晶体断连击
      continue;
    }
    if (o.kind === 'rock') {
      shield -= 1;
      combo = 0;
      hits += 1;
      events.push({ type: 'hit', lane: o.lane, points: 0 });
    } else if (o.kind === 'shield') {
      shield = Math.min(s.maxShield, shield + 1);
      events.push({ type: 'shield', lane: o.lane, points: 0 });
    } else {
      combo += 1;
      bestCombo = Math.max(bestCombo, combo);
      collected += 1;
      const pts = crystalPoints(combo);
      score += pts;
      events.push({ type: 'collect', lane: o.lane, points: pts });
    }
  }

  let next: RunnerState = {
    ...s,
    elapsed,
    shipX,
    shield,
    score,
    combo,
    bestCombo,
    collected,
    hits,
    distance: s.distance + speed * dt,
    obstacles: survivors,
    status: shield <= 0 ? 'gameover' : 'playing',
  };

  // 生成：用累计计时器，随速度提升缩短间隔
  let spawnTimer = s.spawnTimer - dt;
  while (spawnTimer <= 0 && next.status === 'playing') {
    next = spawnObstacle(next);
    spawnTimer += spawnGapAt(next.elapsed);
  }
  next = { ...next, spawnTimer };

  return { state: next, events };
}

/** 结算总分：距离分 + 收集分 + 连击奖励。 */
export function finalScore(s: RunnerState): number {
  return s.score + s.collected * 5 + s.bestCombo * 20;
}

// ===== 里程碑关卡（50 关）：按累计得分递进，不改核心物理 =====
/** 第 i 关所需累计得分（0-based）。目标分随关卡递增但增速放缓，保证前期快速进阶。 */
export function milestoneScore(levelIndex: number): number {
  const i = Math.max(0, Math.min(49, levelIndex));
  return Math.round(200 * (i + 1) + 12 * i * i);
}

/** 当前累计分对应的关卡序号（0-based）。 */
export function milestoneLevel(totalScore: number): number {
  let lv = 0;
  for (let i = 0; i < 50; i++) if (totalScore >= milestoneScore(i)) lv = i;
  return lv;
}

/** 距下一关还差多少分（满级返回 0）。 */
export function milestoneRemain(totalScore: number): number {
  const lv = milestoneLevel(totalScore);
  return lv >= 49 ? 0 : milestoneScore(lv + 1) - totalScore;
}
