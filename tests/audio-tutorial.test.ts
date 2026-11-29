import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { SoundEngine, type SoundName } from '../src/core/audio';

/** 用假 AudioContext 验证 SoundEngine 不崩、开关与音量持久化、各音效都能合成。 */
class FakeParam {
  value = 0;
  setValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  type = '';
  buffer: unknown = null;
  connect() { return this; }
  start() {}
  stop() {}
}
class FakeCtx {
  state = 'running';
  currentTime = 0;
  sampleRate = 44100;
  destination = new FakeNode();
  createGain() { return new FakeNode(); }
  createOscillator() { return new FakeNode(); }
  createBufferSource() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createBuffer(_ch: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  resume() { return Promise.resolve(); }
}

const install = () => {
  vi.stubGlobal('AudioContext', FakeCtx);
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
};

describe('程序化音效引擎', () => {
  it('默认开启，音量 0.35', () => {
    install();
    const s = new SoundEngine();
    expect(s.enabled).toBe(true);
    expect(s.volume).toBeCloseTo(0.35, 6);
  });

  it('所有 8 种音效都能播放且不抛异常', () => {
    install();
    const s = new SoundEngine();
    s.unlock();
    const names: SoundName[] = ['click', 'create', 'merge', 'supernova', 'phase', 'success', 'error', 'tutorial'];
    for (const n of names) expect(() => s.play(n)).not.toThrow();
  });

  it('关闭后不播放；开关与音量持久化', () => {
    install();
    const s = new SoundEngine();
    s.setEnabled(false);
    expect(s.enabled).toBe(false);
    expect(() => s.play('click')).not.toThrow();
    s.setVolume(0.8);
    const s2 = new SoundEngine();
    expect(s2.enabled).toBe(false);
    expect(s2.volume).toBeCloseTo(0.8, 6);
  });

  it('无 AudioContext 时静默降级', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    const s = new SoundEngine();
    expect(() => { s.unlock(); s.play('supernova'); }).not.toThrow();
  });
});

describe('宣传片静态约束（防图片被盖住回归）', () => {
  it('canvas.html 只定义一个 roundRect，且 drawImageCover 使用带 ctx 的签名', () => {
    const src = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    const defs = src.match(/function roundRect\s*\(/g) || [];
    expect(defs).toHaveLength(1);
    expect(src).toContain('function roundRect(c, x, y, w, h, r)');
    // 所有调用都应传 ctx 作为第一参数
    const calls = src.match(/roundRect\(ctx,/g) || [];
    expect(calls.length).toBeGreaterThanOrEqual(5);
    // 不应存在不带 ctx 的调用（排除函数定义）
    const bad = src.match(/roundRect\((?!ctx,|c,)/g) || [];
    expect(bad).toHaveLength(0);
  });

  it('宣传片使用真实截图资源，且已修正快捷键数', () => {
    const src = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    expect(src).toContain("demo: 'assets/demo-2.png'");
    expect(src).toContain('windowFrame(images.demo');
    expect(src).not.toContain('57 项快捷键');
  });
});

describe('宣传片音轨（防“有音轨但听不见”回归）', () => {
  it('使用 OfflineAudioContext 预渲染整段音轨，不用实时触发', () => {
    const src = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    expect(src).toContain('new OfflineAudioContext');
    expect(src).toContain('buildAudioTrack');
    expect(src).toContain('scheduleScene');
    // 旧的实时触发逻辑必须移除（它会导致 headless 下 suspended 音效丢失）
    expect(src).not.toContain('playSceneSound');
    expect(src).not.toContain('SCENE_SOUNDS');
  });

  it('录制前等待音轨就绪，音频轨混入录制流', () => {
    const src = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    expect(src).toContain('window.__recordReady = true');
    expect(src).toContain('stream.addTrack(track)');
    const script = readFileSync(new URL('../tools/record-v4-mp4.mjs', import.meta.url), 'utf8');
    expect(script).toContain('waitForFunction');
    expect(script).toContain('__recordReady');
  });
});

describe('宣传片播放器（防“打开只有一张静态图”回归）', () => {
  it('录制版默认自动播放并提供可见控制条', () => {
    const src = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    expect(src).toContain('let playing = true');
    expect(src).toContain('id="pc-play"');
    expect(src).toContain('id="pc-seek"');
    expect(src).toContain('id="pc-chapter-list"');
    expect(src).toContain('name="viewport"');
    expect(src).toContain('requestAnimationFrame(loop)');
    // 控制条必须是 DOM 覆盖层，不能画进 canvas 录制流
    expect(src).toContain('<div class="pc-controls"');
  });
});
