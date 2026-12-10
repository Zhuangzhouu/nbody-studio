/**
 * 引力透镜 UI：光线偏折示意 + 爱因斯坦环 + 双像。
 * 独立命名空间 ln-*；Canvas2D 深空配色。
 */

import { el } from '../../ui/widgets';
import {
  backgroundStars, einsteinRadius, imageAngles, LENS_KNOWLEDGE, LENS_PRESETS,
  lensSourceDistance, normalizeLens, traceRay,
} from './sim';

export class LensingPanel {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D | null;
  private massInput!: HTMLInputElement;
  private distInput!: HTMLInputElement;
  private massVal!: HTMLElement;
  private distVal!: HTMLElement;
  private statEl!: HTMLElement;
  private stars = backgroundStars(20261210, 140);

  constructor(parent: HTMLElement) {
    this.root = el('div', 'ln-panel');
    this.root.id = 'lensing-panel';
    parent.append(this.root);
    this.render();
    this.draw();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  private config() {
    const massLog = Number(this.massInput.value);
    const mass = Math.pow(10, massLog);
    const dS = Number(this.distInput.value);
    return normalizeLens(mass, 1, dS);
  }

  private render(): void {
    this.root.append(el('div', 'bh-head', '◎ 引力透镜 · 光线弯曲与爱因斯坦环'));

    this.canvas = el('canvas', 'bh-canvas') as HTMLCanvasElement;
    this.canvas.id = 'ln-canvas';
    this.canvas.width = 1000;
    this.canvas.height = 540;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '270px';
    this.ctx = this.canvas.getContext('2d');
    this.root.append(this.canvas);

    const controls = el('div', 'bh-controls');
    // 对数质量滑杆：10^-2 .. 10^16 M☉
    this.massInput = el('input') as HTMLInputElement;
    this.massInput.type = 'range';
    this.massInput.min = '-2'; this.massInput.max = '16';
    this.massInput.step = '0.1'; this.massInput.value = '11';
    this.massInput.id = 'ln-mass';
    this.massVal = el('span', 'bh-val', '1.0e11 M☉');
    const massLabel = el('label', 'bh-label', '透镜质量 (M☉)');
    massLabel.append(this.massInput, this.massVal);
    this.massInput.addEventListener('input', () => this.draw());

    this.distInput = el('input') as HTMLInputElement;
    this.distInput.type = 'range';
    this.distInput.min = '1.1'; this.distInput.max = '8';
    this.distInput.step = '0.1'; this.distInput.value = '3';
    this.distInput.id = 'ln-dist';
    this.distVal = el('span', 'bh-val', '3.0 Gpc');
    const distLabel = el('label', 'bh-label', '源距离 D_S');
    distLabel.append(this.distInput, this.distVal);
    this.distInput.addEventListener('input', () => this.draw());

    controls.append(massLabel, distLabel);

    const presetRow = el('div', 'chips');
    presetRow.id = 'ln-presets';
    for (const p of LENS_PRESETS) {
      const b = el('button', 'chip', p.name) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => {
        this.massInput.value = String(Math.log10(p.mass));
        this.distInput.value = String(p.dS);
        this.draw();
      });
      presetRow.append(b);
    }
    controls.append(presetRow);
    this.root.append(controls);

    this.statEl = el('div', 'bh-stat', '');
    this.statEl.id = 'ln-stat';
    this.root.append(this.statEl);

    const know = el('div', 'kp-laws');
    for (const k of LENS_KNOWLEDGE) {
      const card = el('div', 'kp-law');
      card.append(el('div', 'kp-law-title', k.title), el('div', 'kp-law-text', k.text));
      know.append(card);
    }
    this.root.append(know);
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    const cx = w / 2, cy = h / 2;
    const cfg = this.config();
    const thetaE = einsteinRadius(cfg);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, w, h);

    // 背景星场（几何透镜：越靠近透镜的星被拉成弧）
    const kPix = Math.max(24, Math.min(150, 26 + 12 * Math.log10(1 + thetaE)));
    for (const st of this.stars) {
      const sx = cx + st.x * w * 0.48, sy = cy + st.y * h * 0.48;
      const d = Math.hypot(st.x, st.y) * w * 0.48;
      const arc = d < kPix * 2 ? Math.min(1, (kPix * 2 - d) / kPix) : 0;
      ctx.fillStyle = `rgba(203,213,225,${st.mag * 0.55})`;
      if (arc > 0.15) {
        ctx.strokeStyle = `rgba(196,181,253,${st.mag * arc * 0.8})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(6, d), Math.atan2(sy - cy, sx - cx) - arc * 0.5,
          Math.atan2(sy - cy, sx - cx) + arc * 0.5);
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(sx, sy, st.mag * 1.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 爱因斯坦环
    ctx.strokeStyle = 'rgba(125,211,252,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, kPix, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(125,211,252,0.25)';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, kPix, 0, Math.PI * 2); ctx.stroke();

    // 入射光线偏折（几条不同 impact parameter）
    ctx.lineWidth = 1.1;
    for (const b of [-2.2, -1.6, -1.1, 1.1, 1.6, 2.2]) {
      const bp = b * kPix;
      const path = traceRay(bp, kPix, -w / 2, w / 2);
      const grad = ctx.createLinearGradient(0, cy + path[1], w, cy + path[5]);
      grad.addColorStop(0, 'rgba(251,191,36,0.08)');
      grad.addColorStop(0.5, 'rgba(251,191,36,0.5)');
      grad.addColorStop(1, 'rgba(251,191,36,0.08)');
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx + path[0], cy - path[1]);
      ctx.lineTo(cx + path[2], cy - path[3]);
      ctx.lineTo(cx + path[4], cy - path[5]);
      ctx.stroke();
    }

    // 透镜天体（黑核 + 亮环）
    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 40);
    halo.addColorStop(0, 'rgba(244,114,182,0.55)');
    halo.addColorStop(1, 'rgba(244,114,182,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, 40, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f9a8d4'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.stroke();

    // 双像演示：源偏离光轴 β
    const beta = thetaE * 0.35;
    const [thPlus, thMinus] = imageAngles(thetaE, beta);
    const ySrc = cy - beta / Math.max(1e-6, thetaE) * kPix * 0.45;
    ctx.fillStyle = 'rgba(253,224,71,0.7)';
    ctx.beginPath(); ctx.arc(cx + kPix * 1.3, ySrc, 3, 0, Math.PI * 2); ctx.fill();
    for (const [th, color] of [[thPlus, '#fde68a'], [-thMinus, '#a5b4fc']] as const) {
      const iy = cy - (th / Math.max(1e-6, thetaE)) * kPix * 0.45;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(cx + kPix * 0.55, iy, 4, 0, Math.PI * 2); ctx.fill();
    }

    this.massVal.textContent = `${cfg.massSun.toExponential(1)} M☉`;
    this.distVal.textContent = `${cfg.dS.toFixed(1)} Gpc`;
    this.statEl.textContent =
      `θ_E = ${thetaE.toFixed(4)} 角秒 · D_LS = ${lensSourceDistance(cfg).toFixed(2)} Gpc · `
      + `β = ${beta.toFixed(3)}″ 时成像 θ± = ${thPlus.toFixed(3)}″ / ${thMinus.toFixed(3)}″`;
  }
}
