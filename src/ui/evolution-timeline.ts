/**
 * 恒星演化时间轴 UI：彩色生命条 + 赫罗图（HR）轨迹 + 光谱徽标。
 * 蓝回圈在 HR 图上是从红超巨星（右下）折返到蓝色（左上）再回落的环。
 * 默认展开、面板顶部，打开即可见。
 */

import {
  buildEvolutionTimeline,
  fmtMyrShort,
  hrToView,
  phaseAt,
  buildMultiTimeline,
  type EvolutionTimelineModel,
  type MultiTimelineModel,
} from '../core/evolution-timeline';
import { SPECTRAL_TABLE, representativeMassFor } from '../core/stellar';
import type { StellarEvent } from '../core/types';
import type { EvolutionTimelineModel as TimelineModel } from '../core/evolution-timeline';
import { el } from './widgets';

export interface TimelineRenderState {
  myr: number;
  events: StellarEvent[];
}

/** SVG 命名空间元素工厂。 */
function svg(tag: string, attrs: Record<string, string> = {}): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export class EvolutionTimeline {
  readonly root: HTMLElement;
  private model: EvolutionTimelineModel;
  private bar: HTMLElement;
  private labels: HTMLElement;
  private cursor: HTMLElement;
  private caption: HTMLElement;
  private eventLayer: HTMLElement;
  private hrSvg: SVGSVGElement;
  private hrCursor: SVGCircleElement;
  private phaseBadge: HTMLElement;
  private spectralStrip: HTMLElement;

  constructor(
    private mass: number,
    /** 点击光谱色带格子时回调，传入该型的代表质量与显式光谱型。 */
    private onPickSpectral?: (mass: number, spectral: string) => void,
  ) {
    this.model = buildEvolutionTimeline(mass);
    this.root = el('div', 'evo-timeline');
    this.root.id = 'evo-timeline';

    const head = el('div', 'evo-head');
    head.append(el('span', 'evo-title', '恒星生命线'));
    this.caption = el('span', 'evo-caption', '');
    head.append(this.caption);
    this.root.append(head);

    // 光谱徽标（O B A F G K M 色带，当前光谱型高亮）
    this.spectralStrip = el('div', 'evo-spectral');
    this.spectralStrip.id = 'evo-spectral';
    this.root.append(this.spectralStrip);

    const track = el('div', 'evo-track');
    this.bar = el('div', 'evo-bar');
    this.eventLayer = el('div', 'evo-events');
    this.cursor = el('div', 'evo-cursor');
    track.append(this.bar, this.eventLayer, this.cursor);
    this.root.append(track);
    this.labels = el('div', 'evo-labels');
    this.root.append(this.labels);

    // HR 图（温度-光度轨迹，蓝回圈在此可见）
    const hrTitle = el('div', 'evo-hr-title', '赫罗图轨迹 · 蓝（热）← → 红（冷），越往上越亮');
    this.hrSvg = svg('svg', { viewBox: '0 0 160 90', class: 'evo-hr' }) as SVGSVGElement;
    this.hrSvg.id = 'evo-hr';
    this.hrCursor = svg('circle', { r: '3', fill: '#fff', stroke: '#0b101c', 'stroke-width': '1' }) as SVGCircleElement;
    this.phaseBadge = el('span', 'evo-phase-badge', '');
    this.phaseBadge.id = 'evo-phase-badge';
    const hrFoot = el('div', 'evo-hr-foot');
    hrFoot.append(this.phaseBadge);
    this.root.append(hrTitle, this.hrSvg, hrFoot);

    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  private metallicity = 0.014;
  /** 外部覆盖模型（特殊/假想天体用），设置后不再按质量推导。 */
  private override: TimelineModel | null = null;
  /** 假想星：物理时间 → 假想时间轴的映射比例（总时长比），避免时间尺度错位。 */
  private timeScale = 1;
  /** 假想星的相位事件（文案 + 时刻），在日志与时间轴上打点。 */
  private specialEvents: Array<{ t: number; text: string; remnant?: string }> = [];

  private explicitType: string | undefined;
  /** fun(250) 多星模式：非空时渲染多行生命线与多条 HR 轨迹。 */
  private multi: MultiTimelineModel | null = null;
  private multiCursors: HTMLElement[] = [];

  /**
   * 切换到多星模式：多颗恒星共用一条时间轴，每颗一行生命条 + 一条 HR 轨迹。
   * 传入空数组或单元素会退化为单星模式。
   */
  setMulti(
    stars: Array<{ mass: number; name?: string; color?: string; ageMyr?: number }>,
    metallicity?: number,
  ): void {
    if (metallicity !== undefined) this.metallicity = metallicity;
    if (stars.length <= 1) {
      this.multi = null;
      this.setMass(stars[0]?.mass ?? 1, metallicity, undefined);
      return;
    }
    this.multi = buildMultiTimeline(stars, this.metallicity);
    this.override = null;
    this.timeScale = 1;
    this.specialEvents = [];
    this.mass = stars[0].mass;
    this.root.classList.add('evo-multi');
    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  /** 当前是否处于多星模式。 */
  get isMultiMode(): boolean { return this.multi !== null; }

  setMass(mass: number, metallicity?: number, explicitType?: string): void {
    this.mass = mass;
    this.multi = null;
    this.root.classList.remove('evo-multi');
    if (metallicity !== undefined) this.metallicity = metallicity;
    this.explicitType = explicitType;
    this.override = null;
    this.timeScale = 1;
    this.specialEvents = [];
    this.model = buildEvolutionTimeline(mass, this.metallicity, explicitType);
    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  /**
   * 切换到特殊/假想天体模型。
   * @param proxyTotalMyr 代理质量在物理内核里的真实寿命，用于把物理时钟映射到假想时间轴
   * @param specialEvents 假想星各相位的事件文案（含时刻）
   */
  setModel(
    model: TimelineModel,
    proxyTotalMyr?: number,
    specialEvents?: Array<{ t: number; text: string; remnant?: string }>,
  ): void {
    this.override = model;
    this.model = model;
    this.timeScale = proxyTotalMyr && proxyTotalMyr > 0 && Number.isFinite(model.totalMyr)
      ? model.totalMyr / proxyTotalMyr : 1;
    this.specialEvents = specialEvents ?? [];
    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  /** 当前是否处于假想星模式。 */
  get isSpecialMode(): boolean { return this.override !== null; }

  /** 多星静态渲染：每颗星一行相位条 + 标签，HR 图叠加多条轨迹。 */
  private renderStaticMulti(): void {
    const m = this.multi!;
    this.multiCursors = [];
    for (const member of m.members) {
      const row = el('div', 'evo-multi-row');
      const name = el('span', 'evo-multi-name', member.label);
      name.style.color = member.color;
      const track = el('div', 'evo-multi-track');
      const bar = el('div', 'evo-bar');
      for (const p of member.model.phases) {
        const seg = el('div', 'evo-seg');
        seg.style.background = p.color;
        const span = p.endMyr - p.startMyr;
        seg.style.flex = Number.isFinite(span) ? String(Math.max(span, 0.00001)) : '0';
        if (!Number.isFinite(span)) seg.style.display = 'none';
        seg.title = `${member.label} · ${p.label}（${p.code}）· ${fmtMyrShort(p.startMyr)} → ${fmtMyrShort(p.endMyr)}`;
        bar.append(seg);
      }
      const cursor = el('div', 'evo-cursor');
      cursor.style.background = member.color;
      track.append(bar, cursor);
      row.append(name, track);
      this.bar.append(row);
      this.multiCursors.push(cursor);
    }
    this.caption.textContent = `${m.members.length} 颗恒星 · 共同尺度 ${fmtMyrShort(m.totalMyr)}`;
    this.labels.innerHTML = '';
    this.spectralStrip.innerHTML = '';
    this.renderHrMulti();
  }

  /** 多星 HR 轨迹：每颗星一条独立颜色的折线。 */
  private renderHrMulti(): void {
    while (this.hrSvg.firstChild) this.hrSvg.removeChild(this.hrSvg.firstChild);
    for (let i = 0; i <= 4; i++) {
      const x = 6 + (i / 4) * 148;
      this.hrSvg.append(svg('line', { x1: String(x), y1: '6', x2: String(x), y2: '84', stroke: 'rgba(120,160,220,0.12)', 'stroke-width': '0.5' }));
      const y = 6 + (i / 4) * 78;
      this.hrSvg.append(svg('line', { x1: '6', y1: String(y), x2: '154', y2: String(y), stroke: 'rgba(120,160,220,0.12)', 'stroke-width': '0.5' }));
    }
    const t1 = svg('text', { x: '6', y: '89', fill: '#8ea0be', 'font-size': '6' });
    t1.textContent = '热 O/B';
    const t2 = svg('text', { x: '154', y: '89', fill: '#8ea0be', 'font-size': '6', 'text-anchor': 'end' });
    t2.textContent = '冷 K/M';
    this.hrSvg.append(t1, t2);
    for (const member of this.multi!.members) {
      const pts = member.model.hrPoints.map((p) => {
        const v = hrToView(p.logT, p.logL);
        return { x: 6 + v.x * 148, y: 6 + v.y * 78 };
      });
      for (let i = 1; i < pts.length; i++) {
        this.hrSvg.append(svg('line', {
          x1: String(pts[i - 1].x), y1: String(pts[i - 1].y),
          x2: String(pts[i].x), y2: String(pts[i].y),
          stroke: member.color, 'stroke-width': '1.4', 'stroke-opacity': '0.85',
        }));
      }
      for (const p of pts) {
        this.hrSvg.append(svg('circle', { cx: String(p.x), cy: String(p.y), r: '1.8', fill: member.color }));
      }
    }
    this.hrSvg.append(this.hrCursor);
  }

  renderStatic(): void {
    this.bar.innerHTML = '';
    this.labels.innerHTML = '';
    this.spectralStrip.innerHTML = '';
    if (this.multi) { this.renderStaticMulti(); return; }
    const total = this.model.totalMyr;

    for (const p of this.model.phases) {
      const seg = el('div', 'evo-seg');
      seg.style.background = p.color;
      const span = p.endMyr - p.startMyr;
      seg.style.flex = Number.isFinite(span) ? String(Math.max(span, 0.00001)) : '0';
      if (!Number.isFinite(span)) seg.style.display = 'none';
      seg.title = `${p.label}（${p.code}）· ${fmtMyrShort(p.startMyr)} → ${fmtMyrShort(p.endMyr)}\n光谱 ${p.spectral} · ${p.tempK} K · ${p.luminosity} L☉${p.blueLoop ? '\n★ 蓝回圈：表面温度回升' : ''}`;
      this.bar.append(seg);

      const lab = el('span', `evo-label${p.blueLoop ? ' evo-label--loop' : ''}`, p.label);
      lab.style.color = p.color;
      this.labels.append(lab);
    }

    // 光谱色带：完整 O B A F G K M 七格。
    // O/B/A/F/G/K 用 SPECTRAL_TABLE 真源；M 型不参与 auto 推导（表内归褐矮星），
    // 但显式指定与 RGB/AGB 相位会用 M，故用 STELLAR_COLORS 的 M 色补齐。
    const spectralCells: Array<{ type: string; color: string; tempK: number; label: string }> =
      SPECTRAL_TABLE.filter((b) => ['O', 'B', 'A', 'F', 'G', 'K'].includes(b.type))
        .map((b) => ({ type: b.type, color: b.color, tempK: b.tempK, label: b.label }));
    spectralCells.push({ type: 'M', color: '#ffcc6f', tempK: 3000, label: 'M 型红矮星' });
    for (const band of spectralCells) {
      const cell = el('button', 'evo-spec-cell', band.type);
      cell.type = 'button';
      cell.style.background = band.color;
      cell.dataset.spectral = band.type;
      const rep = representativeMassFor(band.type);
      cell.title = rep === undefined
        ? `${band.type} 型 · ${band.tempK} K · ${band.label}`
        : `${band.type} 型 · ${band.tempK} K · ${band.label}\n点击跳到代表质量 ${rep} M☉`;
      cell.disabled = rep === undefined;
      if (rep !== undefined) {
        cell.addEventListener('click', () => this.onPickSpectral?.(rep, band.type));
      }
      this.spectralStrip.append(cell);
    }

    const head = this.model.name
      ? `${this.model.name} · ${this.model.mass.toFixed(2)} M☉`
      : `${this.model.mass.toFixed(2)} M☉ · 出生 ${this.model.spectral} 型`;
    this.caption.textContent = `${head} · ${
      this.model.tempK >= 1e5 ? this.model.tempK.toExponential(1) : Math.round(this.model.tempK)
    } K · ${this.model.stable ? '永驻' : `寿命 ${fmtMyrShort(this.model.totalMyr)} → ${this.model.remnant}`}`;

    this.renderHr();
  }

  /** 画 HR 轨迹折线；蓝回圈段用醒目蓝色加粗。 */
  private renderHr(): void {
    while (this.hrSvg.firstChild) this.hrSvg.removeChild(this.hrSvg.firstChild);
    // 背景网格
    for (let i = 0; i <= 4; i++) {
      const x = 6 + (i / 4) * 148;
      this.hrSvg.append(svg('line', { x1: String(x), y1: '6', x2: String(x), y2: '84', stroke: 'rgba(120,160,220,0.12)', 'stroke-width': '0.5' }));
      const y = 6 + (i / 4) * 78;
      this.hrSvg.append(svg('line', { x1: '6', y1: String(y), x2: '154', y2: String(y), stroke: 'rgba(120,160,220,0.12)', 'stroke-width': '0.5' }));
    }
    // 轴标
    const t1 = svg('text', { x: '6', y: '89', fill: '#8ea0be', 'font-size': '6' });
    t1.textContent = '热 O/B';
    const t2 = svg('text', { x: '154', y: '89', fill: '#8ea0be', 'font-size': '6', 'text-anchor': 'end' });
    t2.textContent = '冷 K/M';
    const t3 = svg('text', { x: '8', y: '10', fill: '#8ea0be', 'font-size': '6' });
    t3.textContent = '亮';
    this.hrSvg.append(t1, t2, t3);

    const pts = this.model.hrPoints.map((p) => {
      const v = hrToView(p.logT, p.logL);
      return { x: 6 + v.x * 148, y: 6 + v.y * 78, key: p.key };
    });
    for (let i = 1; i < pts.length; i++) {
      const loop = this.model.phases[i]?.blueLoop;
      this.hrSvg.append(svg('line', {
        x1: String(pts[i - 1].x), y1: String(pts[i - 1].y),
        x2: String(pts[i].x), y2: String(pts[i].y),
        stroke: loop ? '#60a5fa' : 'rgba(200,215,240,0.7)',
        'stroke-width': loop ? '2.4' : '1.2',
        'stroke-dasharray': loop ? '3 1' : '',
      }));
    }
    for (const p of pts) {
      this.hrSvg.append(svg('circle', { cx: String(p.x), cy: String(p.y), r: '1.8', fill: '#e8eefb' }));
    }
    this.hrSvg.append(this.hrCursor);
  }

  render(state: TimelineRenderState): void {
    if (this.multi) { this.renderMulti(state); return; }
    const total = this.model.totalMyr;
    this.lastMyr = state.myr;
    // 假想星模式：物理内核用代理质量跑，把它的物理时间映射到假想时间轴
    const myr = this.override ? state.myr * this.timeScale : state.myr;
    const frac = Number.isFinite(total) && total > 0
      ? Math.min(1, Math.max(0, myr / total)) : 0;
    this.cursor.style.left = `${(frac * 100).toFixed(2)}%`;

    const phase = phaseAt(this.model, myr);
    this.root.dataset.phase = phase.key;

    // HR 游标：沿当前相位插值移动
    const idx = this.model.phases.indexOf(phase);
    const next = this.model.hrPoints[idx];
    if (next) {
      const v = hrToView(next.logT, next.logL);
      this.hrCursor.setAttribute('cx', String(6 + v.x * 148));
      this.hrCursor.setAttribute('cy', String(6 + v.y * 78));
    }
    const phaseSpectral = phase.spectral.length === 1 && 'OBAFGKM'.includes(phase.spectral)
      ? `${phase.spectral} 型(相位)` : phase.spectral;
    this.phaseBadge.textContent = `${this.model.name ? `${this.model.name} · ` : ''}${phase.code} · ${phaseSpectral} · ${phase.tempK >= 1e5 ? phase.tempK.toExponential(1) : Math.round(phase.tempK)} K · ${
      phase.blueLoop ? '★ 蓝回圈（温度回升）' : fmtMyrShort(myr)
    }`;
    this.phaseBadge.style.color = phase.color;

    // 光谱色带高亮 = 出生光谱（由质量决定，整条生命线固定），
    // 不跟随当前相位——否则大质量星进入红超巨星会误显示成 M 型。
    // 当前相位的临时光谱只在徽标里显示。
    for (const cell of Array.from(this.spectralStrip.children) as HTMLElement[]) {
      cell.classList.toggle('is-current', cell.dataset.spectral === this.model.spectral);
    }

    this.eventLayer.innerHTML = '';
    const events = this.override ? this.specialEvents : state.events;
    for (const e of events.slice(-40)) {
      const t = e.t; // 假想事件已是时间轴尺度，真实事件是物理时间
      if (!Number.isFinite(t) || !Number.isFinite(total) || total <= 0 || t > total) continue;
      const dot = el('i', 'evo-event');
      dot.style.left = `${((t / total) * 100).toFixed(2)}%`;
      dot.style.background = e.remnant ? '#fbbf24' : '#f472b6';
      dot.title = `t=${fmtMyrShort(t)} · ${'bodyId' in e ? `#${e.bodyId} ` : ''}${e.text}`;
      this.eventLayer.append(dot);
    }
  }

  /** 多星模式渲染：每行独立游标，徽标汇总所有成员当前相位。 */
  private renderMulti(state: TimelineRenderState): void {
    const m = this.multi!;
    this.lastMyr = state.myr;
    const myr = state.myr;
    const frac = Math.min(1, Math.max(0, myr / m.totalMyr));
    const parts: string[] = [];
    m.members.forEach((member, i) => {
      const age = member.ageMyr ?? myr;
      const f = Number.isFinite(member.model.totalMyr) && member.model.totalMyr > 0
        ? Math.min(1, Math.max(0, age / member.model.totalMyr)) : 0;
      const cursor = this.multiCursors[i];
      if (cursor) cursor.style.left = `${(f * 100).toFixed(2)}%`;
      const phase = phaseAt(member.model, age);
      parts.push(`${member.label}: ${phase.code}`);
    });
    this.phaseBadge.textContent = `t=${fmtMyrShort(myr)} · ${parts.join(' / ')}`;
    this.phaseBadge.style.color = '#cbd5e1';
    this.root.dataset.phase = 'multi';
    // 事件打点沿用共同尺度
    this.eventLayer.innerHTML = '';
    for (const e of state.events.slice(-40)) {
      const t = e.t;
      if (!Number.isFinite(t) || t > m.totalMyr) continue;
      const dot = el('i', 'evo-event');
      dot.style.left = `${((t / m.totalMyr) * 100).toFixed(2)}%`;
      dot.style.background = e.remnant ? '#fbbf24' : '#f472b6';
      dot.title = `t=${fmtMyrShort(t)} · #${e.bodyId} ${e.text}`;
      this.eventLayer.append(dot);
    }
    void frac;
  }

  get currentMass(): number { return this.mass; }
  get phaseCount(): number { return this.model.phases.length; }
  get hasBlueLoop(): boolean { return this.model.phases.some((p) => p.blueLoop); }
  /** 当前相位的代表色（hex），供假想星渲染覆盖用。 */
  get currentPhaseColor(): string {
    const phase = phaseAt(this.model, this.lastMyr * this.timeScale);
    return phase.color;
  }
  private lastMyr = 0;
}
