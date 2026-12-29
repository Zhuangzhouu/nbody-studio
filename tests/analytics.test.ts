import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { MetricsSample } from '../src/core/types';
import {
  renderEventTimeline, renderLineChart, renderPhaseChart, renderRelativeOrbitChart,
  renderScatterChart, renderTrajectoryChart,
} from '../src/analytics/charts';
import { classifyStellarEvent, makeAnnotation, mergeEvents, type AnalysisEvent } from '../src/analytics/events';
import { analysisReport, analysisToJSON, canvasToPdf, reproducibleScript, seriesToCSV } from '../src/analytics/export';
import { compareRuns, computeStatistics, downsample, extractSeries, type AnalysisRun } from '../src/analytics/series';

const metrics: MetricsSample[] = Array.from({ length: 12 }, (_, i) => ({
  step: i, time: i * 0.1, kinetic: 0.5 + i * 0.01, potential: -1 - i * 0.01,
  total: -0.5, angularMomentum: 0.8, momentum: 0, drift: Math.sin(i) * 0.01,
  virial: 1, escapeCount: 0, comSpeed: 0, dtEff: 0.01,
}));

const run: AnalysisRun = {
  id: 'r1', label: '运行 1', manifest: null, metrics,
  frames: Array.from({ length: 5 }, (_, i) => ({
    time: i * 0.1, step: i,
    bodies: [
      { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 10 },
      { x: 2 + i * 0.1, y: 0, z: 0, vx: 0, vy: 2.2, vz: 0, mass: 0.01 },
    ],
  })),
};

describe('分析工作室 · 时间序列与统计', () => {
  it('统计摘要含均值/方差/标准差/中位数/极值/分位数', () => {
    const s = computeStatistics([1, 2, 3, 4, 5]);
    expect(s.mean).toBe(3);
    expect(s.variance).toBe(2);
    expect(s.std).toBeCloseTo(Math.sqrt(2), 8);
    expect(s.median).toBe(3);
    expect(s.min).toBe(1);
    expect(s.max).toBe(5);
    expect(s.q1).toBe(2);
    expect(s.q3).toBe(4);
    expect(computeStatistics([]).count).toBe(0);
  });

  it('提取能量/动能/势能/角动量/漂移与逐体系列', () => {
    expect(extractSeries(run, 'totalEnergy').points).toHaveLength(12);
    expect(extractSeries(run, 'kinetic').points[11].y).toBeCloseTo(0.61, 8);
    expect(extractSeries(run, 'potential').points[0].y).toBe(-1);
    expect(extractSeries(run, 'angularMomentum').points[0].y).toBe(0.8);
    expect(extractSeries(run, 'energyDrift').points).toHaveLength(12);
    expect(extractSeries(run, 'bodyDistance', 1).points[0].y).toBe(2);
    expect(extractSeries(run, 'bodySpeed', 1).points[0].y).toBeCloseTo(2.2, 8);
    expect(extractSeries(run, 'bodyAcceleration', 1).points[0].y).toBeCloseTo(10 / 4, 8);
    expect(extractSeries(run, 'bodyMass', 1).points[0].y).toBe(0.01);
    expect(compareRuns([run, { ...run, id: 'r2', label: '运行 2' }], 'totalEnergy')).toHaveLength(2);
  });

  it('大数据降采样保留数据量上限与极值', () => {
    const pts = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: Math.sin(i) }));
    const out = downsample(pts, 200);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(Math.max(...out.map((p) => p.y))).toBeGreaterThan(0.99);
  });
});

describe('分析工作室 · 图表与联动数据', () => {
  it('生成折线/相位/相对轨道/轨迹/散点/时间轴 SVG', () => {
    const s = extractSeries(run, 'totalEnergy');
    const line = renderLineChart([s], { title: '能量曲线', timeRange: [0, 1.1] });
    expect(line).toContain('<svg');
    expect(line).toContain('data-time=');
    expect(line).toContain('能量曲线');
    expect(renderLineChart([s], { hidden: new Set([s.id]) })).not.toContain('data-series=');
    expect(renderPhaseChart(extractSeries(run, 'bodyPosition', 1), extractSeries(run, 'bodyVelocity', 1))).toContain('<svg');
    expect(renderRelativeOrbitChart([{ x: 1, y: 2 }])).toContain('<svg');
    expect(renderTrajectoryChart([{ body: 1, points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }])).toContain('data-body="1"');
    expect(renderScatterChart([{ x: 1, y: 2 }])).toContain('<svg');
    const events: AnalysisEvent[] = [
      { id: 'e1', runId: 'r1', time: 0.5, step: 5, kind: 'collision', text: '碰撞' },
      { id: 'e2', runId: 'r1', time: 0.8, step: 8, kind: 'annotation', text: '标注' },
    ];
    const tl = renderEventTimeline(events, [0, 1.1]);
    expect(tl).toContain('data-event="e1"');
    expect(tl).toContain('data-time="0.8"');
  });

  it('事件分类、合并与用户标注', () => {
    expect(classifyStellarEvent('II 型超新星 → 中子星')).toBe('supernova');
    expect(classifyStellarEvent('形成黑洞')).toBe('remnant');
    expect(classifyStellarEvent('主序 → 红巨星')).toBe('stellar');
    const e = makeAnnotation('r1', 1.23, 12, '  关键时刻  ');
    expect(e.kind).toBe('annotation');
    expect(e.text).toBe('关键时刻');
    expect(mergeEvents([{ ...e, time: 2 }, e])[0].time).toBe(1.23);
  });
});

describe('分析工作室 · 导出', () => {
  it('CSV / JSON / 可复现脚本 / 报告内容完整', () => {
    const s = extractSeries(run, 'totalEnergy');
    const csv = seriesToCSV([s]);
    expect(csv.split('\n')).toHaveLength(13);
    const ev = makeAnnotation('r1', 1, 10, '事件');
    const json = JSON.parse(analysisToJSON([run], [s], [ev], { energy: computeStatistics(s.points.map((p) => p.y)) }));
    expect(json.schema).toBe('nbody-studio/analysis/v1');
    expect(json.events[0].text).toBe('事件');
    expect(reproducibleScript([run], ['totalEnergy'])).toContain('export function summary');
    expect(analysisReport([run], {}, [ev])).toContain('[annotation] 事件');
  });

  it('PDF 封装包含合法 PDF 头、xref 与 JPEG 流', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const pdf = canvasToPdf(jpeg, 120, 80);
    const text = new TextDecoder().decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/DCTDecode');
    expect(text).toContain('xref');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(() => canvasToPdf(new Uint8Array(), 0, 0)).toThrow(/画布数据无效/);
  });

  it('UI 入口与画布联动已接线', () => {
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    expect(app).toContain("kind === 'analytics'");
    expect(app).toContain('seekToTime');
  });
});
