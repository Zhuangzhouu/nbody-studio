import { describe, it, expect } from 'vitest';
import {
  createRunner, stepRunner, speedAt, spawnGapAt, crystalPoints, finalScore,
  RUNNER_CONFIG, type RunnerState,
} from '../src/features/warp-runner/sim';

function playing(seed = 1): RunnerState { return { ...createRunner(seed), status: 'playing' }; }

function forceObstacle(s: RunnerState, kind: 'rock' | 'crystal' | 'shield', lane: number) {
  return { ...s, obstacles: [{ id: 999, lane, z: 0.01, kind }] };
}

describe('曲速穿行 · 数值曲线', () => {
  it('速度随时间提升并封顶', () => {
    expect(speedAt(0)).toBeCloseTo(RUNNER_CONFIG.baseSpeed);
    expect(speedAt(60)).toBeGreaterThan(speedAt(0));
    expect(speedAt(1000)).toBe(RUNNER_CONFIG.maxSpeed);
  });

  it('生成间隔随时间缩短并设下限', () => {
    expect(spawnGapAt(0)).toBeGreaterThan(spawnGapAt(120));
    expect(spawnGapAt(1000)).toBe(RUNNER_CONFIG.spawnMin);
  });

  it('连击得分随连击提升但倍率封顶 8', () => {
    expect(crystalPoints(1)).toBe(12);
    expect(crystalPoints(5)).toBe(60);
    expect(crystalPoints(20)).toBe(crystalPoints(8));
  });
});

describe('曲速穿行 · 碰撞与计分', () => {
  it('收集晶体加分并累积连击', () => {
    let s = forceObstacle(playing(), 'crystal', 0.5);
    const r = stepRunner(s, 0, 0.05);
    expect(r.events.some((e) => e.type === 'collect')).toBe(true);
    expect(r.state.combo).toBe(1);
    expect(r.state.collected).toBe(1);
    expect(r.state.score).toBeGreaterThan(0);
  });

  it('撞击小行星扣护盾并断连击', () => {
    let s = forceObstacle({ ...playing(), combo: 6 }, 'rock', 0.5);
    const before = s.shield;
    const r = stepRunner(s, 0, 0.05);
    expect(r.events.some((e) => e.type === 'hit')).toBe(true);
    expect(r.state.shield).toBe(before - 1);
    expect(r.state.combo).toBe(0);
  });

  it('护盾模块回血但不超上限', () => {
    let s = forceObstacle({ ...playing(), shield: 2 }, 'shield', 0.5);
    expect(stepRunner(s, 0, 0.05).state.shield).toBe(3);
    s = forceObstacle({ ...playing(), shield: RUNNER_CONFIG.maxShield }, 'shield', 0.5);
    expect(stepRunner(s, 0, 0.05).state.shield).toBe(RUNNER_CONFIG.maxShield);
  });

  it('躲开的晶体让连击归零', () => {
    const s = forceObstacle({ ...playing(), combo: 4 }, 'crystal', 0.1);
    const r = stepRunner(s, 0, 0.05); // 飞船在 0.5，晶体在 0.1，躲开
    expect(r.events.length).toBe(0);
    expect(r.state.combo).toBe(0);
  });

  it('护盾耗尽进入 gameover', () => {
    const s = forceObstacle({ ...playing(), shield: 1 }, 'rock', 0.5);
    const r = stepRunner(s, 0, 0.05);
    expect(r.state.shield).toBe(0);
    expect(r.state.status).toBe('gameover');
    // gameover 后 step 不再推进
    expect(stepRunner(r.state, 0, 0.05).state.score).toBe(r.state.score);
  });

  it('左右输入移动飞船并夹在边界内', () => {
    const s = playing();
    const right = stepRunner(s, 1, 0.05).state.shipX;
    const left = stepRunner(s, -1, 0.05).state.shipX;
    expect(right).toBeGreaterThan(s.shipX);
    expect(left).toBeLessThan(s.shipX);
    let edge = { ...s, shipX: 0.96 };
    expect(stepRunner(edge, 1, 0.05).state.shipX).toBeLessThanOrEqual(0.95);
    edge = { ...s, shipX: 0.04 };
    expect(stepRunner(edge, -1, 0.05).state.shipX).toBeGreaterThanOrEqual(0.05);
  });

  it('结算分包含距离与连击奖励', () => {
    const s = { ...playing(), score: 100, collected: 10, bestCombo: 7 };
    expect(finalScore(s)).toBe(100 + 10 * 5 + 7 * 20);
  });
});

describe('曲速穿行 · 确定性与不改原状态', () => {
  it('同 seed 同输入序列结果完全一致', () => {
    const run = () => {
      let s = playing(20261210);
      for (let i = 0; i < 600; i++) s = stepRunner(s, (i % 120 < 60 ? 1 : -1) as -1 | 1, 1 / 60).state;
      return s;
    };
    const a = run(), b = run();
    expect(a.score).toBe(b.score);
    expect(a.distance).toBe(b.distance);
    expect(a.obstacles.map((o) => `${o.id}:${o.lane.toFixed(6)}:${o.z.toFixed(6)}`))
      .toEqual(b.obstacles.map((o) => `${o.id}:${o.lane.toFixed(6)}:${o.z.toFixed(6)}`));
  });

  it('step 不修改传入的 state 与障碍数组', () => {
    const s = playing(7);
    const obstaclesRef = s.obstacles;
    stepRunner(s, 1, 0.05);
    expect(s.obstacles).toBe(obstaclesRef);
    expect(s.shipX).toBe(0.5);
  });
});
