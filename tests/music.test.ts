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
