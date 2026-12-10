/**
 * 航线规划：以「距地球光年」为一维坐标估算两点距离（上界估计），
 * 并生成扫星榜、导航文案。教育/娱乐用途，非真实星图距离。
 */

import { byId, humanDuration, travelYears, type Destination } from './catalog';

export interface Route {
  from: Destination;
  to: Destination;
  /** 估算距离（光年），用 |d_to - d_from| 到 d_to+d_from 的保守中间值。 */
  ly: number;
  yearsAtC: number;
  yearsAtWarp: number;
  text: string;
  speech: string;
}

/**  warp 倍数：二创设定，默认 1000c（非物理真实）。 */
export const DEFAULT_WARP = 1000;

export function planRoute(fromId: string, toId: string, warp = DEFAULT_WARP): Route | null {
  const from = byId(fromId);
  const to = byId(toId);
  if (!from || !to || from.id === to.id) return null;
  // 两球坐标未知，取保守估计：较大距离 + 较小距离的 0.5（避免 0 距离）
  const hi = Math.max(from.ly, to.ly);
  const lo = Math.min(from.ly, to.ly);
  const ly = hi > 0 ? hi + lo * 0.5 : lo;
  const yearsAtC = travelYears(ly, 1);
  const yearsAtWarp = travelYears(ly, warp);
  const text = `${from.name} → ${to.name} · 约 ${formatLy(ly)} · 光速 ${humanDuration(yearsAtC)} · ${warp}× 曲速 ${humanDuration(yearsAtWarp)}`;
  const speech = `航线已规划：从${from.name}出发，前往${to.name}。全程约${formatLy(ly)}。以${warp}倍曲速航行，预计${humanDuration(yearsAtWarp)}抵达。`;
  return { from, to, ly, yearsAtC, yearsAtWarp, text, speech };
}

export function formatLy(ly: number): string {
  if (ly < 1e-6) return `${(ly * 63241).toFixed(1)} AU`;
  if (ly < 0.01) return `${(ly * 63241).toFixed(0)} AU`;
  if (ly < 1) return `${ly.toFixed(3)} 光年`;
  if (ly < 1000) return `${ly.toFixed(1)} 光年`;
  if (ly < 1e6) return `${(ly / 1000).toFixed(1)} 千光年`;
  return `${(ly / 1e6).toFixed(2)} 百万光年`;
}

/** 扫星榜：按距离由近到远排序。 */
export function leaderboard(items: readonly Destination[], limit = 20): Destination[] {
  return [...items].sort((a, b) => a.ly - b.ly).slice(0, limit);
}

/** 语音播报（浏览器 SpeechSynthesis，失败静默）。 */
export function speak(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = 0.95;
    u.pitch = 1;
    window.speechSynthesis.speak(u);
  } catch { /* 语音失败不影响功能 */ }
}
