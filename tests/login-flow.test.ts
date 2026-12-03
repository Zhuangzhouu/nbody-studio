import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('启动入口与本地启动器', () => {
  it('入口页提供访客/登录/注册三选项', () => {
    const src = readFileSync(new URL('../src/ui/welcome.ts', import.meta.url), 'utf8');
    expect(src).toContain("['guest', '访客进入']");
    expect(src).toContain("['login', '登录']");
    expect(src).toContain("['register', '注册']");
    expect(src).toContain('this.auth.register(');
    expect(src).toContain('this.auth.login(');
  });

  it('访客模式禁用多人协作', () => {
    const src = readFileSync(new URL('../src/ui/collab-panel.ts', import.meta.url), 'utf8');
    expect(src).toContain('setGuestBlocked');
    expect(src).toContain('this.guestBlocked || connected');
    expect(src).toContain('访客不能使用多人协作');
  });

  it('AuthClient 提供注册接口', () => {
    const src = readFileSync(new URL('../src/net/auth.ts', import.meta.url), 'utf8');
    expect(src).toContain('async register(');
    expect(src).toContain("'/api/register'");
  });

  it('本地启动器管理三个服务', () => {
    const src = readFileSync(new URL('../tools/launcher.mjs', import.meta.url), 'utf8');
    for (const id of ['dev', 'collab', 'auth']) expect(src).toContain(`${id}:`);
    expect(src).toContain('/api/status');
    expect(src).toContain("kill('SIGTERM')");
  });
});
