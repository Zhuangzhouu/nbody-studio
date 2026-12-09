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

describe('登录失败退避', () => {
  it('连续失败后返回 429，正确密码也暂时被拒', async () => {
    const fresh = spawn(process.execPath, ['server/auth.mjs'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, AUTH_PORT: String(PORT + 7), AUTH_HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    const base = `http://127.0.0.1:${PORT + 7}`;
    // 等待服务就绪
    let ready = false;
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(500) });
        if (r.ok) { ready = true; break; }
      } catch { /* 尚未就绪 */ }
      await sleep(100);
    }
    expect(ready).toBe(true);
    try {
      for (let i = 0; i < 6; i++) {
        await fetch(`${base}/api/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'admin', password: 'wrong' }),
        });
      }
      const blocked = await fetch(`${base}/api/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'admin', password: 'adminpassword' }),
      });
      expect(blocked.status).toBe(429);
    } finally {
      fresh.kill();
    }
  }, 20000);
});

describe('多用户注册与登录', () => {
  it('注册 → 登录 → 重复用户名拒绝，admin 兼容', async () => {
    const fresh = spawn(process.execPath, ['server/auth.mjs'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env, AUTH_PORT: String(PORT + 9), AUTH_HOST: '127.0.0.1',
        AUTH_USERS_FILE: fileURLToPath(new URL('../.test-users.json', import.meta.url)),
      },
      stdio: 'ignore',
    });
    const base = `http://127.0.0.1:${PORT + 9}`;
    try {
      let ready = false;
      for (let i = 0; i < 30; i++) {
        try {
          const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(500) });
          if (r.ok) { ready = true; break; }
        } catch { /* 尚未就绪 */ }
        await sleep(100);
      }
      expect(ready).toBe(true);
      const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const reg = await post('/api/register', { name: '新用户', password: 'pass1234' });
      expect(reg.status).toBe(201);
      const regData = await reg.json();
      expect(regData.role).toBe('user');
      expect(regData.token).toBeTruthy();

      const dup = await post('/api/register', { name: '新用户', password: 'pass1234' });
      expect(dup.status).toBe(409);

      const login = await post('/api/login', { name: '新用户', password: 'pass1234' });
      expect(login.status).toBe(200);

      const bad = await post('/api/login', { name: '新用户', password: 'wrong' });
      expect(bad.status).toBe(401);

      const admin = await post('/api/login', { name: 'admin', password: 'adminpassword' });
      expect(admin.status).toBe(200);
      expect((await admin.json()).role).toBe('developer');

      const shortName = await post('/api/register', { name: 'a', password: 'pass1234' });
      expect(shortName.status).toBe(400);
    } finally {
      fresh.kill();
      try {
        const fs = await import('node:fs');
        fs.unlinkSync(fileURLToPath(new URL('../.test-users.json', import.meta.url)));
      } catch { /* 忽略 */ }
    }
  }, 20000);
});
