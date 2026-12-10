/**
 * 星途导航 · 二创功能总开关。
 *
 * 回滚方式（任选其一，均不影响主应用）：
 *  1. 把 STAR_ROUTE_ENABLED 改为 false —— 模块页不出现入口、不加载任何代码
 *  2. 删除整个 src/features/star-route/ 目录，并移除 app.ts / module-launcher.ts
 *     中带 `star-route` 注释的少量接线（各 2–3 行）
 *
 * 本功能完全独立于物理内核、渲染器与存档格式，关闭后零残留。
 */
export const STAR_ROUTE_ENABLED = true;

/** 原作者与二创署名（禁止移除，遵守原站二创要求）。 */
export const ATTRIBUTION = {
  original: 'StarRouteX · 星途导航',
  author: '空格行进中',
  originalUrl: 'https://www.starroutex.com/',
  derivative: '本站二创实现 · N-Body Studio',
} as const;
