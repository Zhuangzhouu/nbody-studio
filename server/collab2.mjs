/**
 * 四、协作 2.0 权威 WebSocket 服务（零运行时依赖）。
 * 复用现有 server/collab.mjs 的手写 RFC6455 帧实现，不引入 ws/socket.io。
 * 与旧服务并存：collab.mjs 监听 3001（中继），collab2.mjs 监听 3002（权威房间）。
 * 服务端只存权威状态、操作日志与检查点，绝不计算物理。
 *
 * 启动：node server/collab2.mjs
 * 环境变量：COLLAB2_PORT（默认 3002）、COLLAB2_HOST（默认 0.0.0.0）
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { createCollab2Manager, ROLES } from './collab2-core.mjs';
import { recordAccess } from './access-log.mjs';

const PORT = Number(process.env.COLLAB2_PORT || 3002);
const HOST = process.env.COLLAB2_HOST || '0.0.0.0';
const MAX_MESSAGE_BYTES = 2_000_000;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const manager = createCollab2Manager({ maxMessageBytes: MAX_MESSAGE_BYTES });
/** roomId -> Set<socket> */
const sockets = new Map();
let nextId = 1;

function sendText(ws, text) {
  if (!ws || ws.destroyed) return;
  const payload = Buffer.from(text);
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x81, len]);
  else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  try { ws.write(Buffer.concat([header, payload])); } catch { /* 连接已关闭 */ }
}

function sendJson(ws, obj) {
  sendText(ws, JSON.stringify(obj));
}

function broadcast(roomId, obj, exclude = null) {
  const room = sockets.get(roomId);
  if (!room) return;
  const text = JSON.stringify(obj);
  for (const c of room) if (c.ws !== exclude) sendText(c.ws, text);
}

function sendRoster(roomId) {
  const room = manager.rooms.get(roomId);
  if (!room) return;
  broadcast(roomId, {
    t: 'roster',
    members: [...room.clients.values()].map((m) => ({
      id: m.id, name: m.name, role: m.role, lastSeen: m.lastSeen, presence: m.presence,
    })),
    ownerId: room.ownerId, controllerId: room.controllerId,
    locked: room.locked,
  });
}

function detach(client) {
  if (!client.room || !client.clientId) return;
  const { room, clientId } = client;
  const set = sockets.get(room);
  if (set) {
    set.delete(client);
    if (set.size === 0) sockets.delete(room);
  }
  try { manager.leave(room, clientId); } catch { /* 房间可能已过期 */ }
  sendRoster(room);
  broadcast(room, { t: 'system', text: `${client.name || '成员'} 已离开`, at: Date.now() });
  client.room = null;
  client.clientId = null;
}

function safeCall(client, fn) {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendJson(client.ws, { t: 'error', text: message, at: Date.now() });
    return { ok: false, error: message };
  }
}

function handleMessage(client, raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch {
    sendJson(client.ws, { t: 'error', text: '消息不是合法 JSON' });
    return;
  }
  if (!msg || typeof msg.t !== 'string') {
    sendJson(client.ws, { t: 'error', text: '消息缺少类型字段 t' });
    return;
  }
  const bytes = Buffer.byteLength(raw, 'utf8');
  if (bytes > MAX_MESSAGE_BYTES) {
    sendJson(client.ws, { t: 'error', text: `消息 ${bytes} 字节超过上限` });
    client.ws.destroy();
    return;
  }

  if (msg.t === 'join') {
    if (client.room) detach(client);
    const roomId = String(msg.room || '').slice(0, 64).replace(/[^A-Za-z0-9_-]/g, '');
    if (!roomId) { sendJson(client.ws, { t: 'error', text: '房间 ID 只能包含字母、数字、下划线和连字符' }); return; }
    const res = safeCall(client, () => manager.join(roomId, {
      name: String(msg.name ?? ''),
      role: ROLES.includes(msg.role) ? msg.role : 'editor',
      token: typeof msg.token === 'string' ? msg.token : null,
      password: typeof msg.password === 'string' ? msg.password : null,
      config: msg.config ?? null,
      bytes,
    }));
    if (!res.ok) return;
    const { clientId, token, role, resumed, room } = res.value;
    client.room = roomId;
    client.clientId = clientId;
    client.name = room.clients.get(clientId)?.name ?? '';
    if (!sockets.has(roomId)) sockets.set(roomId, new Set());
    sockets.get(roomId).add(client);
    sendJson(client.ws, { t: 'joined', room: roomId, clientId, token, role, resumed, stateHash: room.stateHash });
    sendJson(client.ws, { t: 'snapshot', ...manager.snapshot(roomId, clientId) });
    sendRoster(roomId);
    broadcast(roomId, { t: 'system', text: `${client.name} 已${resumed ? '恢复连接' : '加入房间'}`, at: Date.now() }, client.ws);
    return;
  }

  if (!client.room || !client.clientId) {
    sendJson(client.ws, { t: 'error', text: '请先加入房间' });
    return;
  }
  const roomId = client.room;
  const clientId = client.clientId;

  switch (msg.t) {
    case 'op': {
      const r = safeCall(client, () => manager.applyOp(roomId, clientId, { type: msg.type, payload: msg.payload, bytes }));
      if (r.ok) broadcast(roomId, { t: 'op', entry: r.value, from: clientId });
      break;
    }
    case 'run': {
      const r = safeCall(client, () => manager.control(roomId, clientId, msg.run));
      if (r.ok) broadcast(roomId, { t: 'run', run: manager.rooms.get(roomId).run, entry: r.value, from: clientId });
      break;
    }
    case 'presence': {
      const r = safeCall(client, () => manager.presence(roomId, clientId, msg));
      if (r.ok) broadcast(roomId, { t: 'presence', ...r.value }, client.ws);
      break;
    }
    case 'checkpoint': {
      const r = safeCall(client, () => manager.uploadCheckpoint(roomId, clientId, { ...msg.cp, bytes }));
      if (r.ok) {
        const cp = manager.rooms.get(roomId).checkpoint;
        const usable = cp.data && JSON.stringify(cp.data).length <= 1_000_000;
        const payload = usable ? cp : { ...cp, data: null };
        broadcast(roomId, { t: 'checkpoint', checkpoint: payload, entry: r.value, from: clientId });
      }
      break;
    }
    case 'verify': {
      safeCall(client, () => {
        const r = manager.verifyState(roomId, clientId, msg.localHash);
        sendJson(client.ws, { t: 'verify', ...r });
      });
      break;
    }
    case 'chat': {
      const r = safeCall(client, () => manager.chat(roomId, clientId, msg.text));
      if (r.ok) broadcast(roomId, { t: 'chat', msg: r.value });
      break;
    }
    case 'annotate': {
      const r = safeCall(client, () => manager.annotate(roomId, clientId, msg.ann));
      if (r.ok) broadcast(roomId, { t: 'annotate', annotation: r.value });
      break;
    }
    case 'task': {
      const r = safeCall(client, () => manager.shareTask(roomId, clientId, { ...msg.task, bytes }));
      if (r.ok) broadcast(roomId, { t: 'task', task: r.value });
      break;
    }
    case 'claim': {
      const r = safeCall(client, () => manager.claimControl(roomId, clientId));
      if (r.ok) {
        const room = manager.rooms.get(roomId);
        const approver = [...(sockets.get(roomId) ?? [])].find((c) => c.clientId === room.ownerId || c.clientId === room.controllerId);
        if (approver) sendJson(approver.ws, { t: 'claim-request', ...r.value });
        sendJson(client.ws, { t: 'system', text: '已申请主控权，等待批准' });
      }
      break;
    }
    case 'claim-approve': {
      const r = safeCall(client, () => manager.approveClaim(roomId, clientId, msg.to, msg.approve !== false));
      if (r.ok) {
        sendRoster(roomId);
        broadcast(roomId, { t: 'system', text: msg.approve === false ? '已拒绝主控权申请' : '主控权已变更', at: Date.now() });
      }
      break;
    }
    case 'lock': {
      const r = safeCall(client, () => manager.setLock(roomId, clientId, msg.locked));
      if (r.ok) { sendRoster(roomId); broadcast(roomId, { t: 'lock', locked: !!msg.locked }); }
      break;
    }
    case 'owner-transfer': {
      const r = safeCall(client, () => manager.transferOwner(roomId, clientId, msg.to));
      if (r.ok) { sendRoster(roomId); broadcast(roomId, { t: 'system', text: '房间所有权已转让' }); }
      break;
    }
    case 'export': {
      safeCall(client, () => sendJson(client.ws, { t: 'export', session: manager.exportSession(roomId, clientId) }));
      break;
    }
    case 'leave': {
      detach(client);
      client.ws.close();
      break;
    }
    default:
      sendJson(client.ws, { t: 'error', text: `未知消息类型：${msg.t}` });
      break;
  }
}

const server = http.createServer((req, res) => {
  res.once('finish', () => recordAccess(req, res, 'collab2'));
  if (req.url === '/health' || req.url?.startsWith('/health?')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true, rooms: manager.rooms.size,
      clients: [...manager.rooms.values()].reduce((a, r) => a + r.clients.size, 0),
      maxMessageBytes: manager.maxMessageBytes,
    }));
    return;
  }
  if (req.url === '/api/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([...manager.rooms.values()].map((r) => ({
      id: r.id, locked: r.locked, members: r.clients.size,
      ownerId: r.ownerId, stateHash: r.stateHash,
      checkpointStep: r.checkpoint?.step ?? null, createdAt: r.createdAt,
    }))));
    return;
  }
  if (req.url === '/' || req.url?.startsWith('/?')) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('N-Body Studio collaboration 2.0 authority server.\n');
    return;
  }
  res.writeHead(404);
  res.end();
});

server.on('upgrade', (req, socket) => {
  recordAccess(req, null, 'collab2', { ws: true });
  const key = req.headers['sec-websocket-key'];
  if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const client = {
    ws: socket, room: null, clientId: null, name: '', destroyed: false,
    buffer: Buffer.alloc(0), alive: true,
  };
  socket.on('data', (chunk) => {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    parseFrames(client);
  });
  let left = false;
  const cleanup = () => {
    if (left) return;
    left = true;
    client.destroyed = true;
    detach(client);
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

function parseFrames(client) {
  let buf = client.buffer;
  let pos = 0;
  while (buf.length - pos >= 2) {
    const b0 = buf[pos];
    const b1 = buf[pos + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (buf.length - pos < 4) break;
      len = buf.readUInt16BE(pos + 2);
      offset = 4;
    } else if (len === 127) {
      if (buf.length - pos < 10) break;
      const big = buf.readBigUInt64BE(pos + 2);
      if (big > BigInt(MAX_MESSAGE_BYTES)) { client.ws.destroy(); return; }
      len = Number(big);
      offset = 10;
    }
    if (len > MAX_MESSAGE_BYTES) { client.ws.destroy(); return; }
    let mask;
    if (masked) {
      if (buf.length - pos < offset + 4) break;
      mask = buf.subarray(pos + offset, pos + offset + 4);
      offset += 4;
    }
    if (buf.length - pos < offset + len) break;
    let payload = buf.subarray(pos + offset, pos + offset + len);
    if (masked) {
      const unmasked = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
      payload = unmasked;
    }
    pos += offset + len;
    switch (opcode) {
      case 0x1:
        handleMessage(client, payload.toString('utf8'));
        break;
      case 0x8:
        client.ws.end();
        return;
      case 0x9: {
        const header = Buffer.from([0x8a, len]);
        try { client.ws.write(Buffer.concat([header, payload])); } catch { /* ignore */ }
        break;
      }
      case 0xa:
        client.alive = true;
        break;
      default:
        break;
    }
  }
  client.buffer = pos > 0 ? buf.subarray(pos) : buf;
}

const heartbeat = setInterval(() => {
  for (const set of sockets.values()) {
    for (const c of set) {
      if (!c.alive) { c.ws.destroy(); continue; }
      c.alive = false;
      try { c.ws.write(Buffer.from([0x89, 0x00])); } catch { /* ignore */ }
    }
  }
  manager.cleanupExpired();
}, 30_000);
heartbeat.unref();

server.listen(PORT, HOST, () => {
  console.log(`N-Body Studio 协作 2.0 权威服务已启动：http://${HOST}:${PORT}/`);
  console.log(`健康检查：http://localhost:${PORT}/health`);
});
