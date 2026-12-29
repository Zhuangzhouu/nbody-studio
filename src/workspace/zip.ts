/**
 * 零依赖 ZIP 读写（STORE 方式，UTF-8 文件名）。
 * 用于 .nbs-project 项目包与 .nbs-plugin 插件包；带路径穿越/体积/CRC 防护。
 */

import { crc32 } from './hash';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const MAX_ENTRIES = 512;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_NAME_BYTES = 512;

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

function u16(view: DataView, off: number, v: number): void {
  view.setUint16(off, v, true);
}
function u32(view: DataView, off: number, v: number): void {
  view.setUint32(off, v, true);
}

/** 构造 ZIP 字节流。 */
export function createZip(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > MAX_ENTRIES) throw new Error(`ZIP 条目数 ${entries.length} 超过 ${MAX_ENTRIES} 上限`);
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  let total = 0;

  for (const e of entries) {
    const name = enc.encode(e.name);
    if (name.length === 0 || name.length > MAX_NAME_BYTES) throw new Error(`ZIP 条目名非法：${e.name}`);
    if (e.name.startsWith('/') || e.name.includes('\\') || e.name.split('/').includes('..')) {
      throw new Error(`ZIP 条目路径非法：${e.name}`);
    }
    total += e.data.length;
    if (total > MAX_TOTAL_BYTES) throw new Error(`ZIP 总大小超过 ${MAX_TOTAL_BYTES / 1024 / 1024} MB 上限`);

    const crc = crc32(e.data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    u32(lv, 0, 0x04034b50);
    u16(lv, 4, 20);
    u16(lv, 6, 0x0800); // UTF-8 文件名标志
    u16(lv, 8, 0); // STORE
    u16(lv, 10, 0);
    u16(lv, 12, 0);
    u32(lv, 14, crc);
    u32(lv, 18, e.data.length);
    u32(lv, 22, e.data.length);
    u16(lv, 26, name.length);
    u16(lv, 28, 0);
    lh.set(name, 30);
    local.push(lh, e.data);

    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    u32(cv, 0, 0x02014b50);
    u16(cv, 4, 20);
    u16(cv, 6, 20);
    u16(cv, 8, 0x0800);
    u16(cv, 10, 0);
    u16(cv, 12, 0);
    u16(cv, 14, 0);
    u32(cv, 16, crc);
    u32(cv, 20, e.data.length);
    u32(cv, 24, e.data.length);
    u16(cv, 28, name.length);
    u16(cv, 30, 0);
    u16(cv, 32, 0);
    u16(cv, 34, 0);
    u16(cv, 36, 0);
    u32(cv, 38, 0);
    u32(cv, 42, offset);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + e.data.length;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  u32(ev, 0, 0x06054b50);
  u16(ev, 4, 0);
  u16(ev, 6, 0);
  u16(ev, 8, entries.length);
  u16(ev, 10, entries.length);
  u32(ev, 12, cdSize);
  u32(ev, 16, offset);
  u16(ev, 20, 0);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let p = 0;
  for (const c of local) { out.set(c, p); p += c.length; }
  for (const c of central) { out.set(c, p); p += c.length; }
  out.set(eocd, p);
  return out;
}

/** 解析并校验 ZIP 字节流；任何损坏或越界均抛错。 */
export function readZip(data: Uint8Array): ZipEntry[] {
  if (data.length < 22) throw new Error('ZIP 数据过短，缺少中央目录结束记录');
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  const minStart = Math.max(0, data.length - 22 - 65535);
  for (let i = data.length - 22; i >= minStart; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 中央目录结束记录不存在（文件损坏）');
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count > MAX_ENTRIES) throw new Error(`ZIP 条目数 ${count} 超过 ${MAX_ENTRIES} 上限`);
  if (cdOffset + cdSize > eocd) throw new Error('ZIP 中央目录越界（文件损坏）');

  const entries: ZipEntry[] = [];
  let p = cdOffset;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || dv.getUint32(p, true) !== 0x02014b50) {
      throw new Error(`ZIP 第 ${i} 个中央目录记录损坏`);
    }
    const method = dv.getUint16(p + 10, true);
    const expectedCrc = dv.getUint32(p + 16, true);
    const compSize = dv.getUint32(p + 20, true);
    const uncompSize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    if (nameLen > MAX_NAME_BYTES || p + 46 + nameLen + extraLen + commentLen > data.length) {
      throw new Error(`ZIP 第 ${i} 个条目名称或附加字段越界`);
    }
    let name: string;
    try { name = dec.decode(data.subarray(p + 46, p + 46 + nameLen)); }
    catch { throw new Error(`ZIP 第 ${i} 个条目文件名不是合法 UTF-8`); }
    if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) {
      throw new Error(`ZIP 条目路径非法：${name}`);
    }
    if (method !== 0) throw new Error(`ZIP 条目 ${name} 使用了不支持的压缩方式 ${method}（仅支持 STORE）`);
    total += uncompSize;
    if (total > MAX_TOTAL_BYTES) throw new Error(`ZIP 解压后总大小超过 ${MAX_TOTAL_BYTES / 1024 / 1024} MB 上限`);

    if (localOff + 30 > data.length || dv.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error(`ZIP 条目 ${name} 本地头损坏`);
    }
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const end = start + compSize;
    if (end > data.length || compSize !== uncompSize) {
      throw new Error(`ZIP 条目 ${name} 数据长度不匹配`);
    }
    const body = data.slice(start, end);
    if (crc32(body) !== expectedCrc) throw new Error(`ZIP 条目 ${name} CRC32 校验失败`);
    entries.push({ name, data: body });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function zipTextEntry(name: string, text: string): ZipEntry {
  return { name, data: enc.encode(text) };
}
