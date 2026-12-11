import { describe, it, expect } from 'vitest';
import {
  makeRng, createState, spawnWave, step, firePulse, waveCleared, awardWave,
  DEFENSE_STAGES, createStageState, spawnStageWave, stageCleared, advanceStage, allStagesCleared,
} from '../src/features/meteor-defense/sim';

describe('陨石拦截核心', () => {
  it('PRNG 确定性：同 seed 同序列', () => {
    const a = makeRng(123), b = makeRng(123);
    const sa = Array.from({ length: 10 }, () => a());
    const sb = Array.from({ length: 10 }, () => b());
    expect(sa).toEqual(sb);
    expect(makeRng(124)()).not.toBe(makeRng(123)());
  });

  it('波次生成确定性且数量/速度随波次递增', () => {
    const w1 = spawnWave(createState(), 42);
    const w1b = spawnWave(createState(), 42);
    expect(w1.meteors.map((m) => [m.x, m.y])).toEqual(w1b.meteors.map((m) => [m.x, m.y]));
    const w3 = spawnWave({ ...createState(), wave: 2 }, 42);
    expect(w3.meteors.length).toBeGreaterThan(w1.meteors.length);
    expect(w1.wave).toBe(1);
  });

  it('脉冲摧毁范围内陨石并计连击得分', () => {
    let s = spawnWave(createState(), 42);
    const m0 = s.meteors[0];
    const r = firePulse(s, m0.x, m0.y, 2000);
    expect(r.destroyed).toBe(s.meteors.length);
    expect(r.gained).toBeGreaterThan(0);
    expect(r.state.combo).toBe(s.meteors.length);
    expect(r.state.bestCombo).toBe(s.meteors.length);
    expect(waveCleared(r.state)).toBe(true);
  });

  it('落空的脉冲不改变状态', () => {
    const s = spawnWave(createState(), 42);
    const r = firePulse(s, -500, -500, 10);
    expect(r.destroyed).toBe(0);
    expect(r.gained).toBe(0);
    expect(r.state).toBe(s);
  });

  it('陨石撞击行星扣命并中断连击', () => {
    const s = {
      ...createState(), status: 'playing' as const, combo: 5,
      meteors: [{ id: 1, x: 500, y: 310, vx: 0, vy: 0, r: 20, spin: 0 }],
    };
    const out = step(s, 1 / 60);
    expect(out.hitPlanet).toBe(1);
    expect(out.state.lives).toBe(4);
    expect(out.state.combo).toBe(0);
  });

  it('生命耗尽进入 gameover', () => {
    const s = { ...createState(), status: 'playing' as const, lives: 1,
      meteors: [{ id: 1, x: 500, y: 310, vx: 0, vy: 0, r: 20, spin: 0 }] };
    const out = step(s, 1 / 60);
    expect(out.state.lives).toBe(0);
    expect(out.state.status).toBe('gameover');
    expect(firePulse(out.state, 500, 310, 500).destroyed).toBe(0);
  });

  it('飞出边界的陨石被移除', () => {
    const s = { ...createState(), status: 'playing' as const,
      meteors: [{ id: 1, x: -59, y: 100, vx: -100, vy: 0, r: 5, spin: 0 }] };
    const out = step(s, 0.5);
    expect(out.escaped).toBe(1);
    expect(out.state.meteors.length).toBe(0);
  });

  it('波次清空奖励分递增', () => {
    const s = { ...createState(), score: 0, wave: 3 };
    expect(awardWave(s).score).toBe(150);
  });

  it('ready/gameover 状态下 step 不推进', () => {
    const s = createState();
    expect(step(s, 1 / 60).state).toBe(s);
  });
});

describe('陨石拦截 · 关卡阶段', () => {
  it('提供 50 个关卡且参数整体递进', () => {
    expect(DEFENSE_STAGES).toHaveLength(50);
    const first = DEFENSE_STAGES[0], last = DEFENSE_STAGES[DEFENSE_STAGES.length - 1];
    expect(last.waves).toBeGreaterThan(first.waves);
    expect(last.speedMul).toBeGreaterThan(first.speedMul);
    expect(last.planetR).toBeLessThan(first.planetR);
  });

  it('创建关卡状态时生命/行星半径按关卡设置', () => {
    const s0 = createStageState(0);
    const s4 = createStageState(4);
    expect(s0.lives).toBe(DEFENSE_STAGES[0].lives);
    expect(s4.lives).toBe(DEFENSE_STAGES[4].lives);
    expect(s4.planetR).toBeLessThan(s0.planetR);
    expect(s4.stage).toBe(4);
  });

  it('关卡波次生成确定性且应用倍率', () => {
    const a = spawnStageWave(createStageState(2), 42);
    const b = spawnStageWave(createStageState(2), 42);
    expect(a.meteors.map((m) => [m.x, m.y])).toEqual(b.meteors.map((m) => [m.x, m.y]));
    expect(a.stageWave).toBe(1);
  });

  it('达到目标波数且清空陨石才算过关', () => {
    let s = createStageState(0);
    s = { ...s, stageWave: DEFENSE_STAGES[0].waves - 1, status: 'playing' };
    expect(stageCleared(s)).toBe(false);
    s = { ...s, stageWave: DEFENSE_STAGES[0].waves };
    expect(stageCleared(s)).toBe(true); // meteors 空
  });

  it('推进关卡保留分数并重置生命', () => {
    const s = { ...createStageState(0), score: 5000, bestCombo: 20, lives: 1 };
    const next = advanceStage(s);
    expect(next.stage).toBe(1);
    expect(next.score).toBe(5000);
    expect(next.bestCombo).toBe(20);
    expect(next.lives).toBe(DEFENSE_STAGES[1].lives);
  });

  it('最终关清空判定全部通关', () => {
    const li = DEFENSE_STAGES.length - 1;
    const last = { ...createStageState(li), stageWave: DEFENSE_STAGES[li].waves, status: 'playing' as const };
    expect(allStagesCleared(last)).toBe(true);
    expect(allStagesCleared(createStageState(0))).toBe(false);
  });
});
