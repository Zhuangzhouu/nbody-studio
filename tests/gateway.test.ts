import { afterEach, describe, expect, it, vi } from 'vitest';
import { route } from '../server/gateway.mjs';
import { gatewayHttpUrl, gatewayWsUrl, isGatewayOrigin } from '../src/net/same-origin';
import { defaultAuthUrl } from '../src/net/auth';
import { defaultRelayUrl } from '../src/net/collab';
import { defaultCollab2RelayUrl } from '../src/net/collab2';
import { defaultGalleryApiUrl } from '../src/gallery/client';
import { defaultDbApiUrl } from '../src/db/client';

afterEach(() => { vi.unstubAllGlobals(); });

describe('同源网关与客户端路径切换', () => {
  it('按前缀路由到对应本地服务并剥离前缀', () => {
    expect(route('/api/collab2/rooms')).toEqual({ port: 3002, service: 'collab2', path: '/rooms' });
    expect(route('/api/gallery/scenes')).toEqual({ port: 3201, service: 'gallery', path: '/scenes' });
    expect(route('/api/db/api/status')).toEqual({ port: 3301, service: 'db', path: '/api/status' });
    expect(route('/api/auth/login')).toEqual({ port: 3101, service: 'auth', path: '/login' });
    expect(route('/api/collab/room')).toEqual({ port: 3001, service: 'collab', path: '/room' });
    expect(route('/assets/index.js')).toEqual({ port: 5173, service: 'dev', path: '/assets/index.js' });
    expect(route('/api/collab2')).toEqual({ port: 3002, service: 'collab2', path: '/' });
  });

  it('检测到网关 meta 时所有客户端切换为同源相对路径', () => {
    vi.stubGlobal('location', {
      origin: 'https://abc.lhr.life', host: 'abc.lhr.life', hostname: 'abc.lhr.life', protocol: 'https:', search: '',
    });
    vi.stubGlobal('document', {
      querySelector: (sel: string) => sel === 'meta[name="nbody-gateway"]' ? { getAttribute: () => '1' } : null,
    });
    expect(isGatewayOrigin()).toBe(true);
    expect(gatewayHttpUrl('/api/db')).toBe('https://abc.lhr.life/api/db');
    expect(gatewayWsUrl('/api/collab2')).toBe('wss://abc.lhr.life/api/collab2');
    expect(defaultAuthUrl()).toBe('https://abc.lhr.life/api/auth');
    expect(defaultRelayUrl()).toBe('wss://abc.lhr.life/api/collab');
    expect(defaultCollab2RelayUrl()).toBe('wss://abc.lhr.life/api/collab2');
    expect(defaultGalleryApiUrl()).toBe('https://abc.lhr.life/api/gallery');
    expect(defaultDbApiUrl()).toBe('https://abc.lhr.life/api/db');
  });

  it('非网关页面保持原有本机端口与显式覆盖参数', () => {
    vi.stubGlobal('location', {
      origin: 'http://localhost:5173', host: 'localhost:5173', hostname: 'localhost', protocol: 'http:', search: '',
    });
    vi.stubGlobal('document', { querySelector: () => null });
    expect(isGatewayOrigin()).toBe(false);
    expect(gatewayHttpUrl('/api/db')).toBeNull();
    expect(defaultAuthUrl()).toBe('http://localhost:3101');
    expect(defaultRelayUrl()).toBe('ws://localhost:3001');
    expect(defaultCollab2RelayUrl()).toBe('ws://localhost:3002');
    expect(defaultGalleryApiUrl()).toBe('http://localhost:3201');
    expect(defaultDbApiUrl()).toBe('http://127.0.0.1:3301');

    vi.stubGlobal('location', {
      origin: 'https://zhuangzhouu.github.io', host: 'zhuangzhouu.github.io',
      hostname: 'zhuangzhouu.github.io', protocol: 'https:', search: '?relay2=wss://relay.example',
    });
    expect(defaultCollab2RelayUrl()).toBe('wss://relay.example');
  });
});
