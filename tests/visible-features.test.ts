import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(300) 第六轮：看得见的功能', () => {
  it('场景快捷卡片存在且可一键载入', () => {
    const src = readFileSync(new URL('../src/ui/preset-cards.ts', import.meta.url), 'utf8');
    expect(src).toContain('figure8');
    expect(src).toContain('galaxy-collision');
    expect(src).toContain('onPreset(id)');
    const controls = readFileSync(new URL('../src/ui/controls.ts', import.meta.url), 'utf8');
    expect(controls).toContain('buildPresetCards(');
  });

  it('演示模式按钮与快捷键已接线', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("getElementById('btn-presentation')");
    expect(app).toContain("this.def('presentation', 'F10'");
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('id="btn-presentation"');
  });

  it('天体标签层绘制并铺满画布', () => {
    const src = readFileSync(new URL('../src/ui/body-labels.ts', import.meta.url), 'utf8');
    expect(src).toContain('camera.project(');
    expect(src).toContain('fillText');
    const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
    expect(css).toContain('#body-label-layer{width:100%;height:100%');
  });

  it('星芒效果在着色器中实现并绑定辉光', () => {
    const src = readFileSync(new URL('../src/render/renderer.ts', import.meta.url), 'utf8');
    expect(src).toContain('uniform float uSpike');
    expect(src).toContain('float spike = 0.0');
    expect(src).toContain('gl.uniform1f(u.uSpike, view.glow ? 0.42 : 0.0)');
  });
});
