/**
 * fun(300) 第六轮：场景快捷卡片。
 * 六张一眼可辨的场景卡片，点一下直接载入，替代「下拉 + 载入」两步操作。
 * 缩略图用纯 CSS/Canvas 绘制，零图片资源。
 */

import { el } from './widgets';
import { PRESETS, type PresetDef } from '../core/presets';

const FEATURED = [
  'figure8', 'pythagorean', 'binary-collision',
  'solar-system', 'galaxy-collision', 'supernova-rain',
];

/** 用 Canvas 画场景缩略图：根据天体数/维度生成点阵，视觉上可区分。 */
function thumbnail(p: PresetDef): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = 64;
  c.className = 'preset-card-thumb';
  const g = c.getContext('2d');
  if (!g) return c;
  g.fillStyle = '#06090f';
  g.fillRect(0, 0, 120, 64);
  const cfg = p.build();
  const n = Math.min(cfg.bodies?.length ?? cfg.init.count, 60);
  const cx = 60, cy = 32;
  const special = p.id === 'figure8' ? 'eight'
    : p.id === 'lagrange' || p.id === 'pythagorean' ? 'triangle'
    : p.id === 'binary-collision' ? 'collide'
    : p.id === 'galaxy-collision' ? 'galaxy'
    : p.id === 'supernova-rain' ? 'burst' : 'solar';
  const dot = (x: number, y: number, r: number, color: string) => {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color; g.fill();
  };
  if (special === 'eight') {
    g.strokeStyle = 'rgba(94,234,212,.55)'; g.lineWidth = 1.4;
    g.beginPath();
    for (let t = 0; t <= 64; t++) {
      const a = t / 64 * Math.PI * 4;
      const x = cx + Math.sin(a) * 34, y = cy + Math.sin(a * 2) * 17;
      t === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2;
      dot(cx + Math.sin(a) * 34, cy + Math.sin(a * 2) * 17, 3, '#ffd166');
    }
  } else if (special === 'triangle' || special === 'solar') {
    const count = special === 'solar' ? 6 : 3;
    dot(cx, cy, special === 'solar' ? 5 : 4, '#ffd166');
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2;
      const r = 16 + i * 3;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.6;
      g.strokeStyle = 'rgba(96,165,250,.22)';
      g.beginPath(); g.ellipse(cx, cy, r, r * 0.6, 0, 0, Math.PI * 2); g.stroke();
      dot(x, y, 2.6, '#7dd3fc');
    }
  } else if (special === 'collide') {
    dot(cx - 22, cy, 4, '#f472b6'); dot(cx + 22, cy, 4, '#fbbf24');
    g.strokeStyle = 'rgba(244,114,182,.6)';
    g.beginPath(); g.moveTo(cx - 16, cy); g.lineTo(cx - 4, cy); g.stroke();
    g.beginPath(); g.moveTo(cx + 16, cy); g.lineTo(cx + 4, cy); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      dot(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 1.4, '#fbbf24');
    }
  } else if (special === 'galaxy') {
    for (let i = 0; i < n; i++) {
      const a = i * 2.399, r = Math.sqrt(i / n) * 28;
      dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.55, 1,
        i % 2 ? '#7dd3fc' : '#f472b6');
    }
  } else {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      const r = 6 + (i % 7) * 4;
      dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6, 1.6,
        i % 3 === 0 ? '#ff9a6f' : '#ffd166');
    }
  }
  return c;
}

export function buildPresetCards(
  parent: HTMLElement,
  onPreset: (id: string) => void,
  onSelect?: (id: string) => void,
): void {
  const wrap = el('div', 'preset-cards');
  wrap.id = 'preset-cards';
  for (const id of FEATURED) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) continue;
    const card = el('button', 'preset-card') as HTMLButtonElement;
    card.type = 'button';
    card.dataset.preset = id;
    card.title = p.description;
    card.append(thumbnail(p));
    const name = el('span', 'preset-card-name', p.name);
    const dim = el('span', 'preset-card-dim', `${p.dimensions}D`);
    card.append(name, dim);
    card.addEventListener('click', () => {
      onSelect?.(id);
      onPreset(id);
    });
    wrap.append(card);
  }
  parent.append(wrap);
}
