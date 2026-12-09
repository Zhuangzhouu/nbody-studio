/**
 * 启动入口页：访客进入 / 登录 / 注册。
 * 选择后存 sessionStorage，刷新不再询问；提供「重新选择」入口。
 * 访客可使用全部单机功能，多人协作需登录。
 */

import { el } from './widgets';
import type { AuthClient } from '../net/auth';

const MODE_KEY = 'nbody.welcome.mode';

export type WelcomeMode = 'guest' | 'user' | 'developer';

export function savedMode(): WelcomeMode | null {
  try {
    const v = sessionStorage.getItem(MODE_KEY);
    return v === 'guest' || v === 'user' || v === 'developer' ? v : null;
  } catch { return null; }
}

export interface WelcomeCallbacks {
  onEnter: (mode: WelcomeMode) => void;
}

export class WelcomeOverlay {
  private overlay: HTMLElement;
  private mode: 'guest' | 'login' | 'register' = 'guest';
  private nameInput!: HTMLInputElement;
  private passInput!: HTMLInputElement;
  private errorEl!: HTMLElement;
  private auth: AuthClient;
  private cb: WelcomeCallbacks;

  constructor(parent: HTMLElement, auth: AuthClient, cb: WelcomeCallbacks) {
    this.auth = auth;
    this.cb = cb;
    this.overlay = el('div', 'help-overlay welcome-overlay');
    this.overlay.id = 'welcome-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', '选择进入方式');

    const panel = el('div', 'welcome-panel');
    panel.append(
      el('div', 'help-title', 'N-Body Studio'),
      el('div', 'help-subtitle', '多体引力实验室'),
    );

    const tabs = el('div', 'chips welcome-tabs');
    for (const [m, label] of [['guest', '访客进入'], ['login', '登录'], ['register', '注册']] as const) {
      const btn = el('button', 'chip', label) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.welcomeTab = m;
      btn.addEventListener('click', () => { this.mode = m; this.render(); });
      tabs.append(btn);
    }
    panel.append(tabs);

    this.errorEl = el('div', 'field-hint');
    this.errorEl.id = 'welcome-error';
    this.nameInput = el('input') as HTMLInputElement;
    this.nameInput.type = 'text';
    this.nameInput.id = 'welcome-name';
    this.nameInput.placeholder = '用户名（2–24 字符）';
    this.nameInput.autocomplete = 'username';
    this.passInput = el('input') as HTMLInputElement;
    this.passInput.type = 'password';
    this.passInput.id = 'welcome-password';
    this.passInput.placeholder = '密码（至少 6 位）';
    this.passInput.autocomplete = 'current-password';
    panel.append(this.nameInput, this.passInput, this.errorEl);

    const actions = el('div', 'chips');
    const go = el('button', 'btn btn--apply', '进入') as HTMLButtonElement;
    go.type = 'button';
    go.id = 'welcome-go';
    go.addEventListener('click', () => void this.confirm());
    actions.append(go);
    panel.append(actions);

    this.overlay.append(panel);
    parent.append(this.overlay);
    // 默认隐藏：仅当没有已保存模式时由 app.ts 显式 show()
    this.overlay.style.display = 'none';
    this.render();
  }

  private render(): void {
    const isGuest = this.mode === 'guest';
    this.nameInput.style.display = isGuest ? 'none' : '';
    this.passInput.style.display = isGuest ? 'none' : '';
    this.errorEl.textContent = isGuest
      ? '访客可使用模拟、预设、实验、导出等全部单机功能；多人协作需登录。'
      : '';
    for (const btn of this.overlay.querySelectorAll<HTMLElement>('[data-welcome-tab]')) {
      btn.style.opacity = btn.dataset.welcomeTab === this.mode ? '1' : '0.5';
    }
  }

  private confirmSeq = 0;
  private async confirm(): Promise<void> {
    const seq = ++this.confirmSeq;
    if (this.mode === 'guest') {
      this.finish('guest');
      return;
    }
    const name = this.nameInput.value.trim();
    const password = this.passInput.value;
    if (!name || !password) {
      this.errorEl.textContent = '请填写用户名与密码';
      return;
    }
    this.errorEl.textContent = '正在连接认证服务…';
    const r = this.mode === 'register'
      ? await this.auth.register(name, password)
      : await this.auth.login(name, password);
    if (seq !== this.confirmSeq) return; // 陈旧请求：已有更新的点击，丢弃结果
    if (!r.ok) {
      this.errorEl.textContent = `失败：${r.error}`;
      return;
    }
    this.finish(this.auth.isDeveloper ? 'developer' : 'user');
  }

  private finish(mode: WelcomeMode): void {
    try { sessionStorage.setItem(MODE_KEY, mode); } catch { /* 忽略 */ }
    this.overlay.style.display = 'none';
    this.cb.onEnter(mode);
  }

  show(): void {
    this.render();
    this.overlay.style.display = '';
  }

  /** 供顶栏「重新选择」调用。 */
  reset(): void {
    try { sessionStorage.removeItem(MODE_KEY); } catch { /* 忽略 */ }
    this.show();
  }
}
