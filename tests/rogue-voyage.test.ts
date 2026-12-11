import { describe, it, expect } from 'vitest';
import {
  createVoyage, generateLayer, chooseNode, eventChoices, resolveEvent,
  battleTurn, applyVoyageAction, VOYAGE_CONFIG, type VoyageState,
} from '../src/features/rogue-voyage/sim';

function play(seed: number, strategy: 'first' | 'safe' = 'first'): VoyageState {
  let s = createVoyage(seed);
  let guard = 0;
  // 50 层长跑：优先补给/商人/遗迹，避开战斗；保守策略全程防御并优先维修
  const order: string[] = ['supply', 'merchant', 'relic', 'star', 'storm', 'battle'];
  while (s.status !== 'won' && s.status !== 'lost' && guard++ < 900) {
    if (s.status === 'choosing') {
      const node = strategy === 'safe'
        ? (order.map((k) => s.nodes.find((n) => n.kind === k)).find(Boolean) ?? s.nodes[0])
        : s.nodes[0];
      s = chooseNode(s, node.id);
    } else if (s.status === 'event') {
      const k = s.current?.kind;
      let c = 0;
      if (strategy === 'safe') {
        if (k === 'supply') c = 1; // 燃料充足，优先维修
        else if (k !== 'merchant') c = 1; // 其余事件选稳健分支
      }
      s = resolveEvent(s, c);
    } else if (s.status === 'battle') {
      s = battleTurn(s, strategy === 'safe' ? 'defend' : 'attack');
    }
  }
  return s;
}

describe('深空远征 · 星图生成', () => {
  it('每层生成 2–3 个节点且 id 唯一', () => {
    for (let l = 0; l < VOYAGE_CONFIG.layers; l++) {
      const g = generateLayer(20261210, l);
      expect(g.nodes.length).toBeGreaterThanOrEqual(2);
      expect(g.nodes.length).toBeLessThanOrEqual(3);
      expect(new Set(g.nodes.map((n) => n.id)).size).toBe(g.nodes.length);
    }
  });

  it('同 seed 生成完全一致', () => {
    expect(generateLayer(42, 3).nodes).toEqual(generateLayer(42, 3).nodes);
    expect(generateLayer(42, 3).rng).toBe(generateLayer(42, 3).rng);
  });

  it('终局层固定 3 个节点', () => {
    expect(generateLayer(1, VOYAGE_CONFIG.layers - 1).nodes).toHaveLength(3);
  });

  it('初始状态资源正确', () => {
    const s = createVoyage();
    expect(s.status).toBe('choosing');
    expect(s.resources).toEqual(VOYAGE_CONFIG.start);
    expect(s.layer).toBe(0);
  });
});

describe('深空远征 · 节点与事件', () => {
  it('选择节点扣燃料、记录访问并进入对应状态', () => {
    const s = createVoyage(1);
    const node = s.nodes[0];
    const next = chooseNode(s, node.id);
    expect(next.resources.fuel).toBe(VOYAGE_CONFIG.start.fuel - VOYAGE_CONFIG.fuelPerHop);
    expect(next.visited).toContain(node.id);
    expect(['event', 'battle', 'lost']).toContain(next.status);
  });

  it('无效节点 id 不改变状态', () => {
    const s = createVoyage(1);
    expect(chooseNode(s, 'nope')).toBe(s);
  });

  it('非 choosing 状态不能重复选节点', () => {
    const s = chooseNode(createVoyage(1), createVoyage(1).nodes[0].id);
    expect(chooseNode(s, s.nodes[0]?.id ?? '')).toBe(s);
  });

  it('每类事件提供 2 个选项', () => {
    for (const kind of ['supply', 'relic', 'storm', 'merchant', 'star'] as const) {
      const choices = eventChoices({ id: 'x', layer: 0, slot: 0, kind, label: '', danger: 1 });
      expect(choices).toHaveLength(2);
      expect(choices[0].hint.length).toBeGreaterThan(0);
    }
  });

  it('补给事件补充燃料/船体', () => {
    let s = createVoyage(5);
    const supplyNode = { id: 'S', layer: 0, slot: 0, kind: 'supply' as const, label: '补给', danger: 1 };
    s = { ...s, status: 'event', current: supplyNode, resources: { ...s.resources, fuel: 30, hull: 40 } };
    const next = resolveEvent(s, 0);
    expect(next.resources.fuel).toBe(65);
    const repaired = resolveEvent(s, 1);
    expect(repaired.resources.hull).toBe(70);
  });

  it('战斗击毁敌舰后推进到下一层', () => {
    let s = createVoyage(7);
    const battleNode = { id: 'B', layer: 0, slot: 0, kind: 'battle' as const, label: '战斗', danger: 1 };
    s = {
      ...s, status: 'battle', current: battleNode, layer: 0,
      enemy: { name: '测试敌', hull: 5, maxHull: 5, attack: 1 },
    };
    const next = battleTurn(s, 'attack');
    expect(next.enemy).toBeNull();
    expect(next.layer).toBe(1);
    expect(next.resources.credits).toBeGreaterThan(20);
  });

  it('护盾优先吸收伤害，护盾耗尽后扣船体', () => {
    const battleNode = { id: 'B', layer: 0, slot: 0, kind: 'battle' as const, label: '战斗', danger: 1 };
    const base: VoyageState = {
      ...createVoyage(3), status: 'battle', current: battleNode,
      enemy: { name: '强敌', hull: 999, maxHull: 999, attack: 23 },
      resources: { fuel: 100, hull: 100, shield: 10, credits: 0 },
    };
    const next = battleTurn(base, 'defend'); // 伤害 23-10=13，护盾 10 吸收，溢出 3
    expect(next.resources.shield).toBe(0);
    expect(next.resources.hull).toBe(97);
  });
});

describe('深空远征 · 终局与确定性', () => {
  it('能走到胜利终局并获得结算分', () => {
    const s = play(20261210, "safe");
    expect(s.status).toBe('won');
    expect(s.layer).toBe(VOYAGE_CONFIG.layers);
    expect(s.score).toBeGreaterThan(500);
  });

  it('高危策略可能失败（存在挑战性）', () => {
    const s = play(42);
    expect(['won', 'lost']).toContain(s.status);
  });

  it('保守策略更易通关', () => {
    const s = play(42, 'safe');
    expect(s.status).toBe('won');
  });

  it('同 seed 同策略完全可复现', () => {
    const a = play(20261210), b = play(20261210);
    expect(a.status).toBe(b.status);
    expect(a.score).toBe(b.score);
    expect(a.resources).toEqual(b.resources);
    expect(a.log).toEqual(b.log);
  });

  it('applyVoyageAction 分流到正确处理器', () => {
    const s = createVoyage(1);
    const chosen = applyVoyageAction(s, { type: 'choose', nodeId: s.nodes[0].id });
    expect(chosen.visited).toHaveLength(1);
    expect(applyVoyageAction(chosen, { type: 'event', choice: 0 }).turns).toBeDefined();
  });
});

describe('深空远征 · 资源数值精度', () => {
  it('敌人攻击力与战斗后资源均为整数（避免船体出现浮点尾数）', () => {
    // 找一个 battle 节点进入战斗
    let battleState: VoyageState | null = null;
    for (let seed = 1; seed <= 20 && !battleState; seed++) {
      const g = generateLayer(seed, 8); // 后期层，缩放系数大
      const node = g.nodes.find((n) => n.kind === 'battle');
      if (!node) continue;
      const base = createVoyage(seed);
      const s = chooseNode({ ...base, layer: 8, seed, nodes: g.nodes, rng: g.rng, status: 'choosing' }, node.id);
      if (s.status === 'battle' && s.enemy) battleState = s;
    }
    expect(battleState).not.toBeNull();
    const s = battleState as VoyageState;
    expect(Number.isInteger(s.enemy!.attack)).toBe(true);
    const after = battleTurn(s, 'defend');
    for (const [k, v] of Object.entries(after.resources)) {
      expect(Number.isInteger(v), `${k} 应为整数，实际 ${v}`).toBe(true);
    }
  });
});
