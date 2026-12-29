import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EmbedController } from '../src/embed/client';
import { EmbedHost } from '../src/embed/host';
import { GalleryApiClient } from '../src/gallery/client';
import { GalleryService, MemoryStorage } from '../src/gallery/store';
import type { GalleryUser, PublishSceneInput } from '../src/gallery/types';
import {
  buildEmbedQuery, isOriginAllowed, parseEmbedParams, validateEmbedMessage, validatePublishInput,
} from '../src/gallery/validate';
import { installDomStub } from './helpers/dom-stub';

const alice: GalleryUser = { id: 'alice', name: 'Alice', role: 'user' };
const bob: GalleryUser = { id: 'bob', name: 'Bob', role: 'user' };
const admin: GalleryUser = { id: 'admin', name: 'Admin', role: 'admin', token: 'secret-admin' };

function input(title = '三体 rendezvous'): PublishSceneInput {
  return {
    title, description: '三体引力实验', authorId: alice.id, authorName: alice.name,
    tags: ['三体', '混沌'], category: '三体', license: 'CC-BY-4.0',
    config: { physics: { dt: 0.001 }, bodies: [{ mass: 1, x: 0, y: 0 }] },
    changelog: '初版',
  };
}

function service(): GalleryService {
  return new GalleryService(new MemoryStorage());
}

describe('五、发布校验与内容安全', () => {
  it('合法发布数据通过并生成确定性 configHash', async () => {
    const a = await validatePublishInput(input());
    const b = await validatePublishInput(input());
    expect(a.ok).toBe(true);
    expect(a.value?.configHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.value?.configHash).toBe(b.value?.configHash);
  });

  it('拒绝脚本片段、违规关键词、非法分类/许可证、超大标签与预览图', async () => {
    const bad = await validatePublishInput({ ...input(), title: '<script>alert(1)</script>' });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join()).toContain('不安全');
    const banned = await validatePublishInput({ ...input(), description: '包含赌博内容' });
    expect(banned.errors.join()).toContain('违规关键词');
    const cat = await validatePublishInput({ ...input(), category: '未分类', license: 'GPL' });
    expect(cat.errors.join()).toContain('分类无效');
    expect(cat.errors.join()).toContain('许可证无效');
    const tags = await validatePublishInput({ ...input(), tags: Array.from({ length: 12 }, (_, i) => `t${i}`) });
    expect(tags.errors.join()).toContain('标签数量');
    const preview = await validatePublishInput({ ...input(), preview: 'data:text/html;base64,PHNjcmlwdD4=' });
    expect(preview.errors.join()).toContain('预览图');
  });
});

describe('五、社区画廊业务服务', () => {
  it('发布、版本历史、更新权限、删除权限', async () => {
    const s = service();
    const scene = await s.publish(input(), alice);
    expect(scene.version).toBe(1);
    expect(scene.versions).toHaveLength(1);
    expect(scene.moderation).toBe('published');
    await expect(s.update(scene.id, { ...input('黑客改版'), authorId: bob.id, authorName: bob.name }, bob))
      .rejects.toThrow(/无权限修改/);
    const updated = await s.update(scene.id, { ...input('三体 v2'), changelog: '增加天体' }, alice);
    expect(updated.version).toBe(2);
    expect(updated.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(updated.versions[1].changelog).toBe('增加天体');
    await expect(s.deleteScene(scene.id, bob)).rejects.toThrow(/无权限删除/);
    await s.deleteScene(scene.id, admin);
    await expect(s.getScene(scene.id)).rejects.toThrow(/不存在/);
  });

  it('点赞、收藏、评论回复、举报、浏览与运行统计', async () => {
    const s = service();
    const scene = await s.publish(input(), alice);
    await s.like(scene.id, bob);
    await s.favorite(scene.id, bob);
    await s.recordView(scene.id);
    await s.recordRun(scene.id, { runs: 1, lastResultHash: 'abc', lastStatus: 'success', lastDurationMs: 12, lastStep: 100, lastEnergyDrift: 1e-6 });
    const c = await s.comment(scene.id, bob, '很好的三体配置');
    const reply = await s.comment(scene.id, alice, '谢谢', c.id);
    expect(reply.parentId).toBe(c.id);
    await expect(s.comment(scene.id, bob, '<script>x</script>')).rejects.toThrow(/不安全/);
    await expect(s.comment(scene.id, bob, '回复不存在', 'cmt-missing')).rejects.toThrow(/不存在/);
    await s.report(scene.id, bob, '需要复核');
    const loaded = await s.getScene(scene.id);
    expect(loaded.likes).toBe(1); expect(loaded.favorites).toBe(1);
    expect(loaded.views).toBe(1); expect(loaded.runs).toBe(1);
    expect(loaded.runSummary.lastResultHash).toBe('abc');
    expect(await s.commentsOf(scene.id)).toHaveLength(2);
    expect(await s.reports()).toHaveLength(1);
    const toggled = await s.like(scene.id, bob);
    expect(toggled.likes).toBe(0);
  });

  it('审核状态、Fork/Remix、筛选排序分页与作者主页', async () => {
    const s = service();
    const a = await s.publish(input('教学场景'), alice);
    const b = await s.publish({ ...input('科研场景'), category: '科研', tags: ['黑洞'] }, alice);
    await expect(s.setModeration(a.id, 'rejected', '违规', bob)).rejects.toThrow(/审核员/);
    await s.setModeration(b.id, 'unlisted', '临时下架', admin);
    expect((await s.list({})).items).toHaveLength(1);
    await s.setModeration(b.id, 'published', '恢复', admin);
    const fork = await s.fork(a.id, bob, '我的 Remix');
    expect(fork.forkedFrom).toBe(a.id);
    expect(fork.title).toBe('我的 Remix');
    expect((await s.getScene(a.id)).forks).toBe(1);
    const byCategory = await s.list({ category: '科研', sort: 'latest', page: 1, pageSize: 1 });
    expect(byCategory.total).toBe(1);
    expect(byCategory.items[0].id).toBe(b.id);
    const bySearch = await s.list({ search: 'Remix' });
    expect(bySearch.items[0].id).toBe(fork.id);
    const author = await s.getAuthor(alice.id);
    expect(author.name).toBe('Alice');
    expect(author.scenes).toHaveLength(2);
  });

  it('导出导入往返校验与篡改检测，外部数据校验失败显式报错', async () => {
    const s = service();
    const scene = await s.publish(input(), alice);
    const json = await s.exportScene(scene.id);
    const imported = await s.importScene(json, bob);
    expect(imported.title).toContain('导入');
    expect(imported.configHash).toBe(scene.configHash);
    const tampered = JSON.stringify({ schema: 'nbody-studio/scene-export/v1', scene: { ...scene, config: { hacked: true } }, exportHash: scene.configHash });
    await expect(s.importScene(tampered, bob)).rejects.toThrow(/哈希不一致/);
    await expect(s.importScene('{bad', bob)).rejects.toThrow(/合法 JSON/);
  });

  it('频率限制触发明确错误', async () => {
    const s = new GalleryService(new MemoryStorage(), 1);
    const scene = await s.publish(input(), alice);
    await s.like(scene.id, bob);
    await expect(s.favorite(scene.id, bob)).rejects.toThrow(/频率超限/);
  });
});

describe('五、可嵌入实验协议与沙箱', () => {
  it('嵌入参数严格解析、只读模式裁剪允许操作', () => {
    const p = parseEmbedParams(new URLSearchParams('scene=s1&readonly=1&autoplay=1&hideUI=1&startAt=5&endAt=2&theme=light&locale=en-US'));
    expect(p.readonly).toBe(true);
    expect(p.allowed).not.toContain('loadScene');
    expect(p.allowed).not.toContain('reset');
    expect(p.endAt).toBe(5);
    expect(p.theme).toBe('light');
    expect(p.locale).toBe('en-US');
    const q = buildEmbedQuery(p);
    expect(parseEmbedParams(new URLSearchParams(q)).scene).toBe('s1');
  });

  it('域名白名单支持精确与通配符', () => {
    expect(isOriginAllowed('https://a.example.com', ['a.example.com'])).toBe(true);
    expect(isOriginAllowed('https://sub.example.com', ['*.example.com'])).toBe(true);
    expect(isOriginAllowed('https://example.com', ['*.example.com'])).toBe(false);
    expect(isOriginAllowed('https://evil.org', ['*.example.com'])).toBe(false);
  });

  it('嵌入消息校验拒绝未知 channel 与非法类型', () => {
    expect(validateEmbedMessage({ channel: 'nbody-embed/v1', type: 'play' })?.type).toBe('play');
    expect(validateEmbedMessage({ channel: 'other', type: 'play' })).toBeNull();
    expect(validateEmbedMessage({ channel: 'nbody-embed/v1', type: 'deleteAll' })).toBeNull();
    expect(validateEmbedMessage('text')).toBeNull();
  });

  it('EmbedHost 校验来源白名单、允许列表并发出生命周期事件', () => {
    const hooks: { listener?: (e: MessageEvent) => void } = {};
    const posted: Array<{ data: unknown; target: string }> = [];
    const prevWindow = globalThis.window;
    const prevLocation = globalThis.location;
    (globalThis as unknown as Record<string, unknown>).window = {
      addEventListener: (_: string, fn: (e: MessageEvent) => void) => { hooks.listener = fn; },
      removeEventListener: () => { delete hooks.listener; },
      parent: { postMessage: (data: unknown, target: string) => posted.push({ data, target }) },
    };
    (globalThis as unknown as Record<string, unknown>).location = { origin: 'http://127.0.0.1:5173' };
    try {
      const params = parseEmbedParams(new URLSearchParams('scene=s1&allowed=play,pause'));
      const commands: string[] = [];
      const errors: string[] = [];
      const host = new EmbedHost(params, ['https://teacher.edu'], {
        onCommand: (cmd) => commands.push(cmd),
        onError: (t) => errors.push(t),
      });
      host.start();
      expect(posted[0]).toMatchObject({ data: { channel: 'nbody-embed/v1', type: 'ready' } });
      const emit = (origin: string, type: string) => hooks.listener?.({ origin, data: { channel: 'nbody-embed/v1', type } } as unknown as MessageEvent);
      emit('https://evil.org', 'play');
      expect(errors.join()).toContain('白名单');
      emit('https://teacher.edu', 'play');
      emit('https://teacher.edu', 'loadScene');
      expect(commands).toEqual(['play']);
      expect(errors.join()).toContain('不允许');
      host.dispose();
    } finally {
      (globalThis as unknown as Record<string, unknown>).window = prevWindow;
      (globalThis as unknown as Record<string, unknown>).location = prevLocation;
    }
  });

  it('EmbedController 只接受指定 iframe 与来源的事件', () => {
    const hooks: { listener?: (e: MessageEvent) => void } = {};
    const sent: unknown[] = [];
    const contentWindow = { postMessage: (d: unknown) => sent.push(d) };
    const prevWindow = globalThis.window;
    (globalThis as unknown as Record<string, unknown>).window = {
      addEventListener: (_: string, fn: (e: MessageEvent) => void) => { hooks.listener = fn; },
      removeEventListener: () => { delete hooks.listener; },
    };
    try {
      const events: string[] = [];
      const ctrl = new EmbedController({ contentWindow } as unknown as HTMLIFrameElement, 'https://embed.edu', {
        onEvent: (t) => events.push(t),
      });
      ctrl.send('play', { speed: 2 });
      expect(sent[0]).toMatchObject({ channel: 'nbody-embed/v1', type: 'play' });
      const emit = (origin: string) => hooks.listener?.({ source: contentWindow, origin, data: { channel: 'nbody-embed/v1', type: 'started' } } as unknown as MessageEvent);
      emit('https://evil.org');
      emit('https://embed.edu');
      expect(events).toEqual(['started']);
      ctrl.dispose();
    } finally {
      (globalThis as unknown as Record<string, unknown>).window = prevWindow;
    }
  });
});

describe('五、社区画廊本地 REST 服务（端到端）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nbody-gallery-'));
  afterAll(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
  it('发布、查询、点赞、评论、审核与嵌入页，权限和非法输入均拒绝', async () => {
    const port = 3305;
    const child = spawn(process.execPath, ['server/gallery.mjs'], {
      cwd: process.cwd(),
      env: {
        ...process.env, GALLERY_PORT: String(port), GALLERY_HOST: '127.0.0.1',
        GALLERY_DATA: path.join(tmp, 'gallery.json'), GALLERY_ADMIN_TOKEN: 'secret-admin',
      },
      stdio: 'ignore',
    });
    try {
      const api = new GalleryApiClient(`http://127.0.0.1:${port}`, alice);
      let ok = false;
      for (let i = 0; i < 40; i++) {
        try { ok = (await api.health()).ok === true; break; } catch { await new Promise((r) => setTimeout(r, 50)); }
      }
      expect(ok).toBe(true);
      const scene = await api.publish(input());
      expect(scene.moderation).toBe('pending');
      api.setUser(admin);
      const approved = await api.moderation(scene.id, 'published', '审核通过');
      expect(approved.moderation).toBe('published');
      api.setUser(bob);
      expect((await api.like(scene.id)).likes).toBe(1);
      expect((await api.comment(scene.id, '测试评论')).text).toBe('测试评论');
      const detail = await api.getScene(scene.id);
      expect(detail.comments).toHaveLength(1);
      const embed = await fetch(`http://127.0.0.1:${port}/embed.html?scene=${scene.id}&readonly=1`);
      expect(embed.status).toBe(200);
      expect(await embed.text()).toContain('iframe');
      api.setUser(bob);
      await expect(api.update(scene.id, input('非法更新'))).rejects.toThrow(/无权限/);
      await expect(api.publish({ ...input('<script>bad</script>'), authorId: bob.id, authorName: bob.name }))
        .rejects.toThrow(/发布校验失败/);
    } finally {
      child.kill();
    }
  }, 12_000);
});

describe('五、社区画廊 UI 入口', () => {
  it('GalleryPanel 在 DOM 桩中渲染数据源栏与 4 个标签', async () => {
    const dom = installDomStub();
    const { GalleryPanel } = await import('../src/ui/gallery-panel');
    const panel = new GalleryPanel({
      getConfig: () => ({ seed: 1 }),
      applyConfig: () => undefined,
      toast: () => undefined,
    });
    panel.show();
    const overlay = dom.byId('wb-gallery');
    expect(overlay).not.toBeNull();
    const tabs = overlay?.querySelectorAll('.wb-tabs')[0]?.querySelectorAll('button') ?? [];
    expect(tabs).toHaveLength(4);
    panel.hide();
  });
});
