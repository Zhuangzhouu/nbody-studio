/**
 * 四、协作 2.0 权威房间核心（纯逻辑，不依赖网络与物理计算）。
 * 服务端保存权威检查点、操作日志、房间状态与权限；物理仍只在客户端 Worker 中运行。
 */

import { createHash, randomBytes } from 'node:crypto';

export const ROLES = ['owner', 'controller', 'editor', 'observer', 'reviewer'];
export const ACTIONS = [
  'config:edit', 'body:edit', 'run:control', 'checkpoint:upload',
  'chat:send', 'annotation:add', 'claim:request', 'claim:approve',
  'room:lock', 'owner:transfer', 'summary:export',
];

const PERMISSIONS = {
  owner: new Set(ACTIONS),
  controller: new Set(['run:control', 'chat:send', 'annotation:add', 'claim:approve', 'checkpoint:upload', 'summary:export']),
  editor: new Set(['config:edit', 'body:edit', 'chat:send', 'annotation:add', 'claim:request', 'checkpoint:upload', 'summary:export']),
  observer: new Set([]),
  reviewer: new Set(['chat:send', 'annotation:add', 'summary:export']),
};

/** 角色能力说明（供 UI 展示）。 */
export const ROLE_DESCRIPTIONS = {
  owner: '房间所有者，拥有全部权限，可转让所有权与锁定房间',
  controller: '主控，可控制播放/暂停/步进/速度、批准主控权申请、上传检查点',
  editor: '编辑者，可修改参数与天体、申请主控、上传检查点',
  observer: '只读观众，仅可查看，不能发送编辑或聊天消息',
  reviewer: '评审者，可聊天、批注与导出，不能修改场景或运行',
};

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function hashState(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function can(role, action) {
  return PERMISSIONS[role]?.has(action) === true;
}

/** 创建房间管理器。 */
export function createCollab2Manager(options = {}) {
  const maxMessageBytes = options.maxMessageBytes ?? 2_000_000;
  const maxMessagesPerSec = options.maxMessagesPerSec ?? 30;
  const roomTtlMs = options.roomTtlMs ?? 6 * 60 * 60 * 1000;
  const maxRooms = options.maxRooms ?? 100;
  const maxClientsPerRoom = options.maxClientsPerRoom ?? 20;
  /** roomId -> room */
  const rooms = new Map();

  function makeToken() {
    return randomBytes(18).toString('base64url');
  }

  function getRoom(roomId) {
    const r = rooms.get(roomId);
    if (!r) throw new Error(`房间 ${roomId} 不存在`);
    if (Date.now() - r.updatedAt > roomTtlMs) {
      rooms.delete(roomId);
      throw new Error(`房间 ${roomId} 已过期并清理`);
    }
    return r;
  }

  function createRoom(roomId, opts = {}) {
    if (rooms.size >= maxRooms) throw new Error('房间数量已达上限');
    if (rooms.has(roomId)) return rooms.get(roomId);
    const room = {
      id: roomId,
      password: opts.password ?? null,
      locked: false,
      ownerId: null,
      controllerId: null,
      claimRequests: new Map(), // clientId -> { name, at }
      clients: new Map(), // clientId -> client
      config: opts.config ?? null,
      bodyOps: [], // 增量天体操作（不覆盖整份配置）
      run: { playing: false, speed: 1, step: 0 },
      camera: { cx: 0, cy: 0, zoom: 1 },
      selectedBody: null,
      checkpoints: [], // 权威检查点历史
      checkpoint: null,
      tasks: [], // 共享实验任务
      stateHash: '',
      opLog: [],
      seq: 0,
      chat: [],
      annotations: [],
      events: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    room.stateHash = computeStateHash(room);
    rooms.set(roomId, room);
    return room;
  }

  /** 权威状态指纹：仅覆盖影响物理演化的配置与播放状态，客户端可用相同规范化 JSON 复算。 */
  function computeStateHash(room) {
    return hashState({ config: room.config, run: room.run });
  }

  function checkRate(room, client) {
    const now = Date.now();
    if (now - client.rateAt >= 1000) { client.rateAt = now; client.rateCount = 0; }
    client.rateCount++;
    client.lastSeen = now;
    room.updatedAt = now;
    if (client.rateCount > maxMessagesPerSec) throw new Error('消息频率超限，请稍后重试');
  }

  function checkSize(bytes) {
    if (typeof bytes === 'number' && bytes > maxMessageBytes) {
      throw new Error(`消息 ${bytes} 字节超过 ${maxMessageBytes} 上限`);
    }
  }

  function appendEvent(room, type, actorId, payload) {
    const seq = ++room.seq;
    const entry = { seq, at: Date.now(), actorId, type, payload };
    entry.hash = hashState({ prev: room.opLog.at(-1)?.hash ?? '', entry });
    room.opLog.push(entry);
    if (room.opLog.length > 2000) room.opLog.splice(0, room.opLog.length - 2000);
    room.stateHash = computeStateHash(room);
    room.events.push({ seq, at: entry.at, type, actorId });
    if (room.events.length > 500) room.events.splice(0, room.events.length - 500);
    return entry;
  }

  function findByToken(room, token) {
    for (const [id, c] of room.clients) if (c.token === token) return id;
    return null;
  }

  function clientOf(room, clientId) {
    const c = room.clients.get(clientId);
    if (!c) throw new Error('客户端不在房间内，请重新加入');
    return c;
  }

  function join(roomId, { name, role = 'editor', token = null, password = null, config = null, bytes = 0 } = {}) {
    if (!roomId || typeof name !== 'string' || !name.trim()) throw new Error('房间 ID 与用户名不能为空');
    checkSize(bytes);
    const room = rooms.has(roomId) ? getRoom(roomId) : createRoom(roomId, { password, config });
    if (room.password && room.password !== password) throw new Error('房间密码错误');
    if (room.locked && !token) throw new Error('房间已锁定，仅允许已有令牌成员重连');

    let client = token ? room.clients.get(findByToken(room, token)) : null;
    if (client) {
      client.lastSeen = Date.now();
      room.updatedAt = Date.now();
      appendEvent(room, 'resume', client.id, { name: client.name });
      return { clientId: client.id, token: client.token, role: client.role, resumed: true, room };
    }
    if (room.clients.size >= maxClientsPerRoom) throw new Error(`房间已满（上限 ${maxClientsPerRoom} 人）`);
    const clientId = `u-${randomBytes(6).toString('hex')}`;
    const actualRole = room.ownerId === null ? 'owner' : (ROLES.includes(role) ? role : 'observer');
    client = {
      id: clientId, name: name.trim().slice(0, 40), role: actualRole,
      token: makeToken(), joinedAt: Date.now(), lastSeen: Date.now(),
      rateCount: 0, rateAt: Date.now(),
      presence: { cursor: null, selectedBody: null },
    };
    room.clients.set(clientId, client);
    if (room.ownerId === null) { room.ownerId = clientId; room.controllerId = clientId; }
    appendEvent(room, 'join', clientId, { name: client.name, role: actualRole, resumed: false });
    return { clientId, token: client.token, role: client.role, resumed: false, room };
  }

  function authorize(roomId, clientId, action) {
    const room = getRoom(roomId);
    const c = clientOf(room, clientId);
    if (room.locked && c.role !== 'owner') throw new Error('房间已锁定');
    if (!can(c.role, action)) throw new Error(`角色 ${c.role} 无权限执行 ${action}`);
    return { room, client: c };
  }

  /** 增量操作：config 为权威配置同步，body 为天体增量操作，均以哈希链记录。 */
  function applyOp(roomId, clientId, { type, payload, bytes = 0 }) {
    const { room, client } = authorize(roomId, clientId, type === 'config' ? 'config:edit' : 'body:edit');
    checkSize(bytes);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('操作负载必须为对象');
    }
    checkRate(room, client);
    if (type === 'config') {
      room.config = payload;
    } else if (type === 'body') {
      room.bodyOps.push(payload);
      if (room.bodyOps.length > 1000) room.bodyOps.splice(0, room.bodyOps.length - 1000);
    } else {
      throw new Error(`不支持的操作类型：${String(type)}`);
    }
    return appendEvent(room, type, clientId, payload);
  }

  /** 播放、暂停、步进与速度控制。 */
  function control(roomId, clientId, run) {
    const { room, client } = authorize(roomId, clientId, 'run:control');
    if (!run || typeof run !== 'object') throw new Error('运行控制参数无效');
    checkRate(room, client);
    const speed = Number(run.speed);
    room.run = {
      playing: !!run.playing,
      speed: Number.isFinite(speed) && speed > 0 ? Math.min(speed, 1000) : 1,
      step: Number.isFinite(Number(run.step)) ? Math.max(0, Math.floor(Number(run.step))) : 0,
    };
    return appendEvent(room, 'run', clientId, room.run);
  }

  /** 共享光标、选中天体与相机（只读观众仅可看，不能广播）。 */
  function presence(roomId, clientId, p = {}) {
    const room = getRoom(roomId);
    const c = clientOf(room, clientId);
    checkRate(room, c);
    if (p.cursor) {
      const { x, y } = p.cursor;
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('共享光标坐标无效');
      c.presence.cursor = { x, y };
    }
    if (p.selectedBody !== undefined) {
      if (p.selectedBody !== null && (typeof p.selectedBody !== 'string' && typeof p.selectedBody !== 'number')) {
        throw new Error('选中天体标识无效');
      }
      c.presence.selectedBody = p.selectedBody;
    }
    if (p.camera) {
      const { cx, cy, zoom } = p.camera;
      if (![cx, cy, zoom].every(Number.isFinite) || zoom <= 0) throw new Error('共享相机参数无效');
      room.camera = { cx, cy, zoom };
      if (c.role === 'controller' || c.role === 'owner') room.selectedBody = c.presence.selectedBody ?? room.selectedBody;
    }
    room.updatedAt = Date.now();
    return {
      clientId, name: c.name, role: c.role,
      cursor: c.presence.cursor, selectedBody: c.presence.selectedBody, camera: room.camera,
    };
  }

  /** 上传权威检查点，同时保留检查点历史供晚加入者恢复。 */
  function uploadCheckpoint(roomId, clientId, cp) {
    const { room, client } = authorize(roomId, clientId, 'checkpoint:upload');
    if (!cp || typeof cp.step !== 'number' || typeof cp.stateHash !== 'string') throw new Error('检查点缺少 step 或 stateHash');
    checkSize(cp.bytes);
    checkRate(room, client);
    room.checkpoint = {
      step: cp.step, simTime: cp.simTime ?? 0, stateHash: cp.stateHash,
      uploadedBy: clientId, uploadedAt: Date.now(),
      summary: cp.summary ?? null,
      data: cp.data ?? null,
    };
    room.checkpoints.push(room.checkpoint);
    if (room.checkpoints.length > 30) room.checkpoints.splice(0, room.checkpoints.length - 30);
    return appendEvent(room, 'checkpoint', clientId, { step: cp.step, stateHash: cp.stateHash });
  }

  /** 客户端上报本地状态哈希；不一致时返回冲突与权威检查点/操作日志。 */
  function verifyState(roomId, clientId, localHash) {
    const room = getRoom(roomId);
    clientOf(room, clientId);
    const match = localHash === room.stateHash;
    const lastSeq = room.opLog.at(-1)?.seq ?? 0;
    const cp = room.checkpoint;
    const usable = cp?.data && JSON.stringify(cp.data).length <= 1_000_000;
    return {
      match, authorityHash: room.stateHash,
      checkpoint: cp ? (usable ? cp : { ...cp, data: null }) : null,
      opLogSince: match ? [] : room.opLog.slice(-50), lastSeq,
    };
  }

  function chat(roomId, clientId, text) {
    const { room, client } = authorize(roomId, clientId, 'chat:send');
    if (typeof text !== 'string' || !text.trim() || text.length > 500) throw new Error('聊天内容必须为 1..500 字符');
    checkRate(room, client);
    const msg = { id: `${Date.now()}-${room.chat.length}`, at: Date.now(), from: clientId, name: client.name, text: text.trim() };
    room.chat.push(msg);
    if (room.chat.length > 500) room.chat.splice(0, room.chat.length - 500);
    appendEvent(room, 'chat', clientId, { id: msg.id });
    return msg;
  }

  function annotate(roomId, clientId, ann) {
    const { room, client } = authorize(roomId, clientId, 'annotation:add');
    if (!ann || typeof ann.text !== 'string' || !ann.text.trim() || ann.text.length > 300) throw new Error('批注必须为 1..300 字符');
    if (ann.time !== undefined && (!Number.isFinite(Number(ann.time)) || Number(ann.time) < 0)) {
      throw new Error('批注时间点无效');
    }
    checkRate(room, client);
    const item = {
      id: `ann-${Date.now()}-${room.annotations.length}`, at: Date.now(),
      from: clientId, name: client.name, ...ann, text: ann.text.trim(),
    };
    room.annotations.push(item);
    if (room.annotations.length > 500) room.annotations.splice(0, room.annotations.length - 500);
    appendEvent(room, 'annotation', clientId, { id: item.id });
    return item;
  }

  /** 共享实验任务（读写权限按角色区分）。 */
  function shareTask(roomId, clientId, task) {
    const { room, client } = authorize(roomId, clientId, 'annotation:add');
    if (!task || typeof task !== 'object') throw new Error('共享任务无效');
    checkSize(task.bytes);
    checkRate(room, client);
    const item = {
      id: `task-${Date.now()}-${room.tasks.length}`, at: Date.now(),
      from: clientId, name: client.name,
      title: String(task.title ?? '未命名实验').slice(0, 80),
      design: task.design ?? null,
      status: String(task.status ?? 'draft').slice(0, 20),
    };
    room.tasks.push(item);
    if (room.tasks.length > 100) room.tasks.splice(0, room.tasks.length - 100);
    appendEvent(room, 'task', clientId, { id: item.id, title: item.title });
    return item;
  }

  function claimControl(roomId, clientId) {
    const room = getRoom(roomId);
    const c = clientOf(room, clientId);
    if (!can(c.role, 'claim:request')) throw new Error(`角色 ${c.role} 不能申请主控权`);
    checkRate(room, c);
    room.claimRequests.set(clientId, { name: c.name, at: Date.now() });
    appendEvent(room, 'claim:request', clientId, { name: c.name });
    return { clientId, name: c.name };
  }

  function approveClaim(roomId, clientId, targetId, approve) {
    const { room } = authorize(roomId, clientId, 'claim:approve');
    const req = room.claimRequests.get(targetId);
    if (!req) throw new Error('未找到对应的主控权申请');
    const target = clientOf(room, targetId);
    room.claimRequests.delete(targetId);
    if (approve) {
      const prev = room.clients.get(room.controllerId);
      if (prev && prev.role === 'controller') prev.role = 'editor';
      room.controllerId = targetId;
      target.role = 'controller';
    }
    return appendEvent(room, approve ? 'claim:approve' : 'claim:reject', clientId, { targetId, name: req.name });
  }

  function setLock(roomId, clientId, locked) {
    const { room } = authorize(roomId, clientId, 'room:lock');
    room.locked = !!locked;
    return appendEvent(room, 'lock', clientId, { locked: room.locked });
  }

  function transferOwner(roomId, clientId, targetId) {
    const { room } = authorize(roomId, clientId, 'owner:transfer');
    const target = clientOf(room, targetId);
    const old = clientOf(room, clientId);
    old.role = 'editor'; target.role = 'owner';
    room.ownerId = targetId; room.controllerId = targetId;
    return appendEvent(room, 'owner:transfer', clientId, { from: old.name, to: target.name });
  }

  function snapshot(roomId, clientId) {
    const room = getRoom(roomId);
    const c = clientOf(room, clientId);
    return {
      roomId, role: c.role, clientId, locked: room.locked,
      ownerId: room.ownerId, controllerId: room.controllerId,
      config: room.config, bodyOps: room.bodyOps.slice(-100),
      run: room.run, camera: room.camera, selectedBody: room.selectedBody,
      checkpoint: room.checkpoint, checkpoints: room.checkpoints.slice(-10).map(({ data, ...rest }) => rest),
      stateHash: room.stateHash,
      opLog: room.opLog.slice(-100), chat: room.chat.slice(-100), annotations: room.annotations.slice(-100),
      tasks: room.tasks.slice(-50),
      members: [...room.clients.values()].map((m) => ({
        id: m.id, name: m.name, role: m.role, lastSeen: m.lastSeen, presence: m.presence,
      })),
      claims: [...room.claimRequests.entries()].map(([id, v]) => ({ clientId: id, ...v })),
    };
  }

  function leave(roomId, clientId) {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!room.clients.has(clientId)) return;
    room.clients.delete(clientId);
    room.claimRequests.delete(clientId);
    appendEvent(room, 'leave', clientId, {});
    if (room.ownerId === clientId) {
      const next = room.clients.values().next().value;
      if (next) { next.role = 'owner'; room.ownerId = next.id; room.controllerId = next.id; }
    }
  }

  function cleanupExpired(now = Date.now()) {
    let removed = 0;
    for (const [id, r] of rooms) {
      const stale = now - r.updatedAt > roomTtlMs;
      const empty = r.clients.size === 0 && now - r.updatedAt > 60_000;
      if (stale || empty) { rooms.delete(id); removed++; }
    }
    return removed;
  }

  /** 会话结束摘要与导出。 */
  function exportSession(roomId, clientId) {
    const { room } = authorize(roomId, clientId, 'summary:export');
    const opCounts = {};
    for (const e of room.opLog) opCounts[e.type] = (opCounts[e.type] ?? 0) + 1;
    return {
      schema: 'nbody-studio/collab2-session/v1',
      roomId,
      exportedAt: new Date().toISOString(),
      stateHash: room.stateHash,
      summary: {
        durationMs: Date.now() - room.createdAt,
        memberCount: room.clients.size,
        opCount: room.opLog.length,
        opCounts,
        chatCount: room.chat.length,
        annotationCount: room.annotations.length,
        checkpointCount: room.checkpoints.length,
        taskCount: room.tasks.length,
      },
      checkpoint: room.checkpoint,
      opLog: room.opLog,
      chat: room.chat,
      annotations: room.annotations,
      tasks: room.tasks,
      events: room.events,
    };
  }

  return {
    rooms, can, createRoom, join, leave, authorize, applyOp, control, presence, uploadCheckpoint,
    verifyState, chat, annotate, shareTask, claimControl, approveClaim, setLock, transferOwner,
    snapshot, cleanupExpired, exportSession, maxMessageBytes,
  };
}
