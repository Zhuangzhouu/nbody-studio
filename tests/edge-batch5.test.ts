import { describe, expect, it } from 'vitest';
import {
  chunk, clamp, counts, camelToLabel, escapeHtml, formatClock, formatSI,
  formatSigned, groupBy, inverseLerp, rms, rotateArray, sample,
  splitLines, take, drop, truncateMiddle, unique, unescapeHtml,
} from '../src/core/mathx';

const half = () => 0.5;

describe('第 5 批 · 真实边界缺陷与未覆盖路径', () => {
  it('B1 · chunk(size=NaN) 退化为单元素块而非空数组（修复）', () => {
    expect(chunk([1, 2, 3], NaN)).toEqual([[1], [2], [3]]);
    expect(chunk([1, 2, 3], 0)).toEqual([[1], [2], [3]]);
    expect(chunk([], NaN)).toEqual([]);
  });

  it('B2 · formatSigned(digits<0) 不抛 RangeError，安全钳制', () => {
    expect(formatSigned(1.5, -1)).toBe('+2');
    expect(formatSigned(1.5, NaN)).toBe('+1.50');
    expect(() => formatSigned(1.5, 200)).not.toThrow();
    expect(formatSigned(1.5, 200).length).toBeGreaterThan(5);
  });

  it('B3 · truncateMiddle(head/tail 为负或 0) 不产生畸形字符串（修复）', () => {
    expect(truncateMiddle('abcdefghij', 3, 0)).toBe('abc…');
    expect(truncateMiddle('abcdefghij', NaN, 3)).toBe('…hij');
    expect(truncateMiddle('abcdefghij', -1, -1)).toBe('…');
    expect(truncateMiddle('abc', 3, 3)).toBe('abc');
  });

  it('B4 · groupBy("__proto__") 不丢失分组、不污染原型（修复）', () => {
    const g = groupBy(['__proto__', 'x'], (s) => s);
    expect(Object.keys(g)).toEqual(['__proto__', 'x']);
    expect(g['__proto__']).toEqual(['__proto__']);
    expect(g.x).toEqual(['x']);
    expect(groupBy([], () => 'a')).toEqual({});
  });

  it('B5 · clamp(lo>hi) 退化为 lo 而不崩溃', () => {
    expect(clamp(5, 10, 0)).toBe(10);
    expect(chunk([1, 2], Infinity)).toEqual([[1], [2]]);
    expect(inverseLerp(0, 0, 5)).toBe(0);
    expect(inverseLerp(10, 0, 5)).toBe(0.5);
  });

  it('B6 · rms 含 Infinity 传播为 Infinity，含 NaN 为 NaN', () => {
    expect(rms([])).toBeNaN();
    expect(rms([Infinity, 1])).toBe(Infinity);
    expect(rms([NaN, 1])).toBeNaN();
  });

  it('B7 · unique 的 NaN 按同值去重', () => {
    expect(unique([NaN, 1, NaN, 2])).toEqual([NaN, 1, 2]);
  });

  it('B8 · take/drop 负数与超长输入安全截断', () => {
    expect(take([1, 2, 3], -1)).toEqual([]);
    expect(drop([1, 2, 3], -1)).toEqual([1, 2, 3]);
    expect(take([1, 2], 99)).toEqual([1, 2]);
    expect(drop([1, 2], 99)).toEqual([]);
  });

  it('B9 · sample 超量与空数组安全', () => {
    expect(sample([], 3, half)).toEqual([]);
    expect(sample([1, 2], 99, half).length).toBe(2);
    expect(sample([1, 2], -1, half)).toEqual([]);
  });

  it('B10 · rotateArray 非有限 k 与空数组安全', () => {
    expect(rotateArray([], 3)).toEqual([]);
    expect(rotateArray([1, 2, 3], 3)).toEqual([1, 2, 3]);
    expect(rotateArray([1, 2, 3], -1)).toEqual([3, 1, 2]);
    expect(rotateArray([1, 2, 3], NaN)).toEqual([1, 2, 3]);
  });

  it('B11 · counts 接受 Symbol 值与空数组', () => {
    const s = Symbol('x');
    expect(counts([s] as unknown as string[]).get('Symbol(x)')).toBe(1);
    expect(counts([]).size).toBe(0);
  });

  it('B12 · formatClock 负数/NaN 为占位符，超过一小时累计分钟', () => {
    expect(formatClock(-1)).toBe('—');
    expect(formatClock(NaN)).toBe('—');
    expect(formatClock(3661)).toBe('61:01');
  });

  it('B13 · formatSI 负数与 0 正常格式化', () => {
    expect(formatSI(-1500, 'B')).toBe('-1.50kB');
    expect(formatSI(0)).toBe('0');
    expect(formatSI(Infinity)).toBe('—');
  });

  it('B14 · escapeHtml/unescapeHtml 往返与非法实体保留', () => {
    const raw = `<a href="x">&'</a>`;
    expect(unescapeHtml(escapeHtml(raw))).toBe(raw);
    expect(unescapeHtml('&bogus;')).toBe('&bogus;');
  });

  it('B15 · camelToLabel 全大写缩写不被拆开', () => {
    expect(camelToLabel('URLParser')).toBe('URLParser');
    expect(camelToLabel('maxSpeed')).toBe('Max Speed');
  });

  it('B16 · splitLines 空串与 maxLen<=0 不产生无限循环', () => {
    expect(splitLines('', 5)).toEqual([]);
    expect(splitLines('abc', 0).length).toBeGreaterThan(0);
    expect(splitLines('中文abc', 2).length).toBeGreaterThan(0);
  });
});
