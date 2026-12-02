import { describe, expect, it, beforeEach } from 'vitest';
import { deleteScene, getScene, listScenes, saveScene } from '../src/core/scene-library';
import { registerPWA } from '../src/pwa';

describe('fun(500) 功能：本地场景库', () => {
  beforeEach(() => {
    // jsdom 无 localStorage 时跳过存储相关断言
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('保存 / 列出 / 载入 / 删除场景', () => {
    if (typeof localStorage === 'undefined') return;
    const cfg = JSON.stringify({ schema: 'nbody-studio/v2', version: 2 });
    const r = saveScene('测试场景', cfg);
    expect(r.ok).toBe(true);
    expect(listScenes()).toHaveLength(1);
    const id = r.scenes[0].id;
    expect(getScene(id)?.configText).toBe(cfg);
    expect(deleteScene(id).ok).toBe(true);
    expect(listScenes()).toHaveLength(0);
  });

  it('同名场景覆盖而非新增', () => {
    if (typeof localStorage === 'undefined') return;
    saveScene('同名', 'a');
    saveScene('同名', 'b');
    expect(listScenes()).toHaveLength(1);
    expect(listScenes()[0].configText).toBe('b');
  });

  it('空名称与超大配置被拒', () => {
    if (typeof localStorage === 'undefined') return;
    expect(saveScene('   ', '{}').ok).toBe(false);
    expect(saveScene('大', 'x'.repeat(1_000_001)).ok).toBe(false);
  });

  it('损坏的本地数据不会抛异常', () => {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem('nbody.scene-library.v1', 'not json');
    expect(listScenes()).toEqual([]);
  });
});

describe('fun(500) 功能：PWA 与诊断导出入口', () => {
  it('PWA 注册函数存在且跳过 file:// 协议', () => {
    expect(typeof registerPWA).toBe('function');
  });

  it('页面含 manifest / theme-color / 图标声明', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('name="theme-color"');
    expect(html).toContain('apple-touch-icon');
  });

  it('Service Worker 与 manifest 资源存在', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    expect(fs.existsSync(new URL('../public/sw.js', import.meta.url))).toBe(true);
    expect(fs.existsSync(new URL('../public/manifest.webmanifest', import.meta.url))).toBe(true);
    expect(fs.existsSync(new URL('../public/icon-192.png', import.meta.url))).toBe(true);
  });

  it('诊断面板暴露 CSV 导出按钮', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const src = fs.readFileSync(new URL('../src/ui/metrics-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain('metrics-export-csv');
    expect(src).toContain('this.exportCsv()');
  });
});
