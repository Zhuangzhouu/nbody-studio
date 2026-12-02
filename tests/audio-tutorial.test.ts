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

describe('移动端交互回归', () => {
  it('录制脚本自动探测 dev server，不写死端口', () => {
    const script = readFileSync(new URL('../tools/record-v4-mp4.mjs', import.meta.url), 'utf8');
    expect(script).toContain('findDevServer');
    expect(script).not.toContain("'http://localhost:5174/showcase/canvas.html'");
  });

  it('触屏长按取消逻辑在节流之前，避免滑动误创建', () => {
    const src = readFileSync(new URL('../src/ui/app-enhanced.ts', import.meta.url), 'utf8');
    const cancel = src.indexOf('位移超过 10px 视为相机手势');
    const throttle = src.indexOf('抖动抑制');
    expect(cancel).toBeGreaterThan(0);
    expect(throttle).toBeGreaterThan(0);
    expect(cancel).toBeLessThan(throttle);
  });

  it('窄屏 HUD 下移到顶栏下方，不与换行顶栏重叠', () => {
    const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
    expect(css).toContain('top: 100px');
    expect(css).toContain('顶栏在窄屏换行后高约 91px');
  });
});

describe('HUD 与教程文案回归', () => {
  it('HUD 倍速字段随 speed 参数更新', () => {
    const hud = readFileSync(new URL('../src/ui/hud.ts', import.meta.url), 'utf8');
    expect(hud).toContain('speed = 1,');
    expect(hud).toContain('this.speed.textContent = `${speed.toFixed(2)}×`');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain('this.currentConfig().stellar, this.playing, this.speed)');
  });

  it('教程步数文案与实际 7 步一致', () => {
    const src = readFileSync(new URL('../src/ui/tutorial.ts', import.meta.url), 'utf8');
    expect(src).toContain('这个教程用 7 步带你上手');
    expect(src).not.toContain('这个教程用 6 步');
  });
});

describe('第 7 批：验收脚本与配置健壮性回归', () => {
  it('触屏验收脚本等待教程启动（900ms 时序）后再跳过', () => {
    const src = readFileSync(new URL('../tools/verify-touch-gesture.mjs', import.meta.url), 'utf8');
    expect(src).toContain("waitForSelector('#tutorial-overlay'");
    expect(src).toContain('900ms 后才启动');
    expect(src).toContain('el.style.display');
  });

  it('Electron 页面设置严格 CSP 且不含被 meta 忽略的 frame-ancestors', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain("default-src 'self'");
    expect(html).toContain("worker-src 'self' blob:");
    // data:/blob: 媒体必须放行，否则 README GIF 抽帧脚本会生成全黑画面（14KB）
    expect(html).toContain("media-src 'self' data: blob:");
    expect(html).not.toContain('frame-ancestors');
  });

  it('配置校验以 physics.dimensions 为真源', () => {
    const src = readFileSync(new URL('../src/core/config/validate.ts', import.meta.url), 'utf8');
    const physicsRead = src.indexOf('const physDim = p.dimensions');
    const rawDim = src.indexOf('const rawDim = physDim');
    expect(physicsRead).toBeGreaterThan(0);
    expect(rawDim).toBeGreaterThan(physicsRead);
  });
});
