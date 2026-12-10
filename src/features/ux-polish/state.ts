/**
 * 原创趣味功能 · 体验增强状态（第六期，纯函数 + localStorage 持久化）。
 *
 * 对应 FUN-PROMPTS-250-7.md：
 *  - AI8        按钮点击波纹      ripple
 *  - AK9/AK10   HUD 变化高亮/箭头 hudDelta
 *  - AL32       暂停呼吸灯        pausePulse
 *  - AL59       减少动效          reduceMotion
 *  - AL60       动效速度          motionSpeed
 *
 * 设计：只写 CSS 变量与 body dataset/class，不侵入物理/渲染/其它 UI 逻辑。
 * 关掉 flag 后本模块不被加载，行为完全回到基线。
 */

export interface UxState {
  ripple: boolean;
  hudDelta: boolean;
  pausePulse: boolean;
  reduceMotion: boolean;
  /** 动效速度倍率 0.25–2 */
  motionSpeed: number;
}

export const UX_KEY = 'nbody.ux-polish.v1';

export const DEFAULT_UX: UxState = {
  ripple: true,
  hudDelta: true,
  pausePulse: true,
  reduceMotion: false,
  motionSpeed: 1,
};

/** 归一化速度：非法值回退 1，范围 [0.25, 2]。 */
export function clampSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(2, Math.max(0.25, v));
}

/** 从 HUD 文本提取首个数值（容忍 "1,234"、"1.2e3"、"0.5 Myr · 2/s"）。 */
export function parseHudNumber(text: string): number | null {
  const m = String(text).replace(/,/g, '').match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
  if (!m) return null;
  const v = Number(m[0]);
  return Number.isFinite(v) ? v : null;
}

/** 比较前后文本的数值变化方向；非数值返回 0。 */
export function deltaDirection(before: string, after: string): -1 | 0 | 1 {
  const a = parseHudNumber(before);
  const b = parseHudNumber(after);
  if (a === null || b === null) return 0;
  // 相对容差 0.01%：过滤 HUD 高频刷新中的浮点末位抖动，真实增减仍会触发
  const eps = Math.max(1e-9, Math.abs(a) * 1e-4);
  if (b > a + eps) return 1;
  if (b < a - eps) return -1;
  return 0;
}

/** 数值变化后是否值得闪一下：过滤微小抖动与相等文本。 */
export function isMeaningfulDelta(before: string, after: string): boolean {
  return before !== after && deltaDirection(before, after) !== 0;
}

/** 解析存储值：损坏数据不抛异常，逐字段回退到默认。 */
export function parseState(raw: unknown): UxState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_UX };
  const o = raw as Record<string, unknown>;
  const bool = (v: unknown, fallback: boolean): boolean => typeof v === 'boolean' ? v : fallback;
  return {
    ripple: bool(o.ripple, DEFAULT_UX.ripple),
    hudDelta: bool(o.hudDelta, typeof o.hudArrows === 'boolean' ? o.hudArrows : DEFAULT_UX.hudDelta),
    pausePulse: bool(o.pausePulse, DEFAULT_UX.pausePulse),
    reduceMotion: bool(o.reduceMotion, DEFAULT_UX.reduceMotion),
    motionSpeed: typeof o.motionSpeed === 'number' ? clampSpeed(o.motionSpeed) : DEFAULT_UX.motionSpeed,
  };
}

/** 读取持久化设置；无 localStorage（SSR/隐私模式）时返回默认。 */
export function loadState(): UxState {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_UX };
    const text = localStorage.getItem(UX_KEY);
    return text ? parseState(JSON.parse(text)) : { ...DEFAULT_UX };
  } catch {
    return { ...DEFAULT_UX };
  }
}

export function saveState(s: UxState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(UX_KEY, JSON.stringify(s));
  } catch { /* 忽略存储异常 */ }
}

/** 把状态投射到全局 CSS 变量 / body dataset/class：唯一影响页面的地方。 */
export function applyState(s: UxState, body: HTMLElement = document.body): void {
  body.style.setProperty('--ux-motion-scale', String(s.motionSpeed));
  body.dataset.uxRipple = String(s.ripple);
  body.dataset.uxHudDelta = String(s.hudDelta);
  body.dataset.uxPausePulse = String(s.pausePulse);
  body.classList.toggle('reduce-motion', s.reduceMotion);
}
