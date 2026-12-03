import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(250) 后续：隐藏线上源码', () => {
  it('生产构建默认关闭 sourcemap', () => {
    const src = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    expect(src).toContain("sourcemap: process.env.EMIT_SOURCEMAP === '1'");
    expect(src).not.toContain('sourcemap: true');
  });

  it('提供显式调试构建脚本', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(pkg.scripts['build:dev-map']).toContain('EMIT_SOURCEMAP=1');
  });

  it('Pages 构建前清理 dist 并拒绝 .map 残留', () => {
    const yml = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
    expect(yml).toContain('rm -rf dist');
    expect(yml).toContain("find dist -name '*.map'");
    expect(yml).toContain('sourcemap files found');
  });

  it('构建产物不含 sourceMappingURL', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const html = fs.readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
    expect(html).not.toContain('.map');
    const assets = fs.readdirSync(new URL('../dist/assets/', import.meta.url));
    expect(assets.some((f) => f.endsWith('.map'))).toBe(false);
    for (const f of assets.filter((f) => f.endsWith('.js'))) {
      const js = fs.readFileSync(new URL(`../dist/assets/${f}`, import.meta.url), 'utf8');
      expect(js).not.toContain('sourceMappingURL');
    }
  });
});
