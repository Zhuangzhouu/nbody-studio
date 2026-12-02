import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(500) 第三轮：工具链', () => {
  it('release.mjs 从 package.json 读取版本，不硬编码', () => {
    const src = readFileSync(new URL('../tools/release.mjs', import.meta.url), 'utf8');
    expect(src).toContain('`v${pkg.version}`');
    expect(src).not.toContain("const TAG = 'v2.8.0'");
    expect(src).toContain('NBodyStudio-${pkg.version}-setup.exe');
  });

  it('一致性脚本覆盖第三轮提示词文件', () => {
    const src = readFileSync(new URL('../tools/check-consistency.mjs', import.meta.url), 'utf8');
    expect(src).toContain('FUN-PROMPTS-500-3.md');
  });
});

describe('fun(500) 第三轮：验收脚本与 CSP 兼容', () => {
  it('协作验收脚本启用 bypassCSP 并跳过教程遮罩', () => {
    const src = readFileSync(new URL('../tools/verify-collab.mjs', import.meta.url), 'utf8');
    expect(src).toContain('bypassCSP: true');
    expect(src).toContain('tutorial-skip');
  });
});
