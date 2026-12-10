/**
 * 星座数据（原创简化连线图，用于趣味游戏）。
 * 星点坐标为画布归一化 [0,1]，连线为星点索引对；知识卡为科普文案。
 * 光谱色复用 src/core/stellar.ts 的 SPECTRAL_TABLE 口径。
 */

export interface Constellation {
  id: string;
  name: string;
  latin: string;
  /** 星点：[x, y, 光谱型]。 */
  stars: Array<[number, number, string]>;
  /** 正确连线（索引对）。 */
  edges: Array<[number, number]>;
  /** 提示星（先点亮这几颗）。 */
  hintStars: number[];
  knowledge: string;
  season: string;
}

const SPECTRAL: Record<string, string> = {
  O: '#9bb0ff', B: '#aabfff', A: '#cad7ff', F: '#f8f7ff',
  G: '#fff4ea', K: '#ffd2a1', M: '#ffcc6f',
};

export function starColor(type: string): string {
  return SPECTRAL[type] ?? '#e8eefb';
}

export const CONSTELLATIONS: readonly Constellation[] = [
  {
    id: 'orion', name: '猎户座', latin: 'Orion', season: '冬季',
    stars: [
      [0.30, 0.18, 'B'], [0.62, 0.16, 'B'], [0.46, 0.48, 'A'],
      [0.42, 0.50, 'A'], [0.50, 0.52, 'A'], [0.28, 0.78, 'B'], [0.66, 0.80, 'B'],
    ],
    edges: [[0, 2], [1, 2], [2, 3], [2, 4], [3, 5], [4, 6]],
    hintStars: [0, 1, 2],
    knowledge: '猎户座是最容易辨认的星座之一，腰带三颗星几乎等距排成一线。参宿四为红超巨星，参宿七为蓝超巨星。',
  },
  {
    id: 'ursaMajor', name: '大熊座', latin: 'Ursa Major', season: '春季',
    stars: [
      [0.16, 0.30, 'A'], [0.30, 0.26, 'A'], [0.44, 0.32, 'A'], [0.56, 0.40, 'G'],
      [0.68, 0.44, 'A'], [0.80, 0.30, 'B'], [0.86, 0.52, 'A'],
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6]],
    hintStars: [0, 1, 2, 3],
    knowledge: '大熊座的七颗亮星组成北斗七星，斗口两星连线延长约五倍可找到北极星，是经典的寻星方法。',
  },
  {
    id: 'cygnus', name: '天鹅座', latin: 'Cygnus', season: '夏季',
    stars: [
      [0.50, 0.12, 'A'], [0.50, 0.42, 'F'], [0.18, 0.34, 'G'],
      [0.82, 0.36, 'G'], [0.50, 0.78, 'A'],
    ],
    edges: [[0, 1], [1, 2], [1, 3], [1, 4]],
    hintStars: [0, 1],
    knowledge: '天鹅座又称北十字，主星天津四为 A 型超巨星，是夏季大三角的一角。它横跨银河，富含星云与星团。',
  },
  {
    id: 'cassiopeia', name: '仙后座', latin: 'Cassiopeia', season: '秋季',
    stars: [
      [0.18, 0.32, 'B'], [0.36, 0.60, 'A'], [0.54, 0.28, 'B'], [0.72, 0.62, 'A'], [0.88, 0.30, 'B'],
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
    hintStars: [0, 2, 4],
    knowledge: '仙后座呈 W 形，与大熊座隔北极星相望。秋季夜晚更容易看到，是辨认北天星座的重要标志。',
  },
  {
    id: 'scorpius', name: '天蝎座', latin: 'Scorpius', season: '夏季',
    stars: [
      [0.20, 0.18, 'B'], [0.30, 0.24, 'B'], [0.40, 0.30, 'B'], [0.48, 0.42, 'M'],
      [0.54, 0.56, 'K'], [0.60, 0.70, 'K'], [0.70, 0.80, 'A'], [0.82, 0.74, 'B'],
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7]],
    hintStars: [0, 1, 3],
    knowledge: '天蝎座主星心宿二（Antares）是红超巨星，名字意为"火星的对手"，因其红色光芒与火星相似。',
  },
  {
    id: 'crux', name: '南十字座', latin: 'Crux', season: '南半球',
    stars: [
      [0.50, 0.14, 'B'], [0.46, 0.62, 'B'], [0.24, 0.38, 'A'], [0.76, 0.36, 'B'], [0.62, 0.84, 'A'],
    ],
    edges: [[0, 1], [2, 3]],
    hintStars: [0, 1],
    knowledge: '南十字座是南半球最著名的星座，十字长轴延长约四倍可指向南天极，是南半球导航的重要标志。',
  },
];
