import { afterEach, describe, expect, it, vi } from 'vitest';
import { preferredVideoFormat } from '../src/core/video-format';

describe('录制格式：直接 MP4，不转码', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('浏览器支持 MP4 时选 H.264 并给出 .mp4 文件名', () => {
    vi.stubGlobal('MediaRecorder', {
      isTypeSupported: (m: string) => m.startsWith('video/mp4'),
    });
    const f = preferredVideoFormat();
    expect(f.ext).toBe('mp4');
    expect(f.label).toBe('录制 MP4');
    expect(f.mime).toContain('avc1');
  });

  it('只有 WebM 支持时回退，仍不产生转码步骤', () => {
    vi.stubGlobal('MediaRecorder', {
      isTypeSupported: (m: string) => m.startsWith('video/webm'),
    });
    const f = preferredVideoFormat();
    expect(f.ext).toBe('webm');
    expect(f.mime).toContain('video/webm');
  });

  it('无 MediaRecorder 环境返回安全默认值', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    expect(preferredVideoFormat().ext).toBe('mp4');
  });
});
