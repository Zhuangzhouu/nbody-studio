/**
 * 同源网关探测：经 server/gateway.mjs 访问的页面会被注入
 * <meta name="nbody-gateway" content="1">，此时后端走同源 /api/* 相对路径，
 * 避免 HTTPS 隧道下的 Mixed Content / Private Network Access 拦截。
 */

export function isGatewayOrigin(): boolean {
  if (typeof document === 'undefined' || typeof location === 'undefined') return false;
  return document.querySelector('meta[name="nbody-gateway"]')?.getAttribute('content') === '1';
}

export function gatewayHttpUrl(prefix: string): string | null {
  return isGatewayOrigin() ? `${location.origin}${prefix}` : null;
}

export function gatewayWsUrl(prefix: string): string | null {
  if (!isGatewayOrigin()) return null;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${prefix}`;
}
