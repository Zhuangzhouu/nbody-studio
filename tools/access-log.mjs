/**
 * 查看本地访问 IP 记录（命令行，非网站）。
 *
 * 用法：
 *   node tools/access-log.mjs          默认显示最近 20 条
 *   node tools/access-log.mjs 50       显示最近 50 条
 *   node tools/access-log.mjs --summary 按 IP 聚合统计
 *   node tools/access-log.mjs --clear   清空日志
 */
import fs from 'node:fs';
import { ACCESS_LOG } from '../server/access-log.mjs';

const args = process.argv.slice(2);

function readAll() {
  if (!fs.existsSync(ACCESS_LOG)) return [];
  return fs.readFileSync(ACCESS_LOG, 'utf8').split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
}

if (args.includes('--clear')) {
  try { fs.writeFileSync(ACCESS_LOG, ''); console.log('已清空访问日志'); }
  catch (e) { console.error('清空失败:', e.message); }
  process.exit(0);
}

const all = readAll();
if (!all.length) { console.log('暂无访问记录'); process.exit(0); }

if (args.includes('--summary')) {
  const byIp = new Map();
  for (const e of all) {
    const s = byIp.get(e.ip) || { count: 0, services: new Set(), first: e.t, last: e.t };
    s.count++; s.services.add(e.service); s.last = e.t;
    byIp.set(e.ip, s);
  }
  console.log(`共 ${all.length} 条访问 · ${byIp.size} 个 IP\n`);
  console.log('IP'.padEnd(20), '次数'.padStart(6), '服务'.padEnd(24), '最近访问');
  for (const [ip, s] of [...byIp].sort((a, b) => b[1].count - a[1].count)) {
    console.log(ip.padEnd(20), String(s.count).padStart(6), [...s.services].join(',').padEnd(24), s.last);
  }
} else {
  const n = Number(args[0]) || 20;
  const rows = all.slice(-n);
  console.log(`最近 ${rows.length} 条（共 ${all.length} 条）\n`);
  console.log('时间'.padEnd(25), '服务'.padEnd(9), 'IP'.padEnd(18), '方法'.padEnd(5), '状态'.padEnd(5), '路径');
  for (const e of rows) {
    console.log(
      e.t.padEnd(25),
      e.service.padEnd(9),
      e.ip.padEnd(18),
      String(e.m).padEnd(5),
      String(e.status).padEnd(5),
      e.path,
    );
  }
}
