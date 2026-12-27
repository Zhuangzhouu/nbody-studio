/**
 * fun(300) 第六轮：天体常驻标签层。
 * 用 Canvas 2D 覆盖层画编号/光谱型/质量，免逐个悬停等待。
 * 复用 Camera.project() 唯一真源，不改渲染器与物理。
 */

import type { Camera } from '../render/camera';
import type { Snapshot } from '../core/types';
import { physMass } from '../core/stellar';
import type { StellarConfig } from '../core/types';

export interface LabelOptions {
  enabled: boolean;
  showMass: boolean;
  maxLabels: number;
}

export const DEFAULT_LABEL_OPTIONS: LabelOptions = {
  enabled: false,
  showMass: false,
  maxLabels: 40,
};

const TYPE_LABEL: Record<number, string> = {
  0: '', 1: '', 2: 'O', 3: 'B', 4: 'A', 5: 'F', 6: 'G', 7: 'K', 8: 'M',
  9: 'WD', 10: 'NS', 11: 'BH', 12: '褐矮', 13: '巨星', 14: '超巨', 15: 'WR',
};

export class BodyLabels {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  options: LabelOptions = { ...DEFAULT_LABEL_OPTIONS };

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'body-label-layer';
    this.canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:var(--z-label)';
    host.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');
  }

  render(snap: Snapshot, camera: Camera, stellar: StellarConfig | undefined, dpr = 1): void {
    const g = this.ctx;
    if (!g) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.options.enabled || !snap.starTypes) return;

    const n = Math.min(snap.count, this.options.maxLabels);
    const placed: Array<[number, number]> = [];
    g.font = '10px ui-monospace, monospace';
    g.textBaseline = 'middle';

    for (let i = 0; i < n; i++) {
      const o = i * 5;
      const x = snap.vertex[o], y = snap.vertex[o + 1], z = snap.vertex[o + 2];
      const p = camera.project(x, y, z, w, h);
      if (!p || p.x < -40 || p.x > w + 40 || p.y < -20 || p.y > h + 20) continue;
      const code = snap.starTypes[i];
      const type = TYPE_LABEL[code] || '';
      let text = `#${i + 1}`;
      if (type) text += ` ${type}`;
      if (this.options.showMass && stellar) {
        // Snapshot 无质量列；用 size 标量做近似标注仅在开启时显示
        const s = snap.vertex[o + 4];
        if (Number.isFinite(s)) text += ` ${s.toFixed(1)}`;
      }
      const tw = g.measureText(text).width;
      let lx = p.x + 9, ly = p.y - 9;
      // 简易避让：若与已放置标签重叠则下移
      for (let k = 0; k < 8; k++) {
        const hit = placed.some(([px, py]) => Math.abs(px - lx) < tw + 6 && Math.abs(py - ly) < 13);
        if (!hit) break;
        ly += 13;
      }
      placed.push([lx, ly]);
      g.fillStyle = 'rgba(4,7,14,.72)';
      g.fillRect(lx - 2, ly - 7, tw + 4, 14);
      g.fillStyle = '#c9d7e8';
      g.fillText(text, lx, ly);
    }
  }
}
