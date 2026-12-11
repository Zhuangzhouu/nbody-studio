/**
 * 引力弹弓关卡生成器：反向设计保证每关可通关。
 *
 * 思路：先固定天体布局与一组"解"发射参数，用与 sim.ts 完全一致的积分器跑出轨迹，
 * 取轨迹中段的一点作为目标中心。这样该关卡至少存在一组已知解（生成时用的角度/速度），
 * 参数扫描验证即可复现。难度随关卡递增：天体更多/目标更小/解空间更窄。
 */

import type { Level } from './levels';

const G = 1;
const SOFT = 0.35;
const DT = 0.012;

type Body = [number, number, number, number]; // x,y,mass,radius

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function accel(x: number, y: number, bodies: readonly Body[]): [number, number] {
  let ax = 0, ay = 0;
  for (const [bx, by, mass] of bodies) {
    const dx = bx - x, dy = by - y;
    const r2 = dx * dx + dy * dy + SOFT * SOFT;
    const inv = 1 / (r2 * Math.sqrt(r2));
    const f = G * mass * inv;
    ax += dx * f; ay += dy * f;
  }
  return [ax, ay];
}

/** 用指定参数模拟，返回轨迹点序列（与 sim.ts 同积分器）。 */
function trace(
  bodies: readonly Body[], start: [number, number],
  angleDeg: number, speed: number, maxSteps: number,
): Array<[number, number]> {
  const rad = angleDeg * Math.PI / 180;
  let x = start[0], y = start[1];
  let vx = Math.cos(rad) * speed, vy = Math.sin(rad) * speed;
  let [ax, ay] = accel(x, y, bodies);
  const pts: Array<[number, number]> = [[x, y]];
  for (let step = 1; step <= maxSteps; step++) {
    vx += ax * DT * 0.5; vy += ay * DT * 0.5;
    x += vx * DT; y += vy * DT;
    const [nx, ny] = accel(x, y, bodies);
    vx += nx * DT * 0.5; vy += ny * DT * 0.5;
    ax = nx; ay = ny;
    pts.push([x, y]);
    // 撞天体或飞出边界则停
    let crashed = false;
    for (const [bx, by, , br] of bodies) {
      if (Math.hypot(x - bx, y - by) <= br + 0.15) { crashed = true; break; }
    }
    if (crashed || Math.abs(x) > 40 || Math.abs(y) > 40) break;
  }
  return pts;
}

/** 生成第 index 关（0-based，用于第 12 关及以后）。 */
export function buildLevel(index: number): Level {
  const rng = makeRng(0xA11CE + index * 7919);
  const tier = Math.min(1, index / 48); // 0..1 难度进度

  // 天体数量：1→4 随难度；后期有黑洞（大质量）
  const nBodies = 1 + Math.floor(tier * 3.2 + rng() * 0.8);
  const bodies: Body[] = [];
  // 起点固定在左侧
  const startY = (rng() - 0.5) * 6;
  const start: [number, number] = [-9.5, startY];
  // 天体放在 x∈[-2,7] 区域，彼此错开
  for (let i = 0; i < nBodies; i++) {
    const bx = -2 + (i + 0.5) / nBodies * 9 + (rng() - 0.5) * 2;
    const by = (rng() - 0.5) * 8;
    const mass = 70 + rng() * 150 + tier * 60;
    const br = 0.6 + rng() * 0.5;
    bodies.push([bx, by, mass, br]);
  }

  // 搜索一组能产生长轨迹且避开天体的"解"参数
  const maxSteps = 3600 + Math.floor(tier * 2400);
  let best: { angle: number; speed: number; pts: Array<[number, number]> } | null = null;
  for (let k = 0; k < 140; k++) {
    const angle = -20 + rng() * 100;
    const speed = 3 + rng() * 6;
    const pts = trace(bodies, start, angle, speed, maxSteps);
    // 取轨迹 35%~75% 段，要求点数足够（说明飞得够远且没早撞）
    if (pts.length < maxSteps * 0.45) continue;
    if (!best || pts.length > best.pts.length) best = { angle, speed, pts };
  }
  if (!best) {
    // 兜底：单天体直行解
    const pts = trace(bodies, start, 20, 7, maxSteps);
    best = { angle: 20, speed: 7, pts };
  }

  // 取轨迹中点作为目标中心（离起点足够远，离所有天体足够远）
  const lo = Math.floor(best.pts.length * 0.35);
  const hi = Math.floor(best.pts.length * 0.75);
  let target: [number, number] = best.pts[Math.floor((lo + hi) / 2)];
  for (const [tx, ty] of best.pts.slice(lo, hi)) {
    const clear = bodies.every(([bx, by, , br]) => Math.hypot(tx - bx, ty - by) > br + 0.9);
    if (clear) { target = [tx, ty]; break; }
  }
  // 目标半径随难度缩小
  const targetR = Math.max(0.85, 2.0 - tier * 1.15);

  // 解的滑杆区间：包含解参数但留出调整空间（后期区间收窄）
  const aPad = 26 - tier * 12;
  const sPad = 2.0 - tier * 0.7;
  const angleRange: [number, number] = [
    Math.max(-70, Math.floor(best.angle - aPad)),
    Math.min(95, Math.ceil(best.angle + aPad)),
  ];
  const speedRange: [number, number] = [
    Math.max(0.5, Math.floor(best.speed - sPad)),
    Math.min(11, Math.ceil(best.speed + sPad)),
  ];

  const names = [
    '引力回廊', '双星守望', '远岸投递', '暗物质痕', '潮汐之舞', '轨道迷宫',
    '星云裂隙', '超新星遗迹', '白矮星缘', '中子星环', '引力透镜', '脉冲星门',
    '彗尾航道', '极光边界', '深空接力', '三体之困', '视界边缘', '星团穿行',
    '宇宙弦', '时空褶皱', '星系旋臂', '暗能量流', '光年之外', '恒星摇篮',
    '行星环带', '陨石之海', '冰巨星圈', '红色荒漠', '气态巨湾', '卫星迷阵',
    '引力波', '星尘航道', '脉冲双星', '吸积盘缘', '喷流边界', '深空信标',
    '量子跃迁', '虫洞入口', '终极航程',
  ];
  const name = names[index % names.length];
  const descTier = tier < 0.33 ? '入门' : tier < 0.66 ? '进阶' : '终局';
  return {
    id: `gen-${index}`,
    name: `${name}`,
    desc: `${descTier}关卡：借 ${nBodies} 个天体的引力，把探测器送达目标区。`,
    hint: `目标变小了，微调发射角度（约 ${Math.round(best.angle)}°）与速度（约 ${best.speed.toFixed(1)}）附近寻找弹道。`,
    bodies,
    start,
    target: [target[0], target[1], targetR],
    hazards: bodies.map((_, i) => i),
    angleRange,
    speedRange,
    defaultAngle: Math.round(best.angle - 8),
    defaultSpeed: Number((best.speed - 0.8).toFixed(1)),
    maxSteps,
  };
}
