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

export const LEVELS: readonly Level[] = [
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
];
