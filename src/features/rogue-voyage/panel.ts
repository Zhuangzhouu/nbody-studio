/**
 * 深空远征 UI：分层星图选节点 → 事件选择 → 回合制战斗 → 终局结算。
 * 资源 HUD（燃料/船体/护盾/金币）+ 事件日志 + 每日挑战（按日期 seed）。
 * 独立命名空间 rv-*；逻辑由 sim.ts 提供。
 */

import { el } from '../../ui/widgets';
import { SoundEngine } from '../../core/audio';
import {
  createVoyage, applyVoyageAction, eventChoices, VOYAGE_CONFIG,
  type VoyageState, type VoyageNode,
} from './sim';

const BEST_KEY = 'nbody.rogue-voyage.best';

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

/** 每日挑战 seed：当天日期字符串（本地时区） */
function dailySeed(): number {
  const d = new Date();
  return Number(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`) >>> 0;
}

const KIND_ICON: Record<string, string> = {
  supply: '⛽', battle: '⚔️', relic: '🏛️', storm: '🌩️', merchant: '🛒', star: '⭐',
};

export class RogueVoyagePanel {
  readonly root: HTMLElement;
  private map!: HTMLElement;
  private hud!: HTMLElement;
  private stage!: HTMLElement;
  private logEl!: HTMLElement;
  private bestEl!: HTMLElement;
  private s: VoyageState = createVoyage();
  private best = loadBest();
  private sfx = new SoundEngine();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'rv-panel');
    this.root.id = 'rogue-voyage-panel';
    parent.append(this.root);
    this.render();
    this.reset();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void { /* 无全局监听 */ }

  private render(): void {
    this.root.append(el('div', 'rv-head', '🛸 深空远征 · 选择航线、管理资源、穿越 5 层星域抵达终点'));

    this.hud = el('div', 'rv-hud'); this.hud.id = 'rv-hud';
    this.root.append(this.hud);

    const actions = el('div', 'chips rv-actions');
    const dailyBtn = el('button', 'chip', '📅 每日挑战') as HTMLButtonElement;
    dailyBtn.type = 'button'; dailyBtn.id = 'rv-daily';
    dailyBtn.addEventListener('click', () => { this.reset(dailySeed()); this.sfx.play('click'); });
    const newBtn = el('button', 'chip', '🎲 随机远征') as HTMLButtonElement;
    newBtn.type = 'button'; newBtn.id = 'rv-new';
    newBtn.addEventListener('click', () => { this.reset((Math.random() * 0xffffffff) >>> 0); this.sfx.play('click'); });
    const sameBtn = el('button', 'chip', '↺ 重开本图') as HTMLButtonElement;
    sameBtn.type = 'button'; sameBtn.id = 'rv-same';
    sameBtn.addEventListener('click', () => this.reset(this.s.seed));
    actions.append(dailyBtn, newBtn, sameBtn);
    this.root.append(actions);

    this.map = el('div', 'rv-map'); this.map.id = 'rv-map';
    this.stage = el('div', 'rv-stage'); this.stage.id = 'rv-stage';
    this.logEl = el('div', 'rv-log'); this.logEl.id = 'rv-log';
    this.bestEl = el('div', 'rv-best'); this.bestEl.id = 'rv-best';
    this.root.append(this.map, this.stage, this.logEl, this.bestEl);
    this.updateBest();
  }

  private reset(seed = 20261210): void {
    this.s = createVoyage(seed);
    this.refresh();
  }

  private act(action: Parameters<typeof applyVoyageAction>[1]): void {
    const before = this.s.status;
    this.s = applyVoyageAction(this.s, action);
    if (before === 'battle' && this.s.enemy === null) this.sfx.play('success');
    else this.sfx.play('click');
    if ((this.s.status === 'won' || this.s.status === 'lost') && this.s.score > this.best) {
      this.best = this.s.score;
      try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
      this.updateBest();
    }
    this.refresh();
  }

  private updateBest(): void {
    this.bestEl.textContent = this.best > 0 ? `最高分：${this.best} · 当前 seed ${this.s.seed}` : `最高分：暂无 · 当前 seed ${this.s.seed}`;
  }

  private refresh(): void {
    const s = this.s;
    const r = s.resources;
    // 资源经多次 clamp/伤害计算会带浮点尾数（如 90.99999999999999），显示需取整
    const num = (v: number) => String(Math.round(v));
    this.hud.textContent =
      `第 ${Math.min(s.layer + 1, VOYAGE_CONFIG.layers)}/${VOYAGE_CONFIG.layers} 层 · `
      + `⛽ 燃料 ${num(r.fuel)} · ❤️ 船体 ${num(r.hull)} · 🛡 护盾 ${num(r.shield)} · 💰 ${r.credits} · 分 ${s.score}`
      + (s.upgrades.length ? ` · 升级：${s.upgrades.join('、')}` : '');
    this.hud.dataset.status = s.status;
    this.updateBest();
    this.renderMap();
    this.renderStage();
    this.logEl.textContent = s.log.slice(-6).map((l) => `· ${l}`).join('\n');
  }

  private renderMap(): void {
    this.map.replaceChildren();
    // 50 层模式下只显示当前层附近的窗口（前后各 2 层），避免 50 列撑爆布局
    const lo = Math.max(0, this.s.layer - 2);
    const hi = Math.min(VOYAGE_CONFIG.layers - 1, this.s.layer + 2);
    for (let i = lo; i <= hi; i++) {
      const col = el('div', 'rv-layer');
      col.append(el('div', 'rv-layer-label', `第 ${i + 1} 层`));
      const reached = i < this.s.layer;
      const current = i === this.s.layer && (this.s.status === 'choosing' || this.s.status === 'event' || this.s.status === 'battle');
      for (let j = 0; j < 3; j++) {
        const dot = el('span', 'rv-dot', '·');
        const visited = this.s.visited.some((id) => id === `L${i}S${j}`);
        dot.classList.toggle('is-visited', visited);
        dot.classList.toggle('is-current', current && this.s.nodes.some((n) => n.slot === j));
        dot.classList.toggle('is-reached', reached);
        col.append(dot);
      }
      this.map.append(col);
    }
  }

  private renderStage(): void {
    this.stage.replaceChildren();
    const s = this.s;
    if (s.status === 'won') {
      this.stage.append(
        el('div', 'rv-result-title', '🏆 远征成功'),
        el('div', 'rv-result-score', `最终得分 ${s.score}`),
        el('div', 'rv-result-sub', `seed ${s.seed} · 用时 ${s.turns} 回合 · 剩余船体 ${Math.round(s.resources.hull)}`),
      );
      this.sfx.play('phase');
      return;
    }
    if (s.status === 'lost') {
      this.stage.append(
        el('div', 'rv-result-title rv-fail', '💀 远征失败'),
        el('div', 'rv-result-score', `得分 ${s.score}`),
        el('div', 'rv-result-sub', `seed ${s.seed} · 倒在第 ${s.layer + 1} 层 · 试试选补给节点`),
      );
      this.sfx.play('error');
      return;
    }
    if (s.status === 'choosing') {
      const title = el('div', 'rv-stage-title', `选择第 ${s.layer + 1} 层的航线（跃迁消耗 ${VOYAGE_CONFIG.fuelPerHop} 燃料）`);
      const grid = el('div', 'rv-nodes');
      for (const node of s.nodes) grid.append(this.nodeCard(node));
      this.stage.append(title, grid);
      return;
    }
    if (s.status === 'battle' && s.enemy) {
      const e = s.enemy;
      const title = el('div', 'rv-stage-title', `⚔️ ${e.name} 拦截 · 敌舰 ${e.hull}/${e.maxHull}`);
      const bar = el('div', 'rv-enemy-bar');
      bar.style.setProperty('--pct', `${Math.max(0, e.hull / e.maxHull * 100)}%`);
      const btns = el('div', 'chips rv-choices');
      for (const [move, label] of [['attack', '⚔️ 攻击'], ['defend', '🛡 防御'], ['retreat', '💨 撤退']] as const) {
        const b = el('button', 'chip', label) as HTMLButtonElement;
        b.type = 'button'; b.dataset.move = move;
        b.addEventListener('click', () => this.act({ type: 'battle', move }));
        btns.append(b);
      }
      this.stage.append(title, bar, el('div', 'rv-hint', `敌方攻击力 ${e.attack} · 防御可减少 7 点伤害`), btns);
      return;
    }
    if (s.status === 'event' && s.current) {
      const node = s.current;
      this.stage.append(
        el('div', 'rv-stage-title', `${KIND_ICON[node.kind] ?? '✦'} ${node.label}（危险度 ${node.danger}）`),
        el('div', 'rv-hint', '选择你的应对方式：'),
      );
      const btns = el('div', 'rv-choices');
      eventChoices(node).forEach((ch, i) => {
        const b = el('button', 'rv-choice') as HTMLButtonElement;
        b.type = 'button'; b.dataset.choice = String(i);
        b.append(el('span', 'rv-choice-text', ch.text), el('span', 'rv-choice-hint', ch.hint));
        b.addEventListener('click', () => this.act({ type: 'event', choice: i }));
        btns.append(b);
      });
      this.stage.append(btns);
    }
  }

  private nodeCard(node: VoyageNode): HTMLElement {
    const card = el('button', 'rv-node') as HTMLButtonElement;
    card.type = 'button';
    card.dataset.node = node.id;
    card.style.setProperty('--danger', String(node.danger));
    card.append(
      el('span', 'rv-node-icon', KIND_ICON[node.kind] ?? '✦'),
      el('span', 'rv-node-label', node.label),
      el('span', 'rv-node-danger', '危险 ' + '●'.repeat(node.danger) + '○'.repeat(3 - node.danger)),
    );
    card.addEventListener('click', () => this.act({ type: 'choose', nodeId: node.id }));
    return card;
  }
}
