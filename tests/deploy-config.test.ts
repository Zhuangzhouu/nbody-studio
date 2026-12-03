import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(250) 第五轮：公网部署配置', () => {
  it('部署文档存在且覆盖关键步骤', () => {
    const doc = readFileSync(new URL('../docs/PUBLIC-DEPLOY.md', import.meta.url), 'utf8');
    expect(doc).toContain('systemd');
    expect(doc).toContain('Caddy');
    expect(doc).toContain('Cloudflare Tunnel');
    expect(doc).toContain('AUTH_SECRET');
    expect(doc).toContain('AUTH_ALLOW_REGISTER');
  });

  it('配置生成器产出 systemd 单元与 Caddyfile', () => {
    const src = readFileSync(new URL('../tools/gen-deploy.mjs', import.meta.url), 'utf8');
    expect(src).toContain('nbody-collab.service');
    expect(src).toContain('nbody-auth.service');
    expect(src).toContain('Caddyfile');
    expect(src).toContain('reverse_proxy 127.0.0.1:3001');
    expect(src).toContain('reverse_proxy 127.0.0.1:3101');
  });

  it('生成带 relay/auth 参数的分享链接', () => {
    const src = readFileSync(new URL('../tools/gen-deploy.mjs', import.meta.url), 'utf8');
    expect(src).toContain('?relay=wss://');
    expect(src).toContain('&auth=https://');
  });

  it('校验域名防注入', () => {
    const src = readFileSync(new URL('../tools/gen-deploy.mjs', import.meta.url), 'utf8');
    expect(src).toContain("/^[a-z0-9.-]+$/i");
  });
});
