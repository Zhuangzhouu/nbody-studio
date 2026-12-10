/**
 * 天体目录：距离以「距地球的光年」为真源（ly），科幻天体用作品设定距离。
 * 数据为教育与娱乐用途的近似值，非天文测量精度。
 */

export type RouteCategory =
  | 'solar' | 'nearby' | 'bright' | 'nebula' | 'cluster'
  | 'blackhole' | 'exoplanet' | 'threebody' | 'scifi' | 'spiral' | 'galaxy';

export const CATEGORIES: Array<{ id: RouteCategory; label: string; icon: string }> = [
  { id: 'solar', label: '太阳系', icon: '☉' },
  { id: 'nearby', label: '近邻恒星', icon: '✦' },
  { id: 'bright', label: '亮星', icon: '★' },
  { id: 'nebula', label: '星云', icon: '☁' },
  { id: 'cluster', label: '星团', icon: '⁂' },
  { id: 'blackhole', label: '黑洞', icon: '●' },
  { id: 'exoplanet', label: '系外行星', icon: '⊕' },
  { id: 'threebody', label: '三体', icon: '∴' },
  { id: 'scifi', label: '科幻彩蛋', icon: '✧' },
  { id: 'spiral', label: '旋臂', icon: '◌' },
  { id: 'galaxy', label: '河外星系', icon: '◎' },
];

export interface Destination {
  id: string;
  name: string;
  category: RouteCategory;
  /** 距地球距离（光年）。太阳系内用光分/光时换算为 ly。 */
  ly: number;
  /** 展示用距离文案。 */
  distance: string;
  type: string;
  color: string;
  /** 可选：来源作品或备注。 */
  note?: string;
}

/** 1 光年 = 63241 AU；光走 1 分钟 ≈ 1.157e-6 ly。 */
const LIGHT_MINUTE = 1 / (365.25 * 24 * 60);

export const DESTINATIONS: readonly Destination[] = [
  // 太阳系
  { id: 'earth', name: '地球', category: 'solar', ly: 0, distance: '0', type: '行星 · 出发点', color: '#60a5fa' },
  { id: 'moon', name: '月球', category: 'solar', ly: LIGHT_MINUTE * 1.28, distance: '38.4 万公里', type: '卫星', color: '#cbd5e1' },
  { id: 'mars', name: '火星', category: 'solar', ly: LIGHT_MINUTE * 4.3, distance: '1.31 亿公里', type: '行星', color: '#f87171' },
  { id: 'venus', name: '金星', category: 'solar', ly: LIGHT_MINUTE * 2.46, distance: '7372 万公里', type: '行星', color: '#fbbf24' },
  { id: 'jupiter', name: '木星', category: 'solar', ly: LIGHT_MINUTE * 23.3, distance: '6.99 亿公里', type: '行星', color: '#fb923c' },
  { id: 'saturn', name: '土星', category: 'solar', ly: LIGHT_MINUTE * 45.5, distance: '13.64 亿公里', type: '行星', color: '#fde68a' },
  { id: 'neptune', name: '海王星', category: 'solar', ly: LIGHT_MINUTE * 248, distance: '44.59 亿公里', type: '行星', color: '#60a5fa' },
  { id: 'pluto', name: '冥王星', category: 'solar', ly: LIGHT_MINUTE * 337, distance: '60.48 亿公里', type: '矮行星', color: '#a78bfa' },
  // 近邻恒星
  { id: 'alpha-cen', name: '半人马座 α', category: 'nearby', ly: 4.37, distance: '4.37 光年', type: '恒星 · 最近邻', color: '#fbbf24' },
  { id: 'barnard', name: '巴纳德星', category: 'nearby', ly: 5.96, distance: '5.96 光年', type: '恒星', color: '#f87171' },
  { id: 'wolf359', name: '沃尔夫 359', category: 'nearby', ly: 7.86, distance: '7.86 光年', type: '恒星', color: '#fb7185' },
  { id: 'sirius', name: '天狼星', category: 'bright', ly: 8.6, distance: '8.6 光年', type: '恒星 · 夜空最亮', color: '#e0f2fe' },
  { id: 'procyon', name: '南河三', category: 'bright', ly: 11.46, distance: '11.46 光年', type: '恒星', color: '#fef3c7' },
  // 亮星
  { id: 'vega', name: '织女星', category: 'bright', ly: 25, distance: '25 光年', type: '恒星', color: '#bfdbfe' },
  { id: 'altair', name: '牛郎星', category: 'bright', ly: 16.7, distance: '16.7 光年', type: '恒星', color: '#e5e7eb' },
  { id: 'betelgeuse', name: '参宿四', category: 'bright', ly: 548, distance: '548 光年', type: '红超巨星', color: '#f87171' },
  { id: 'rigel', name: '参宿七', category: 'bright', ly: 860, distance: '860 光年', type: '蓝超巨星', color: '#93c5fd' },
  { id: 'polaris', name: '北极星', category: 'bright', ly: 433, distance: '433 光年', type: '恒星', color: '#fef08a' },
  // 星云与星团
  { id: 'orion-nebula', name: '猎户座大星云', category: 'nebula', ly: 1344, distance: '1344 光年', type: '星云 · 恒星育婴室', color: '#f0abfc' },
  { id: 'm78', name: 'M78 星云', category: 'nebula', ly: 1600, distance: '1600 光年', type: '反射星云', color: '#a5b4fc' },
  { id: 'crab', name: '蟹状星云', category: 'nebula', ly: 6500, distance: '6500 光年', type: '超新星遗迹', color: '#fb7185' },
  { id: 'pleiades', name: '昴星团', category: 'cluster', ly: 444, distance: '444 光年', type: '疏散星团', color: '#c7d2fe' },
  { id: 'omega-centauri', name: '半人马座 ω', category: 'cluster', ly: 15800, distance: '1.58 万光年', type: '球状星团', color: '#fde68a' },
  // 黑洞
  { id: 'sgr-a', name: '人马座 A*', category: 'blackhole', ly: 26000, distance: '2.6 万光年', type: '超大质量黑洞 · 银心', color: '#111827' },
  { id: 'cygnus-x1', name: '天鹅座 X-1', category: 'blackhole', ly: 7200, distance: '7200 光年', type: '恒星级黑洞', color: '#1f2937' },
  // 系外行星
  { id: 'trappist-1', name: 'TRAPPIST-1', category: 'exoplanet', ly: 40.7, distance: '40.7 光年', type: '系外行星系 · 7 行星', color: '#6ee7b7' },
  { id: 'proxima-b', name: '比邻星 b', category: 'exoplanet', ly: 4.24, distance: '4.24 光年', type: '类地行星 · 最近系外行星', color: '#4ade80' },
  { id: 'kepler-452b', name: '开普勒 452b', category: 'exoplanet', ly: 1800, distance: '1800 光年', type: '超级地球', color: '#86efac' },
  // 三体
  { id: 'alpha-cen-abc', name: '三体（半人马 α）', category: 'threebody', ly: 4.37, distance: '4.37 光年', type: '三合星系统', color: '#fbbf24' },
  { id: 'trinity', name: '三体行星', category: 'threebody', ly: 4.37, distance: '4.37 光年', type: '《三体》', color: '#f472b6', note: '《三体》' },
  // 科幻彩蛋
  { id: 'gargantua', name: '卡冈图雅', category: 'scifi', ly: 1e9, distance: '数亿光年', type: '《星际穿越》', color: '#0f172a', note: '《星际穿越》' },
  { id: 'dx3906', name: 'DX3906', category: 'scifi', ly: 286, distance: '286 光年', type: '《三体》', color: '#c084fc', note: '《三体》' },
  // 旋臂与河外星系
  { id: 'orion-arm', name: '猎户座旋臂', category: 'spiral', ly: 1000, distance: '约 1000 光年', type: '银河系旋臂 · 我们所在', color: '#93c5fd' },
  { id: 'pegasus-arm', name: '英仙座旋臂', category: 'spiral', ly: 7000, distance: '约 7000 光年', type: '银河系旋臂', color: '#a5b4fc' },
  { id: 'andromeda', name: '仙女座星系', category: 'galaxy', ly: 2.537e6, distance: '253.7 万光年', type: '河外星系 · M31', color: '#e9d5ff' },
  { id: 'whirlpool', name: '涡状星系', category: 'galaxy', ly: 3.1e7, distance: '3100 万光年', type: '河外星系 · M51', color: '#ddd6fe' },
];

export function byId(id: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.id === id);
}

/** 光速航行年数；c 倍数航行时除以倍数。 */
export function travelYears(ly: number, cMultiple = 1): number {
  return ly / Math.max(0.01, cMultiple);
}

/** 人类可读时长。 */
export function humanDuration(years: number): string {
  if (!Number.isFinite(years)) return '不可达';
  if (years < 1 / 365) return `${(years * 365 * 24).toFixed(1)} 小时`;
  if (years < 1) return `${(years * 365).toFixed(0)} 天`;
  if (years < 1000) return `${years.toFixed(1)} 年`;
  if (years < 1e6) return `${(years / 1000).toFixed(1)} 千年`;
  return `${(years / 1e6).toFixed(2)} 百万年`;
}
