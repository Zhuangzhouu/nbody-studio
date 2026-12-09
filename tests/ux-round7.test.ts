import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(250) 第七轮：用户体验增强', () => {
  it('登录入口页已撤销，改为模块选择页', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).not.toContain('this.welcome.show()');
    // 第八轮起由模块选择页接管启动入口
    expect(app).toContain('new ModuleLauncher');
  });

  it('指标曲线支持悬停十字线与读数', () => {
    const src = readFileSync(new URL('../src/ui/metrics-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain("canvas.id = 'metrics-canvas'");
    expect(src).toContain("addEventListener('pointermove'");
    expect(src).toContain("addEventListener('pointerleave'");
    expect(src).toContain("id = 'metrics-readout'");
    expect(src).toContain('ctx.setLineDash([3, 3])');
  });

  it('物理参数一键恢复默认并同步控件', () => {
    const src = readFileSync(new URL('../src/ui/controls.ts', import.meta.url), 'utf8');
    expect(src).toContain("id = 'physics-reset-defaults'");
    expect(src).toContain('this.state.physics = { ...DEFAULT_PHYSICS }');
    expect(src).toContain("'时间步长 dt': String(d.dt)");
  });

  it('250 条提示词覆盖交互/效率/可读性/动效', () => {
    const doc = readFileSync(new URL('../FUN-PROMPTS-250-7.md', import.meta.url), 'utf8');
    expect(doc).toContain('新手引导与反馈');
    expect(doc).toContain('参数与操作效率');
    expect(doc).toContain('可读性与信息设计');
    expect(doc).toContain('动效与手感');
    expect((doc.match(/^A[I-L]\d+\. /gm) ?? []).length).toBe(250);
  });
});
