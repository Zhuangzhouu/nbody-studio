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
    // 姿态只在有推力时影响着陆：无推力时滑杆角度不影响物理，不应判"姿态倾斜"
    const hasThrust = usable > 0 && s.fuel > 0;
    const soft = Math.abs(vy) <= SAFE_VY && Math.abs(vx) <= SAFE_VX
      && (!hasThrust || Math.abs(angleDeg) <= 25);
    if (onPad && soft) {
      return { ...s, x, y: 0, vx: 0, vy: 0, fuel, t: nt, status: 'landed', message: '着陆成功！漂亮的软着陆 🎉' };
    }
    // 失败提示带上实际值与阈值，帮助玩家下一轮定量调整（而非只说"太快了"）
    const why = !onPad
      ? `偏离着陆坪（落点 x=${x.toFixed(0)}，坪区 ${(cfg.padX - cfg.padHalf).toFixed(0)}–${(cfg.padX + cfg.padHalf).toFixed(0)}）`
      : Math.abs(vy) > SAFE_VY
        ? `下降过快（${Math.abs(vy).toFixed(1)} > 安全 ${SAFE_VY}）`
        : Math.abs(vx) > SAFE_VX
          ? `横向速度过大（${Math.abs(vx).toFixed(1)} > 安全 ${SAFE_VX}）`
          : '姿态倾斜';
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
    config: { gravity: 9, maxThrust: 22, fuel: 14, padX: 500, padHalf: 110 },
    start: [300, 520, 12, 0], // 入门关：距离缩短、横速减半，留出学习刹车的时间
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
    id: 'finale', name: '终章 · 精准回收', desc: '前段综合考验：稳降、对准、一次成功。',
    hint: '综合考验：早刹、稳降、精修横位，一次成功。',
    config: { gravity: 10.5, maxThrust: 30, fuel: 18, padX: 700, padHalf: 95 },
    start: [340, 540, 16, 0], // 降低重力与横速、加宽坪，消除前段难度尖峰
  },
  // ===== 着陆器 9–50（参数化生成 + autopilot 自检）=====
  {
    id: 'gen-0', name: '月海漫步', desc: '进阶关卡 9：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 7.6, maxThrust: 22.0, fuel: 15.2, padX: 400, padHalf: 74 },
    start: [180, 520, 10.0, 0.0],
  },
  {
    id: 'gen-1', name: '环形山脊', desc: '进阶关卡 10：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 7.7, maxThrust: 22.2, fuel: 15.2, padX: 537, padHalf: 73 },
    start: [277, 530, -10.5, 0.0],
  },
  {
    id: 'gen-2', name: '静海回声', desc: '进阶关卡 11：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 7.8, maxThrust: 23.8, fuel: 16.1, padX: 674, padHalf: 79 },
    start: [214, 540, 9.9, 0.0],
  },
  {
    id: 'gen-3', name: '雨海试炼', desc: '进阶关卡 12：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 7.9, maxThrust: 22.5, fuel: 15.1, padX: 411, padHalf: 73 },
    start: [311, 520, -11.6, 0.0],
  },
  {
    id: 'gen-4', name: '澄海之光', desc: '进阶关卡 13：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 7.9, maxThrust: 22.7, fuel: 15.1, padX: 548, padHalf: 72 },
    start: [248, 530, 12.1, 0.0],
  },
  {
    id: 'gen-5', name: '危海边缘', desc: '进阶关卡 14：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.0, maxThrust: 25.8, fuel: 17.1, padX: 685, padHalf: 82 },
    start: [185, 540, -10.1, 0.0],
  },
  {
    id: 'gen-6', name: '丰富之海', desc: '进阶关卡 15：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.1, maxThrust: 23.0, fuel: 14.9, padX: 422, padHalf: 71 },
    start: [282, 520, 13.1, 0.0],
  },
  {
    id: 'gen-7', name: '酒海航程', desc: '进阶关卡 16：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.2, maxThrust: 23.2, fuel: 14.9, padX: 559, padHalf: 70 },
    start: [219, 530, -13.6, 0.0],
  },
  {
    id: 'gen-8', name: '云海 ascent', desc: '进阶关卡 17：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.2, maxThrust: 23.3, fuel: 14.9, padX: 696, padHalf: 69 },
    start: [316, 540, 14.2, 0.0],
  },
  {
    id: 'gen-9', name: '汽海回响', desc: '进阶关卡 18：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.3, maxThrust: 23.5, fuel: 14.7, padX: 433, padHalf: 69 },
    start: [253, 520, -14.7, 0.0],
  },
  {
    id: 'gen-10', name: '虹湾初见', desc: '进阶关卡 19：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.3, maxThrust: 23.7, fuel: 14.7, padX: 570, padHalf: 69 },
    start: [190, 530, 15.2, 0.0],
  },
  {
    id: 'gen-11', name: '暑湾深处', desc: '进阶关卡 20：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.4, maxThrust: 23.8, fuel: 14.7, padX: 707, padHalf: 68 },
    start: [287, 540, -15.7, 0.0],
  },
  {
    id: 'gen-12', name: '寒湾静泊', desc: '进阶关卡 21：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.5, maxThrust: 24.0, fuel: 14.6, padX: 444, padHalf: 67 },
    start: [224, 520, 16.3, 0.0],
  },
  {
    id: 'gen-13', name: '已知之海', desc: '进阶关卡 22：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.6, maxThrust: 24.2, fuel: 14.6, padX: 581, padHalf: 67 },
    start: [321, 530, -16.8, 0.0],
  },
  {
    id: 'gen-14', name: '葡萄园丘', desc: '进阶关卡 23：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.7, maxThrust: 27.3, fuel: 16.8, padX: 718, padHalf: 77 },
    start: [258, 540, 13.8, 0.0],
  },
  {
    id: 'gen-15', name: '阿尔卑斯', desc: '进阶关卡 24：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.8, maxThrust: 24.5, fuel: 14.5, padX: 455, padHalf: 66 },
    start: [195, 520, -17.8, 0.0],
  },
  {
    id: 'gen-16', name: '亚平宁', desc: '进阶关卡 25：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.8, maxThrust: 24.7, fuel: 14.5, padX: 592, padHalf: 65 },
    start: [292, 530, 18.3, 0.0],
  },
  {
    id: 'gen-17', name: '高加索', desc: '进阶关卡 26：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.8, maxThrust: 29.3, fuel: 17.8, padX: 729, padHalf: 81 },
    start: [229, 540, -13.2, 0.0],
  },
  {
    id: 'gen-18', name: '赖纳尔', desc: '进阶关卡 27：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 8.9, maxThrust: 25.0, fuel: 14.4, padX: 466, padHalf: 64 },
    start: [326, 520, 19.4, 0.0],
  },
  {
    id: 'gen-19', name: '第谷坑', desc: '进阶关卡 28：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.0, maxThrust: 25.2, fuel: 14.4, padX: 603, padHalf: 63 },
    start: [263, 530, -19.9, 0.0],
  },
  {
    id: 'gen-20', name: '哥白尼坑', desc: '进阶关卡 29：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.1, maxThrust: 40.3, fuel: 25.4, padX: 740, padHalf: 117 },
    start: [200, 540, 0.0, 0.0],
  },
  {
    id: 'gen-21', name: '开普勒之眼', desc: '进阶关卡 30：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.2, maxThrust: 25.5, fuel: 14.3, padX: 477, padHalf: 62 },
    start: [297, 520, -20.9, 0.0],
  },
  {
    id: 'gen-22', name: '阿里斯塔克', desc: '进阶关卡 31：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.2, maxThrust: 25.7, fuel: 14.3, padX: 614, padHalf: 62 },
    start: [234, 530, 21.5, 0.0],
  },
  {
    id: 'gen-23', name: '伊斯坦', desc: '进阶关卡 32：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.3, maxThrust: 25.8, fuel: 14.3, padX: 751, padHalf: 61 },
    start: [331, 540, -22.0, 0.0],
  },
  {
    id: 'gen-24', name: '深空回收', desc: '进阶关卡 33：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.3, maxThrust: 26.0, fuel: 14.3, padX: 488, padHalf: 61 },
    start: [268, 520, 22.5, 0.0],
  },
  {
    id: 'gen-25', name: '极地折射', desc: '进阶关卡 34：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.4, maxThrust: 26.2, fuel: 14.0, padX: 625, padHalf: 60 },
    start: [205, 530, -23.0, 0.0],
  },
  {
    id: 'gen-26', name: '永昼峰', desc: '进阶关卡 35：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.5, maxThrust: 32.3, fuel: 18.5, padX: 762, padHalf: 81 },
    start: [302, 540, 14.1, 0.0],
  },
  {
    id: 'gen-27', name: '永夜谷', desc: '进阶关卡 36：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.6, maxThrust: 26.5, fuel: 14.0, padX: 499, padHalf: 58 },
    start: [239, 520, -24.1, 0.0],
  },
  {
    id: 'gen-28', name: '冰封之境', desc: '进阶关卡 37：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.6, maxThrust: 26.7, fuel: 13.9, padX: 636, padHalf: 58 },
    start: [336, 530, 24.6, 0.0],
  },
  {
    id: 'gen-29', name: '赤道裂谷', desc: '进阶关卡 38：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.7, maxThrust: 32.8, fuel: 18.4, padX: 773, padHalf: 80 },
    start: [273, 540, -15.1, 0.0],
  },
  {
    id: 'gen-30', name: '晨昏线', desc: '进阶关卡 39：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.8, maxThrust: 27.0, fuel: 13.9, padX: 510, padHalf: 57 },
    start: [210, 520, 25.6, 0.0],
  },
  {
    id: 'gen-31', name: '引力阶梯', desc: '进阶关卡 40：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.9, maxThrust: 27.2, fuel: 13.8, padX: 647, padHalf: 56 },
    start: [307, 530, -26.1, 0.0],
  },
  {
    id: 'gen-32', name: '缓慢坠落', desc: '进阶关卡 41：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 9.9, maxThrust: 42.3, fuel: 24.8, padX: 784, padHalf: 111 },
    start: [244, 540, 0.0, 0.0],
  },
  {
    id: 'gen-33', name: '燃料之舞', desc: '进阶关卡 42：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.0, maxThrust: 27.5, fuel: 13.8, padX: 521, padHalf: 55 },
    start: [181, 520, -27.2, 0.0],
  },
  {
    id: 'gen-34', name: '横风走廊', desc: '进阶关卡 43：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.0, maxThrust: 27.7, fuel: 13.7, padX: 658, padHalf: 55 },
    start: [278, 530, 27.7, 0.0],
  },
  {
    id: 'gen-35', name: '双重修正', desc: '进阶关卡 44：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.1, maxThrust: 44.3, fuel: 25.8, padX: 795, padHalf: 114 },
    start: [215, 540, 2.8, 0.0],
  },
  {
    id: 'gen-36', name: '窄坪针尖', desc: '进阶关卡 45：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.2, maxThrust: 28.0, fuel: 13.7, padX: 532, padHalf: 54 },
    start: [312, 520, 28.8, 0.0],
  },
  {
    id: 'gen-37', name: '湍流下降', desc: '进阶关卡 46：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.3, maxThrust: 28.2, fuel: 13.6, padX: 669, padHalf: 53 },
    start: [249, 530, -29.3, 0.0],
  },
  {
    id: 'gen-38', name: '重力井边', desc: '进阶关卡 47：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.4, maxThrust: 28.3, fuel: 13.6, padX: 406, padHalf: 52 },
    start: [186, 540, 29.8, 0.0],
  },
  {
    id: 'gen-39', name: '终局回收', desc: '进阶关卡 48：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.5, maxThrust: 28.5, fuel: 13.6, padX: 543, padHalf: 52 },
    start: [283, 520, -30.3, 0.0],
  },
  {
    id: 'gen-40', name: '最后一跃', desc: '进阶关卡 49：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.5, maxThrust: 37.7, fuel: 20.1, padX: 680, padHalf: 84 },
    start: [220, 530, 12.3, 0.0],
  },
  {
    id: 'gen-41', name: '深空归途', desc: '进阶关卡 50：极端条件下的精准软着陆。',
    hint: '早刹车、稳下降、精修横位。',
    config: { gravity: 10.5, maxThrust: 30.8, fuel: 16.1, padX: 417, padHalf: 58 },
    start: [317, 540, -28.0, 0.0],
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
