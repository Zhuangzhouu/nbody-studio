/**
 * 月面着陆器核心：纯函数式物理，零 DOM 依赖，便于单元测试。
 * 世界坐标 x∈[0,1000]，y 向上为正、地面 y=0；着陆器受重力 + 可调推力。
 * 推力方向 angle：0=竖直向上，正值向右倾。目标是在燃料耗尽前于着陆坪内软着陆。
 */

export interface LanderConfig {
  gravity: number;       // 重力加速度（格/秒²）
  maxThrust: number;     // 满推力加速度
  fuel: number;          // 初始燃料（秒·满推力）
  padX: number;          // 着陆坪中心
  padHalf: number;       // 着陆坪半宽
}

export interface LanderState {
  x: number; y: number;
  vx: number; vy: number;
  fuel: number;
  status: 'flying' | 'landed' | 'crashed';
  message: string;
  t: number;
}

export interface LanderStep {
  x: number; y: number;
}

export const DEFAULT_CONFIG: LanderConfig = {
  gravity: 9,
  maxThrust: 22,
  fuel: 12,
  padX: 500,
  padHalf: 90,
};

/** 软着陆阈值：垂直/水平速度都很小才算成功。 */
export const SAFE_VY = 18;
export const SAFE_VX = 12;

export function createState(cfg: LanderConfig = DEFAULT_CONFIG): LanderState {
  return {
    x: 150, y: 520,
    vx: 26, vy: 0,
    fuel: cfg.fuel,
    status: 'flying',
    message: '',
    t: 0,
  };
}

/**
 * 推进一帧。thrust∈[0,1] 为推力比例，angleDeg∈[-60,60] 为推力倾角。
 * 燃料按推力比例消耗；燃料为 0 时推力无效（自由落体）。
 */
export function step(
  s: LanderState,
  cfg: LanderConfig,
  thrust: number,
  angleDeg: number,
  dt: number,
): LanderState {
  if (s.status !== 'flying') return s;
  const t = Math.max(0, Math.min(1, thrust));
  const usable = s.fuel > 0 ? t : 0;
  const rad = Math.max(-60, Math.min(60, angleDeg)) * Math.PI / 180;
  const ax = usable * cfg.maxThrust * Math.sin(rad);
  const ay = usable * cfg.maxThrust * Math.cos(rad) - cfg.gravity;

  const vx = s.vx + ax * dt;
  const vy = s.vy + ay * dt;
  const x = s.x + vx * dt;
  const y = s.y + vy * dt;
  const fuel = Math.max(0, s.fuel - usable * dt);
  const nt = s.t + dt;

  // 触地判定（着陆器底部触及 y=0）
  if (y <= 0) {
    const onPad = Math.abs(x - cfg.padX) <= cfg.padHalf;
    const soft = Math.abs(vy) <= SAFE_VY && Math.abs(vx) <= SAFE_VX
      && Math.abs(angleDeg) <= 25;
    if (onPad && soft) {
      return { ...s, x, y: 0, vx: 0, vy: 0, fuel, t: nt, status: 'landed', message: '着陆成功！漂亮的软着陆 🎉' };
    }
    const why = !onPad ? '偏离着陆坪' : Math.abs(vy) > SAFE_VY ? '下降过快' : Math.abs(vx) > SAFE_VX ? '横向速度过大' : '姿态倾斜';
    return { ...s, x, y: 0, vx, vy, fuel, t: nt, status: 'crashed', message: `坠毁：${why}` };
  }

  // 飞出左右边界
  if (x < 0 || x > 1000) {
    return { ...s, x, y, vx, vy, fuel, t: nt, status: 'crashed', message: '飞出边界' };
  }

  return { ...s, x, y, vx, vy, fuel, t: nt };
}

/**
 * 简易自动驾驶：用于测试"关卡可通关"与演示自动演示按钮。
 * 比例控制：用垂直推力控制下降速度，用倾角修正水平偏移。
 */
export function autopilot(s: LanderState, cfg: LanderConfig): { thrust: number; angle: number } {
  // 目标下降速度：按"剩余高度能否刹停"反推，高处快、近地慢。
  // 净刹车能力 = 满推力 - 重力；留 0.7 余量，落地目标速度略低于安全阈值。
  const brake = Math.max(1, (cfg.maxThrust - cfg.gravity) * 0.7);
  let vAllowed = Math.sqrt(2 * brake * Math.max(0, s.y) + SAFE_VY * SAFE_VY * 0.36);
  // 近地时额外收紧目标速度，消除比例控制的稳态误差（否则落地速度卡在阈值边缘）
  if (s.y < 80) vAllowed = Math.min(vAllowed, SAFE_VY * (0.28 + 0.45 * s.y / 80));
  const targetVy = -Math.min(72, vAllowed);
  // 目标水平速度：朝着陆坪中心收敛；近地时强制归零以消除残余横速
  const dxPad = cfg.padX - s.x;
  let targetVx = Math.max(-40, Math.min(40, dxPad * 0.7));
  if (s.y < 100) targetVx *= Math.max(0, s.y / 100);

  // 期望净加速度 = 速度误差 / 时间常数
  const aNetY = (targetVy - s.vy) / 0.55;
  const aNetX = (targetVx - s.vx) / 0.5;
  // 由 aNet 反解推力与倾角：ax = T·max·sin, ay = T·max·cos - g
  const needAx = Math.max(-cfg.maxThrust * 0.8, Math.min(cfg.maxThrust * 0.8, aNetX));
  const needAyTotal = cfg.gravity + aNetY; // 需要的总竖直推力
  const mag = Math.sqrt(needAx * needAx + Math.max(0, needAyTotal) * Math.max(0, needAyTotal));
  const thrust = Math.max(0, Math.min(1, mag / cfg.maxThrust));
  const angle = Math.max(-50, Math.min(50, Math.atan2(needAx, Math.max(0.001, needAyTotal)) * 180 / Math.PI));
  return { thrust, angle };
}

/** 跑完整一局（自动驾驶或固定策略），返回终态与轨迹采样。 */
export function runAuto(cfg: LanderConfig = DEFAULT_CONFIG): { final: LanderState; path: LanderStep[] } {
  let s = createState(cfg);
  const path: LanderStep[] = [{ x: s.x, y: s.y }];
  const dt = 1 / 60;
  let i = 0;
  while (s.status === 'flying' && i < 60 * 90) {
    const { thrust, angle } = autopilot(s, cfg);
    s = step(s, cfg, thrust, angle, dt);
    if (i % 6 === 0) path.push({ x: s.x, y: s.y });
    i++;
  }
  return { final: s, path };
}

/** 关卡：不同重力/推力/燃料/着陆坪 + 初始状态，难度递进。 */
export interface LanderLevel {
  id: string;
  name: string;
  desc: string;
  hint: string;
  config: LanderConfig;
  /** 可选初始状态覆盖 [x, y, vx, vy]，默认用 createState 的标准起点。 */
  start?: [number, number, number, number];
}

export const LANDER_LEVELS: readonly LanderLevel[] = [
  {
    id: 'tranquility', name: '静海基地', desc: '标准月面：宽阔着陆坪，燃料充足。',
    hint: '先让下降速度稳定，再微调倾角对准坪区中心。',
    config: { gravity: 9, maxThrust: 22, fuel: 14, padX: 500, padHalf: 100 },
  },
  {
    id: 'crater', name: '环形山口', desc: '着陆坪偏左且变窄，需要更早修正横向位置。',
    hint: '一开始就往左压倾角，别等到近地才修正。',
    config: { gravity: 9, maxThrust: 22, fuel: 14, padX: 300, padHalf: 70 },
  },
  {
    id: 'low-g', name: '低重力小行星', desc: '重力很弱，推力过猛容易反弹飞走。',
    hint: '轻点推力，靠惯性慢慢下降。',
    config: { gravity: 4, maxThrust: 16, fuel: 12, padX: 500, padHalf: 90 },
  },
  {
    id: 'high-g', name: '重力学', desc: '重力强劲，必须果断给足推力才能刹停。',
    hint: '别省燃料，早刹车；倾角保持小。',
    config: { gravity: 13, maxThrust: 29, fuel: 20, padX: 600, padHalf: 110 },
    start: [320, 520, 22, 0],
  },
  {
    id: 'far-pad', name: '远岸着陆', desc: '着陆坪在最右侧，初始横速却朝左。',
    hint: '全程向右压倾角，克服初始的反向横速。',
    config: { gravity: 9, maxThrust: 26, fuel: 18, padX: 850, padHalf: 105 },
    start: [340, 520, -24, 0],
  },
  {
    id: 'thin-fuel', name: '极限燃料', desc: '燃料只够一次谈不上失败的降落。',
    hint: '用最小推力维持缓慢下降，避免悬停浪费。',
    config: { gravity: 9, maxThrust: 22, fuel: 10, padX: 500, padHalf: 95 },
  },
  {
    id: 'windy', name: '侧风呼啸', desc: '初始横速很大，着陆坪居中偏窄。',
    hint: '先把横向速度清零，再垂直下降。',
    config: { gravity: 10, maxThrust: 24, fuel: 16, padX: 500, padHalf: 70 },
    start: [180, 520, 55, 0],
  },
  {
    id: 'finale', name: '终章 · 精准回收', desc: '高重力、窄坪、少燃料、带初始横速。',
    hint: '综合考验：早刹、稳降、精修横位，一次成功。',
    config: { gravity: 12, maxThrust: 30, fuel: 18, padX: 720, padHalf: 85 },
    start: [300, 540, 24, 0],
  },
];

/** 按关卡索引创建初始状态（覆盖可选 start）。 */
export function createLevelState(levelIndex: number): LanderState {
  const lv = LANDER_LEVELS[Math.max(0, Math.min(LANDER_LEVELS.length - 1, levelIndex))];
  const s = createState(lv.config);
  if (lv.start) {
    const [x, y, vx, vy] = lv.start;
    return { ...s, x, y, vx, vy };
  }
  return s;
}

/** 跑某关的自动驾驶（用于验证可通关与演示）。 */
export function runAutoLevel(levelIndex: number): { final: LanderState; path: LanderStep[]; config: LanderConfig } {
  const lv = LANDER_LEVELS[Math.max(0, Math.min(LANDER_LEVELS.length - 1, levelIndex))];
  let s = createLevelState(levelIndex);
  const path: LanderStep[] = [{ x: s.x, y: s.y }];
  const dt = 1 / 60;
  let i = 0;
  while (s.status === 'flying' && i < 60 * 90) {
    const { thrust, angle } = autopilot(s, lv.config);
    s = step(s, lv.config, thrust, angle, dt);
    if (i % 6 === 0) path.push({ x: s.x, y: s.y });
    i++;
  }
  return { final: s, path, config: lv.config };
}
