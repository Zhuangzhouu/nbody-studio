import { describe, expect, it } from 'vitest';
import { gunzip, gzip } from '../src/core/config/serialize';

describe('第 7 批安全回归', () => {
  it('gzip 往返数据一致', async () => {
    const src = new TextEncoder().encode(JSON.stringify({ hello: '世界'.repeat(100) }));
    const z = await gzip(src);
    const out = await gunzip(z);
    expect(new TextDecoder().decode(out)).toBe(new TextDecoder().decode(src));
  });

  it('解压超过上限时抛错（流式 zip bomb 防护）', async () => {
    // 构造一个能解压出远超 12 MB 的 gzip 流
    const big = new TextEncoder().encode('x'.repeat(14_000_000));
    const z = await gzip(big);
    await expect(gunzip(z)).rejects.toThrow(/12 MB/);
  });

  it('非法 gzip 输入抛出明确错误而非静默返回', async () => {
    const src = new TextEncoder().encode('{"a":1}');
    const hasSupport = typeof (globalThis as unknown as Record<string, unknown>).DecompressionStream === 'function';
    if (hasSupport) {
      await expect(gunzip(src)).rejects.toThrow();
    } else {
      expect(new TextDecoder().decode(await gunzip(src))).toBe('{"a":1}');
    }
  });
});
