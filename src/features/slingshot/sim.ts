/**
 * 弹弓模拟核心：探测器为测试粒子，受固定天体引力；用 Velocity Verlet 类似积分。
 * 天体固定是合理近似（质量远大于探测器），也让关卡表现稳定可预测。
 * 不使用主内核 BodySet，避免与全局物理状态耦合——这是独立小游戏。
 */

import type { Level } from './levels';

export interface SimBody { x: number; y: number; mass: number; radius: number }
export interface SimResult {
  status: 'win' | 'crash' | 'lost' | 'timeout';
  steps: number;
  /** 轨迹采样 [x,y,...]。 */
  path: Float32Array;
}

const G = 1;
const SOFT = 0.35;
const DT = 0.012;

function accel(x: number, y: number, bodies: readonly SimBody[]): [number, number] {
  let ax = 0, ay = 0;
  for (const b of bodies) {
    const dx = b.x - x, dy = b.y - y;
    const r2 = dx * dx + dy * dy + SOFT * SOFT;
    const inv = 1 / (r2 * Math.sqrt(r2));
    const f = G * b.mass * inv;
    ax += dx * f;
    ay += dy * f;
  }
  return [ax, ay];
}

/** 运行一关；angle 度（0=向+x），speed 标量。 */
export function simulate(level: Level, angle: number, speed: number): SimResult {
  const bodies: SimBody[] = level.bodies.map(([x, y, mass, radius]) => ({ x, y, mass, radius }));
  const rad = angle * Math.PI / 180;
  let x = level.start[0], y = level.start[1];
  let vx = Math.cos(rad) * speed, vy = Math.sin(rad) * speed;
  let [ax, ay] = accel(x, y, bodies);
  const pts: number[] = [x, y];
  const [tx, ty, tr] = level.target;
  const bound = 40;

  for (let step = 1; step <= level.maxSteps; step++) {
    const h = DT;
    vx += ax * h * 0.5; vy += ay * h * 0.5;
    x += vx * h; y += vy * h;
    const [nx, ny] = accel(x, y, bodies);
    vx += nx * h * 0.5; vy += ny * h * 0.5;
    ax = nx; ay = ny;

    if (step % 4 === 0) { pts.push(x, y); }

    // 命中目标
    if (Math.hypot(x - tx, y - ty) <= tr) {
      return { status: 'win', steps: step, path: new Float32Array(pts) };
    }
    // 撞击危险天体
    let crashed = false;
    for (const i of level.hazards) {
      const b = bodies[i];
      if (Math.hypot(x - b.x, y - b.y) <= b.radius + 0.15) { crashed = true; break; }
    }
    if (crashed) return { status: 'crash', steps: step, path: new Float32Array(pts) };

    // 飞出边界（远离所有天体与目标）
    if (Math.abs(x) > bound || Math.abs(y) > bound) {
      return { status: 'lost', steps: step, path: new Float32Array(pts) };
    }
  }
  return { status: 'timeout', steps: level.maxSteps, path: new Float32Array(pts) };
}
