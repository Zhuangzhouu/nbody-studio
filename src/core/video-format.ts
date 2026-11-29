/**
 * 录制格式选择：优先浏览器原生 MP4（H.264），仅在不支持时退回 WebM。
 * 不依赖 ffmpeg 或任何转码步骤——MediaRecorder 直接写出目标文件。
 */

export type VideoFormat = { mime: string; ext: 'mp4' | 'webm'; label: string };

const MP4_TYPES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
];

const WEBM_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function preferredVideoFormat(): VideoFormat {
  if (typeof MediaRecorder === 'undefined') return { mime: '', ext: 'mp4', label: '录制 MP4' };
  for (const mime of MP4_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext: 'mp4', label: '录制 MP4' };
  }
  for (const mime of WEBM_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext: 'webm', label: '录制 WEBM' };
  }
  return { mime: '', ext: 'webm', label: '录制 WEBM' };
}
