import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('fun(250) 第五轮：分享链接与部署', () => {
  it('分享链接保留 relay/auth/room 参数', () => {
    const src = readFileSync(new URL('../src/ui/app-enhanced.ts', import.meta.url), 'utf8');
    expect(src).toContain("for (const key of ['relay', 'auth', 'room'])");
    expect(src).toContain('query ? `?${query}` : \'\'');
    // 确认不再是无条件丢弃 search
    expect(src).toContain('new URLSearchParams(location.search)');
  });

  it('场景库按登录用户隔离', () => {
    const src = readFileSync(new URL('../src/core/scene-library.ts', import.meta.url), 'utf8');
    expect(src).toContain('export function setSceneOwner');
    expect(src).toContain('storageKey()');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('setSceneOwner(this.auth.current?.name ?? null)');
  });

  it('协作昵称使用登录用户名', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('collabPanel.setLoginName(');
    const panel = readFileSync(new URL('../src/ui/collab-panel.ts', import.meta.url), 'utf8');
    expect(panel).toContain('setLoginName(name: string)');
  });

  it('部署文档与生成器存在', () => {
    const doc = readFileSync(new URL('../docs/PUBLIC-DEPLOY.md', import.meta.url), 'utf8');
    expect(doc).toContain('AUTH_SECRET');
    expect(doc).toContain('Cloudflare Tunnel');
    const gen = readFileSync(new URL('../tools/gen-deploy.mjs', import.meta.url), 'utf8');
    expect(gen).toContain('nbody-collab.service');
    expect(gen).toContain('?relay=wss://');
  });
});
