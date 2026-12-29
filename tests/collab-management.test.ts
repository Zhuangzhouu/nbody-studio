/**
 * fun(500) 多人管理：真启动协作服务，用原生 WebSocket 客户端验证协议。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

let PORT = 3201; // beforeAll 中动态选取空闲端口，避免与已运行的本地服务冲突
let server: ChildProcess;

interface Peer {
  socket: net.Socket;
  messages: Record<string, unknown>[];
  send: (o: Record<string, unknown>) => void;
  close: () => void;
}

function connect(): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(PORT, '127.0.0.1', () => {
      const key = crypto.randomBytes(16).toString('base64');
      socket.write(
        `GET / HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nUpgrade: websocket\r\n` +
        `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let buf: Buffer = Buffer.alloc(0);
    let upgraded = false;
    const messages: Record<string, unknown>[] = [];
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, Buffer.from(chunk)]);
      if (!upgraded) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        upgraded = true;
        buf = buf.subarray(i + 4);
        resolve({ socket, messages, send, close: () => socket.end() });
      }
      while (buf.length >= 2) {
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) break;
        try { messages.push(JSON.parse(buf.subarray(off, off + len).toString())); } catch { /* 忽略非法帧 */ }
        buf = buf.subarray(off + len);
      }
    });
    socket.on('error', reject);
    function send(o: Record<string, unknown>): void {
      const payload = Buffer.from(JSON.stringify(o));
      const mask = crypto.randomBytes(4);
      let header: Buffer;
      if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
      else { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0xfe; header.writeUInt16BE(payload.length, 2); }
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
      socket.write(Buffer.concat([header, mask, masked]));
    }
  });
}

const last = (p: Peer, type: string) => p.messages.filter((m) => m.t === type).pop();

/** 向系统申请一个临时空闲端口，避免与画廊/数据库等本地服务固定端口冲突。 */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const addr = probe.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      probe.close(() => resolve(p));
    });
    probe.on('error', reject);
  });
}

beforeAll(async () => {
  PORT = await freePort();
  server = spawn(process.execPath, ['server/collab.mjs'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, COLLAB_PORT: String(PORT), COLLAB_HOST: '127.0.0.1' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(400) });
      if (r.ok) return;
    } catch { /* 尚未就绪 */ }
    await sleep(100);
  }
  throw new Error('协作服务未能启动');
});

afterAll(() => server?.kill());

describe('fun(500) 多人管理协议', () => {
  it('角色分级：首个加入者为 host，可指定 editor / observer', async () => {
    const a = await connect(), b = await connect(), c = await connect();
    a.send({ t: 'join', room: 'roles', name: '主持' }); await sleep(100);
    b.send({ t: 'join', room: 'roles', name: '编辑', role: 'editor' }); await sleep(100);
    c.send({ t: 'join', room: 'roles', name: '观众', role: 'observer' }); await sleep(100);
    const roster = last(a, 'roster')!;
    const members = roster.members as { name: string; role: string }[];
    expect(members.find((m) => m.name === '主持')?.role).toBe('host');
    expect(members.find((m) => m.name === '编辑')?.role).toBe('editor');
    expect(members.find((m) => m.name === '观众')?.role).toBe('observer');
    [a, b, c].forEach((p) => p.close());
  });

  it('观察者不能改配置', async () => {
    const a = await connect(), o = await connect();
    a.send({ t: 'join', room: 'obs', name: '主持' }); await sleep(80);
    o.send({ t: 'join', room: 'obs', name: '观众', role: 'observer' }); await sleep(80);
    o.send({ t: 'config', config: {} }); await sleep(80);
    expect(o.messages.some((m) => m.t === 'error' && /观察者/.test(String(m.text)))).toBe(true);
    [a, o].forEach((p) => p.close());
  });

  it('主控权需申请与批准，不能直接抢占', async () => {
    const a = await connect(), b = await connect();
    a.send({ t: 'join', room: 'claim', name: '主持' }); await sleep(80);
    b.send({ t: 'join', room: 'claim', name: '编辑' }); await sleep(80);
    b.send({ t: 'claim' }); await sleep(80);
    const request = a.messages.find((m) => m.t === 'claim-request');
    expect(request).toBeDefined();
    const before = last(a, 'roster')!.members as { name: string; id: number; isController: boolean }[];
    const editor = before.find((m) => m.name === '编辑');
    expect(editor?.isController).toBe(false);
    a.send({ t: 'claim-approve', to: request?.from ?? editor?.id }); await sleep(80);
    const after = last(a, 'roster')!.members as { name: string; isController: boolean }[];
    expect(after.find((m) => m.name === '编辑')?.isController).toBe(true);
    [a, b].forEach((p) => p.close());
  });

  it('房间快照让晚加入者立即恢复状态', async () => {
    const a = await connect();
    a.send({ t: 'join', room: 'snap', name: '主持' }); await sleep(80);
    a.send({ t: 'config', config: { schema: 'nbody-studio/v2', version: 2, dimensions: 2 } }); await sleep(80);
    const late = await connect();
    late.send({ t: 'join', room: 'snap', name: '迟到' }); await sleep(80);
    const snap = last(late, 'snapshot');
    expect(snap?.config).toBeDefined();
    [a, late].forEach((p) => p.close());
  });

  it('聊天消息中继并截断到 500 字', async () => {
    const a = await connect(), b = await connect();
    a.send({ t: 'join', room: 'chat', name: '主持' }); await sleep(80);
    b.send({ t: 'join', room: 'chat', name: '编辑' }); await sleep(80);
    b.send({ t: 'chat', text: 'x'.repeat(600) }); await sleep(80);
    const chat = last(a, 'chat');
    expect(chat?.text).toHaveLength(500);
    [a, b].forEach((p) => p.close());
  });
});
