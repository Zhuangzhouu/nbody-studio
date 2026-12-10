/**
 * 原创趣味功能统一开关（详见 docs/FUN-GAMES-PLAN.md）。
 *
 * 每个功能独立目录 + 独立开关；关闭后模块卡不出现、面板不创建、
 * 代码不被加载（动态 import），物理内核/渲染器/存档格式零改动。
 *
 * 回滚：把对应开关改为 false 即可，无需改动其它任何文件。
 */

export const FEATURES = {
  /** 期 1：引力弹弓挑战 */
  slingshot: true,
  /** 期 2：宇宙尺度尺 */
  scaleRuler: true,
  /** 期 3：星座连线游戏 */
  constellation: true,
  /** 期 4：黑洞吞噬模拟 */
  blackhole: true,
  /** 期 5：开普勒实验室 */
  kepler: true,
  /** 期 5：拉格朗日点探索 */
  lagrange: true,
  /** 期 5：引力透镜 */
  lensing: true,
  /** 期 6：体验增强（按钮波纹/HUD 箭头/呼吸灯/动效开关） */
  uxPolish: true,
  /** 期 7：月面着陆器 */
  lunarLander: true,
  /** 期 7：陨石拦截 */
  meteorDefense: true,
  /** 期 7：恒星光谱速配 */
  stellarQuiz: true,
  /** 期 8：曲速穿行 */
  warpRunner: true,
  /** 期 8：轨道对接 */
  docking: true,
  /** 期 8：深空远征 Roguelike */
  rogueVoyage: true,
  /** 期 8：游戏厅成就系统 */
  gameHub: true,
} as const;

export type FeatureKey = keyof typeof FEATURES;
