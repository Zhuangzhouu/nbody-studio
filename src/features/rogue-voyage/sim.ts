/**
 * 深空远征 Roguelike 核心逻辑（纯函数，可独立测试）。
 *
 * 每层 2–3 个星节点，玩家选一个降落触发事件；资源有燃料/船体/护盾/金币。
 * 事件类型：补给、战斗、遗迹、风暴、商人、Star。战斗为回合制（攻击/防御/撤退）。
 * 星图与事件由 seed 确定性生成：同 seed + 同选择序列完全可复现。
 * 5 层后抵达终点判定通关；船体或燃料归零则失败。
 */

export type EventKind = 'supply' | 'battle' | 'relic' | 'storm' | 'merchant' | 'star';
export type VoyageStatus = 'choosing' | 'event' | 'battle' | 'won' | 'lost';

export interface VoyageNode {
  id: string;
  layer: number;
  slot: number;
  kind: EventKind;
  label: string;
  danger: number;  // 1..3
}

export interface Resources {
  fuel: number;    // 0..100
  hull: number;    // 0..100
  shield: number;  // 0..100
  credits: number; // 金币
}

export interface Enemy {
  name: string;
  hull: number;
  maxHull: number;
  attack: number;
}

export interface VoyageState {
  seed: number;
  rng: number;
  layer: number;          // 当前层（0-based）
  nodes: readonly VoyageNode[];
  visited: readonly string[];
  resources: Resources;
  status: VoyageStatus;
  current: VoyageNode | null;
  enemy: Enemy | null;
  log: readonly string[];
  upgrades: readonly string[];
  turns: number;
  score: number;
}

export type VoyageAction =
  | { type: 'choose'; nodeId: string }
  | { type: 'event'; choice: number }
  | { type: 'battle'; move: 'attack' | 'defend' | 'retreat' };

export const VOYAGE_CONFIG = {
  layers: 50,
  start: { fuel: 100, hull: 100, shield: 60, credits: 20 },
  fuelPerHop: 2,
  starReward: 220,
  relicReward: 140,
} as const;

/** mulberry32，与 warp-runner 同构但独立。 */
function nextRandom(state: number): { v: number; rng: number } {
  let t = (state + 0x6d2b79f5) | 0;
  let x = t;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  const v = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  return { v, rng: t };
}

const EVENT_META: Record<EventKind, { label: string; danger: number }> = {
  supply: { label: '补给站', danger: 1 },
  battle: { label: '海盗拦截', danger: 2 },
  relic: { label: '古代遗迹', danger: 2 },
  storm: { label: '离子风暴', danger: 2 },
  merchant: { label: '流浪商人', danger: 1 },
  star: { label: '未知星体', danger: 3 },
};

/** 生成一层的节点（2–3 个，事件类型由 seed 决定） */
export function generateLayer(seed: number, layer: number): { nodes: VoyageNode[]; rng: number } {
  let rng = (seed + layer * 7919) >>> 0;
  const count = layer === VOYAGE_CONFIG.layers - 1 ? 3 : 2 + (nextRandom(rng).v > 0.5 ? 1 : 0);
  const kinds: EventKind[] = ['supply', 'battle', 'relic', 'storm', 'merchant', 'star'];
  const nodes: VoyageNode[] = [];
  for (let slot = 0; slot < count; slot++) {
    const r1 = nextRandom(rng); rng = r1.rng;
    const kind = kinds[Math.floor(r1.v * kinds.length)];
    const node: VoyageNode = {
      id: `L${layer}S${slot}`,
      layer, slot, kind,
      label: EVENT_META[kind].label,
      danger: Math.min(3, EVENT_META[kind].danger + (layer >= 3 ? 1 : 0)),
    };
    nodes.push(node);
  }
  return { nodes, rng };
}

export function createVoyage(seed = 20261210): VoyageState {
  const layer = generateLayer(seed, 0);
  return {
    seed: seed >>> 0,
    rng: layer.rng,
    layer: 0,
    nodes: layer.nodes,
    visited: [],
    resources: { ...VOYAGE_CONFIG.start },
    status: 'choosing',
    current: null,
    enemy: null,
    log: ['远征开始：选择第一层的航线。燃料会在每次跃迁时消耗。'],
    upgrades: [],
    turns: 0,
    score: 0,
  };
}

function clamp(v: number, lo = 0, hi = 100): number { return Math.max(lo, Math.min(hi, v)); }

function withLog(s: VoyageState, msg: string): VoyageState {
  return { ...s, log: [...s.log.slice(-11), msg] };
}

function enemyFor(node: VoyageNode, layer: number): Enemy {
  // 层数缩放封顶 14（提高后期难度，但仍避免强度爆炸导致必死）
  const scale = Math.min(layer, 9);
  const hull = 30 + scale * 8 + node.danger * 6;
  // attack 取整：小数伤害会让船体出现 90.99999999999999 这类浮点尾数
  const attack = Math.round(7 + scale * 1.8 + node.danger);
  return { name: ['扫描无人机', '海盗护卫舰', '废弃守卫', '虚空掠食者'][layer % 4], hull, maxHull: hull, attack };
}

/** 选择一个节点：扣燃料、进入事件或战斗 */
export function chooseNode(s: VoyageState, nodeId: string): VoyageState {
  if (s.status !== 'choosing') return s;
  const node = s.nodes.find((n) => n.id === nodeId);
  if (!node) return s;
  const res = { ...s.resources, fuel: clamp(s.resources.fuel - VOYAGE_CONFIG.fuelPerHop) };
  if (res.fuel <= 0) {
    return withLog({ ...s, resources: res, status: 'lost' }, '燃料耗尽，远征船漂离航道。');
  }
  let next: VoyageState = {
    ...s, resources: res, current: node, visited: [...s.visited, nodeId],
    status: node.kind === 'battle' ? 'battle' : 'event',
    enemy: node.kind === 'battle' ? enemyFor(node, s.layer) : null,
  };
  next = withLog(next, `跃迁至 ${node.label}（危险度 ${node.danger}） · 燃料 -${VOYAGE_CONFIG.fuelPerHop}`);
  return next;
}

/** 事件选项：返回两个或三个可选的分支文本与效果。 */
export function eventChoices(node: VoyageNode): Array<{ text: string; hint: string }> {
  switch (node.kind) {
    case 'supply': return [
      { text: '补充燃料', hint: '燃料 +35' },
      { text: '维修船体', hint: '船体 +30，护盾 +10' },
    ];
    case 'relic': return [
      { text: '解析遗迹', hint: '大概率获得金币与分数，小概率触发陷阱' },
      { text: '谨慎绕行', hint: '安全，护盾 +10' },
    ];
    case 'storm': return [
      { text: '硬闯风暴', hint: '船体 -18，但分数 +90' },
      { text: '绕行规避', hint: '燃料 -10，安全通过' },
    ];
    case 'merchant': return [
      { text: '购买护盾（30 金币）', hint: '护盾 +40' },
      { text: '出售情报', hint: '金币 +25，分数 +40' },
    ];
    case 'star': return [
      { text: '近距离观测', hint: '高分奖励，船体有风险' },
      { text: '远距扫描', hint: '稳定获得分数' },
    ];
    default: return [];
  }
}

/** 执行事件选择 */
export function resolveEvent(s: VoyageState, choice: number): VoyageState {
  if (s.status !== 'event' || !s.current) return s;
  const node = s.current;
  const r = nextRandom(s.rng); const rng = r.rng;
  const res = { ...s.resources };
  let next: VoyageState = { ...s, rng };
  let msg = '';

  if (node.kind === 'supply') {
    if (choice === 0) { res.fuel = clamp(res.fuel + 35); msg = '补给完成：燃料 +35'; }
    else { res.hull = clamp(res.hull + 30); res.shield = clamp(res.shield + 10); msg = '维修完成：船体 +30，护盾 +10'; }
  } else if (node.kind === 'relic') {
    if (choice === 0) {
      if (r.v < 0.78) { const gain = VOYAGE_CONFIG.relicReward; res.credits += 30; next = { ...next, score: next.score + gain }; msg = `解析成功：+30 金币，+${gain} 分`; }
      else { res.hull = clamp(res.hull - 20); msg = '遗迹陷阱：船体 -20'; }
    } else { res.shield = clamp(res.shield + 10); msg = '谨慎绕行：护盾 +10'; }
  } else if (node.kind === 'storm') {
    if (choice === 0) { res.hull = clamp(res.hull - 18); next = { ...next, score: next.score + 90 }; msg = '硬闯风暴：船体 -18，+90 分'; }
    else { res.fuel = clamp(res.fuel - 10); msg = '绕行规避：燃料 -10'; }
  } else if (node.kind === 'merchant') {
    if (choice === 0) {
      if (res.credits >= 30) { res.credits -= 30; res.shield = clamp(res.shield + 40); msg = '交易成功：护盾 +40'; }
      else msg = '金币不足，商人摇头离开';
    } else { res.credits += 25; next = { ...next, score: next.score + 40 }; msg = '出售情报：+25 金币，+40 分'; }
  } else if (node.kind === 'star') {
    if (choice === 0) {
      next = { ...next, score: next.score + VOYAGE_CONFIG.starReward };
      if (r.v < 0.4) { res.hull = clamp(res.hull - 25); msg = `近距离观测：+${VOYAGE_CONFIG.starReward} 分，辐射灼伤船体 -25`; }
      else msg = `近距离观测：+${VOYAGE_CONFIG.starReward} 分，发现新光谱特征`;
      next = { ...next, upgrades: [...next.upgrades, '星体光谱仪'] };
    } else { next = { ...next, score: next.score + 70 }; msg = '远距扫描：+70 分'; }
  }

  next = { ...next, resources: res };
  next = withLog(next, msg);
  return advance(next);
}

/** 战斗回合：攻击/防御/撤退 */
export function battleTurn(s: VoyageState, move: 'attack' | 'defend' | 'retreat'): VoyageState {
  if (s.status !== 'battle' || !s.enemy) return s;
  const r = nextRandom(s.rng); const rng = r.rng;
  const enemy = { ...s.enemy };
  const res = { ...s.resources };
  let next: VoyageState = { ...s, rng, turns: s.turns + 1 };
  let msg = '';

  if (move === 'retreat') {
    const escaped = r.v < 0.55;
    if (escaped) {
      res.fuel = clamp(res.fuel - 8);
      next = { ...next, resources: res, status: 'event', enemy: null };
      msg = '成功脱离战斗：燃料 -8';
      // 撤退后视为该事件已结束，直接进入下一层
      next = withLog(next, msg);
      return advance(next);
    }
    msg = '撤退失败，敌人追击';
  } else {
    const dmg = Math.round(15 + r.v * 11 + (move === 'defend' ? -4 : 0));
    enemy.hull -= dmg;
    msg = `对 ${enemy.name} 造成 ${dmg} 伤害`;
    if (enemy.hull <= 0) {
      const reward = 40 + s.layer * 15;
      res.credits += reward;
      next = { ...next, resources: res, score: next.score + 100 + s.layer * 30, enemy: null, status: 'event' };
      msg += ` · 击毁敌舰，+${reward} 金币`;
      next = withLog(next, msg);
      return advance(next);
    }
  }

  // 敌方回合
  const hit = Math.max(2, enemy.attack - (move === 'defend' ? 10 : 0));
  if (res.shield > 0) {
    const absorbed = Math.min(res.shield, hit);
    res.shield -= absorbed;
    const spill = hit - absorbed;
    res.hull = clamp(res.hull - spill);
    msg += ` · 护盾吸收 ${absorbed}${spill ? `，船体 -${spill}` : ''}`;
  } else {
    res.hull = clamp(res.hull - hit);
    msg += ` · 船体 -${hit}`;
  }

  next = { ...next, enemy, resources: res };
  if (res.hull <= 0) {
    next = { ...next, status: 'lost' };
    msg += ' · 船体损毁，远征失败';
  }
  return withLog(next, msg);
}

/** 结束当前节点，推进到下一层或终局 */
function advance(s: VoyageState): VoyageState {
  const nextLayer = s.layer + 1;
  const bonus = s.resources.hull + s.resources.shield + s.resources.fuel;
  // 每 5 层里程碑补给：防止 50 层长跑因资源枯竭变成必死局
  const milestone = nextLayer > 0 && nextLayer % 5 === 0 && nextLayer < VOYAGE_CONFIG.layers;
  const res = milestone
    ? { ...s.resources, fuel: clamp(s.resources.fuel + 10), hull: clamp(s.resources.hull + 22), shield: clamp(s.resources.shield + 22) }
    : s.resources;
  let next: VoyageState = {
    ...s,
    resources: res,
    layer: nextLayer,
    current: null,
    status: nextLayer >= VOYAGE_CONFIG.layers ? 'won' : 'choosing',
    score: s.score + (nextLayer >= VOYAGE_CONFIG.layers ? Math.round(bonus * 2) : 0),
  };
  if (next.status === 'choosing') {
    const g = generateLayer(next.seed, nextLayer);
    next = { ...next, nodes: g.nodes, rng: g.rng };
    next = withLog(next, `跃迁至第 ${nextLayer + 1} 层 · 剩余燃料 ${next.resources.fuel}${milestone ? ' · 🏁 里程碑补给 +10 燃料/+6 船体' : ''}`);
  } else {
    next = withLog(next, `抵达终点！最终得分 ${next.score}`);
  }
  return next;
}

/** 对状态施加一个玩家动作（事件为简化入口：battle/choose 各走对应分支） */
export function applyVoyageAction(s: VoyageState, action: VoyageAction): VoyageState {
  switch (action.type) {
    case 'choose': return chooseNode(s, action.nodeId);
    case 'event': return resolveEvent(s, action.choice);
    case 'battle': return battleTurn(s, action.move);
  }
}
