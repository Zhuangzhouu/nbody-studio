import { describe, expect, it } from 'vitest';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  ACTIONS, ROLES, can, canonicalJson, createCollab2Manager, hashState,
} from '../server/collab2-core.mjs';
import { installDomStub } from './helpers/dom-stub';

/** 读取房间对象（JS 核心以 plain object 返回，测试中以结构化视图断言）。 */
function roomView(m: ReturnType<typeof createCollab2Manager>, id: string): Record<string, unknown> {
  return m.rooms.get(id) as unknown as Record<string, unknown>;
}

function opLog(room: Record<string, unknown>): Array<{ seq: number; type: string; hash: string; payload: unknown }> {
  return room.opLog as Array<{ seq: number; type: string; hash: string; payload: unknown }>;
}

function encodeClientFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = Buffer.from([0x11, 0x22, 0x33, 0x44]);
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
  let header: Buffer;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, mask, masked]);
}

function decodeServerFrames(buf: Buffer): string[] {
  const out: string[] = [];
  let pos = 0;
  while (buf.length - pos >= 2) {
    const len0 = buf[pos + 1] & 0x7f;
    let len = len0;
    let off = 2;
    if (len0 === 126) { if (buf.length - pos < 4) break; len = buf.readUInt16BE(pos + 2); off = 4; }
    else if (len0 === 127) { if (buf.length - pos < 10) break; len = Number(buf.readBigUInt64BE(pos + 2)); off = 10; }
    if (buf.length - pos < off + len) break;
    out.push(buf.subarray(pos + off, pos + off + len).toString('utf8'));
    pos += off + len;
  }
  return out;
}

describe('协作 2.0 权威房间核心', () => {
  it('规范化 JSON 与 SHA-256 状态哈希稳定且键序无关', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe('{"a":[2,{"c":3,"d":4}],"b":1}');
    const h1 = hashState({ config: { a: 1, b: 2 }, run: { playing: true, speed: 1 } });
    const h2 = hashState({ run: { speed: 1, playing: true }, config: { b: 2, a: 1 } });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(hashState({ config: { a: 2 } })).not.toBe(h1);
  });

  it('5 类角色权限矩阵严格隔离', () => {
    expect(ROLES).toEqual(['owner', 'controller', 'editor', 'observer', 'reviewer']);
    expect(can('owner', 'owner:transfer')).toBe(true);
    expect(can('owner', 'run:control')).toBe(true);
    expect(can('controller', 'run:control')).toBe(true);
    expect(can('controller', 'config:edit')).toBe(false);
    expect(can('editor', 'config:edit')).toBe(true);
    expect(can('editor', 'body:edit')).toBe(true);
    expect(can('editor', 'claim:approve')).toBe(false);
    expect(can('reviewer', 'annotation:add')).toBe(true);
    expect(can('reviewer', 'config:edit')).toBe(false);
    expect(can('observer', 'chat:send')).toBe(false);
    for (const action of ACTIONS) expect(can('observer', action)).toBe(false);
  });

  it('首个加入者成为 Owner，令牌可恢复断线会话，密码与房间锁定生效', () => {
    const m = createCollab2Manager();
    const first = m.join('lab', { name: 'Alice', role: 'observer', password: 'secret' });
    expect(first.role).toBe('owner');
    expect(first.resumed).toBe(false);
    expect(() => m.join('lab', { name: 'Bob', password: 'wrong' })).toThrow(/房间密码错误/);

    const bob = m.join('lab', { name: 'Bob', role: 'reviewer', password: 'secret' });
    expect(bob.role).toBe('reviewer');
    m.setLock('lab', first.clientId, true);
    expect(() => m.join('lab', { name: 'Eve', password: 'secret' })).toThrow(/房间已锁定/);
    const resumed = m.join('lab', { name: 'Alice', token: first.token, password: 'secret' });
    expect(resumed.resumed).toBe(true);
    expect(resumed.clientId).toBe(first.clientId);
    expect(roomView(m, 'lab').locked).toBe(true);
    expect(() => m.applyOp('lab', bob.clientId, { type: 'config', payload: { x: 1 } })).toThrow(/房间已锁定/);
    m.setLock('lab', first.clientId, false);
    expect(() => m.applyOp('lab', bob.clientId, { type: 'config', payload: { x: 1 } })).toThrow(/无权限/);
  });

  it('增量操作写入哈希链操作日志，状态哈希随权威状态变化', () => {
    const m = createCollab2Manager();
    const owner = m.join('lab', { name: 'Owner', config: { v: 1 } });
    const h0 = roomView(m, 'lab').stateHash as string;
    const e1 = m.applyOp('lab', owner.clientId, { type: 'config', payload: { v: 2 } });
    const e2 = m.applyOp('lab', owner.clientId, { type: 'body', payload: { op: 'add', id: 'b1' } });
    const log = opLog(roomView(m, 'lab'));
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log.at(-2)?.seq).toBe(e1.seq);
    expect(log.at(-1)?.seq).toBe(e2.seq);
    const { hash, ...lastWithoutHash } = log.at(-1)!;
    expect(hash).toBe(hashState({ prev: log.at(-2)?.hash, entry: lastWithoutHash }));
    expect(roomView(m, 'lab').stateHash).not.toBe(h0);
    expect((roomView(m, 'lab').bodyOps as unknown[]).length).toBe(1);
    const snap = m.snapshot('lab', owner.clientId);
    expect(snap.opLog).toBeDefined();
    expect(snap.bodyOps).toEqual([{ op: 'add', id: 'b1' }]);
  });

  it('状态哈希校验返回冲突、权威检查点与最近操作日志', () => {
    const m = createCollab2Manager();
    const owner = m.join('lab', { name: 'Owner', config: { seed: 1 } });
    const room = roomView(m, 'lab');
    const authority = room.stateHash as string;
    expect(m.verifyState('lab', owner.clientId, authority).match).toBe(true);
    m.control('lab', owner.clientId, { playing: true, speed: 2, step: 10 });
    m.uploadCheckpoint('lab', owner.clientId, { step: 10, simTime: 1.5, stateHash: 'cp-hash', data: { step: 10 } });
    const mismatch = m.verifyState('lab', owner.clientId, authority);
    expect(mismatch.match).toBe(false);
    expect(mismatch.authorityHash).toBe(room.stateHash);
    expect(mismatch.opLogSince.length).toBeGreaterThan(0);
    expect(mismatch.checkpoint?.stateHash).toBe('cp-hash');
    expect(mismatch.checkpoint?.data).toEqual({ step: 10 });
  });

  it('主控申请、批准/拒绝与所有权转让', () => {
    const m = createCollab2Manager();
    const owner = m.join('lab', { name: 'Owner' });
    const ed = m.join('lab', { name: 'Editor', role: 'editor' });
    const obs = m.join('lab', { name: 'Observer', role: 'observer' });
    expect(() => m.claimControl('lab', obs.clientId)).toThrow(/不能申请主控权/);
    m.claimControl('lab', ed.clientId);
    m.approveClaim('lab', owner.clientId, ed.clientId, false);
    expect(roomView(m, 'lab').controllerId).toBe(owner.clientId);
    m.claimControl('lab', ed.clientId);
    m.approveClaim('lab', owner.clientId, ed.clientId, true);
    expect(roomView(m, 'lab').controllerId).toBe(ed.clientId);
    expect(() => m.control('lab', obs.clientId, { playing: true })).toThrow(/无权限/);
    m.control('lab', ed.clientId, { playing: true, speed: 4, step: 3 });
    expect((roomView(m, 'lab').run as Record<string, unknown>)).toMatchObject({ playing: true, speed: 4, step: 3 });
    m.transferOwner('lab', owner.clientId, ed.clientId);
    expect(roomView(m, 'lab').ownerId).toBe(ed.clientId);
    expect(m.snapshot('lab', owner.clientId).role).toBe('editor');
  });

  it('消息频率与消息大小限制均明确报错', () => {
    const m = createCollab2Manager({ maxMessagesPerSec: 3, maxMessageBytes: 100 });
    const owner = m.join('lab', { name: 'Owner' });
    expect(() => m.chat('lab', owner.clientId, 'a')).not.toThrow();
    expect(() => m.chat('lab', owner.clientId, 'b')).not.toThrow();
    expect(() => m.chat('lab', owner.clientId, 'c')).not.toThrow();
    expect(() => m.chat('lab', owner.clientId, 'd')).toThrow(/频率超限/);
    expect(() => m.applyOp('lab', owner.clientId, { type: 'config', payload: { x: 1 }, bytes: 101 })).toThrow(/超过/);
  });

  it('聊天、时间点批注、共享光标/相机、共享任务与会话导出', () => {
    const m = createCollab2Manager();
    const owner = m.join('lab', { name: 'Owner' });
    const chat = m.chat('lab', owner.clientId, '开始实验');
    expect(chat.text).toBe('开始实验');
    const ann = m.annotate('lab', owner.clientId, { text: '注意逃逸', time: 12.5 });
    expect(ann.time).toBe(12.5);
    expect(() => m.annotate('lab', owner.clientId, { text: '坏时间点', time: -1 })).toThrow(/时间点无效/);
    const pr = m.presence('lab', owner.clientId, { cursor: { x: 1, y: 2 }, camera: { cx: 3, cy: 4, zoom: 2 } });
    expect(pr.cursor).toEqual({ x: 1, y: 2 });
    expect(roomView(m, 'lab').camera).toEqual({ cx: 3, cy: 4, zoom: 2 });
    expect(() => m.presence('lab', owner.clientId, { camera: { cx: 0, cy: 0, zoom: -1 } })).toThrow(/相机参数无效/);
    const task = m.shareTask('lab', owner.clientId, { title: '参数扫描', design: { x: 1 } });
    expect(task.title).toBe('参数扫描');
    const exported = m.exportSession('lab', owner.clientId);
    expect(exported.schema).toBe('nbody-studio/collab2-session/v1');
    expect((exported.summary as Record<string, unknown>).chatCount).toBe(1);
    expect((exported.summary as Record<string, unknown>).annotationCount).toBe(1);
    expect((exported.summary as Record<string, unknown>).taskCount).toBe(1);
    expect(exported.opLog).toBeDefined();
  });

  it('房间过期清理与 Owner 离开交接', () => {
    const m = createCollab2Manager({ roomTtlMs: 10 });
    const owner = m.join('short', { name: 'Owner' });
    const other = m.join('short', { name: 'Other', role: 'editor' });
    expect(m.cleanupExpired(Date.now() + 100)).toBe(1);
    expect(() => m.snapshot('short', owner.clientId)).toThrow(/不存在/);

    const m2 = createCollab2Manager();
    const o = m2.join('handover', { name: 'Owner' });
    const e = m2.join('handover', { name: 'Editor', role: 'editor' });
    m2.leave('handover', o.clientId);
    expect(roomView(m2, 'handover').ownerId).toBe(e.clientId);
  });
});

describe('协作 2.0 WebSocket 权威服务（端到端）', () => {
  it('健康检查、加入房间并广播权威快照，操作日志哈希链完整', async () => {
    const port = 3302;
    const child = spawn(process.execPath, ['server/collab2.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, COLLAB2_PORT: String(port), COLLAB2_HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    try {
      let healthy = false;
      for (let i = 0; i < 40; i++) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/health`);
          if (res.ok) { const j = await res.json() as { ok: boolean }; healthy = j.ok === true; break; }
        } catch { /* 尚未启动 */ }
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(healthy).toBe(true);

      const key = 'dGhlIHNhbXBsZSBub25jZQ==';
      const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      const frames = await new Promise<string[]>((resolve, reject) => {
        const sock = net.connect(port, '127.0.0.1', () => {
          sock.write(
            'GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
          );
        });
        let buf = Buffer.alloc(0);
        let upgraded = false;
        const timer = setTimeout(() => { sock.destroy(); reject(new Error('WebSocket 超时')); }, 3000);
        sock.on('data', (chunk: Buffer) => {
          buf = Buffer.concat([buf, chunk]);
          if (!upgraded) {
            const idx = buf.indexOf('\r\n\r\n');
            if (idx < 0) return;
            const head = buf.subarray(0, idx).toString('utf8');
            expect(head).toContain(accept);
            upgraded = true;
            buf = buf.subarray(idx + 4);
            sock.write(encodeClientFrame(JSON.stringify({ t: 'join', room: 'e2e', name: 'Tester', role: 'owner' })));
          }
          const msgs = decodeServerFrames(buf);
          if (msgs.length >= 2) {
            clearTimeout(timer);
            sock.destroy();
            resolve(msgs);
          }
        });
        sock.on('error', reject);
      });
      const parsed = frames.map((f) => JSON.parse(f) as Record<string, unknown>);
      expect(parsed.some((m) => m.t === 'joined' && m.role === 'owner')).toBe(true);
      expect(parsed.some((m) => m.t === 'snapshot' && typeof m.stateHash === 'string')).toBe(true);
    } finally {
      child.kill();
    }
  }, 10_000);
});

describe('协作 2.0 UI 入口', () => {
  it('模块启动器包含协作 2.0 入口，app.ts 已接入 Collab2Panel', () => {
    const launcher = readFileSync(new URL('../src/ui/module-launcher.ts', import.meta.url), 'utf8');
    expect(launcher).toContain("id: 'collab2'");
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("import('./collab2-panel')");
    expect(app).toContain('hashObject');
    const panel = readFileSync(new URL('../src/ui/collab2-panel.ts', import.meta.url), 'utf8');
    expect(panel).toContain('startHashVerification');
  });

  it('Collab2Panel 在 DOM 桩中渲染连接栏、同步状态和 5 个功能标签', async () => {
    const dom = installDomStub();
    const { Collab2Panel } = await import('../src/ui/collab2-panel');
    const panel = new Collab2Panel({
      getConfig: () => ({ seed: 1 }),
      applyConfig: () => undefined,
      applyRun: () => undefined,
      localStateHash: async () => 'a'.repeat(64),
      captureCheckpoint: async () => ({ step: 1, simTime: 0, stateHash: 'b'.repeat(64) }),
      restoreCheckpoint: () => undefined,
      seekTime: () => undefined,
      toast: () => undefined,
    });
    panel.show();
    const overlay = dom.byId('wb-collab2');
    expect(overlay).not.toBeNull();
    const tabs = overlay?.querySelectorAll('.wb-tabs')[0]?.querySelectorAll('button') ?? [];
    expect(tabs).toHaveLength(5);
    expect(overlay?.querySelectorAll('.wb-section-title').length).toBeGreaterThan(2);
  });
});
