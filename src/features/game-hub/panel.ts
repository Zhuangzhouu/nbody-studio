/**
 * 游戏厅 UI：跨游戏成绩墙、成就勋章、段位进度、每日挑战种子。
 * 只读各游戏的 localStorage 成绩，不写入；进入游戏由模块页负责。
 * 独立命名空间 gh-*；逻辑由 state.ts 提供。
 */

import { el } from '../../ui/widgets';
import {
  GAME_RECORDS, ACHIEVEMENTS, RANKS, readAllScores, unlockedAchievements,
  totalScore, rankOf, dailySeed,
} from './state';

export class GameHubPanel {
  readonly root: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'gh-panel');
    this.root.id = 'game-hub-panel';
    parent.append(this.root);
    this.render();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void { /* 无监听 */ }

  /** 重新读取成绩（从游戏返回后可刷新） */
  refresh(): void { this.root.replaceChildren(); this.render(); }

  private render(): void {
    const scores = readAllScores();
    const unlocked = unlockedAchievements(scores);
    const total = totalScore(scores);
    const rank = rankOf(total);
    const rankMin = RANKS[rank.index].min;
    const pct = rank.nextMin === null ? 100
      : Math.max(0, Math.min(100, (total - rankMin) / (rank.nextMin - rankMin) * 100));

    this.root.append(el('div', 'gh-head', '🏆 星际游戏厅 · 成绩、勋章与段位'));
    this.root.append(el('div', 'gh-sub', '所有小游戏成绩自动汇总在此 · 通关或刷新分数后回到本页即可看到更新'));

    // 段位卡
    const rankCard = el('div', 'gh-rank');
    rankCard.id = 'gh-rank';
    const rankName = el('div', 'gh-rank-name', `${rank.name}`);
    rankName.id = 'gh-rank-name';
    const rankScore = el('div', 'gh-rank-score', `总积分 ${total}`);
    rankScore.id = 'gh-rank-score';
    const bar = el('div', 'gh-rank-bar');
    bar.style.setProperty('--pct', `${pct}%`);
    rankCard.append(
      el('div', 'gh-rank-icon', '✦'),
      el('div', 'gh-rank-body', ''),
    );
    rankCard.querySelector('.gh-rank-body')?.append(rankName, rankScore, bar,
      el('div', 'gh-rank-next', rank.nextMin === null ? '已达最高段位' : `距下一段位还差 ${rank.nextMin - total} 分`));
    this.root.append(rankCard);

    // 成绩墙
    const scoreTitle = el('div', 'gh-section-title', '🎮 游戏成绩墙（点模块页进入游戏）');
    const grid = el('div', 'gh-grid');
    grid.id = 'gh-grid';
    for (const g of GAME_RECORDS) {
      const v = scores[g.id] ?? 0;
      const card = el('div', 'gh-game');
      card.dataset.game = g.id;
      card.append(
        el('span', 'gh-game-icon', g.icon),
        el('span', 'gh-game-name', g.name),
        el('span', `gh-game-score${v > 0 ? ' is-set' : ''}`, v > 0 ? `${v} ${g.unit}` : '暂无成绩'),
      );
      grid.append(card);
    }
    this.root.append(scoreTitle, grid);

    // 成就墙
    const achTitle = el('div', 'gh-section-title', `🎖️ 成就勋章（${unlocked.length}/${ACHIEVEMENTS.length}）`);
    const achGrid = el('div', 'gh-achievements');
    achGrid.id = 'gh-achievements';
    for (const a of ACHIEVEMENTS) {
      const got = unlocked.includes(a.id);
      const card = el('div', `gh-ach${got ? ' is-unlocked' : ''}`);
      card.dataset.ach = a.id;
      card.append(
        el('span', 'gh-ach-icon', got ? a.icon : '🔒'),
        el('div', 'gh-ach-body', ''),
      );
      card.querySelector('.gh-ach-body')?.append(
        el('div', 'gh-ach-name', a.name),
        el('div', 'gh-ach-desc', a.desc),
      );
      achGrid.append(card);
    }
    this.root.append(achTitle, achGrid);

    // 每日挑战
    const seed = dailySeed();
    const daily = el('div', 'gh-daily');
    daily.id = 'gh-daily';
    daily.append(
      el('div', 'gh-daily-title', '📅 今日挑战'),
      el('div', 'gh-daily-seed', `种子 ${seed} · 全服同图（深空远征 / 曲速穿行可输入此种子复现）`),
      el('div', 'gh-daily-hint', '每天 0 点更新；在模块页进入游戏后用「每日挑战」按钮载入'),
    );
    this.root.append(daily);
  }
}
