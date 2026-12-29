/**
 * 协作 2.0 客户端：自动重连、令牌恢复、权威快照、状态哈希校验与操作日志回放。
 * 与旧版 CollabClient 并存；服务端只保存权威状态，不在服务端计算物理。
 */

import { gatewayWsUrl } from './same-origin';

export type Collab2Role = 'owner' | 'controller' | 'editor' | 'observer' | 'reviewer';
export type Collab2Status = 'offline' | 'connecting' | 'online' | 'error';

export interface Collab2Presence {
  cursor: { x: number; y: number } | null;
  selectedBody: string | number | null;
}

export interface Collab2Member {
  id: string;
  name: string;
  role: Collab2Role;
  lastSeen: number;
  presence?: Collab2Presence;
}

export interface Collab2OpEntry {
  seq: number;
  at: number;
  actorId: string;
  type: string;
  payload: unknown;
  hash: string;
}

export interface Collab2Checkpoint {
  step: number;
  simTime: number;
  stateHash: string;
  uploadedBy: string;
  uploadedAt: number;
  summary?: unknown;
  /** 可恢复的物理检查点数据（过大时服务端不下发，仅保留摘要）。 */
  data?: unknown;
}

export interface Collab2ChatMessage {
  id: string;
  at: number;
  from: string;
  name: string;
  text: string;
}

export interface Collab2Annotation {
  id: string;
  at: number;
  from: string;
  name: string;
  text: string;
  time?: number;
  body?: string | number;
}

export interface Collab2Task {
  id: string;
  at: number;
  from: string;
  name: string;
  title: string;
  design: unknown;
  status: string;
}

export interface Collab2Snapshot {
  roomId: string;
  role: Collab2Role;
  clientId: string;
  locked: boolean;
  ownerId: string | null;
  controllerId: string | null;
  config: unknown;
  bodyOps: unknown[];
  run: Collab2RunState;
  camera: { cx: number; cy: number; zoom: number };
  selectedBody: string | number | null;
  checkpoint: Collab2Checkpoint | null;
  checkpoints: Collab2Checkpoint[];
  stateHash: string;
  opLog: Collab2OpEntry[];
  chat: Collab2ChatMessage[];
  annotations: Collab2Annotation[];
  tasks: Collab2Task[];
  members: Collab2Member[];
  claims: Array<{ clientId: string; name: string; at: number }>;
}

export interface Collab2RunState {
  playing: boolean;
  speed: number;
  step: number;
}

export interface Collab2VerifyResult {
  match: boolean;
  authorityHash: string;
  checkpoint: Collab2Checkpoint | null;
  opLogSince: Collab2OpEntry[];
  lastSeq: number;
}

export interface Collab2SessionExport {
  schema: string;
  roomId: string;
  exportedAt: string;
  stateHash: string;
  summary: Record<string, unknown>;
  checkpoint: Collab2Checkpoint | null;
  opLog: Collab2OpEntry[];
  chat: Collab2ChatMessage[];
  annotations: Collab2Annotation[];
  tasks: Collab2Task[];
  events: unknown[];
}

export interface Collab2Callbacks {
  onStatus: (status: Collab2Status, text?: string) => void;
  onJoined?: (info: { room: string; clientId: string; role: Collab2Role; resumed: boolean }) => void;
  onSnapshot?: (snap: Collab2Snapshot) => void;
  onRoster?: (members: Collab2Member[], ownerId: string | null, controllerId: string | null, locked: boolean) => void;
  onOp?: (entry: Collab2OpEntry) => void;
  onRun?: (run: Collab2RunState) => void;
  onPresence?: (p: Collab2Presence & { clientId: string; name: string }) => void;
  onCheckpoint?: (cp: Collab2Checkpoint) => void;
  onVerify?: (result: Collab2VerifyResult) => void;
  onChat?: (msg: Collab2ChatMessage) => void;
  onAnnotation?: (ann: Collab2Annotation) => void;
  onTask?: (task: Collab2Task) => void;
  onClaimRequest?: (req: { clientId: string; name: string }) => void;
  onLock?: (locked: boolean) => void;
  onSystem?: (text: string) => void;
  onExport?: (session: Collab2SessionExport) => void;
  onError: (text: string) => void;
}

const MAX_MESSAGE_BYTES = 1_000_000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asRole(v: unknown): Collab2Role {
  const roles: Collab2Role[] = ['owner', 'controller', 'editor', 'observer', 'reviewer'];
  return roles.find((r) => r === v) ?? 'observer';
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asNumber(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function asRun(v: unknown): Collab2RunState {
  if (!isRecord(v)) return { playing: false, speed: 1, step: 0 };
  return {
    playing: v.playing === true,
    speed: asNumber(v.speed) || 1,
    step: asNumber(v.step),
  };
}

function asCheckpoint(v: unknown): Collab2Checkpoint | null {
  if (!isRecord(v)) return null;
  return {
    step: asNumber(v.step),
    simTime: asNumber(v.simTime),
    stateHash: asString(v.stateHash),
    uploadedBy: asString(v.uploadedBy),
    uploadedAt: asNumber(v.uploadedAt),
    summary: v.summary,
    data: v.data,
  };
}

function asChat(v: unknown): Collab2ChatMessage | null {
  if (!isRecord(v)) return null;
  return {
    id: asString(v.id), at: asNumber(v.at), from: asString(v.from),
    name: asString(v.name), text: asString(v.text),
  };
}

function asAnnotation(v: unknown): Collab2Annotation | null {
  if (!isRecord(v)) return null;
  const item: Collab2Annotation = {
    id: asString(v.id), at: asNumber(v.at), from: asString(v.from),
    name: asString(v.name), text: asString(v.text),
  };
  if (typeof v.time === 'number') item.time = v.time;
  if (typeof v.body === 'string' || typeof v.body === 'number') item.body = v.body;
  return item;
}

function asTask(v: unknown): Collab2Task | null {
  if (!isRecord(v)) return null;
  return {
    id: asString(v.id), at: asNumber(v.at), from: asString(v.from),
    name: asString(v.name), title: asString(v.title), design: v.design ?? null,
    status: asString(v.status),
  };
}

function asOp(v: unknown): Collab2OpEntry | null {
  if (!isRecord(v)) return null;
  return {
    seq: asNumber(v.seq), at: asNumber(v.at), actorId: asString(v.actorId),
    type: asString(v.type), payload: v.payload ?? null, hash: asString(v.hash),
  };
}

function asMembers(v: unknown): Collab2Member[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isRecord).map((m) => ({
    id: asString(m.id), name: asString(m.name), role: asRole(m.role), lastSeen: asNumber(m.lastSeen),
    presence: isRecord(m.presence) ? {
      cursor: isRecord(m.presence.cursor) && typeof m.presence.cursor.x === 'number' && typeof m.presence.cursor.y === 'number'
        ? { x: m.presence.cursor.x, y: m.presence.cursor.y } : null,
      selectedBody: typeof m.presence.selectedBody === 'string' || typeof m.presence.selectedBody === 'number'
        ? m.presence.selectedBody : null,
    } : undefined,
  }));
}

function asSnapshot(v: Record<string, unknown>): Collab2Snapshot {
  const camera = isRecord(v.camera) ? {
    cx: asNumber(v.camera.cx), cy: asNumber(v.camera.cy), zoom: asNumber(v.camera.zoom) || 1,
  } : { cx: 0, cy: 0, zoom: 1 };
  return {
    roomId: asString(v.roomId), role: asRole(v.role), clientId: asString(v.clientId),
    locked: v.locked === true,
    ownerId: typeof v.ownerId === 'string' ? v.ownerId : null,
    controllerId: typeof v.controllerId === 'string' ? v.controllerId : null,
    config: v.config ?? null,
    bodyOps: Array.isArray(v.bodyOps) ? v.bodyOps : [],
    run: asRun(v.run),
    camera,
    selectedBody: typeof v.selectedBody === 'string' || typeof v.selectedBody === 'number' ? v.selectedBody : null,
    checkpoint: asCheckpoint(v.checkpoint),
    checkpoints: Array.isArray(v.checkpoints) ? v.checkpoints.map(asCheckpoint).filter((c): c is Collab2Checkpoint => c !== null) : [],
    stateHash: asString(v.stateHash),
    opLog: Array.isArray(v.opLog) ? v.opLog.map(asOp).filter((e): e is Collab2OpEntry => e !== null) : [],
    chat: Array.isArray(v.chat) ? v.chat.map(asChat).filter((m): m is Collab2ChatMessage => m !== null) : [],
    annotations: Array.isArray(v.annotations) ? v.annotations.map(asAnnotation).filter((a): a is Collab2Annotation => a !== null) : [],
    tasks: Array.isArray(v.tasks) ? v.tasks.map(asTask).filter((t): t is Collab2Task => t !== null) : [],
    members: asMembers(v.members),
    claims: Array.isArray(v.claims) ? v.claims.filter(isRecord).map((c) => ({
      clientId: asString(c.clientId), name: asString(c.name), at: asNumber(c.at),
    })) : [],
  };
}

/** 默认协作 2.0 服务地址：同源网关优先 /api/collab2，可用 ?relay2= 覆盖。 */
export function defaultCollab2RelayUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const custom = new URLSearchParams(location.search).get('relay2');
  if (custom) return custom;
  const same = gatewayWsUrl('/api/collab2');
  if (same) return same;
  return `${proto}//${location.hostname}:3002`;
}

export class Collab2Client {
  private ws: WebSocket | null = null;
  private room: string | null = null;
  private name = '';
  private role: Collab2Role = 'editor';
  private password: string | null = null;
  private token: string | null = null;
  private clientId: string | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private hashTimer: ReturnType<typeof setInterval> | null = null;
  private hashProvider: (() => Promise<string> | string) | null = null;
  private closedByUser = false;
  private lastPresenceSent = 0;
  private snapshot: Collab2Snapshot | null = null;

  constructor(
    private readonly url: string,
    private readonly cb: Collab2Callbacks,
  ) {}

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  get roomId(): string | null { return this.room; }
  get selfId(): string | null { return this.clientId; }
  get selfRole(): Collab2Role { return this.snapshot?.role ?? this.role; }
  get authorityHash(): string | null { return this.snapshot?.stateHash ?? null; }

  join(room: string, name: string, role: Collab2Role = 'editor', password: string | null = null): void {
    this.room = room;
    this.name = name;
    this.role = role;
    this.password = password;
    this.token = null;
    this.clientId = null;
    this.snapshot = null;
    this.closedByUser = false;
    this.retry = 0;
    this.connect();
  }

  leave(): void {
    this.closedByUser = true;
    if (this.connected) this.send({ t: 'leave' });
    this.room = null;
    this.token = null;
    this.clientId = null;
    this.snapshot = null;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.hashTimer) { clearInterval(this.hashTimer); this.hashTimer = null; }
    this.hashProvider = null;
    this.ws?.close();
    this.ws = null;
    this.cb.onStatus('offline');
  }

  /** 注册本地状态哈希提供器，定期与权威状态校验。 */
  startHashVerification(getHash: () => Promise<string> | string, intervalMs = 5000): void {
    this.hashProvider = getHash;
    if (this.hashTimer) clearInterval(this.hashTimer);
    this.hashTimer = setInterval(() => {
      if (this.connected && this.hashProvider) {
        Promise.resolve(this.hashProvider()).then((h) => this.verifyLocalHash(h)).catch(() => { /* 下次重试 */ });
      }
    }, Math.max(1000, intervalMs));
  }

  private connect(): void {
    if (this.closedByUser || !this.room) return;
    this.cb.onStatus('connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.cb.onStatus('online');
      this.send({
        t: 'join', room: this.room, name: this.name, role: this.role,
        password: this.password, token: this.token,
      });
    };
    ws.onmessage = (ev) => {
      let msg: unknown;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (isRecord(msg)) this.dispatch(msg);
    };
    ws.onerror = () => this.cb.onStatus('error', '协作 2.0 服务器连接失败');
    ws.onclose = () => {
      this.ws = null;
      if (!this.closedByUser) {
        this.cb.onStatus('offline', '连接已断开，正在自动恢复');
        this.scheduleRetry();
      }
    };
  }

  private scheduleRetry(): void {
    if (this.closedByUser || this.retryTimer) return;
    const delay = Math.min(30_000, 500 * 2 ** Math.min(this.retry++, 6));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, delay);
  }

  private send(obj: Record<string, unknown>): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.cb.onError('协作连接不可用，操作未发送');
      return;
    }
    const text = JSON.stringify(obj);
    if (text.length > MAX_MESSAGE_BYTES) {
      this.cb.onError('协作消息过大，已拒绝发送');
      return;
    }
    this.ws.send(text);
  }

  private dispatch(msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'joined': {
        this.clientId = asString(msg.clientId);
        this.token = asString(msg.token) || null;
        this.role = asRole(msg.role);
        this.cb.onStatus('online', `已加入房间 ${asString(msg.room)}`);
        this.cb.onJoined?.({
          room: asString(msg.room), clientId: this.clientId,
          role: this.role, resumed: msg.resumed === true,
        });
        break;
      }
      case 'snapshot': {
        this.snapshot = asSnapshot(msg);
        this.cb.onSnapshot?.(this.snapshot);
        this.cb.onRoster?.(this.snapshot.members, this.snapshot.ownerId, this.snapshot.controllerId, this.snapshot.locked);
        if (this.hashProvider) {
          Promise.resolve(this.hashProvider()).then((h) => this.verifyLocalHash(h)).catch(() => { /* 下次重试 */ });
        }
        break;
      }
      case 'roster': {
        this.cb.onRoster?.(asMembers(msg.members),
          typeof msg.ownerId === 'string' ? msg.ownerId : null,
          typeof msg.controllerId === 'string' ? msg.controllerId : null,
          msg.locked === true);
        break;
      }
      case 'op': {
        const entry = asOp(msg.entry);
        if (entry) this.cb.onOp?.(entry);
        break;
      }
      case 'run': {
        this.cb.onRun?.(asRun(msg.run));
        break;
      }
      case 'presence': {
        const c = isRecord(msg.cursor) ? {
          x: asNumber(msg.cursor.x), y: asNumber(msg.cursor.y),
        } : null;
        this.cb.onPresence?.({
          clientId: asString(msg.clientId), name: asString(msg.name),
          cursor: c,
          selectedBody: typeof msg.selectedBody === 'string' || typeof msg.selectedBody === 'number'
            ? msg.selectedBody : null,
        });
        break;
      }
      case 'checkpoint': {
        const cp = asCheckpoint(msg.checkpoint);
        if (cp) this.cb.onCheckpoint?.(cp);
        break;
      }
      case 'verify': {
        const result: Collab2VerifyResult = {
          match: msg.match === true,
          authorityHash: asString(msg.authorityHash),
          checkpoint: asCheckpoint(msg.checkpoint),
          opLogSince: Array.isArray(msg.opLogSince)
            ? msg.opLogSince.map(asOp).filter((e): e is Collab2OpEntry => e !== null) : [],
          lastSeq: asNumber(msg.lastSeq),
        };
        if (this.snapshot) this.snapshot.stateHash = result.authorityHash;
        this.cb.onVerify?.(result);
        break;
      }
      case 'chat': {
        const m = asChat(msg.msg);
        if (m) this.cb.onChat?.(m);
        break;
      }
      case 'annotate': {
        const a = asAnnotation(msg.annotation);
        if (a) this.cb.onAnnotation?.(a);
        break;
      }
      case 'task': {
        const t = asTask(msg.task);
        if (t) this.cb.onTask?.(t);
        break;
      }
      case 'claim-request':
        this.cb.onClaimRequest?.({ clientId: asString(msg.clientId), name: asString(msg.name) });
        break;
      case 'lock':
        this.cb.onLock?.(msg.locked === true);
        break;
      case 'system':
        this.cb.onSystem?.(asString(msg.text));
        break;
      case 'export': {
        if (isRecord(msg.session)) {
          const s = msg.session;
          const out: Collab2SessionExport = {
            schema: asString(s.schema), roomId: asString(s.roomId),
            exportedAt: asString(s.exportedAt), stateHash: asString(s.stateHash),
            summary: isRecord(s.summary) ? s.summary : {},
            checkpoint: asCheckpoint(s.checkpoint),
            opLog: Array.isArray(s.opLog) ? s.opLog.map(asOp).filter((e): e is Collab2OpEntry => e !== null) : [],
            chat: Array.isArray(s.chat) ? s.chat.map(asChat).filter((m): m is Collab2ChatMessage => m !== null) : [],
            annotations: Array.isArray(s.annotations)
              ? s.annotations.map(asAnnotation).filter((a): a is Collab2Annotation => a !== null) : [],
            tasks: Array.isArray(s.tasks) ? s.tasks.map(asTask).filter((t): t is Collab2Task => t !== null) : [],
            events: Array.isArray(s.events) ? s.events : [],
          };
          this.cb.onExport?.(out);
        }
        break;
      }
      case 'error':
        this.cb.onError(asString(msg.text) || '协作服务器返回错误');
        break;
      default:
        break;
    }
  }

  // ------------- 对外发送 API -------------

  publishOp(type: 'config' | 'body', payload: unknown): void {
    this.send({ t: 'op', type, payload });
  }

  publishRun(run: Partial<Collab2RunState>): void {
    this.send({ t: 'run', run });
  }

  /** 光标限频 20Hz，避免刷屏。 */
  publishPresence(p: { cursor?: { x: number; y: number } | null; selectedBody?: string | number | null; camera?: { cx: number; cy: number; zoom: number } }): void {
    const now = performance.now();
    if (p.cursor && now - this.lastPresenceSent < 50) return;
    this.lastPresenceSent = now;
    this.send({ t: 'presence', ...p });
  }

  uploadCheckpoint(cp: { step: number; simTime: number; stateHash: string; summary?: unknown; data?: unknown }): void {
    this.send({ t: 'checkpoint', cp });
  }

  verifyLocalHash(localHash: string): void {
    this.send({ t: 'verify', localHash });
  }

  publishChat(text: string): void {
    this.send({ t: 'chat', text: String(text).slice(0, 500) });
  }

  publishAnnotation(ann: { text: string; time?: number; body?: string | number }): void {
    this.send({ t: 'annotate', ann });
  }

  shareTask(task: { title: string; design: unknown; status?: string }): void {
    this.send({ t: 'task', task });
  }

  claimControl(): void { this.send({ t: 'claim' }); }
  approveClaim(to: string, approve: boolean): void { this.send({ t: 'claim-approve', to, approve }); }
  setLock(locked: boolean): void { this.send({ t: 'lock', locked }); }
  transferOwner(to: string): void { this.send({ t: 'owner-transfer', to }); }
  exportSession(): void { this.send({ t: 'export' }); }
}
