/**
 * fun(250) 第五轮：演示/观测模式。
 * 隐藏编辑控件，只保留画布、HUD、时间轴与播放控制，适合课堂展示或投屏。
 * 纯 class 切换，不改物理状态；再次切换恢复原状。
 */

const CLASS = 'presentation-mode';

let active = false;

export function isPresentation(): boolean {
  return active;
}

export function togglePresentation(): boolean {
  active = !active;
  document.body.classList.toggle(CLASS, active);
  return active;
}

export function setPresentation(on: boolean): void {
  active = on;
  document.body.classList.toggle(CLASS, on);
}
