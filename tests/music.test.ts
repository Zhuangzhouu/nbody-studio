import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { midi, PROGRESSION } from '../src/core/music';

describe('背景音乐（PhET 风格）', () => {
  it('音乐引擎存在且为零依赖 Web Audio 合成', () => {
    const src = readFileSync(new URL('../src/core/music.ts', import.meta.url), 'utf8');
    expect(src).toContain('createOscillator');
    expect(src).toContain('export class MusicEngine');
    // 无音频文件引用
    expect(src).not.toMatch(/\.mp3|\.wav|\.ogg/);
  });

  it('C 大调四和弦进行 C–Am–F–G', () => {
    expect(PROGRESSION).toHaveLength(4);
    expect(PROGRESSION.map((c) => c.bass)).toEqual([48, 45, 41, 43]);
  });

  it('MIDI 转频率正确（A4=440Hz）', () => {
    expect(midi(69)).toBeCloseTo(440, 6);
    expect(midi(60)).toBeCloseTo(261.6256, 3);
  });

  it('音效引擎集成音乐开关与音量', () => {
    const src = readFileSync(new URL('../src/core/audio.ts', import.meta.url), 'utf8');
    expect(src).toContain('import { MusicEngine }');
    expect(src).toContain('get musicEnabled()');
    expect(src).toContain('setMusicEnabled(');
    expect(src).toContain('setMusicVolume(');
  });

  it('顶栏有音乐按钮与音量滑杆', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("id = 'btn-music'");
    expect(app).toContain("id = 'music-volume'");
  });
});

describe('录制音轨', () => {
  it('录制混入背景音乐音轨并含音轨码率', () => {
    const src = readFileSync(new URL('../src/ui/app-enhanced.ts', import.meta.url), 'utf8');
    expect(src).toContain("import { createRecordMusicTrack");
    expect(src).toContain('this.musicTrack = createRecordMusicTrack()');
    expect(src).toContain('stream.addTrack(this.musicTrack.track)');
    expect(src).toContain('audioBitsPerSecond: 128000');
    expect(src).toContain('this.musicTrack?.dispose()');
  });

  it('音轨工厂创建独立 AudioContext 并输出 MediaStream 音轨', () => {
    const src = readFileSync(new URL('../src/core/music.ts', import.meta.url), 'utf8');
    expect(src).toContain('export function createRecordMusicTrack');
    expect(src).toContain('createMediaStreamDestination()');
    expect(src).toContain('getAudioTracks()[0]');
  });

  it('宣传片音轨已混入同款和弦进行', () => {
    const html = readFileSync(new URL('../showcase/canvas.html', import.meta.url), 'utf8');
    expect(html).toContain('function scheduleMusic');
    expect(html).toContain('scheduleMusic(ctx, master, TOTAL)');
    expect(html).toContain('{ bass: 48, tones: [60, 64, 67] }');
  });
});
