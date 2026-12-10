/**
 * 大屏舞台的纯计算逻辑（可独立测试）。
 *
 * 游戏面板原本塞在 352px 宽的参数侧栏里，画布只占屏幕 5~8%。
 * 大屏模式把面板移到全屏覆盖层，按视口与画布逻辑宽高比算出放大尺寸。
 * 所有函数纯计算、无 DOM，便于单测。
 */

export interface StageSize {
  width: number;
  height: number;
  scale: number;
}

/**
 * 在给定视口内按逻辑宽高比放画布，留出 topbar/按钮/HUD 的垂直空间。
 * @param logicalW 画布逻辑宽（canvas.width）
 * @param logicalH 画布逻辑高（canvas.height）
 * @param viewW 视口宽
 * @param viewH 视口高
 * @param reserveV 垂直预留（topbar + 控制条 + HUD），默认 168px
 * @param margin 左右/上下安全边距比例，默认 0.96
 */
export function fitCanvas(
  logicalW: number, logicalH: number, viewW: number, viewH: number,
  reserveV = 168, margin = 0.96,
): StageSize {
  const availW = Math.max(1, viewW * margin);
  const availH = Math.max(1, viewH * margin - reserveV);
  const scale = Math.min(availW / logicalW, availH / logicalH);
  return {
    width: Math.max(1, Math.floor(logicalW * scale)),
    height: Math.max(1, Math.floor(logicalH * scale)),
    scale,
  };
}

/** 小屏/窄视口下是否值得进大屏（画布至少能放大 1.3 倍才有意义） */
export function worthEnlarging(currentW: number, viewW: number, threshold = 1.3): boolean {
  return viewW > currentW * threshold;
}
