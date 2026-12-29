/**
 * 五、可嵌入实验：iframe 内启动器，将受限 postMessage 命令映射到主应用受控接口。
 */

import type { EmbedParams } from '../gallery/types';
import { EmbedHost } from './host';

export interface EmbedAppBridge {
  play(): void;
  pause(): void;
  reset(): void;
  seek(time: number): void;
  setSpeed(speed: number): void;
  loadScene(config: unknown): boolean;
  currentTime(): number;
  onProgress?: (listener: (time: number) => void) => void;
}

export function startEmbedMode(params: EmbedParams, whitelist: readonly string[], bridge: EmbedAppBridge): EmbedHost {
  let completed = false;
  const host = new EmbedHost(params, whitelist, {
    onCommand: (cmd, payload) => {
      if (cmd === 'play') { bridge.play(); host.emit('started'); }
      else if (cmd === 'pause') { bridge.pause(); host.emit('paused'); }
      else if (cmd === 'reset') { completed = false; bridge.reset(); }
      else if (cmd === 'seek') {
        const t = Number(payload?.time);
        if (Number.isFinite(t) && t >= 0) bridge.seek(t);
        else host.emit('error', { reason: 'invalid-seek-time' });
      } else if (cmd === 'setSpeed') {
        const s = Number(payload?.speed);
        if (Number.isFinite(s) && s > 0 && s <= 1000) bridge.setSpeed(s);
        else host.emit('error', { reason: 'invalid-speed' });
      } else if (cmd === 'loadScene') {
        if (bridge.loadScene(payload?.config)) host.emit('ready', { scene: params.scene });
        else host.emit('error', { reason: 'invalid-scene-config' });
      }
    },
    onError: (text) => console.warn('[embed]', text),
  });

  const report = (time: number): void => {
    if (!Number.isFinite(time)) return;
    host.emit('progress', { time, startAt: params.startAt, endAt: params.endAt });
    if (!completed && params.endAt < 1e9 && time >= params.endAt) {
      completed = true;
      bridge.pause();
      host.emit('completed', { time });
    }
  };
  bridge.onProgress?.(report);
  host.start();
  return host;
}
