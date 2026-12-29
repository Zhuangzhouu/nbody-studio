/**
 * 四、多人协作 2.0 UI：共享会话、角色权限、主控申请、检查点、状态校验、聊天批注与会话导出。
 * 复用现有 workbench-overlay 暗色主题与控件，不改动旧协作面板。
 */

import { downloadBlob } from '../core/config/serialize';
import {
  Collab2Client,
  defaultCollab2RelayUrl,
  type Collab2Annotation,
  type Collab2ChatMessage,
  type Collab2Checkpoint,
  type Collab2Member,
  type Collab2OpEntry,
  type Collab2Role,
  type Collab2RunState,
  type Collab2Snapshot,
  type Collab2Status,
  type Collab2Task,
  type Collab2VerifyResult,
} from '../net/collab2';
import { clear, el } from './widgets';
import { createWorkbenchOverlay } from './workbench-overlay';

export interface Collab2PanelCallbacks {
  getConfig: () => unknown;
  applyConfig: (config: unknown) => void;
  applyRun: (run: Collab2RunState) => void;
  localStateHash: () => Promise<string>;
  captureCheckpoint: () => Promise<{ step: number; simTime: number; stateHash: string; summary?: unknown; data?: unknown }>;
  restoreCheckpoint: (cp: Collab2Checkpoint) => void;
  seekTime: (time: number) => void;
  toast: (msg: string, level?: 'info' | 'warn' | 'critical' | 'ok') => void;
}

const ROLE_LABELS: Record<Collab2Role, string> = {
  owner: 'Owner 所有者',
  controller: 'Controller 主控',
  editor: 'Editor 编辑者',
  observer: 'Observer 只读观众',
  reviewer: 'Reviewer 评审者',
};

const ROLE_PERMISSIONS: Record<Collab2Role, string> = {
  owner: '全部权限，含房间锁定、所有权转让',
  controller: '播放/暂停/步进/速度、批准主控、上传检查点、聊天批注',
  editor: '修改参数与天体、申请主控、上传检查点、聊天批注',
  observer: '仅查看（含自动同步），不可编辑或发言',
  reviewer: '聊天、批注、导出会话，不可修改场景或运行',
};

export class Collab2Panel {
  private overlay = createWorkbenchOverlay('wb-collab2', '多人协作 2.0', '权威房间 · 角色权限 · 检查点 · 状态哈希校验 · 会话导出');
  private client: Collab2Client | null = null;
  private status: Collab2Status = 'offline';
  private statusText = '未连接';
  private snap: Collab2Snapshot | null = null;
  private members: Collab2Member[] = [];
  private opLog: Collab2OpEntry[] = [];
  private chat: Collab2ChatMessage[] = [];
  private annotations: Collab2Annotation[] = [];
  private checkpoints: Collab2Checkpoint[] = [];
  private tasks: Collab2Task[] = [];
  private verify: Collab2VerifyResult | null = null;
  private localHash = '—';
  private claims: Array<{ clientId: string; name: string; at: number }> = [];
  private activeTab: 'members' | 'chat' | 'checkpoints' | 'log' | 'tasks' = 'members';

  private roomInput = el('input') as HTMLInputElement;
  private nameInput = el('input') as HTMLInputElement;
  private roleInput = el('select') as HTMLSelectElement;
  private passwordInput = el('input') as HTMLInputElement;
  private joinBtn = el('button', 'btn', '加入 / 创建房间') as HTMLButtonElement;
  private leaveBtn = el('button', 'btn', '离开') as HTMLButtonElement;
  private syncBox = el('div', 'wb-note');
  private tabBar = el('div', 'wb-tabs');
  private tabBody = el('div');
  private chatInput = el('input') as HTMLInputElement;
  private annInput = el('input') as HTMLInputElement;
  private annTime = el('input') as HTMLInputElement;
  private taskTitle = el('input') as HTMLInputElement;

  constructor(private cb: Collab2PanelCallbacks) {
    this.build();
  }

  private build(): void {
    const root = this.overlay.body;
    const connect = el('div', 'wb-section');
    connect.append(el('div', 'wb-section-title', '连接共享会话'));
    const row = el('div', 'wb-row');
    this.roomInput.type = 'text';
    this.roomInput.placeholder = '房间 ID（如 lab-01）';
    this.roomInput.value = 'lab-01';
    this.nameInput.type = 'text';
    this.nameInput.placeholder = '用户名';
    this.nameInput.value = '研究者';
    for (const r of ['owner', 'controller', 'editor', 'reviewer', 'observer'] as Collab2Role[]) {
      const opt = el('option', '', ROLE_LABELS[r]) as HTMLOptionElement;
      opt.value = r;
      this.roleInput.append(opt);
    }
    this.roleInput.value = 'editor';
    this.passwordInput.type = 'password';
    this.passwordInput.placeholder = '房间密码（可选）';
    this.joinBtn.type = 'button';
    this.leaveBtn.type = 'button';
    this.leaveBtn.disabled = true;
    this.joinBtn.addEventListener('click', () => this.join());
    this.leaveBtn.addEventListener('click', () => this.leave());
    row.append(
      this.field('房间', this.roomInput), this.field('用户名', this.nameInput),
      this.field('角色', this.roleInput), this.field('密码', this.passwordInput),
      this.joinBtn, this.leaveBtn,
    );
    connect.append(row);

    const sync = el('div', 'wb-section');
    sync.append(el('div', 'wb-section-title', '权威状态同步'), this.syncBox);
    const syncActions = el('div', 'wb-row');
    const verifyBtn = el('button', 'btn', '校验状态哈希') as HTMLButtonElement;
    const resyncBtn = el('button', 'btn', '重新同步权威快照') as HTMLButtonElement;
    const publishBtn = el('button', 'btn', '上传当前配置') as HTMLButtonElement;
    const checkpointBtn = el('button', 'btn', '上传权威检查点') as HTMLButtonElement;
    const exportBtn = el('button', 'btn', '导出会话 JSON') as HTMLButtonElement;
    verifyBtn.type = 'button'; resyncBtn.type = 'button'; publishBtn.type = 'button';
    checkpointBtn.type = 'button'; exportBtn.type = 'button';
    verifyBtn.addEventListener('click', () => void this.updateLocalHash().then((h) => this.client?.verifyLocalHash(h)));
    resyncBtn.addEventListener('click', () => this.requestResync());
    publishBtn.addEventListener('click', () => {
      if (!this.client) return this.overlay.setStatus('请先加入房间', 'warn');
      this.client.publishOp('config', this.cb.getConfig());
      this.overlay.setStatus('已提交配置增量操作', 'ok');
    });
    checkpointBtn.addEventListener('click', () => {
      if (!this.client) return this.overlay.setStatus('请先加入房间', 'warn');
      void this.cb.captureCheckpoint().then((cp) => {
        this.client?.uploadCheckpoint(cp);
        this.overlay.setStatus('已上传权威检查点', 'ok');
      }).catch((err: unknown) => {
        this.overlay.setStatus(`检查点上传失败：${err instanceof Error ? err.message : String(err)}`, 'error');
      });
    });
    exportBtn.addEventListener('click', () => this.client?.exportSession());
    syncActions.append(verifyBtn, resyncBtn, publishBtn, checkpointBtn, exportBtn);
    sync.append(syncActions);

    for (const [id, label] of [
      ['members', '成员与权限'], ['chat', '聊天与批注'],
      ['checkpoints', '检查点'], ['log', '会话日志'], ['tasks', '共享实验任务'],
    ] as const) {
      const b = el('button', 'btn', label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.tab = id;
      b.addEventListener('click', () => { this.activeTab = id; this.renderTab(); });
      this.tabBar.append(b);
    }

    root.append(connect, sync, this.tabBar, this.tabBody);
    this.renderSync();
    this.renderTab();
  }

  private field(label: string, input: HTMLElement): HTMLElement {
    const wrap = el('label', 'field');
    wrap.append(el('span', 'field-label', label), input);
    return wrap;
  }

  show(): void { this.overlay.show(); }
  hide(): void { this.overlay.hide(); }

  private setStatus(status: Collab2Status, text?: string): void {
    this.status = status;
    if (text) this.statusText = text;
    this.overlay.setStatus(`[${status}] ${this.statusText}`, status === 'error' ? 'error' : status === 'online' ? 'ok' : 'info');
    this.joinBtn.disabled = status === 'online' || status === 'connecting';
    this.leaveBtn.disabled = status === 'offline';
  }

  private join(): void {
    const room = this.roomInput.value.trim().replace(/[^A-Za-z0-9_-]/g, '');
    const name = this.nameInput.value.trim();
    if (!room || !name) return this.overlay.setStatus('房间 ID 与用户名不能为空', 'error');
    this.leave();
    const client = new Collab2Client(defaultCollab2RelayUrl(), {
      onStatus: (s, t) => this.setStatus(s, t),
      onJoined: (info) => {
        this.overlay.setStatus(`${info.resumed ? '已恢复会话' : '已加入房间'}，角色 ${ROLE_LABELS[info.role]}`, 'ok');
        this.cb.toast(`协作 2.0：${info.resumed ? '已恢复连接' : '已加入'} ${info.room}`, 'ok');
      },
      onSnapshot: (s) => this.onSnapshot(s),
      onRoster: (members, ownerId, controllerId, locked) => {
        this.members = members;
        if (this.snap) {
          this.snap.members = members;
          this.snap.ownerId = ownerId;
          this.snap.controllerId = controllerId;
          this.snap.locked = locked;
        }
        this.renderTab();
      },
      onOp: (entry) => {
        this.opLog.push(entry);
        if (entry.type === 'config' && this.snap) this.snap.config = entry.payload;
        this.renderSync();
        this.renderTab();
      },
      onRun: (run) => {
        this.cb.applyRun(run);
        this.renderSync();
      },
      onCheckpoint: (cp) => {
        this.checkpoints = [cp, ...this.checkpoints.filter((c) => c.stateHash !== cp.stateHash)].slice(0, 30);
        this.renderTab();
      },
      onVerify: (r) => this.onVerify(r),
      onChat: (m) => { this.chat.push(m); this.renderTab(); },
      onAnnotation: (a) => {
        this.annotations.push(a);
        if (typeof a.time === 'number') this.cb.seekTime(a.time);
        this.renderTab();
      },
      onTask: (t) => { this.tasks.push(t); this.renderTab(); },
      onClaimRequest: (req) => {
        this.claims.push({ ...req, at: Date.now() });
        this.overlay.setStatus(`${req.name} 申请主控权，请在成员列表中批准或拒绝`, 'warn');
        this.renderTab();
      },
      onLock: (locked) => {
        if (this.snap) this.snap.locked = locked;
        this.overlay.setStatus(locked ? '房间已锁定，仅已有成员可重连' : '房间已解锁', 'warn');
        this.renderTab();
      },
      onSystem: (t) => this.overlay.setStatus(t, 'info'),
      onExport: (session) => {
        downloadBlob(`collab2-session-${session.roomId}.json`, JSON.stringify(session, null, 2), 'application/json');
        this.overlay.setStatus('会话已导出', 'ok');
      },
      onError: (text) => {
        this.overlay.setStatus(text, 'error');
        this.cb.toast(`协作 2.0：${text}`, 'critical');
      },
    });
    this.client = client;
    client.startHashVerification(() => this.cb.localStateHash(), 5000);
    client.join(room, name, this.roleInput.value as Collab2Role, this.passwordInput.value || null);
  }

  private leave(): void {
    this.client?.leave();
    this.client = null;
    this.snap = null;
    this.verify = null;
    this.opLog = [];
    this.chat = [];
    this.annotations = [];
    this.checkpoints = [];
    this.tasks = [];
    this.claims = [];
    this.setStatus('offline', '未连接');
    this.renderSync();
    this.renderTab();
  }

  private onSnapshot(s: Collab2Snapshot): void {
    this.snap = s;
    this.members = s.members;
    this.opLog = s.opLog;
    this.chat = s.chat;
    this.annotations = s.annotations;
    this.checkpoints = s.checkpoints;
    this.tasks = s.tasks;
    this.claims = s.claims;
    if (s.config) this.cb.applyConfig(s.config);
    this.cb.applyRun(s.run);
    void this.updateLocalHash().then((h) => this.client?.verifyLocalHash(h));
    this.renderSync();
    this.renderTab();
  }

  private onVerify(r: Collab2VerifyResult): void {
    this.verify = r;
    if (r.checkpoint) this.checkpoints = [r.checkpoint, ...this.checkpoints.filter((c) => c.stateHash !== r.checkpoint?.stateHash)].slice(0, 30);
    this.renderSync();
    if (!r.match) {
      this.overlay.setStatus('状态哈希不一致：正在显示权威检查点与操作日志', 'warn');
      this.cb.toast('协作状态冲突：本地与权威状态不一致，请重新同步', 'warn');
    }
  }

  private requestResync(): void {
    if (!this.client) return;
    const r = this.verify;
    if (r?.checkpoint) {
      this.cb.restoreCheckpoint(r.checkpoint);
      this.cb.toast('已从权威检查点恢复', 'ok');
    } else {
      this.cb.toast('服务端暂无权威检查点，请上传检查点或重新加入房间获取权威快照', 'warn');
    }
    void this.updateLocalHash().then((h) => this.client?.verifyLocalHash(h));
  }

  private async updateLocalHash(): Promise<string> {
    try {
      this.localHash = await this.cb.localStateHash();
    } catch (err) {
      this.localHash = '计算失败';
      this.overlay.setStatus(`本地状态哈希计算失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
    this.renderSync();
    return this.localHash;
  }

  private renderSync(): void {
    clear(this.syncBox);
    const local = this.localHash;
    const authority = this.snap?.stateHash ?? this.verify?.authorityHash ?? '—';
    const match = this.verify ? (this.verify.match ? '一致' : '冲突') : '待校验';
    this.syncBox.textContent = `状态：${match} · 本地哈希 ${local.slice(0, 12)} · 权威哈希 ${authority.slice(0, 12)} · 角色 ${this.snap ? ROLE_LABELS[this.snap.role] : '未加入'}`;
    this.syncBox.dataset.level = this.verify && !this.verify.match ? 'warn' : 'info';
  }

  private renderTab(): void {
    for (const b of Array.from(this.tabBar.children) as HTMLButtonElement[]) {
      b.classList.toggle('wb-tab-active', b.dataset.tab === this.activeTab);
    }
    clear(this.tabBody);
    if (this.activeTab === 'members') this.renderMembers();
    else if (this.activeTab === 'chat') this.renderChat();
    else if (this.activeTab === 'checkpoints') this.renderCheckpoints();
    else if (this.activeTab === 'log') this.renderLog();
    else this.renderTasks();
  }

  private renderMembers(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', `成员列表（${this.members.length}）`));
    const locked = this.snap?.locked ?? false;
    const role = this.snap?.role ?? null;
    const controls = el('div', 'wb-row');
    const lockBtn = el('button', 'btn', locked ? '解锁房间' : '锁定房间') as HTMLButtonElement;
    lockBtn.type = 'button';
    lockBtn.disabled = !this.client || role !== 'owner';
    lockBtn.addEventListener('click', () => this.client?.setLock(!locked));
    const claimBtn = el('button', 'btn', '申请主控权') as HTMLButtonElement;
    claimBtn.type = 'button';
    claimBtn.disabled = !this.client || role === 'owner' || role === 'controller' || role === 'observer';
    claimBtn.addEventListener('click', () => this.client?.claimControl());
    controls.append(lockBtn, claimBtn, el('span', 'wb-note', locked ? '房间已锁定' : '房间开放'));
    box.append(controls);

    for (const m of this.members) {
      const row = el('div', 'wb-row');
      row.append(el('span', '', `${m.name} (${m.id})`), el('span', 'wb-tag', ROLE_LABELS[m.role]));
      if (this.snap?.ownerId === m.id) row.append(el('span', 'wb-tag', '房主'));
      if (this.snap?.controllerId === m.id) row.append(el('span', 'wb-tag', '当前主控'));
      if (role === 'owner' && m.id !== this.client?.selfId) {
        const transfer = el('button', 'btn', '转让所有权') as HTMLButtonElement;
        transfer.type = 'button';
        transfer.addEventListener('click', () => this.client?.transferOwner(m.id));
        row.append(transfer);
      }
      if ((role === 'owner' || role === 'controller') && this.claims.some((c) => c.clientId === m.id)) {
        const approve = el('button', 'btn', '批准主控') as HTMLButtonElement;
        const reject = el('button', 'btn', '拒绝') as HTMLButtonElement;
        approve.type = 'button'; reject.type = 'button';
        approve.addEventListener('click', () => {
          this.client?.approveClaim(m.id, true);
          this.claims = this.claims.filter((c) => c.clientId !== m.id);
          this.renderTab();
        });
        reject.addEventListener('click', () => {
          this.client?.approveClaim(m.id, false);
          this.claims = this.claims.filter((c) => c.clientId !== m.id);
          this.renderTab();
        });
        row.append(approve, reject);
      }
      box.append(row);
    }

    box.append(el('div', 'wb-section-title', '权限说明'));
    for (const r of ['owner', 'controller', 'editor', 'reviewer', 'observer'] as Collab2Role[]) {
      box.append(el('div', 'wb-note', `${ROLE_LABELS[r]}：${ROLE_PERMISSIONS[r]}`));
    }
    this.tabBody.append(box);
  }

  private renderChat(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', '聊天'));
    const chatList = el('div', 'wb-list');
    for (const m of this.chat.slice(-60)) {
      chatList.append(el('div', 'wb-note', `[${new Date(m.at).toLocaleTimeString()}] ${m.name}：${m.text}`));
    }
    box.append(chatList);
    const sendRow = el('div', 'wb-row');
    this.chatInput.type = 'text';
    this.chatInput.placeholder = '输入聊天内容（1..500 字）';
    const send = el('button', 'btn', '发送') as HTMLButtonElement;
    send.type = 'button';
    send.addEventListener('click', () => {
      const text = this.chatInput.value.trim();
      if (!text) return;
      this.client?.publishChat(text);
      this.chatInput.value = '';
    });
    sendRow.append(this.chatInput, send);
    box.append(sendRow);

    box.append(el('div', 'wb-section-title', '时间点批注'));
    const annList = el('div', 'wb-list');
    for (const a of this.annotations.slice(-60)) {
      const line = el('div', 'wb-note', `[${a.name}] ${a.text}${typeof a.time === 'number' ? ` @ t=${a.time.toFixed(2)}` : ''}`);
      if (typeof a.time === 'number') {
        const jump = el('button', 'btn', '跳转') as HTMLButtonElement;
        jump.type = 'button';
        jump.addEventListener('click', () => this.cb.seekTime(a.time!));
        line.append(jump);
      }
      annList.append(line);
    }
    box.append(annList);
    const annRow = el('div', 'wb-row');
    this.annInput.type = 'text';
    this.annInput.placeholder = '批注内容（1..300 字）';
    this.annTime.type = 'number';
    this.annTime.placeholder = '时间点（可选）';
    const annBtn = el('button', 'btn', '添加批注') as HTMLButtonElement;
    annBtn.type = 'button';
    annBtn.addEventListener('click', () => {
      const text = this.annInput.value.trim();
      if (!text) return;
      const t = Number(this.annTime.value);
      this.client?.publishAnnotation({ text, ...(this.annTime.value && Number.isFinite(t) ? { time: t } : {}) });
      this.annInput.value = '';
      this.annTime.value = '';
    });
    annRow.append(this.annInput, this.annTime, annBtn);
    box.append(annRow);
    this.tabBody.append(box);
  }

  private renderCheckpoints(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', `权威检查点（${this.checkpoints.length}）`));
    const row = el('div', 'wb-row');
    const upload = el('button', 'btn', '上传当前检查点') as HTMLButtonElement;
    upload.type = 'button';
    upload.addEventListener('click', () => void this.cb.captureCheckpoint().then((cp) => {
      this.client?.uploadCheckpoint(cp);
      this.overlay.setStatus('已上传权威检查点', 'ok');
    }).catch((err: unknown) => {
      this.overlay.setStatus(`检查点上传失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }));
    row.append(upload);
    box.append(row);
    for (const cp of this.checkpoints) {
      const item = el('div', 'wb-row');
      item.append(
        el('span', '', `step=${cp.step} · t=${cp.simTime.toFixed(2)} · hash=${cp.stateHash.slice(0, 12)}`),
        el('span', 'wb-note', new Date(cp.uploadedAt).toLocaleTimeString()),
      );
      const restore = el('button', 'btn', '恢复') as HTMLButtonElement;
      restore.type = 'button';
      restore.addEventListener('click', () => {
        this.cb.restoreCheckpoint(cp);
        this.overlay.setStatus('已恢复检查点', 'ok');
      });
      item.append(restore);
      box.append(item);
    }
    this.tabBody.append(box);
  }

  private renderLog(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', `会话操作日志哈希链（${this.opLog.length}）`));
    for (const e of this.opLog.slice(-80).reverse()) {
      box.append(el('div', 'wb-note', `#${e.seq} ${e.type} · ${e.actorId} · ${new Date(e.at).toLocaleTimeString()} · ${e.hash.slice(0, 10)}`));
    }
    this.tabBody.append(box);
  }

  private renderTasks(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', `共享实验任务（${this.tasks.length}）`));
    const row = el('div', 'wb-row');
    this.taskTitle.type = 'text';
    this.taskTitle.placeholder = '实验任务标题';
    const share = el('button', 'btn', '分享当前批量实验设计') as HTMLButtonElement;
    share.type = 'button';
    share.addEventListener('click', () => {
      const title = this.taskTitle.value.trim() || '未命名实验';
      this.client?.shareTask({ title, design: this.cb.getConfig(), status: 'draft' });
      this.taskTitle.value = '';
    });
    row.append(this.taskTitle, share);
    box.append(row);
    for (const t of this.tasks.slice(-50)) {
      const item = el('div', 'wb-note', `${t.title} · ${t.name} · ${t.status} · ${new Date(t.at).toLocaleTimeString()}`);
      box.append(item);
    }
    this.tabBody.append(box);
  }
}
