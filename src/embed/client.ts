/**
 * 五、可嵌入实验：父页面控制器，向 iframe 发送受控命令并接收生命周期事件。
 */

import { validateEmbedMessage } from '../gallery/validate';
import type { EmbedCommand, EmbedMessage, EmbedParentEvent } from '../gallery/types';

export interface EmbedControllerOptions {
  onEvent: (type: EmbedParentEvent, payload?: Record<string, unknown>) => void;
  onError?: (text: string) => void;
}

export class EmbedController {
  private onMessage = (event: MessageEvent): void => {
    if (event.source !== this.iframe.contentWindow) return;
    if (event.origin !== this.targetOrigin) {
      this.cb.onError?.(`嵌入页消息来源不符：${event.origin}`);
      return;
    }
    const msg = validateEmbedMessage(event.data);
    if (!msg) return;
    const events: EmbedParentEvent[] = ['ready', 'started', 'paused', 'completed', 'error', 'progress', 'event'];
    if (events.includes(msg.type as EmbedParentEvent)) {
      this.cb.onEvent(msg.type as EmbedParentEvent, msg.payload);
    }
  };

  constructor(
    private readonly iframe: HTMLIFrameElement,
    private readonly targetOrigin: string,
    private readonly cb: EmbedControllerOptions,
  ) {
    window.addEventListener('message', this.onMessage);
  }

  send(cmd: EmbedCommand, payload?: Record<string, unknown>): void {
    if (!this.iframe.contentWindow) {
      this.cb.onError?.('嵌入 iframe 尚未加载');
      return;
    }
    this.iframe.contentWindow.postMessage(
      { channel: 'nbody-embed/v1', type: cmd, payload } satisfies EmbedMessage,
      this.targetOrigin,
    );
  }

  dispose(): void {
    window.removeEventListener('message', this.onMessage);
  }
}
