import { describe, expect, it } from 'vitest';
import { isStaticHost } from '../src/ui/static-notice';

describe('GitHub Pages 静态托管识别', () => {
  it('识别项目页与用户页域名', () => {
    expect(isStaticHost('zhuangzhouu.github.io')).toBe(true);
    expect(isStaticHost('ZHUANGZHOUU.GITHUB.IO')).toBe(true);
    expect(isStaticHost('github.io')).toBe(true);
  });

  it('本地与自定义域名不误判', () => {
    expect(isStaticHost('localhost')).toBe(false);
    expect(isStaticHost('127.0.0.1')).toBe(false);
    expect(isStaticHost('nbody.example.com')).toBe(false);
    expect(isStaticHost('notgithub.io')).toBe(false);
  });
});
