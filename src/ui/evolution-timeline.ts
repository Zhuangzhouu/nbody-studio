/**
 * 恒星演化时间轴 UI：把质量对应的相位分段画成横向生命条，
 * 并用一个随时间推进的指针标出「现在」，事件在条上打点。
 * 默认展开，用户打开面板就能看到——解决"改了没感觉"的问题。
 */

import {
  buildEvolutionTimeline,
  fmtMyrShort,
  phaseAt,
  type EvolutionTimelineModel,
  type TimelinePhase,
} from '../core/evolution-timeline';
import type { StellarEvent } from '../core/types';
import { el } from './widgets';

export interface TimelineRenderState {
  /** 当前物理时间（Myr）。 */
  myr: number;
  /** 本轮演化事件（用于打点）。 */
  events: StellarEvent[];
}

export class EvolutionTimeline {
  readonly root: HTMLElement;
  private model: EvolutionTimelineModel;
  private bar: HTMLElement;
  private labels: HTMLElement;
  private cursor: HTMLElement;
  private caption: HTMLElement;
  private eventLayer: HTMLElement;

  constructor(private mass: number) {
    this.model = buildEvolutionTimeline(mass);
    this.root = el('div', 'evo-timeline');
    this.root.id = 'evo-timeline';

    const head = el('div', 'evo-head');
    head.append(el('span', 'evo-title', '恒星生命线'));
    this.caption = el('span', 'evo-caption', '');
    head.append(this.caption);
    this.root.append(head);

    const track = el('div', 'evo-track');
    this.bar = el('div', 'evo-bar');
    this.eventLayer = el('div', 'evo-events');
    this.cursor = el('div', 'evo-cursor');
    track.append(this.bar, this.eventLayer, this.cursor);
    this.root.append(track);

    this.labels = el('div', 'evo-labels');
    this.root.append(this.labels);

    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  /** 换一个质量（单体演化模式切换恒星时调用）。 */
  setMass(mass: number): void {
    this.mass = mass;
    this.model = buildEvolutionTimeline(mass);
    this.renderStatic();
    this.render({ myr: 0, events: [] });
  }

  renderStatic(): void {
    this.bar.innerHTML = '';
    this.labels.innerHTML = '';
    const total = this.model.totalMyr;
    for (const p of this.model.phases) {
      const seg = el('div', 'evo-seg');
      seg.style.background = p.color;
      const span = p.endMyr - p.startMyr;
      seg.style.flex = Number.isFinite(span) ? String(Math.max(span, 0.001)) : '0';
      if (!Number.isFinite(span)) seg.style.display = 'none';
      seg.title = `${p.label} · ${fmtMyrShort(p.startMyr)} → ${fmtMyrShort(p.endMyr)}`;
      this.bar.append(seg);

      const lab = el('span', 'evo-label', p.label);
      lab.style.color = p.color;
      this.labels.append(lab);
    }
    this.caption.textContent = `${this.model.mass.toFixed(2)} M☉ · ${this.model.spectral} · ${
      this.model.stable ? '永驻主序' : `寿命 ${fmtMyrShort(this.model.totalMyr)} → ${this.model.remnant}`
    }`;
  }

  render(state: TimelineRenderState): void {
    const total = this.model.totalMyr;
    const frac = Number.isFinite(total) && total > 0
      ? Math.min(1, Math.max(0, state.myr / total))
      : 0;
    this.cursor.style.left = `${(frac * 100).toFixed(2)}%`;

    const phase = phaseAt(this.model, state.myr);
    this.root.dataset.phase = phase.key;

    // 事件打点：同一相位内的事件按时间映射到条上，最多 40 个点避免刷屏
    this.eventLayer.innerHTML = '';
    const events = state.events.slice(-40);
    for (const e of events) {
      if (!Number.isFinite(e.t) || !Number.isFinite(total) || total <= 0) continue;
      if (e.t > total) continue;
      const dot = el('i', 'evo-event');
      dot.style.left = `${((e.t / total) * 100).toFixed(2)}%`;
      dot.style.background = e.remnant ? '#fbbf24' : '#f472b6';
      dot.title = `t=${fmtMyrShort(e.t)} · #${e.bodyId} ${e.text}`;
      this.eventLayer.append(dot);
    }
  }

  get currentMass(): number { return this.mass; }
}
