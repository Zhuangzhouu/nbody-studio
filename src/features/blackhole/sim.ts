/**
 * 黑洞吞噬模拟核心：恒星测试粒子在中心黑洞引力下运动，
 * 进入事件视界被吞噬并产生吸积闪光。独立系统，不耦合全局物理。
 */

export interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  /** 亮度/温度色相 0..1。 */
  heat: number;
  alive: boolean;
}

export interface TearEvent { x: number; y: number; age: number; }

export interface BlackHoleState {
  particles: Particle[];
  /** 吸积盘亮度累积。 */
  accretion: number;
  /** 已吞噬数。 */
  consumed: number;
  tears: TearEvent[];
}

const G = 1;
const SOFT = 0.08;

export function createParticles(count: number, seed: number): Particle[] {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const r = 4 + rnd() * 10;
    const a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    const vc = Math.sqrt(G * 60 / r) * (0.85 + rnd() * 0.3);
    out.push({
      x, y,
      vx: -Math.sin(a) * vc, vy: Math.cos(a) * vc,
      heat: rnd(), alive: true,
    });
  }
  return out;
}

/** 推进一步；mass 为黑洞质量，radius 为事件视界半径。 */
export function step(state: BlackHoleState, mass: number, radius: number, dt: number): void {
  state.accretion *= 0.94;
  for (const t of state.tears) t.age += dt;
  state.tears = state.tears.filter((t) => t.age < 1.2);

  for (const p of state.particles) {
    if (!p.alive) continue;
    const dx = -p.x, dy = -p.y;
    const r2 = dx * dx + dy * dy + SOFT * SOFT;
    const inv = 1 / (r2 * Math.sqrt(r2));
    const f = G * mass * inv;
    p.vx += dx * f * dt; p.vy += dy * f * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    // 潮汐撕裂：靠近事件视界时升温
    const d = Math.hypot(p.x, p.y);
    if (d < radius * 4) p.heat = Math.min(1, p.heat + dt * 2.5);
    // 吞噬
    if (d < radius) {
      p.alive = false;
      state.consumed++;
      state.accretion = Math.min(1, state.accretion + 0.35);
      state.tears.push({ x: p.x, y: p.y, age: 0 });
    }
    // 飞出太远则回收到外围（保持演示持续）
    if (Math.abs(p.x) > 40 || Math.abs(p.y) > 40) {
      const a = Math.atan2(p.y, p.x) + Math.PI;
      const r = 12 + (Math.abs(p.x + p.y) % 6);
      p.x = Math.cos(a) * r; p.y = Math.sin(a) * r;
      const vc = Math.sqrt(G * mass / r);
      p.vx = -Math.sin(a) * vc; p.vy = Math.cos(a) * vc;
      p.heat = 0;
    }
  }
}

export function resetState(count: number, seed: number): BlackHoleState {
  return { particles: createParticles(count, seed), accretion: 0, consumed: 0, tears: [] };
}
