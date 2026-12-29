/**
 * 五、可嵌入实验：iframe 内宿主协议。
 * 校验父页面来源白名单与命令允许列表；仅通过 postMessage 与父页面通信。
 */

import { isOriginAllowed, validateEmbedMessage } from '../gallery/validate';
import type { EmbedCommand, EmbedMessage, EmbedParams, EmbedParentEvent } from '../gallery/types';

export interface EmbedHostCallbacks {
  onCommand: (cmd: EmbedCommand, payload?: Record<string, unknown>) => void;
  onError?: (text: string) => void;
}

export class EmbedHost {
  private origin: string | null = null;

  constructor(
    private readonly params: EmbedParams,
    private readonly whitelist: readonly string[],
    private readonly cb: EmbedHostCallbacks,
  ) {}

  start(): void {
    window.addEventListener('message', this.onMessage);
    this.emit('ready', { scene: this.params.scene, allowed: [...this.params.allowed] });
  }

  dispose(): void {
    window.removeEventListener('message', this.onMessage);
  }

  emit(type: EmbedParentEvent, payload?: Record<string, unknown>): void {
    const target = this.origin ?? (this.whitelist.length === 1 ? this.whitelist[0] : '*');
    window.parent?.postMessage({ channel: 'nbody-embed/v1', type, payload } satisfies EmbedMessage, target);
  }

  private onMessage = (event: MessageEvent): void => {
    const allowedOrigins = [...this.whitelist, location.origin];
    if (!isOriginAllowed(event.origin, allowedOrigins)) {
      this.cb.onError?.(`嵌入消息来源 ${event.origin} 不在白名单内`);
      this.emit('error', { reason: 'origin-not-allowed' });
      return;
    }
    const msg = validateEmbedMessage(event.data);
    if (!msg || !['play', 'pause', 'reset', 'seek', 'setSpeed', 'loadScene'].includes(msg.type)) return;
    const cmd = msg.type as EmbedCommand;
    if (!this.params.allowed.includes(cmd)) {
      this.cb.onError?.(`当前嵌入模式不允许操作：${cmd}`);
      this.emit('error', { reason: 'command-not-allowed', command: cmd });
      return;
    }
    this.origin = event.origin;
    this.cb.onCommand(cmd, msg.payload);
  };
}
