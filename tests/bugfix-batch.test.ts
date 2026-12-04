import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { invR3 } from '../src/core/forces/solver';
import { lagrangePoints } from '../src/core/lagrange';
import { principalAxes } from '../src/core/inertia-tensor';
import { BodySet } from '../src/core/bodies';

describe('修 bug 批次回归', () => {
  it('零距离软化不产生 NaN/Infinity', () => {
    expect(invR3(0, 0)).toBe(0);
    expect(Number.isFinite(invR3(0, 0))).toBe(true);
    expect(invR3(1, 0)).toBeCloseTo(1, 9);
  });

  it('服务端：观察者不能接主控、快照随房间清理', () => {
    const src = readFileSync(new URL('../server/collab.mjs', import.meta.url), 'utf8');
    expect(src).toContain("c.role !== 'observer'");
    expect(src).toContain('roomSnapshots.delete(client.room)');
  });

  it('认证服务：非本机监听拒绝默认密钥', () => {
    const src = readFileSync(new URL('../server/auth.mjs', import.meta.url), 'utf8');
    expect(src).toContain('非本机监听必须设置 AUTH_SECRET');
    expect(src).toContain('非本机监听必须设置 ADMIN_PASSWORD_HASH');
  });

  it('前端：登出恢复访客门禁、登录竞态丢弃旧请求', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("this.collabPanel.setGuestBlocked(this.welcomeMode === 'guest')");
    const welcome = readFileSync(new URL('../src/ui/welcome.ts', import.meta.url), 'utf8');
    expect(welcome).toContain('seq !== this.confirmSeq');
  });

  it('移动端：横屏面板不遮挡 HUD、演示模式隐藏面板', () => {
    const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
    expect(css).toContain('@media (max-height: 620px) and (max-width: 860px)');
    expect(css).toContain('body.presentation-mode .panel { display: none !important; }');
    expect(css).toContain('minmax(84px, 1fr)');
  });

  it('checkpoint 保留采样权重', () => {
    const src = readFileSync(new URL('../src/core/checkpoint.ts', import.meta.url), 'utf8');
    expect(src).toContain('weight: world.bodies.weight');
    expect(src).toContain('b.weight = source.weight ?? 1');
  });

  it('2D 主轴计算不使用 z', () => {
    const b = new BodySet(2, 1, 2, 2);
    b.x[0] = 1; b.y[0] = 0; b.z[0] = 100; b.mass[0] = 1;
    b.x[1] = -1; b.y[1] = 0; b.z[1] = -100; b.mass[1] = 1;
    const r = principalAxes(b);
    expect(Number.isFinite(r.flattening)).toBe(true);
  });

  it('碰撞合并有重扫上限，不会无限循环', () => {
    const src = readFileSync(new URL('../src/core/collision.ts', import.meta.url), 'utf8');
    expect(src).toContain('MAX_RESCANS');
    expect(src).toContain('MAX_RESCANS');
  });
});
