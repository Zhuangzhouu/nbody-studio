/** 开发者登录面板：账号密码登录，登录后解锁额外控制权。 */

import { AuthClient } from '../net/auth';
import { el } from './widgets';

export class LoginPanel {
  private overlay: HTMLElement;
  private badge: HTMLButtonElement;
  private nameInput!: HTMLInputElement;
  private passInput!: HTMLInputElement;
  private errorEl!: HTMLElement;
  private auth: AuthClient;
  private onAuthChange?: (auth: AuthClient) => void;

  constructor(host: HTMLElement, auth: AuthClient, onAuthChange?: (auth: AuthClient) => void) {
    this.auth = auth;
    this.onAuthChange = onAuthChange;

    this.badge = el('button', 'badge badge--help', '开发者登录');
    this.badge.type = 'button';
    this.badge.id = 'btn-login';
    this.badge.title = '开发者账户登录（解锁更多控制权）';
    this.badge.addEventListener('click', () => {
      if (this.auth.isDeveloper) this.logout();
      else this.show();
    });

    this.overlay = el('div', 'help-overlay');
    this.overlay.id = 'login-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', '开发者登录');
    this.overlay.style.display = 'none';

    const panel = el('div', 'login-panel');
    const head = el('div', 'help-head');
    const titles = el('div');
    titles.append(
      el('div', 'help-title', '开发者登录'),
      el('div', 'help-subtitle', '本地账户 · 解锁更多控制权'),
    );
    const close = el('button', 'btn help-close', '✕');
    close.type = 'button';
    close.id = 'login-close';
    close.addEventListener('click', () => this.hide());
    head.append(titles, close);

    this.nameInput = el('input');
    this.nameInput.type = 'text';
    this.nameInput.id = 'login-name';
    this.nameInput.placeholder = '账户名';
    this.nameInput.autocomplete = 'username';
    this.nameInput.value = 'admin';

    this.passInput = el('input');
    this.passInput.type = 'password';
    this.passInput.id = 'login-password';
    this.passInput.placeholder = '密码';
    this.passInput.autocomplete = 'current-password';

    this.errorEl = el('div', 'field-hint', '');
    this.errorEl.id = 'login-error';
    this.errorEl.style.color = 'var(--danger)';

    const submit = el('button', 'btn btn--primary', '登录');
    submit.type = 'button';
    submit.id = 'login-submit';
    submit.addEventListener('click', () => void this.doLogin());

    const hint = el('div', 'field-hint', '需要本地认证服务：node server/auth.mjs（默认 127.0.0.1:3101）。');
    hint.style.fontSize = '10px';

    panel.append(head, this.nameInput, this.passInput, this.errorEl, submit, hint);
    this.overlay.append(panel);
    this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.hide(); });
    document.addEventListener('keydown', (e) => {
      if (this.overlay.style.display !== 'none' && e.key === 'Enter') void this.doLogin();
      if (this.overlay.style.display !== 'none' && e.key === 'Escape') this.hide();
    });

    host.append(this.badge, this.overlay);
    this.refresh();
  }

  private async doLogin(): Promise<void> {
    this.errorEl.textContent = '';
    const r = await this.auth.login(this.nameInput.value.trim(), this.passInput.value);
    if (!r.ok) {
      this.errorEl.textContent = r.error ?? '登录失败';
      return;
    }
    this.hide();
    this.refresh();
    this.onAuthChange?.(this.auth);
  }

  private logout(): void {
    this.auth.logout();
    this.refresh();
    this.onAuthChange?.(this.auth);
  }

  private refresh(): void {
    if (this.auth.isDeveloper) {
      this.badge.textContent = `✓ ${this.auth.current?.name ?? '开发者'}`;
      this.badge.title = '已登录开发者账户（点击登出）';
      this.badge.classList.add('badge--logged');
    } else {
      this.badge.textContent = '开发者登录';
      this.badge.title = '开发者账户登录（解锁更多控制权）';
      this.badge.classList.remove('badge--logged');
    }
  }

  show(): void {
    this.overlay.style.display = 'flex';
    this.errorEl.textContent = '';
    this.nameInput.focus();
  }

  hide(): void { this.overlay.style.display = 'none'; }
  get isVisible(): boolean { return this.overlay.style.display !== 'none'; }
}
