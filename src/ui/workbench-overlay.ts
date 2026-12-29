/**
 * 7 大新功能的统一浮层容器（复用现有暗色主题与 .help-overlay 样式）。
 * 每个功能一个独立 overlay，避免污染主控制面板与移动端布局。
 */

import '../styles/workbench.css';
import { el } from './widgets';

export interface WorkbenchOverlay {
  root: HTMLElement;
  body: HTMLElement;
  status: HTMLElement;
  show: () => void;
  hide: () => void;
  setStatus: (text: string, level?: 'info' | 'warn' | 'error' | 'ok') => void;
}

export function createWorkbenchOverlay(id: string, title: string, subtitle: string): WorkbenchOverlay {
  const root = el('div', 'help-overlay wb-overlay');
  root.id = id;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  root.style.display = 'none';

  const panel = el('div', 'help-panel wb-panel');
  const head = el('div', 'help-head');
  const titles = el('div');
  titles.append(el('div', 'help-title', title), el('div', 'help-subtitle', subtitle));
  const close = el('button', 'btn wb-close', '✕ 关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.hide());
  head.append(titles, close);

  const status = el('div', 'wb-status', '就绪');
  const body = el('div', 'wb-body');
  panel.append(head, status, body);
  root.append(panel);
  document.body.append(root);

  const overlay: WorkbenchOverlay = {
    root,
    body,
    status,
    show: () => { root.style.display = ''; },
    hide: () => { root.style.display = 'none'; },
    setStatus: (text, level = 'info') => {
      status.textContent = text;
      status.dataset.level = level;
    },
  };
  root.addEventListener('click', (e) => {
    if (e.target === root) overlay.hide();
  });
  return overlay;
}
