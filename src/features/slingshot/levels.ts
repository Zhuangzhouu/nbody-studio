/**
 * 引力弹弓关卡配置（原创设计）。
 * 探测器为测试粒子（质量远小于天体）；目标为世界坐标中的圆形区域。
 */

export interface Level {
  id: string;
  name: string;
  desc: string;
  hint: string;
  /** 天体：[x, y, mass, radius]。 */
  bodies: Array<[number, number, number, number]>;
  /** 发射点。 */
  start: [number, number];
  /** 目标：[x, y, 半径]。 */
  target: [number, number, number];
  /** 障碍天体索引（碰到即失败），空表示无。 */
  hazards: number[];
  /** 角度滑杆范围（度，0=向 +x，逆时针）。 */
  angleRange: [number, number];
  /** 速度滑杆范围。 */
  speedRange: [number, number];
  /** 默认角度/速度。 */
  defaultAngle: number;
  defaultSpeed: number;
  /** 最大模拟步数。 */
  maxSteps: number;
}

/** 手工设计的前 11 关（已验证可通关） */
const HANDMADE: readonly Level[] = [
  {
    id: 'flyby', name: '近距掠过', desc: '借一颗恒星的引力，把探测器送到侧后方的目标区。',
    hint: '瞄准恒星侧上方，让引力把轨迹弯向目标；太快会直飞、太慢会被捕获。',
    bodies: [[0, 0, 120, 0.9]],
    start: [-9, 0],
    target: [5, 6, 1.6],
    hazards: [0],
    angleRange: [-60, 80],
    speedRange: [0.5, 6],
    defaultAngle: 42,
    defaultSpeed: 5.6,
    maxSteps: 4000,
  },
  {
    id: 'relay', name: '双星接力', desc: '连续借两颗恒星的引力，穿越到远处的目标。',
    hint: '先借左侧恒星偏转，再让右侧恒星二次加速；注意别撞上任何一颗。',
    bodies: [[-2, 0, 90, 0.8], [4, 1, 110, 0.9]],
    start: [-10, -2],
    target: [9, 5, 1.8],
    hazards: [0, 1],
    angleRange: [-40, 85],
    speedRange: [0.8, 7],
    defaultAngle: -2,
    defaultSpeed: 6.4,
    maxSteps: 5000,
  },
  {
    id: 'blackhole', name: '避开深渊', desc: '绕开中心的黑洞，把探测器送到对岸——不要被吞噬。',
    hint: '黑洞引力极强，需要更大的掠过距离；用较高速度从上方绕行。',
    bodies: [[0, 0, 260, 1.2]],
    start: [-10, 0],
    target: [8, 4, 2],
    hazards: [0],
    angleRange: [0, 90],
    speedRange: [2, 9],
    defaultAngle: 36,
    defaultSpeed: 8.4,
    maxSteps: 5000,
  },
  // ===== 进阶关卡（4–10）=====
  {
    id: 'high-orbit', name: '高位投递', desc: '目标被移到恒星正上方，需要借引力拐一个大弯。',
    hint: '从恒星下方掠过，让引力把探测器甩向上方；角度不要太高。',
    bodies: [[0, 0, 150, 1]],
    start: [-9, -1],
    target: [0, 8, 1.5],
    hazards: [0],
    angleRange: [-30, 80],
    speedRange: [1, 7],
    defaultAngle: 30,
    defaultSpeed: 5,
    maxSteps: 5000,
  },
  {
    id: 'twin-gate', name: '双星夹缝', desc: '穿过两颗恒星之间的引力夹缝，抵达远端目标。',
    hint: '走两星中线附近，速度要足够快以免被任一颗捕获。',
    bodies: [[0, -4, 100, 0.8], [0, 4, 100, 0.8]],
    start: [-11, 0],
    target: [10, 0, 1.8],
    hazards: [0, 1],
    angleRange: [-25, 25],
    speedRange: [3, 10],
    defaultAngle: 0,
    defaultSpeed: 7,
    maxSteps: 5000,
  },
  {
    id: 'slingshot-back', name: '反向弹射', desc: '目标在发射点后方，必须绕恒星半圈掉头命中。',
    hint: '高速贴近恒星侧面上方，让引力把轨迹弯成 U 形返回。',
    bodies: [[0, 0, 200, 1.1]],
    start: [-8, 0],
    target: [-9, 5, 1.8],
    hazards: [0],
    angleRange: [-20, 90],
    speedRange: [2, 9],
    defaultAngle: 55,
    defaultSpeed: 6,
    maxSteps: 6000,
  },
  {
    id: 'triple', name: '三星迷宫', desc: '三颗恒星排布成三角，找一条不撞星的路径到达目标。',
    hint: '从三角形的一条边外侧绕行，别试图从中间穿过。',
    bodies: [[-2, -2, 80, 0.7], [2, -2, 80, 0.7], [0, 2.5, 90, 0.8]],
    start: [-11, 0],
    target: [9, 3, 1.8],
    hazards: [0, 1, 2],
    angleRange: [-30, 70],
    speedRange: [2, 9],
    defaultAngle: 15,
    defaultSpeed: 6.5,
    maxSteps: 6000,
  },
  {
    id: 'needle', name: '针眼目标', desc: '目标区很小，需要非常精确的引力弹道。',
    hint: '微调角度，让掠过恒星的近地点恰到好处；速度越慢偏转越大。',
    bodies: [[0, 0, 170, 1]],
    start: [-9, 0],
    target: [6, 4, 0.7],
    hazards: [0],
    angleRange: [10, 70],
    speedRange: [2, 7],
    defaultAngle: 40,
    defaultSpeed: 5,
    maxSteps: 5000,
  },
  {
    id: 'bh-star', name: '黑洞与伴星', desc: '黑洞与一颗恒星共同守卫目标，两者都不能碰。',
    hint: '利用恒星的引力抵消部分黑洞吸引，从两者之间的空隙穿过。',
    bodies: [[0, -3, 90, 0.8], [3, 3, 240, 1.2]],
    start: [-11, 0],
    target: [9, 1, 1.6],
    hazards: [0, 1],
    angleRange: [-25, 60],
    speedRange: [3, 10],
    defaultAngle: 12,
    defaultSpeed: 7.5,
    maxSteps: 6000,
  },
  {
    id: 'far-side', name: '远岸快递', desc: '目标远在角落，需要多级引力接力才能抵达。',
    hint: '先借第一颗星加速，再让第二颗星把你甩向远岸。',
    bodies: [[-3, 1, 110, 0.8], [4, -2, 140, 0.9]],
    start: [-11, -4],
    target: [10, 8, 1.8],
    hazards: [0, 1],
    angleRange: [-20, 85],
    speedRange: [3, 10],
    defaultAngle: 25,
    defaultSpeed: 8,
    maxSteps: 6500,
  },
  {
    id: 'finale', name: '终章 · 引力舞', desc: '四颗天体构成的复杂引力场，致敬你的弹弓技艺。',
    hint: '没有捷径：从最外侧绕行，用多次掠过逐步修正方向。',
    bodies: [[-4, 0, 70, 0.6], [0, -4, 70, 0.6], [0, 4, 70, 0.6], [5, 0, 120, 0.9]],
    start: [-12, 2],
    target: [10, -1, 1.6],
    hazards: [0, 1, 2, 3],
    angleRange: [-40, 60],
    speedRange: [3, 11],
    defaultAngle: -10,
    defaultSpeed: 8,
    maxSteps: 7000,
  },
];

import { buildLevel } from './level-gen';

/** 50 关：11 个手工关 + 39 个反向设计生成关（每关保证有解）。 */
export const LEVELS: readonly Level[] = [
  ...HANDMADE,
  ...Array.from({ length: 50 - HANDMADE.length }, (_, i) => buildLevel(i)),
];
