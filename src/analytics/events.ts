/**
 * 三、事件时间轴：统一碰撞、逃逸、恒星演化、超新星、致密天体形成、参数变更、运行控制与用户标注。
 */

export type AnalysisEventKind =
  | 'collision' | 'escape' | 'stellar' | 'supernova' | 'remnant'
  | 'parameter' | 'control' | 'annotation';

export interface AnalysisEvent {
  id: string;
  runId: string;
  time: number;
  step: number;
  kind: AnalysisEventKind;
  bodyId?: number;
  text: string;
}

export const EVENT_LABELS: Record<AnalysisEventKind, string> = {
  collision: '碰撞', escape: '逃逸', stellar: '恒星演化', supernova: '超新星',
  remnant: '致密天体形成', parameter: '参数变化', control: '运行控制', annotation: '用户标注',
};

export function classifyStellarEvent(text: string): AnalysisEventKind {
  if (/超新星|supernova/i.test(text)) return 'supernova';
  if (/黑洞|中子星|白矮星|black hole|neutron|white dwarf/i.test(text)) return 'remnant';
  return 'stellar';
}

/** 合并多运行的事件并按时间排序。 */
export function mergeEvents(events: readonly AnalysisEvent[]): AnalysisEvent[] {
  return [...events].sort((a, b) => a.time - b.time || a.step - b.step);
}

export function makeAnnotation(runId: string, time: number, step: number, text: string): AnalysisEvent {
  return {
    id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    runId, time, step, kind: 'annotation', text: text.trim(),
  };
}
