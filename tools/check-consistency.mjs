#!/usr/bin/env node
/**
 * 文档一致性检查：防止版本 / 测试数 / 快捷键数在多次批次发布后漂移。
 * 用法：node tools/check-consistency.mjs
 */
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const readme = readFileSync(new URL('README.md', root), 'utf8');
const notes = readFileSync(new URL('RELEASE_NOTES.md', root), 'utf8');
const prompts5 = readFileSync(new URL('PROMPTS-AUTO-5.md', root), 'utf8');
const authDoc = readFileSync(new URL('docs/AUTH-AND-COLOR.md', root), 'utf8');
const showcaseCanvas = readFileSync(new URL('showcase/canvas.html', root), 'utf8');
const showcaseIndex = readFileSync(new URL('showcase/index.html', root), 'utf8');

const errors = [];
const version = pkg.version;

const notesTitle = notes.split('\n')[0];
if (!notesTitle.includes(version)) {
  errors.push(`RELEASE_NOTES.md 标题应包含版本 ${version}（当前：${notesTitle}）`);
}
if (!notes.includes(`${version}（`) && !notes.includes(`v${version}`)) {
  errors.push(`RELEASE_NOTES.md 缺少 v${version} 说明`);
}

const counts = (text) => [...text.matchAll(/(\d+)\s*项(?:单元)?测试/g)].map((m) => Number(m[1]));
const readmeCounts = [...new Set(counts(readme))];
if (readmeCounts.length > 1) errors.push(`README.md 测试数不一致：${readmeCounts.join(' / ')}`);

const notesCounts = [...new Set(counts(notes))];
if (notesCounts.length > 1) errors.push(`RELEASE_NOTES.md 测试数不一致：${notesCounts.join(' / ')}`);
if (readmeCounts[0] && notesCounts[0] && readmeCounts[0] !== notesCounts[0]) {
  errors.push(`README.md (${readmeCounts[0]}) 与 RELEASE_NOTES.md (${notesCounts[0]}) 测试数不一致`);
}

// 扩展覆盖：docs/ 与 showcase/ 也曾出现测试数漂移（325/338），过去脚本漏检
// 匹配「N 项测试」「N 项单元测试」「N 项自动化测试」，以及「N 项，含…测试」的简写
const looseCounts = (text) => [...text.matchAll(/(\d+)\s*项(?:\s*[，,]|\s*$|\s*(?=含))/gm)].map((m) => Number(m[1]));
for (const [name, text] of [['docs/AUTH-AND-COLOR.md', authDoc], ['showcase/canvas.html', showcaseCanvas], ['showcase/index.html', showcaseIndex]]) {
  const c = [...new Set([...counts(text), ...looseCounts(text)])];
  if (c.length > 1) errors.push(`${name} 测试数不一致：${c.join(' / ')}`);
  if (c[0] && readmeCounts[0] && c[0] !== readmeCounts[0]) {
    errors.push(`${name} (${c[0]}) 与 README.md (${readmeCounts[0]}) 测试数不一致`);
  }
}

const shortcuts = [...new Set([
  ...[...readme.matchAll(/(\d+)\s*项快捷键/g)].map((m) => Number(m[1])),
  ...[...readme.matchAll(/快捷键（(\d+)\s*项）/g)].map((m) => Number(m[1])),
])];
if (shortcuts.length > 1) errors.push(`README.md 快捷键数不一致：${shortcuts.join(' / ')}`);

if (!prompts5.includes('100 条')) errors.push('PROMPTS-AUTO-5.md 未声明 100 条提示词');

if (errors.length) {
  console.error('✗ 一致性检查失败：');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`✓ 一致性检查通过：v${version}，测试 ${readmeCounts[0] ?? '—'} 项，快捷键 ${shortcuts[0] ?? '—'} 项`);
