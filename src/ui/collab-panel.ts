/** 多人协作面板：房间加入/退出、成员列表、主控切换、状态提示。 */

import { el } from './widgets';
import type { CollabClient, Member } from '../net/collab';

export interface CollabPanelCallbacks {
  onJoin: (room: string, name: string, role: 'host' | 'editor' | 'observer') => void;
  onLeave: () => void;
  onClaim: () => void;
  onRename: (name: string) => void;
  /** fun(500) 多人管理 */
  onChat: (text: string) => void;
  onApproveClaim: (id: number) => void;
}

const STATUS_TEXT: Record<string, string> = {
  offline: '未连接',
  connecting: '连接中…',
  online: '在线',
  error: '连接失败',
};

export class CollabPanel {
  readonly root: HTMLElement;
  private statusEl: HTMLElement;
  private membersEl: HTMLElement;
  private roomInput: HTMLInputElement;
  private nameInput: HTMLInputElement;
  private joinBtn: HTMLButtonElement;
  private leaveBtn: HTMLButtonElement;
  private claimBtn: HTMLButtonElement;
  private roleSelect: HTMLSelectElement;
  private chatInput: HTMLInputElement;
  private chatLog: HTMLElement;
  private chatMessages: { text: string; id: number }[] = [];
  private client: CollabClient | null = null;
  private members: Member[] = [];
  private guestBlocked = false;
  private roomPrefilled = false;

  constructor(parent: HTMLElement, private readonly cb: CollabPanelCallbacks) {
    this.root = el('section', 'section');
    this.root.id = 'collab-section';
    const head = el('div', 'section-head');
    head.append(el('span', '', '多人协作'));
    const body = el('div', 'section-body');

    const row = el('div', 'chips');
    this.roomInput = el('input') as HTMLInputElement;
    this.roomInput.type = 'text';
    this.roomInput.id = 'collab-room';
    this.roomInput.placeholder = '房间号（如 star-1）';
    this.nameInput = el('input') as HTMLInputElement;
    this.nameInput.type = 'text';
    this.nameInput.id = 'collab-name';
    this.nameInput.placeholder = '你的昵称';
    this.nameInput.value = `访客${Math.floor(Math.random() * 900 + 100)}`;
    this.roleSelect = el('select') as HTMLSelectElement;
    this.roleSelect.id = 'collab-role';
    for (const [v, label] of [['host', '主持人'], ['editor', '编辑'], ['observer', '观察者']]) {
      const o = el('option', '', label) as HTMLOptionElement;
      o.value = v;
      this.roleSelect.append(o);
    }
    this.roleSelect.value = 'editor';
    row.append(this.roomInput, this.nameInput, this.roleSelect);

    const actions = el('div', 'chips');
    this.joinBtn = el('button', 'btn btn--apply', '加入房间') as HTMLButtonElement;
    this.joinBtn.id = 'collab-join';
    this.joinBtn.type = 'button';
    this.joinBtn.addEventListener('click', () => {
      if (this.guestBlocked) {
        this.setStatus('error', '访客不能使用多人协作，请先登录');
        return;
      }
      const room = this.roomInput.value.trim();
      const name = this.nameInput.value.trim();
      if (!room) { this.setStatus('offline', '请输入房间号'); return; }
      this.cb.onJoin(room, name || '匿名', this.roleSelect.value as 'host' | 'editor' | 'observer');
    });
    this.leaveBtn = el('button', 'chip', '退出房间') as HTMLButtonElement;
    this.leaveBtn.id = 'collab-leave';
    this.leaveBtn.type = 'button';
    this.leaveBtn.disabled = true;
    this.leaveBtn.addEventListener('click', () => this.cb.onLeave());
    this.claimBtn = el('button', 'chip', '获取主控权') as HTMLButtonElement;
    this.claimBtn.id = 'collab-claim';
    this.claimBtn.type = 'button';
    this.claimBtn.disabled = true;
    this.claimBtn.addEventListener('click', () => this.cb.onClaim());
    actions.append(this.joinBtn, this.leaveBtn, this.claimBtn);

    // fun(500) 多人管理：聊天与主控审批
    this.chatLog = el('div', 'collab-chat') as HTMLElement;
    this.chatLog.id = 'collab-chat';
    this.chatInput = el('input') as HTMLInputElement;
    this.chatInput.type = 'text';
    this.chatInput.id = 'collab-chat-input';
    this.chatInput.placeholder = '输入消息（≤500 字）';
    this.chatInput.maxLength = 500;
    const sendBtn = el('button', 'chip', '发送') as HTMLButtonElement;
    sendBtn.type = 'button';
    sendBtn.id = 'collab-chat-send';
    sendBtn.addEventListener('click', () => {
      const text = this.chatInput.value.trim();
      if (!text) return;
      this.cb.onChat(text);
      this.chatInput.value = '';
    });
    const chatRow = el('div', 'chips');
    chatRow.append(this.chatInput, sendBtn);

    this.statusEl = el('div', 'field-hint', STATUS_TEXT.offline);
    this.statusEl.id = 'collab-status';
    this.membersEl = el('div', 'collab-members');
    this.membersEl.id = 'collab-members';
    const hint = el('div', 'field-hint', '协作服务器默认 ws://本机:3001；部署到公网时可在网址加 ?relay=wss://你的域名 指定。');
    hint.style.fontSize = '10px';

    body.append(row, actions, this.statusEl, this.membersEl, chatRow, this.chatLog, hint);
    this.root.append(head, body);
    parent.append(this.root);
  }

  attach(client: CollabClient): void {
    this.client = client;
  }

  /** 从 URL 预填房间号（?room=xxx）。 */
  prefillRoom(room: string): void {
    if (room) { this.roomInput.value = room; this.roomPrefilled = true; }
  }

  setStatus(status: 'offline' | 'connecting' | 'online' | 'error', text?: string): void {
    this.statusEl.textContent = `状态：${STATUS_TEXT[status] ?? status}${text ? ` · ${text}` : ''}`;
    this.statusEl.style.color = status === 'online' ? '#5eead4' : status === 'error' ? '#f87171' : '';
    const connected = status === 'online';
    // 访客门禁优先：setStatus 不应把被禁用的加入按钮重新启用
    this.joinBtn.disabled = this.guestBlocked || connected || status === 'connecting';
    this.leaveBtn.disabled = !connected;
    this.claimBtn.disabled = !connected;
  }

  setMembers(members: Member[]): void {
    this.members = members;
    this.membersEl.textContent = '';
    if (!members.length) return;
    const title = el('div', 'collab-members-title', `在线成员（${members.length}）`);
    this.membersEl.append(title);
    for (const m of members) {
      const row = el('div', 'collab-member');
      const dot = el('span', 'collab-dot');
      dot.style.background = m.color;
      const name = el('span', '', m.name || `访客${m.id}`);
      row.append(dot, name);
      if (m.isController) {
        const badge = el('span', 'collab-badge', '主控');
        row.append(badge);
      }
      const roleBadge = el('span', 'collab-badge', m.role === 'observer' ? '观众' : m.role === 'host' ? '主持' : '编辑');
      row.append(roleBadge);
      // 收到申请时由主控批准：申请者以「申请中(名字)」临时标记
      if (this.isController() && m.id !== this.selfId && m.role !== 'observer') {
        const approve = el('button', 'chip', '批准主控') as HTMLButtonElement;
        approve.type = 'button';
        approve.dataset.approve = String(m.id);
        approve.addEventListener('click', () => this.cb.onApproveClaim(m.id));
        row.append(approve);
      }
      this.membersEl.append(row);
    }
  }

  isController(): boolean {
    return this.members.some((m) => m.isController && m.id === this.selfId);
  }

  private selfId = -1;

  setSelfId(id: number): void {
    this.selfId = id;
  }

  /** fun(250) 后续：访客禁用协作。 */
  /** fun(250) 第五轮：登录后用真实用户名预填昵称。 */
  setLoginName(name: string): void {
    // 只有用户未手动填过昵称时才覆盖（保留 ?name= / prefill）
    if (!this.nameInput.value || this.nameInput.value.startsWith('访客')) {
      this.nameInput.value = name;
    }
  }

  setGuestBlocked(blocked: boolean): void {
    this.guestBlocked = blocked;
    this.joinBtn.disabled = blocked;
    if (blocked) this.setStatus('offline', '访客模式 · 多人协作需登录');
  }

  /** fun(500)：追加聊天消息（脱敏渲染）。 */
  appendChat(text: string, from: number, selfId: number): void {
    this.chatMessages.push({ text, id: from });
    if (this.chatMessages.length > 50) this.chatMessages.shift();
    this.chatLog.textContent = '';
    for (const m of this.chatMessages) {
      const member = this.members.find((x) => x.id === m.id);
      const who = m.id === selfId ? '我' : (member?.name || `成员${m.id}`);
      const line = el('div', 'field-hint', `${who}：${m.text}`);
      if (member?.color) line.style.borderLeft = `2px solid ${member.color}`;
      this.chatLog.append(line);
    }
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }
}
