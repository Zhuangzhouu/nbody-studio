import { describe, expect, it, vi } from 'vitest';
import {
  MAX_HASH_LENGTH,
  MAX_CONFIG_TEXT,
  MAX_IMPORT_BYTES,
  guardShareHash,
  guardConfigText,
  guardImportFile,
  RateLimiter,
  WorkerWatchdog,
} from '../src/ui/guard';
import { parseConfigText } from '../src/core/config/serialize';

describe('第 5 批 · 安全防护精确边界', () => {
  it('S1 · 分享 hash 恰好在上限通过，超 1 字符拒绝', () => {
    expect(guardShareHash('a'.repeat(MAX_HASH_LENGTH)).ok).toBe(true);
    expect(guardShareHash('a'.repeat(MAX_HASH_LENGTH + 1)).ok).toBe(false);
    expect(guardShareHash('').ok).toBe(true);
  });

  it('S2 · 配置文本恰好在上限通过，超 1 字符拒绝', () => {
    expect(guardConfigText('x'.repeat(MAX_CONFIG_TEXT)).ok).toBe(true);
    expect(guardConfigText('x'.repeat(MAX_CONFIG_TEXT + 1)).ok).toBe(false);
  });

  it('S3 · 导入文件 NaN / 负数按非超限处理，恰好上限通过', () => {
    expect(guardImportFile(MAX_IMPORT_BYTES).ok).toBe(true);
    expect(guardImportFile(MAX_IMPORT_BYTES + 1).ok).toBe(false);
    expect(guardImportFile(NaN).ok).toBe(true);
    expect(guardImportFile(-1).ok).toBe(true);
  });

  it('S4 · RateLimiter 拒绝时不重置计时，避免连点持续通过', () => {
    const r = new RateLimiter(250);
    expect(r.allow(1000)).toBe(true);
    expect(r.allow(1100)).toBe(false);
    expect(r.allow(1200)).toBe(false);
    expect(r.allow(1250)).toBe(true);
  });

  it('S5 · RateLimiter 在 now=0 时首次仍放行', () => {
    const r = new RateLimiter(250);
    expect(r.allow(0)).toBe(true);
    expect(r.allow(100)).toBe(false);
  });

  it('S6 · WorkerWatchdog heartbeat 重置计时', () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    const w = new WorkerWatchdog(1000, cb);
    w.kick();
    vi.advanceTimersByTime(800);
    w.heartbeat();
    vi.advanceTimersByTime(800);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(cb).toHaveBeenCalledTimes(1);
    w.disarm();
    vi.useRealTimers();
  });

  it('S7 · WorkerWatchdog 重复 kick 只触发一次', () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    const w = new WorkerWatchdog(1000, cb);
    w.kick();
    w.kick();
    vi.advanceTimersByTime(1000);
    expect(cb).toHaveBeenCalledTimes(1);
    w.disarm();
    vi.useRealTimers();
  });

  it('S8 · 非法 JSON 给出可读错误，不抛异常', () => {
    const bad = parseConfigText('{ not json');
    expect(bad.ok).toBe(false);
    expect(bad.config).toBeNull();
    expect(bad.errors.join(' ')).toMatch(/JSON|解析/);
  });

  it('S9 · __proto__ payload 不污染全局原型', () => {
    const r = parseConfigText('{"__proto__":{"polluted":true}}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(r.ok).toBe(true);
  });

  it('S10 · 深层嵌套配置不会让校验栈溢出', () => {
    let deep = '{}';
    for (let i = 0; i < 40; i++) deep = `{"x":${deep}}`;
    expect(() => parseConfigText(deep)).not.toThrow();
  });
});
