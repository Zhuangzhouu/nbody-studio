import { afterAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/** 真启动认证服务并验证 HTTP 契约（不 mock）。 */
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitHealth(): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(500) });
      if (r.ok) return true;
    } catch { /* 尚未就绪 */ }
    await sleep(100);
  }
  return false;
}

describe('本地认证服务', () => {
  let child: ChildProcess | null = null;

  const start = async () => {
    child = spawn(process.execPath, ['server/auth.mjs'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, AUTH_PORT: String(PORT), AUTH_HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    return waitHealth();
  };

  it('健康端点可用', async () => {
    expect(await start()).toBe(true);
  }, 15000);

  it('错误密码被拒，正确密码返回 developer token', async () => {
    const bad = await fetch(`${BASE}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'admin', password: 'wrong' }),
    });
    expect(bad.status).toBe(401);
    expect((await bad.json() as { ok: boolean }).ok).toBe(false);

    const good = await fetch(`${BASE}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'admin', password: 'adminpassword' }),
    });
    expect(good.status).toBe(200);
    const j = await good.json() as { ok: boolean; token: string; role: string };
    expect(j.ok).toBe(true);
    expect(j.role).toBe('developer');
    expect(j.token.split('.')).toHaveLength(2);
  }, 15000);

  it('token 校验与篡改拒绝', async () => {
    const login = await fetch(`${BASE}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'admin', password: 'adminpassword' }),
    });
    const { token } = await login.json() as { token: string };

    const ok = await fetch(`${BASE}/api/verify`, { headers: { Authorization: `Bearer ${token}` } });
    expect(ok.status).toBe(200);
    expect((await ok.json() as { role: string }).role).toBe('developer');

    const bad = await fetch(`${BASE}/api/verify`, { headers: { Authorization: `Bearer ${token}tampered` } });
    expect(bad.status).toBe(401);

    const none = await fetch(`${BASE}/api/verify`);
    expect(none.status).toBe(401);
  }, 15000);

  afterAll(() => { child?.kill(); });
});
