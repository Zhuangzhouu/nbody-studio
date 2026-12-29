/**
 * 六、插件包格式 .nbs-plugin（零依赖 ZIP STORE）。
 * 必含 manifest.json、plugin.js/mjs、README、permissions.json、checksum.json；signature 可选。
 */

import { hashObject } from '../workspace/hash';
import { createZip, readZip, type ZipEntry } from '../workspace/zip';
import { validateManifest } from './permissions';
import type { PluginManifest } from './types';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export interface PluginPackage {
  manifest: PluginManifest;
  code: string;
  readme: string;
  permissions: unknown;
  checksum: Record<string, string>;
  signature?: string;
}

function entry(name: string, text: string): ZipEntry {
  return { name, data: enc.encode(text) };
}

/** 构造插件包字节流，自动计算文件清单 SHA-256 校验和。 */
export async function createPluginPackage(manifest: PluginManifest, code: string, readme = ''): Promise<Uint8Array> {
  const check = validateManifest(manifest);
  if (!check.ok) throw new Error(`插件清单无效：${check.errors.join('；')}`);
  const files: Record<string, string> = {
    'manifest.json': JSON.stringify(manifest, null, 2),
    [manifest.entry]: code,
    'permissions.json': JSON.stringify({ permissions: manifest.permissions, capabilities: manifest.capabilities }, null, 2),
    'README.md': readme || `# ${manifest.name}\n\n${manifest.description}\n`,
  };
  const checksum: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) checksum[name] = await hashObject(text);
  files['checksum.json'] = JSON.stringify(checksum, null, 2);
  return createZip(Object.entries(files).map(([name, text]) => entry(name, text)));
}

/** 读取并校验插件包：清单、必需文件、权限声明、逐文件哈希与可选签名。 */
export async function readPluginPackage(data: Uint8Array, verifySignature?: (pkg: PluginPackage) => boolean): Promise<PluginPackage> {
  const entries = readZip(data);
  const files = new Map<string, string>();
  for (const e of entries) {
    if (e.name.includes('\\') || e.name.split('/').includes('..')) throw new Error(`插件包路径非法：${e.name}`);
    files.set(e.name, dec.decode(e.data));
  }
  const manifestText = files.get('manifest.json');
  if (!manifestText) throw new Error('插件包缺少 manifest.json');
  let rawManifest: unknown;
  try { rawManifest = JSON.parse(manifestText); }
  catch { throw new Error('manifest.json 不是合法 JSON'); }
  const check = validateManifest(rawManifest);
  if (!check.ok || !check.manifest) throw new Error(`插件清单无效：${check.errors.join('；')}`);
  const manifest = check.manifest;
  const code = files.get(manifest.entry);
  if (code === undefined) throw new Error(`插件包缺少入口文件 ${manifest.entry}`);
  const readme = files.get('README.md') ?? '';
  const permissionsText = files.get('permissions.json');
  const checksumText = files.get('checksum.json');
  if (!permissionsText || !checksumText) throw new Error('插件包缺少 permissions.json 或 checksum.json');
  let permissions: unknown;
  let checksum: Record<string, string>;
  try {
    permissions = JSON.parse(permissionsText);
    checksum = JSON.parse(checksumText) as Record<string, string>;
  } catch { throw new Error('权限或校验和文件不是合法 JSON'); }
  if (typeof checksum !== 'object' || checksum === null || Array.isArray(checksum)) {
    throw new Error('checksum.json 格式无效');
  }
  for (const [name, expected] of Object.entries(checksum)) {
    if (name === 'checksum.json') continue;
    const content = files.get(name);
    if (content === undefined) throw new Error(`插件包缺少受校验文件：${name}`);
    if (await hashObject(content) !== expected) throw new Error(`插件包文件校验失败：${name}`);
  }
  const declared = (permissions as { permissions?: unknown })?.permissions;
  if (JSON.stringify(declared) !== JSON.stringify(manifest.permissions)) {
    throw new Error('permissions.json 与 manifest.json 权限声明不一致');
  }
  const pkg: PluginPackage = { manifest, code, readme, permissions, checksum, signature: manifest.signature };
  if (verifySignature && !verifySignature(pkg)) throw new Error('插件包签名校验失败');
  return pkg;
}
