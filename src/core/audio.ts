/**
 * 程序化音效引擎：Web Audio API 合成，零运行时依赖、无音频文件。
 *
 * 设计：
 *  - 首次用户交互时才创建 AudioContext（浏览器自动播放策略）
 *  - 每个音效是短促的振荡器/噪声包络，避免长音干扰
 *  - 背景音乐由 MusicEngine 独立合成，与音效音量分离
 *  - 开关与音量存 localStorage；默认开启但音量温和
 *  - 所有 play() 都是 fire-and-forget，失败静默降级（不影响物理/UI）
 */

import { MusicEngine } from './music';

export type SoundName =
  | 'click' | 'create' | 'merge' | 'supernova'
  | 'phase' | 'success' | 'error' | 'tutorial';

const SETTINGS_KEY = 'nbody.audio.settings';

export interface AudioSettings {
  enabled: boolean;
  volume: number; // 0..1 音效音量
  music: boolean; // 背景音乐开关
  musicVolume: number; // 0..1 音乐音量
}

function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        enabled: s.enabled !== false,
        volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : 0.35,
        music: s.music !== false,
        musicVolume: typeof s.musicVolume === 'number' ? Math.min(1, Math.max(0, s.musicVolume)) : 0.12,
      };
    }
  } catch { /* 忽略 */ }
  return { enabled: true, volume: 0.35, music: true, musicVolume: 0.12 };
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicEngine: MusicEngine | null = null;
  private settings: AudioSettings = loadSettings();

  get enabled(): boolean { return this.settings.enabled; }
  get volume(): number { return this.settings.volume; }
  get musicEnabled(): boolean { return this.settings.music; }
  get musicVolume(): number { return this.settings.musicVolume; }

  setEnabled(on: boolean): void {
    this.settings.enabled = on;
    if (on) this.applyMusic();
    else this.musicEngine?.stop();
    this.save();
  }
  setVolume(v: number): void {
    this.settings.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.value = this.settings.volume;
    this.save();
  }
  setMusicEnabled(on: boolean): void {
    this.settings.music = on;
    this.applyMusic();
    this.save();
  }
  setMusicVolume(v: number): void {
    this.settings.musicVolume = Math.min(1, Math.max(0, v));
    this.musicEngine?.setVolume(this.settings.musicVolume);
    this.save();
  }
  /** 按当前设置启动/停止音乐（仅在 AudioContext 就绪后有效）。 */
  private applyMusic(): void {
    if (!this.ctx || !this.master) return;
    if (this.settings.enabled && this.settings.music) {
      if (!this.musicEngine) {
        this.musicEngine = new MusicEngine(this.ctx, this.master, this.settings.musicVolume);
      }
      this.musicEngine.start();
    } else {
      this.musicEngine?.stop();
    }
  }

  private save(): void {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* 忽略 */ }
  }

  /** 在用户手势中调用，解锁 AudioContext。 */
  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.volume;
      this.master.connect(this.ctx.destination);
      this.applyMusic();
    } catch { this.ctx = null; }
  }

  play(name: SoundName): void {
    if (!this.settings.enabled) return;
    this.unlock();
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return;
    try { this.dispatch(ctx, master, name); } catch { /* 音效失败不影响主功能 */ }
  }

  private dispatch(ctx: AudioContext, out: GainNode, name: SoundName): void {
    const t = ctx.currentTime;
    switch (name) {
      case 'click':
        this.tone(ctx, out, 660, 0.045, 'sine', 0.5, t);
        break;
      case 'create':
        this.sweep(ctx, out, 380, 880, 0.16, 'sine', 0.45, t);
        break;
      case 'merge':
        this.tone(ctx, out, 110, 0.22, 'triangle', 0.7, t);
        this.noise(ctx, out, 0.12, 0.18, t);
        break;
      case 'supernova':
        this.sweep(ctx, out, 1400, 70, 0.6, 'sawtooth', 0.55, t);
        this.noise(ctx, out, 0.6, 0.35, t);
        break;
      case 'phase':
        this.tone(ctx, out, 523.25, 0.12, 'sine', 0.4, t);
        this.tone(ctx, out, 659.25, 0.16, 'sine', 0.35, t + 0.1);
        break;
      case 'success':
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone(ctx, out, f, 0.18, 'sine', 0.4, t + i * 0.09));
        break;
      case 'error':
        this.tone(ctx, out, 220, 0.14, 'square', 0.3, t);
        this.tone(ctx, out, 165, 0.2, 'square', 0.25, t + 0.12);
        break;
      case 'tutorial':
        [440, 554.37, 659.25].forEach((f, i) => this.tone(ctx, out, f, 0.14, 'triangle', 0.3, t + i * 0.07));
        break;
    }
  }

  /** 单音 + 指数衰减包络。 */
  private tone(
    ctx: AudioContext, out: GainNode, freq: number, dur: number,
    type: OscillatorType, amp: number, at: number,
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env); env.connect(out);
    osc.start(at); osc.stop(at + dur + 0.02);
  }

  /** 扫频音（超新星/创建）。 */
  private sweep(
    ctx: AudioContext, out: GainNode, from: number, to: number, dur: number,
    type: OscillatorType, amp: number, at: number,
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env); env.connect(out);
    osc.start(at); osc.stop(at + dur + 0.02);
  }

  /** 白噪声爆发（并合/超新星）。 */
  private noise(ctx: AudioContext, out: GainNode, dur: number, amp: number, at: number): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    env.gain.setValueAtTime(amp, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.buffer = buf;
    src.connect(filter); filter.connect(env); env.connect(out);
    src.start(at); src.stop(at + dur);
  }
}
