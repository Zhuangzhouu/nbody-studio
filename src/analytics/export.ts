/**
 * 三、分析导出：CSV、JSON、可复现分析脚本、批量报告与 PDF（JPEG 画布嵌入，支持中文）。
 */

import type { AnalysisEvent } from './events';
import type { AnalysisRun, DataSeries, Statistics } from './series';

export function seriesToCSV(series: readonly DataSeries[]): string {
  const lines = ['series_id,label,run_id,kind,time,y'];
  for (const s of series) {
    for (const p of s.points) {
      lines.push([s.id, s.label, s.runId, s.kind, p.x, p.y]
        .map((v) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v))).join(','));
    }
  }
  return lines.join('\n');
}

export function eventsToCSV(events: readonly AnalysisEvent[]): string {
  return ['id,run_id,time,step,kind,body_id,text',
    ...events.map((e) => [e.id, e.runId, e.time, e.step, e.kind, e.bodyId ?? '', e.text]
      .map((v) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v))).join(','))].join('\n');
}

export function analysisToJSON(runs: readonly AnalysisRun[], series: readonly DataSeries[], events: readonly AnalysisEvent[], stats: Record<string, Statistics>): string {
  return JSON.stringify({ schema: 'nbody-studio/analysis/v1', exportedAt: new Date().toISOString(), runs, series, events, stats }, null, 2);
}

/** 生成可复现分析脚本（纯本地执行，不依赖外部服务）。 */
export function reproducibleScript(runs: readonly AnalysisRun[], kinds: readonly string[]): string {
  const data = runs.map((r) => ({ id: r.id, manifest: r.manifest, metrics: r.metrics.slice(0, 2000) }));
  return [
    '// N-Body Studio 可复现分析脚本（Node.js / ESM）',
    '// 使用方式：保存为 analyze.mjs 后执行 node analyze.mjs',
    `export const runs = ${JSON.stringify(data, null, 2)};`,
    `export const seriesKinds = ${JSON.stringify([...kinds])};`,
    'export function summary(values) {',
    '  const s = [...values].filter(Number.isFinite).sort((a,b) => a-b);',
    '  if (!s.length) return null;',
    '  const mean = s.reduce((a,b) => a+b, 0) / s.length;',
    '  return { count: s.length, mean, min: s[0], max: s.at(-1), median: s[Math.floor(s.length/2)] };',
    '}',
    'for (const run of runs) {',
    '  const total = run.metrics.map(m => m.total);',
    '  console.log(run.id, "runs:", total.length, "energy:", summary(total));',
    '}',
  ].join('\n');
}

export function analysisReport(runs: readonly AnalysisRun[], stats: Record<string, Statistics>, events: readonly AnalysisEvent[]): string {
  const lines = [
    '# 分析工作室报告',
    '',
    `- 运行数：${runs.length}`,
    `- 事件数：${events.length}`,
    '',
    '## 统计摘要',
    ...Object.entries(stats).map(([k, s]) => `- ${k}: 均值 ${fmt(s.mean)}, 标准差 ${fmt(s.std)}, 中位数 ${fmt(s.median)}, 范围 [${fmt(s.min)}, ${fmt(s.max)}], Q1/Q3 ${fmt(s.q1)} / ${fmt(s.q3)}`),
    '',
    '## 事件',
    ...events.slice(0, 50).map((e) => `- t=${fmt(e.time)} [${e.kind}] ${e.text}`),
  ];
  return lines.join('\n');
}

function fmt(v: number): string {
  return Number.isFinite(v) ? (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(2) : v.toFixed(4)) : '—';
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** 将浏览器画布的 JPEG 字节封装为单页 A4 PDF（支持任意中文渲染）。 */
export function canvasToPdf(jpeg: Uint8Array, imgW: number, imgH: number): Uint8Array {
  if (imgW <= 0 || imgH <= 0 || !jpeg.length) throw new Error('PDF 画布数据无效');
  const enc = new TextEncoder();
  const pageW = 595, pageH = 842;
  const margin = 30;
  const scale = Math.min((pageW - margin * 2) / imgW, (pageH - margin * 2) / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;
  const content = enc.encode(`q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`);
  const objects: Uint8Array[] = [
    enc.encode('<< /Type /Catalog /Pages 2 0 R >>'),
    enc.encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    enc.encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    concatBytes(enc.encode(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, enc.encode('\nendstream')),
    concatBytes(enc.encode(`<< /Length ${content.length} >>\nstream\n`), content, enc.encode('endstream')),
  ];
  const out: Uint8Array[] = [enc.encode('%PDF-1.4\n')];
  const offsets: number[] = [];
  let pos = out[0].length;
  objects.forEach((obj, i) => {
    offsets.push(pos);
    const head = enc.encode(`${i + 1} 0 obj\n`);
    const tail = enc.encode('\nendobj\n');
    out.push(head, obj, tail);
    pos += head.length + obj.length + tail.length;
  });
  const xrefOff = pos;
  const xref = [`xref\n0 ${objects.length + 1}`, '0000000000 65535 f '];
  for (const off of offsets) xref.push(`${String(off).padStart(10, '0')} 00000 n `);
  xref.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`);
  out.push(enc.encode(xref.join('\n')));
  return concatBytes(...out);
}

/** 从 dataURL 解析 JPEG 字节。 */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  if (idx < 0 || !dataUrl.startsWith('data:image/jpeg')) throw new Error('仅支持 JPEG dataURL 生成 PDF');
  const bin = atob(dataUrl.slice(idx + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
