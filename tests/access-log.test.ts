import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { recordAccess, ACCESS_LOG } from '../server/access-log.mjs';

describe('本地访问 IP 记录', () => {
  it('记录请求为 JSONL 一行，含服务/IP/方法/路径/状态', () => {
    const before = fs.existsSync(ACCESS_LOG) ? fs.readFileSync(ACCESS_LOG, 'utf8') : '';
    const req = {
      url: '/test-path?x=1',
      method: 'GET',
      headers: { accept: 'text/html', 'x-forwarded-for': '' },
      socket: { remoteAddress: '::ffff:192.168.1.7' },
    };
    const res = { statusCode: 200 };
    recordAccess(req, res, 'auth');
    const after = fs.readFileSync(ACCESS_LOG, 'utf8');
    const last = JSON.parse(after.slice(before.length).trim());
    expect(last.service).toBe('auth');
    expect(last.ip).toBe('192.168.1.7'); // ::ffff 前缀已归一
    expect(last.m).toBe('GET');
    expect(last.path).toBe('/test-path');
    expect(last.status).toBe(200);
  });

  it('IPv6 回环归一为 127.0.0.1', () => {
    const before = fs.readFileSync(ACCESS_LOG, 'utf8');
    recordAccess({ url: '/', method: 'GET', headers: {}, socket: { remoteAddress: '::1' } }, { statusCode: 200 }, 'dev');
    const after = fs.readFileSync(ACCESS_LOG, 'utf8');
    const last = JSON.parse(after.slice(before.length).trim());
    expect(last.ip).toBe('127.0.0.1');
  });
});
