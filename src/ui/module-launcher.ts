/**
 * 启动模块选择页：打开网页先看到模块卡片，选择一个才进入主界面。
 * 选择结果存 sessionStorage，刷新不再询问；顶栏「模块」按钮可随时重开。
 *
 * 职责边界：只负责"选哪个模块"，具体展开/跳转由 App 回调完成。
 */

import { el } from './widgets';
// 原创趣味功能开关（可单独回滚）
import { FEATURES } from '../features/flags';

const KEY = 'nbody.module.selected';

export interface LaunchModule {
  id: string;
  icon: string;
  name: string;
  desc: string;
  /** 目标 section id；为空表示执行动作而非展开面板。 */
  section?: string;
  /** 动作型模块（演示模式 / 多星对比等）。 */
  action?: string;
  color: string;
}

export const LAUNCH_MODULES: readonly LaunchModule[] = [
  { id: 'preset', icon: '◈', name: '预设场景', desc: '6 张经典场景卡片，一键载入', section: 'sec-预设场景', color: '#7dd3fc' },
  { id: 'fewbody', icon: '✦', name: '少体工作台', desc: '1–10 体精确轨道与经典解', section: 'sec--1-10-体工作台', color: '#fbbf24' },
  { id: 'timeline', icon: '◷', name: '恒星演化', desc: '生命线 + HR 图 + 多星对比', section: 'sec-恒星演化时间轴-单体模式', color: '#f472b6' },
  { id: 'special', icon: '❉', name: '假想星库', desc: '14 种真实 / 理论 / 假想天体', section: 'sec-恒星演化时间轴-单体模式', action: 'special', color: '#c084fc' },
  { id: 'analysis', icon: '▤', name: '分析诊断', desc: '能量曲线、事件日志与性能', section: 'sec-分析诊断与性能', color: '#5eead4' },
  { id: 'physics', icon: '⚙', name: '物理与引擎', desc: '求解器、积分器、碰撞与采样', section: 'sec-物理与引擎', color: '#a78bfa' },
  { id: 'view', icon: '◐', name: '显示与轨迹', desc: '配色、辉光、标签与演示模式', section: 'sec-显示与轨迹', color: '#fb923c' },
  { id: 'init', icon: '⊕', name: '初始条件', desc: '10 种排布方式与逐条编辑', section: 'sec-初始条件-位置-速度', color: '#86efac' },
  { id: 'config', icon: '⌘', name: '配置导入导出', desc: 'JSON / 检查点 / 场景库', section: 'sec-json-配置-导入导出', color: '#f0abfc' },
  { id: 'collab', icon: '◎', name: '多人协作', desc: '房间、角色与实时同步', section: 'sec-分析诊断与性能', action: 'collab', color: '#67e8f9' },
  { id: 'simulate', icon: '▶', name: '自由模拟', desc: '直接进入主界面，不展开面板', color: '#e2e8f0' },
  { id: 'presentation', icon: '▣', name: '演示模式', desc: '隐藏编辑控件，只留画布', action: 'presentation', color: '#94a3b8' },
  // 期 1：引力弹弓挑战（原创）
  ...(FEATURES.slingshot
    ? [{ id: 'slingshot', icon: '🎯', name: '引力弹弓', desc: '借引力抵达目标 · 50 关挑战', action: 'slingshot', color: '#5eead4' } as const]
    : []),
  // 期 2：宇宙尺度尺（原创）
  ...(FEATURES.scaleRuler
    ? [{ id: 'scale-ruler', icon: '⊕', name: '宇宙尺度尺', desc: '从普朗克长度到可观测宇宙', action: 'scale-ruler', color: '#c084fc' } as const]
    : []),
  // 期 3：星座连线游戏（原创）
  ...(FEATURES.constellation
    ? [{ id: 'constellation', icon: '✧', name: '星座连线', desc: '51 个星座 · 计时评分与知识卡', action: 'constellation', color: '#67e8f9' } as const]
    : []),
  // 期 4：黑洞吞噬模拟（原创）
  ...(FEATURES.blackhole
    ? [{ id: 'blackhole', icon: '●', name: '黑洞吞噬', desc: '潮汐撕裂与吸积盘模拟', action: 'blackhole', color: '#fbbf24' } as const]
    : []),
  // 期 5：开普勒实验室（原创）
  ...(FEATURES.kepler
    ? [{ id: 'kepler', icon: '◉', name: '开普勒实验室', desc: '椭圆轨道与三大定律', action: 'kepler', color: '#7dd3fc' } as const]
    : []),
  // 期 5：拉格朗日点探索（原创）
  ...(FEATURES.lagrange
    ? [{ id: 'lagrange', icon: '⌖', name: '拉格朗日点', desc: '共转系五个平衡点探秘', action: 'lagrange', color: '#4ade80' } as const]
    : []),
  // 期 5：引力透镜（原创）
  ...(FEATURES.lensing
    ? [{ id: 'lensing', icon: '◎', name: '引力透镜', desc: '光线弯曲与爱因斯坦环', action: 'lensing', color: '#f9a8d4' } as const]
    : []),
  // 期 6：体验增强（原创，对应增强用户体验提示词）
  ...(FEATURES.uxPolish
    ? [{ id: 'ux-polish', icon: '✦', name: '体验增强', desc: '波纹 · 变化箭头 · 呼吸灯 · 动效', action: 'ux-polish', color: '#fbbf24' } as const]
    : []),
  // 期 7：原创小游戏（真正可玩，有关卡/计分/胜负）
  ...(FEATURES.lunarLander
    ? [{ id: 'lunar-lander', icon: '🚀', name: '月面着陆器', desc: '控制推力与倾角，软着陆得分', action: 'lunar-lander', color: '#38bdf8' } as const]
    : []),
  ...(FEATURES.meteorDefense
    ? [{ id: 'meteor-defense', icon: '☄️', name: '陨石拦截', desc: '点击发射脉冲，守护行星', action: 'meteor-defense', color: '#fb923c' } as const]
    : []),
  ...(FEATURES.stellarQuiz
    ? [{ id: 'stellar-quiz', icon: '🌈', name: '光谱速配', desc: '60 秒 OBAFGKM 连击挑战', action: 'stellar-quiz', color: '#c084fc' } as const]
    : []),
  // 期 8：更好玩（爽快反馈/技巧深度/随机重玩/长期目标）
  ...(FEATURES.gameHub
    ? [{ id: 'game-hub', icon: '🏆', name: '星际游戏厅', desc: '成绩墙 · 勋章 · 段位 · 每日挑战', action: 'game-hub', color: '#facc15' } as const]
    : []),
  ...(FEATURES.warpRunner
    ? [{ id: 'warp-runner', icon: '🛩️', name: '曲速穿行', desc: '躲避小行星，连击收集晶体', action: 'warp-runner', color: '#38bdf8' } as const]
    : []),
  ...(FEATURES.docking
    ? [{ id: 'docking', icon: '🛰️', name: '轨道对接', desc: '推力/姿态控制，五星级对接', action: 'docking', color: '#5eead4' } as const]
    : []),
  ...(FEATURES.rogueVoyage
    ? [{ id: 'rogue-voyage', icon: '🛸', name: '深空远征', desc: 'Roguelike 星图与资源管理', action: 'rogue-voyage', color: '#c084fc' } as const]
    : []),
];

/**
 * 平台级扩展模块：保持 LAUNCH_MODULES 恒为 27 张核心卡（兼容既有测试），
 * 通过独立注册表叠加 7 个新功能入口。
 */
export const EXTRA_LAUNCH_MODULES: readonly LaunchModule[] = [
  { id: 'workspace', icon: '▤', name: '科研工作区', desc: '项目版本 · Run Manifest · 可复现运行', action: 'workspace', color: '#38bdf8' },
  { id: 'batch', icon: '▦', name: '批量实验', desc: '参数扫描 · 蒙特卡洛 · Worker Pool', action: 'batch', color: '#a78bfa' },
  { id: 'analytics', icon: '◫', name: '分析工作室', desc: '时间序列 · 图表 · 事件时间轴 · 报告', action: 'analytics', color: '#5eead4' },
  { id: 'collab2', icon: '◎', name: '协作 2.0', desc: '角色权限 · 权威检查点 · 状态校验', action: 'collab2', color: '#67e8f9' },
  { id: 'gallery', icon: '✧', name: '社区画廊', desc: '场景发布 · 版本 · 可嵌入实验', action: 'gallery', color: '#f472b6' },
  { id: 'plugins', icon: '⌘', name: '插件管理', desc: 'SDK · 沙箱 · 权限 · 生命周期', action: 'plugins', color: '#fbbf24' },
  { id: 'workbench', icon: '⊞', name: '桌面工作台', desc: '本地数据库 · 备份 · 诊断维护', action: 'workbench', color: '#86efac' },
];

export const ALL_LAUNCH_MODULES: readonly LaunchModule[] = [...LAUNCH_MODULES, ...EXTRA_LAUNCH_MODULES];

export function savedModule(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return ALL_LAUNCH_MODULES.some((m) => m.id === v) ? v : null;
  } catch { return null; }
}

export interface ModuleLauncherCallbacks {
  onSelect: (module: LaunchModule) => void;
}

export class ModuleLauncher {
  private overlay: HTMLElement;

  constructor(parent: HTMLElement, private cb: ModuleLauncherCallbacks) {
    this.overlay = el('div', 'help-overlay module-overlay');
    this.overlay.id = 'module-launcher';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', '选择模块');
    this.overlay.style.display = 'none';

    const panel = el('div', 'module-panel');
    panel.append(
      el('div', 'help-title', 'N-Body Studio'),
      el('div', 'help-subtitle', '多星引力实验室 · 选择模块开始'),
    );

    const grid = el('div', 'module-grid');
    grid.id = 'module-grid';
    for (const m of ALL_LAUNCH_MODULES) {
      const card = el('button', 'module-card') as HTMLButtonElement;
      card.type = 'button';
      card.dataset.module = m.id;
      card.style.setProperty('--module-color', m.color);
      const icon = el('span', 'module-icon', m.icon);
      icon.style.color = m.color;
      card.append(icon, el('span', 'module-name', m.name), el('span', 'module-desc', m.desc));
      card.addEventListener('click', () => this.finish(m));
      grid.append(card);
    }
    panel.append(grid);

    const hint = el('div', 'field-hint', '选择后进入主界面 · 顶栏「⊞ 模块」可随时重开');
    hint.id = 'module-hint';
    panel.append(hint);

    this.overlay.append(panel);
    parent.append(this.overlay);
  }

  private finish(m: LaunchModule): void {
    try { sessionStorage.setItem(KEY, m.id); } catch { /* 忽略 */ }
    this.hide();
    this.cb.onSelect(m);
  }

  show(): void {
    this.overlay.style.display = '';
  }

  hide(): void {
    this.overlay.style.display = 'none';
  }

  /** 顶栏重开：清除选择并再次显示。 */
  reset(): void {
    try { sessionStorage.removeItem(KEY); } catch { /* 忽略 */ }
    this.show();
  }
}
