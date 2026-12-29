import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPluginPackage, readPluginPackage } from '../src/plugins/package';
import { PluginManager } from '../src/plugins/manager';
import {
  checkCompatibility, checkDependencies, checkPermissions, consentRequired,
  validateManifest, versionSatisfies,
} from '../src/plugins/permissions';
import { buildSandboxWorkerSource, FakeSandboxTransport } from '../src/plugins/sandbox';
import { PLUGIN_API_VERSION, type PluginManifest } from '../src/plugins/types';
import { installDomStub } from './helpers/dom-stub';

const base: PluginManifest = {
  id: 'demo.plugin',
  name: 'Demo',
  version: '1.2.0',
  author: 'Tester',
  description: '用于单元测试的示例插件',
  apiVersion: '1.0.0',
  appVersion: '>=4.1.0 <5.0.0',
  entry: 'plugin.mjs',
  capabilities: ['experiment-panel', 'toolbar-button'],
  permissions: ['core:read', 'ui:panel', 'network'],
  dependencies: [],
};

const code = 'registerPlugin({ activate(ctx) { ctx.register("panel", "测试面板"); ctx.notify("hello"); } });';

describe('插件 SDK：清单、版本、权限与依赖', () => {
  it('校验清单字段、能力与权限', () => {
    expect(validateManifest(base).ok).toBe(true);
    expect(validateManifest({ ...base, id: 'Bad ID' }).errors.join()).toContain('id');
    expect(validateManifest({ ...base, capabilities: ['unknown'] }).errors.join()).toContain('未知能力');
    expect(validateManifest({ ...base, permissions: ['core:read', 'root'] }).errors.join()).toContain('未知权限');
    expect(validateManifest({ ...base, permissions: ['network'] }).errors.join()).toContain('core:read');
    expect(validateManifest({ ...base, entry: '../evil.js' }).errors.join()).toContain('相对路径');
    expect(validateManifest(null).ok).toBe(false);
  });

  it('版本范围解析覆盖 *, ^, ~, 复合比较与非法输入', () => {
    expect(versionSatisfies('4.1.0', '*')).toBe(true);
    expect(versionSatisfies('1.2.3', '^1.2.0')).toBe(true);
    expect(versionSatisfies('2.0.0', '^1.2.0')).toBe(false);
    expect(versionSatisfies('1.2.9', '~1.2.0')).toBe(true);
    expect(versionSatisfies('1.3.0', '~1.2.0')).toBe(false);
    expect(versionSatisfies('4.1.0', '>=4.0.0 <5.0.0')).toBe(true);
    expect(versionSatisfies('5.0.0', '>=4.0.0 <5.0.0')).toBe(false);
    expect(versionSatisfies('x.y.z', '*')).toBe(false);
  });

  it('兼容性、依赖与高风险权限授权检查', () => {
    expect(checkCompatibility(base, '4.1.0', PLUGIN_API_VERSION).ok).toBe(true);
    expect(checkCompatibility(base, '5.0.0', PLUGIN_API_VERSION).errors.join()).toContain('应用版本');
    expect(checkCompatibility(base, '4.1.0', '2.0.0').errors.join()).toContain('API 版本');
    const withDep: PluginManifest = { ...base, dependencies: [{ id: 'lib', version: '^1.0.0' }] };
    expect(checkDependencies(withDep, [{ id: 'lib', version: '1.1.0', enabled: true }]).ok).toBe(true);
    expect(checkDependencies(withDep, []).errors.join()).toContain('缺少依赖');
    expect(checkDependencies(withDep, [{ id: 'lib', version: '1.1.0', enabled: false }]).errors.join()).toContain('未启用');
    expect(checkDependencies(withDep, [{ id: 'lib', version: '2.0.0', enabled: true }]).errors.join()).toContain('版本不兼容');
    expect(consentRequired(base.permissions)).toEqual(['network']);
    expect(checkPermissions(base, ['core:read', 'ui:panel']).ok).toBe(false);
    expect(checkPermissions(base, ['core:read', 'ui:panel', 'network']).ok).toBe(true);
  });
});

describe('插件 SDK：包格式与完整性', () => {
  it('打包与读取往返，并校验篡改文件', async () => {
    const data = await createPluginPackage(base, code, '# Demo');
    const pkg = await readPluginPackage(data);
    expect(pkg.manifest.id).toBe(base.id);
    expect(pkg.code).toBe(code);
    expect(pkg.readme).toBe('# Demo');
    const tampered = new Uint8Array(data);
    const needle = new TextEncoder().encode(ctxTag());
    const pos = tampered.findIndex((b, i) => b === needle[0] && tampered[i + 1] === needle[1]);
    expect(pos).toBeGreaterThan(0);
    tampered[pos + 2] ^= 0x01;
    await expect(readPluginPackage(tampered)).rejects.toThrow(/校验失败|不是合法 JSON|清单无效/);
    await expect(readPluginPackage(data, () => false)).rejects.toThrow('签名校验失败');
  });
});

function ctxTag(): string { return 'ctx.notify'; }

describe('插件 SDK：生命周期、沙箱与崩溃隔离', () => {
  it('安装、授权、启用、事件、停用、卸载全链路与配置持久化', async () => {
    const transports: FakeSandboxTransport[] = [];
    const m = PluginManager.forTesting({
      storageKey: 'test-plugins-1',
      transportFactory: (id) => {
        const t = new FakeSandboxTransport(id);
        t.hooks.activate = (ctx) => {
          ctx.register('panel', '能量面板');
          ctx.register('toolbar', '禁止按钮'); // 无对应权限映射
          ctx.saveConfig({ greeting: 'hi' });
          ctx.saveState({ count: 3 });
          ctx.notify('激活完成');
        };
        transports.push(t);
        return t;
      },
    });
    const rec = await m.install(base, code);
    expect(rec.status).toBe('installed');
    expect(rec.enabled).toBe(false);
    expect(() => m.list().length).not.toThrow();

    // 未授权高风险权限时启用失败
    await expect(m.enable(base.id)).rejects.toThrow('高风险权限未获用户授权');
    m.grantPermissions(base.id, ['network']);
    await m.enable(base.id);
    expect(m.get(base.id)?.status).toBe('active');
    expect(m.get(base.id)?.registered.panels).toEqual(['能量面板']);
    expect(m.get(base.id)?.config).toEqual({ greeting: 'hi' });
    expect(m.get(base.id)?.state).toEqual({ count: 3 });
    expect(m.getLogs().some((l) => l.message === '激活完成')).toBe(true);

    // 事件回调异常只隔离单个插件
    const active = transports.at(-1)!;
    active.failNextCall = '插件事件崩溃';
    m.dispatchEvent('events', [{ text: '碰撞' }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(m.get(base.id)?.status).toBe('error');
    expect(active.terminated).toBe(true);

    await m.disable(base.id);
    expect(m.get(base.id)?.status).toBe('disabled');
    const exported = m.exportConfig(base.id);
    await m.uninstall(base.id);
    expect(m.list()).toHaveLength(0);
    await expect(m.enable(base.id)).rejects.toThrow('不存在');

    // 独立管理器导入配置校验
    const m2 = PluginManager.forTesting({ storageKey: 'test-plugins-2' });
    await m2.install(base, code);
    m2.importConfig(base.id, exported);
    expect(m2.get(base.id)?.config).toEqual({ greeting: 'hi' });
    expect(() => m2.importConfig(base.id, '{"schema":"other","id":"demo.plugin","config":{}}')).toThrow('不匹配');
  });

  it('拒绝非法代码、超量插件、依赖缺失与不兼容版本', async () => {
    const m = PluginManager.forTesting({ maxPlugins: 1, maxCodeBytes: 200 });
    await expect(m.install({ ...base, id: 'too-big' }, 'x'.repeat(300))).rejects.toThrow('上限');
    await m.install(base, code);
    await expect(m.install({ ...base, id: 'second' }, code)).rejects.toThrow('插件数量已达上限');
    expect(m.checkUpdates([{ ...base, version: '1.3.0' }])).toEqual([
      { id: base.id, installed: '1.2.0', latest: '1.3.0' },
    ]);
    expect(m.checkUpdates([{ ...base, version: '1.0.0' }])).toEqual([]);

    const m2 = PluginManager.forTesting({ storageKey: 'test-plugins-dep' });
    await expect(m2.install({ ...base, id: 'dep', dependencies: [{ id: base.id, version: '^9.0.0' }] }, code))
      .rejects.toThrow('依赖不满足');
    await expect(m2.install({ ...base, id: 'incompat', appVersion: '>=9.0.0' }, code))
      .rejects.toThrow('版本不兼容');
  });

  it('沙箱源码屏蔽危险全局且不使用 eval/Function', () => {
    const src = buildSandboxWorkerSource(code);
    expect(src).toContain('XMLHttpRequest');
    expect(src).toContain('registerPlugin');
    expect(src).toContain('ctxSnapshot');
    expect(src).not.toMatch(/\beval\s*\(/);
    expect(src).not.toMatch(/new\s+Function\s*\(/);
  });

  it('示例插件清单均通过校验与兼容性检查', () => {
    for (const dir of ['hello-world', 'custom-panel', 'custom-analyzer', 'custom-solver']) {
      const p = resolve(process.cwd(), 'examples/plugins', dir, 'manifest.json');
      const raw: unknown = JSON.parse(readFileSync(p, 'utf8'));
      const r = validateManifest(raw);
      expect(r.errors).toEqual([]);
      expect(r.manifest).toBeDefined();
      expect(checkCompatibility(r.manifest!, '4.1.0', PLUGIN_API_VERSION).ok).toBe(true);
    }
  });

  it('UI 入口与插件管理面板渲染', async () => {
    const { byId } = installDomStub();
    const app = readFileSync(resolve(process.cwd(), 'src/ui/app.ts'), 'utf8');
    expect(app).toContain("import('./plugins-panel')");
    const { PluginsPanel } = await import('../src/ui/plugins-panel');
    const panel = new PluginsPanel({ appVersion: '4.1.0' });
    panel.show();
    expect(byId('wb-plugins')).not.toBeNull();
    expect(panel.manager.list()).toEqual([]);
  });
});
