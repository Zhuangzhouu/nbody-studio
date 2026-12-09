/**
 * 程序化背景音乐：PhET 风格的舒缓循环，Web Audio 合成，零音频文件、无版权。
 *
 * 设计：
 *  - C 大调四和弦进行（C–Am–F–G），每小节一换，四小节循环
 *  - 三层：低音（bass）、和弦垫（pad）、琶音（arpeggio）
 *  - 确定性 pattern（不用随机），可复现、可测试
 *  - 独立音量节点，与音效互不干扰；页面隐藏时自动暂停调度
 *  - 所有操作 try/catch 静默降级，绝不影响物理/UI
 */

const BPM = 72;
const BEAT = 60 / BPM;          // 单拍秒数
const BAR = BEAT * 4;           // 单小节
const LOOKAHEAD_MS = 50;        // 调度器轮询间隔
const SCHEDULE_AHEAD = 0.35;    // 提前排程秒数

/** MIDI 音高 → 频率（Hz）。 */
export function midi(n: number): number {
  return 440 * Math.pow(2, (n - 69) / 12);
}

/** 和弦进行：根音(bass midi) + 三个和弦音(midi)。 */
export const PROGRESSION: ReadonlyArray<{ bass: number; tones: readonly [number, number, number] }> = [
  { bass: 48, tones: [60, 64, 67] }, // C
  { bass: 45, tones: [57, 60, 64] }, // Am
  { bass: 41, tones: [53, 57, 60] }, // F
  { bass: 43, tones: [55, 59, 62] }, // G
];
const ARP_PATTERN = [0, 1, 2, 1] as const;

export class MusicEngine {
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private playing = false;
  private gain: GainNode | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly destination: AudioNode,
    private volume: number = 0.12,
  ) {}

  get isPlaying(): boolean { return this.playing; }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.gain) {
      try {
        this.gain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
      } catch { /* 忽略 */ }
    }
  }

  start(): void {
    if (this.playing) return;
    try {
      if (!this.gain) {
        this.gain = this.ctx.createGain();
        this.gain.gain.value = this.volume;
        this.gain.connect(this.destination);
      }
      this.playing = true;
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.12;
      this.timer = window.setInterval(() => this.tick(), LOOKAHEAD_MS);
      this.tick();
    } catch { this.playing = false; }
  }

  stop(): void {
    this.playing = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.gain) {
      try {
        this.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      } catch { /* 忽略 */ }
    }
  }

  dispose(): void {
    this.stop();
    if (this.gain) {
      try { this.gain.disconnect(); } catch { /* 忽略 */ }
      this.gain = null;
    }
  }

  /** 调度主循环：提前排程音符；页面隐藏时跳过并重置时钟，避免堆积。 */
  private tick(): void {
    if (!this.playing || !this.gain) return;
    try {
      if (document.hidden) {
        this.nextTime = this.ctx.currentTime + 0.1;
        return;
      }
      if (this.ctx.state !== 'running') return;
      while (this.nextTime < this.ctx.currentTime + SCHEDULE_AHEAD) {
        this.scheduleBeat(this.step, this.nextTime);
        this.nextTime += BEAT;
        this.step = (this.step + 1) % 16; // 4 小节 × 4 拍
      }
    } catch { /* 音乐失败不影响主功能 */ }
  }

  private scheduleBeat(step: number, at: number): void {
    const bar = Math.floor(step / 4);
    const beat = step % 4;
    const chord = PROGRESSION[bar % PROGRESSION.length];
    const out = this.gain!;

    // 每小节首拍：低音 + 和弦垫
    if (beat === 0) {
      this.voice(out, midi(chord.bass), BAR * 0.92, 'sine', 0.18, at, 0.08, 0.35);
      for (const t of chord.tones) {
        this.voice(out, midi(t), BAR * 0.9, 'triangle', 0.055, at, 0.5, 0.5);
      }
    }

    // 每拍琶音（高八度，短促柔和）
    const idx = ARP_PATTERN[beat];
    this.voice(out, midi(chord.tones[idx] + 12), BEAT * 0.72, 'sine', 0.09, at, 0.02, 0.22);

    // 每两小节第三拍加一个五声音阶高音点缀
    if (bar % 2 === 0 && beat === 2) {
      this.voice(out, midi(chord.tones[2] + 24), BEAT * 1.1, 'sine', 0.045, at, 0.03, 0.3);
    }
  }

  /** 单音：平滑 attack/release 包络，避免爆音。 */
  private voice(
    out: GainNode, freq: number, dur: number, type: OscillatorType,
    amp: number, at: number, attack: number, release: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const peak = Math.max(0.0002, amp);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.setValueAtTime(peak, at + Math.max(attack, dur - release));
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env);
    env.connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }
}

/**
 * 为录制创建独立音乐音轨：脱离页面正在播放的音乐，
 * 用第二个 AudioContext + MusicEngine 生成，直接输出到 MediaStream。
 * 返回 dispose() 供录制结束时释放。
 */
export interface RecordAudioTrack {
  track: MediaStreamTrack;
  dispose: () => void;
}

export function createRecordMusicTrack(volume = 0.14): RecordAudioTrack | null {
  try {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    const dest = ctx.createMediaStreamDestination();
    const engine = new MusicEngine(ctx, dest, volume);
    engine.start();
    return {
      track: dest.stream.getAudioTracks()[0],
      dispose: () => {
        engine.dispose();
        try { void ctx.close(); } catch { /* 忽略 */ }
      },
    };
  } catch {
    return null;
  }
}
