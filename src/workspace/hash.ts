/**
 * 可复现哈希工具：规范化 JSON + SHA-256。
 * 使用 Web Crypto（浏览器与 Node 22 均内置），不引入运行时依赖。
 */

/** 递归按键排序，保证属性插入顺序不影响哈希。 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
}

/** SHA-256 十六进制摘要。 */
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前环境缺少 Web Crypto SHA-256，无法计算可复现哈希');
  }
  const buf = await subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 对任意可序列化对象计算确定性哈希。 */
export async function hashObject(value: unknown): Promise<string> {
  return sha256Hex(canonicalize(value));
}

/** CRC32（ZIP 条目校验）。 */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
