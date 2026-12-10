/**
 * 星途导航 UI：独立面板，全部 DOM 自建，不依赖主应用样式类名以外的内容。
 * 顶部固定署名横幅（遵守原站二创署名要求，不可移除）。
 */

import { el } from '../../ui/widgets';
import { ATTRIBUTION } from './feature-flag';
import {
  CATEGORIES, DESTINATIONS, byId,
  type Destination, type RouteCategory,
} from './catalog';
import { DEFAULT_WARP, formatLy, leaderboard, planRoute, speak } from './planner';

export class StarRoutePanel {
  readonly root: HTMLElement;
  private fromSelect!: HTMLSelectElement;
  private toSelect!: HTMLSelectElement;
  private warpInput!: HTMLInputElement;
  private voiceToggle!: HTMLInputElement;
  private resultEl!: HTMLElement;
  private listEl!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private category: RouteCategory | 'all' = 'all';
  private voice = false;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'sr-panel');
    this.root.id = 'star-route-panel';
    parent.append(this.root);
    this.render();
  }

  /** 滚动到面板顶部（模块页选中时调用）。 */
  focus(): void {
    this.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private render(): void {
    // 署名横幅（置顶、醒目、不可移除）
    const banner = el('div', 'sr-attribution');
    banner.id = 'sr-attribution';
    const title = el('a', 'sr-attr-title', ATTRIBUTION.original);
    title.href = ATTRIBUTION.originalUrl;
    title.target = '_blank';
    title.rel = 'noopener noreferrer';
    banner.append(
      el('span', 'sr-attr-tag', '二创衍生'),
      title,
      el('span', 'sr-attr-sep', '·'),
      el('span', 'sr-attr-author', `原作者：${ATTRIBUTION.author}`),
      el('span', 'sr-attr-sep', '·'),
      el('span', 'sr-attr-derivative', ATTRIBUTION.derivative),
    );
    this.root.append(banner);

    this.root.append(el('div', 'sr-head', '✧ 星途导航 · 星际航线规划'));

    // 搜索 + 分类
    const searchRow = el('div', 'sr-search-row');
    this.searchInput = el('input', 'sr-search') as HTMLInputElement;
    this.searchInput.type = 'search';
    this.searchInput.id = 'sr-search';
    this.searchInput.placeholder = '搜索星球 / 恒星 / 星云…';
    this.searchInput.addEventListener('input', () => this.renderList());
    searchRow.append(this.searchInput);
    this.root.append(searchRow);

    const cats = el('div', 'chips sr-cats');
    cats.id = 'sr-categories';
    for (const c of [{ id: 'all' as const, label: '全部', icon: '◈' }, ...CATEGORIES]) {
      const btn = el('button', 'chip', `${c.icon} ${c.label}`) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.cat = c.id;
      btn.addEventListener('click', () => {
        this.category = c.id;
        for (const b of Array.from(cats.children) as HTMLElement[]) {
          b.classList.toggle('is-current', b.dataset.cat === c.id);
        }
        this.renderList();
      });
      cats.append(btn);
    }
    (cats.firstElementChild as HTMLElement)?.classList.add('is-current');
    this.root.append(cats);

    // 路线规划
    const routeBox = el('div', 'sr-route');
    routeBox.id = 'sr-route';
    routeBox.append(el('div', 'sr-sub', '▸ 规划航线'));

    const selects = el('div', 'sr-selects');
    this.fromSelect = this.makeSelect('sr-from', '出发地', 'earth');
    this.toSelect = this.makeSelect('sr-to', '目的地', 'alpha-cen');
    selects.append(this.fromSelect, this.toSelect);
    routeBox.append(selects);

    const controls = el('div', 'sr-controls');
    const warpLabel = el('label', 'sr-label', '曲速倍数');
    this.warpInput = el('input') as HTMLInputElement;
    this.warpInput.type = 'number';
    this.warpInput.min = '1';
    this.warpInput.step = '100';
    this.warpInput.value = String(DEFAULT_WARP);
    this.warpInput.id = 'sr-warp';
    warpLabel.append(this.warpInput);
    const voiceLabel = el('label', 'sr-label', '语音播报');
    this.voiceToggle = el('input') as HTMLInputElement;
    this.voiceToggle.type = 'checkbox';
    this.voiceToggle.id = 'sr-voice';
    voiceLabel.prepend(this.voiceToggle);
    controls.append(warpLabel, voiceLabel);
    routeBox.append(controls);

    const go = el('button', 'btn btn--apply', '🚀 规划航线') as HTMLButtonElement;
    go.type = 'button';
    go.id = 'sr-go';
    go.addEventListener('click', () => this.plan());
    routeBox.append(go);

    this.resultEl = el('div', 'sr-result');
    this.resultEl.id = 'sr-result';
    routeBox.append(this.resultEl);
    this.root.append(routeBox);

    // 目的地图鉴
    this.root.append(el('div', 'sr-sub', '▸ 目的地图鉴'));
    this.listEl = el('div', 'sr-list');
    this.listEl.id = 'sr-list';
    this.root.append(this.listEl);
    this.renderList();
  }

  private makeSelect(id: string, label: string, initial: string): HTMLSelectElement {
    const wrap = el('label', 'sr-select-wrap', label);
    const sel = el('select') as HTMLSelectElement;
    sel.id = id;
    for (const d of DESTINATIONS) {
      const opt = el('option', '', `${d.name} · ${d.distance}`) as HTMLOptionElement;
      opt.value = d.id;
      if (d.id === initial) opt.selected = true;
      sel.append(opt);
    }
    wrap.append(sel);
    return sel;
  }

  private plan(): void {
    const warp = Math.max(1, Number(this.warpInput.value) || DEFAULT_WARP);
    this.voice = this.voiceToggle.checked;
    const route = planRoute(this.fromSelect.value, this.toSelect.value, warp);
    if (!route) {
      this.resultEl.textContent = '请选择不同的出发地与目的地';
      return;
    }
    this.resultEl.innerHTML = '';
    const line = el('div', 'sr-result-line', route.text);
    const bar = el('div', 'sr-route-bar');
    const a = el('span', 'sr-route-dot', '●');
    a.style.color = route.from.color;
    const b = el('span', 'sr-route-dot', '◉');
    b.style.color = route.to.color;
    const track = el('span', 'sr-route-track');
    bar.append(a, track, b);
    this.resultEl.append(line, bar);
    speak(route.speech, this.voice);
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    const q = this.searchInput.value.trim().toLowerCase();
    const items = DESTINATIONS.filter((d) => {
      const catOk = this.category === 'all' || d.category === this.category;
      const qOk = !q || `${d.name} ${d.type} ${d.note ?? ''}`.toLowerCase().includes(q);
      return catOk && qOk;
    });
    if (!items.length) {
      this.listEl.append(el('div', 'sr-empty', '没有匹配的天体，换个关键词试试'));
      return;
    }
    const board = new Set(leaderboard(DESTINATIONS, 5).map((d) => d.id));
    for (const d of items.slice(0, 60)) {
      const card = el('button', 'sr-card') as HTMLButtonElement;
      card.type = 'button';
      card.dataset.dest = d.id;
      if (board.has(d.id)) card.classList.add('sr-card--top');
      const dot = el('span', 'sr-card-dot', '●');
      dot.style.color = d.color;
      card.append(
        dot,
        el('span', 'sr-card-name', d.name),
        el('span', 'sr-card-dist', d.distance),
        el('span', 'sr-card-type', d.type),
      );
      if (board.has(d.id)) card.append(el('span', 'sr-card-rank', '近邻 TOP5'));
      card.addEventListener('click', () => {
        this.toSelect.value = d.id;
        this.plan();
        this.resultEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      this.listEl.append(card);
    }
  }
}
