import { describe, expect, it } from 'vitest';
import { BodySet } from '../src/core/bodies';
import { DirectSolver } from '../src/core/forces/direct';
import { World } from '../src/core/world';
import { DEFAULT_INIT, DEFAULT_PHYSICS, DEFAULT_VIEW } from '../src/core/params';
import { PluginManager } from '../src/plugins/manager';
import {
  MAX_PLUGIN_FORCE_BODIES, compileForceExpression, createPluginForceSolver,
  extractKernelFromRecords, validateForceSpec, validateIntegrator,
} from '../src/plugins/physics-bridge';
import { buildSandboxWorkerSource, FakeSandboxTransport } from '../src/plugins/sandbox';
import type { PluginManifest } from '../src/plugins/types';

function makeBodies(): BodySet {
  const b = new BodySet(3, 1, 3, 3);
  b.mass.set([10, 4, 2]);
  b.grav.set([10, 4, 2]);
  b.x.set([0, 3, -2]);
  b.y.set([0, 4, 1]);
  b.z.set([0, 1, -1]);
  return b;
}

function accel(b: BodySet): number[] {
  return [b.ax[0], b.ay[0], b.az[0], b.ax[1], b.ay[1], b.az[1]];
}

const manifest: PluginManifest = {
  id: 'bridge.plugin', name: 'Bridge', version: '1.0.0', author: 'Tester',
  description: '受控内核测试', apiVersion: '1.0.0', appVersion: '>=4.2.0 <5.0.0',
  entry: 'plugin.mjs', capabilities: ['solver', 'force-model'],
  permissions: ['core:read'], dependencies: [],
};

describe('插件 ⇄ 物理 Worker 受控桥接', () => {
  it('受限表达式解析支持白名单变量与函数，拒绝注入与非法语法', () => {
    const ok = compileForceExpression('G * pow(r2 + eps2, -1.5) + sqrt(abs(dx)) / (pi + max(1, gmj))');
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const v = { dx: 3, dy: 0, dz: 0, r2: 9, eps2: 1, G: 1, gmj: 2, pi: Math.PI };
    expect(Number.isFinite(ok.eval(v))).toBe(true);
    for (const bad of [
      'globalThis', 'self', 'process.exit()', 'G; alert(1)', 'G + (1', 'G * [1]',
      'sqrt()', 'foo(1)', 'G ** 2', 'G +', '1'.repeat(300), 'a'.repeat(100),
    ]) expect(compileForceExpression(bad).ok).toBe(false);
  });

  it('力模型 spec 校验覆盖四种内核与规模上限', () => {
    expect(validateForceSpec({ kernel: 'newton' }).ok).toBe(true);
    expect(validateForceSpec({ kernel: 'inverse-power', exponent: 2.6, maxBodies: 64 }).ok).toBe(true);
    expect(validateForceSpec({ kernel: 'harmonic', strength: 0.5 }).ok).toBe(true);
    expect(validateForceSpec({ kernel: 'custom', expression: 'G / (r2 + eps2)' }).ok).toBe(true);
    expect(validateForceSpec({ kernel: 'unknown' }).ok).toBe(false);
    expect(validateForceSpec({ kernel: 'inverse-power', exponent: 99 }).ok).toBe(false);
    expect(validateForceSpec({ kernel: 'custom', expression: 'window.location' }).ok).toBe(false);
    expect(validateForceSpec({ kernel: 'newton', maxBodies: MAX_PLUGIN_FORCE_BODIES + 1 }).ok).toBe(false);
    expect(validateIntegrator('rk4')).toBe(true);
    expect(validateIntegrator('evil')).toBe(false);
  });

  it('newton 插件力核与内置 DirectSolver 数值一致，且 custom 表达式等价', () => {
    const p = { ...DEFAULT_PHYSICS, softening: 0.4, G: 1.7 };
    const ref = makeBodies(); new DirectSolver().compute(ref, p);
    const plug = makeBodies(); createPluginForceSolver({ kernel: 'newton' }, 'direct').compute(plug, p);
    const custom = makeBodies();
    createPluginForceSolver({ kernel: 'custom', expression: 'G * pow(r2 + eps2, -1.5)' }, 'direct').compute(custom, p);
    const inv3 = makeBodies();
    createPluginForceSolver({ kernel: 'inverse-power', exponent: 3 }, 'direct').compute(inv3, p);
    for (const got of [accel(plug), accel(custom), accel(inv3)]) {
      for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(accel(ref)[i], 9);
    }
  });

  it('超过 maxBodies 或非有限系数时安全回退，不污染加速度数组', () => {
    const p = { ...DEFAULT_PHYSICS, softening: 0.4 };
    const fallback = makeBodies(); new DirectSolver().compute(fallback, p);
    const over = makeBodies();
    createPluginForceSolver({ kernel: 'newton', maxBodies: 2 }, 'direct').compute(over, p);
    expect(accel(over)).toEqual(accel(fallback));

    const div0 = makeBodies();
    createPluginForceSolver({ kernel: 'custom', expression: '1 / (r2 - r2)' }, 'direct').compute(div0, p);
    expect(accel(div0).every(Number.isFinite)).toBe(true);
    expect(accel(div0)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('World 支持注入与恢复插件力核，且调整物理参数后保持注入', () => {
    const world = new World({ init: { ...DEFAULT_INIT, count: 3 }, physics: DEFAULT_PHYSICS, view: DEFAULT_VIEW });
    const solver = createPluginForceSolver({ kernel: 'harmonic', strength: 1 }, world.strategy.engine);
    world.setPluginForce(solver);
    world.setIntegratorOverride('rk4');
    expect(world.solver).toBe(solver);
    expect(world.solver.report().note).toContain('插件力核');
    world.setPhysics({ ...DEFAULT_PHYSICS, G: 2 });
    expect(world.solver).toBe(solver);
    world.setPluginForce(null);
    world.setIntegratorOverride(null);
    expect(world.solver.report().note ?? '').not.toContain('插件力核');
    expect(() => world.step()).not.toThrow();
  });

  it('PluginManager 记录并校验 spec，提取当前生效内核；沙箱透传 spec 且无 eval', async () => {
    const mgr = PluginManager.forTesting();
    let captured: unknown = null;
    const t = new FakeSandboxTransport(manifest.id);
    t.hooks.activate = (ctx) => {
      ctx.register('force-model', 'custom-power', { kernel: 'inverse-power', exponent: 2.6, maxBodies: 16 });
      ctx.register('solver', 'rk4-override', { integrator: 'rk4' });
      captured = ctx;
    };
    const m2 = PluginManager.forTesting({ transportFactory: () => t });
    await m2.install(manifest, 'registerPlugin({});', { enable: true });
    expect(captured).not.toBeNull();
    const rec = m2.get(manifest.id)!;
    expect(rec.specs['force-model:custom-power']).toEqual({ kernel: 'inverse-power', exponent: 2.6, maxBodies: 16 });
    const { config, warnings } = m2.getKernelConfig();
    expect(warnings).toEqual([]);
    expect(config?.force?.kernel).toBe('inverse-power');
    expect(config?.integrator).toBe('rk4');
    expect(config?.source).toContain(manifest.id);
    await m2.disable(manifest.id);
    expect(m2.getKernelConfig().config).toBeNull();

    // 权限不足的插件不得注册内核
    const denied = new FakeSandboxTransport(manifest.id);
    denied.hooks.activate = (ctx) => ctx.register('force-model', 'nope', { kernel: 'newton' });
    const m3 = PluginManager.forTesting({ transportFactory: () => denied });
    await m3.install(manifest, 'registerPlugin({});', { grantedPermissions: [], enable: true });
    expect(m3.get(manifest.id)!.specs).toEqual({});
    expect(extractKernelFromRecords(m3.list()).config).toBeNull();

    const src = buildSandboxWorkerSource('registerPlugin({});');
    expect(src).toContain("emit('api', 0, 'register', [kind, name, spec])");
    expect(src).not.toMatch(/\beval\s*\(|new\s+Function/);
  });
});
