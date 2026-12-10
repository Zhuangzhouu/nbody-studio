/**
 * 宇宙尺度锚点：单位米，数量级自行编写并核对，教育与娱乐用途。
 * 每个锚点含中文名、尺度（m）、说明与图标（用字符，无外部素材）。
 */

export interface ScaleAnchor {
  id: string;
  name: string;
  /** 尺度（米）。 */
  meters: number;
  desc: string;
  icon: string;
  color: string;
}

export const MIN_LOG = -35; // 普朗克长度 1.6e-35 m
export const MAX_LOG = 27;  // 可观测宇宙 ~8.8e26 m

export const ANCHORS: readonly ScaleAnchor[] = [
  { id: 'planck', name: '普朗克长度', meters: 1.6e-35, desc: '量子引力尺度 · 最小可讨论长度', icon: '·', color: '#c084fc' },
  { id: 'proton', name: '质子', meters: 1e-15, desc: '亚原子粒子 · 强相互作用尺度', icon: '●', color: '#f472b6' },
  { id: 'atom', name: '氢原子', meters: 1e-10, desc: '原子尺度 · 玻尔半径量级', icon: '◉', color: '#fb7185' },
  { id: 'dna', name: 'DNA 双螺旋', meters: 2e-9, desc: '宽约 2 nm · 遗传信息载体', icon: '⌇', color: '#f0abfc' },
  { id: 'cell', name: '细胞', meters: 1e-5, desc: '真核细胞典型尺度', icon: '◌', color: '#e879f9' },
  { id: 'human', name: '人', meters: 1.7, desc: '身高约 1.7 m', icon: '人', color: '#fbbf24' },
  { id: 'mountain', name: '珠穆朗玛峰', meters: 8.8e3, desc: '海拔 8848 m', icon: '△', color: '#fb923c' },
  { id: 'city', name: '城市', meters: 1e4, desc: '城市尺度约 10 km', icon: '▦', color: '#f97316' },
  { id: 'earth', name: '地球', meters: 1.27e7, desc: '直径 12742 km', icon: '⊕', color: '#60a5fa' },
  { id: 'moon-orbit', name: '月球轨道', meters: 3.84e8, desc: '地月距离 38.4 万公里', icon: '◐', color: '#cbd5e1' },
  { id: 'sun', name: '太阳', meters: 1.39e9, desc: '直径 139 万公里', icon: '☉', color: '#fde68a' },
  { id: 'earth-sun', name: '日地距离', meters: 1.496e11, desc: '1 天文单位 AU', icon: '→', color: '#fbbf24' },
  { id: 'jupiter-orbit', name: '木星轨道', meters: 7.78e11, desc: '约 5.2 AU', icon: '○', color: '#fb923c' },
  { id: 'kuiper', name: '柯伊伯带', meters: 5e12, desc: '约 33 AU · 冰质天体带', icon: '◦', color: '#a5b4fc' },
  { id: 'heliopause', name: '日球层顶', meters: 1.8e13, desc: '太阳风边界约 120 AU', icon: '◯', color: '#93c5fd' },
  { id: 'alpha-cen', name: '比邻星距离', meters: 4e16, desc: '4.24 光年 · 最近恒星', icon: '✦', color: '#fbbf24' },
  { id: 'orion-nebula', name: '猎户座大星云', meters: 1.3e19, desc: '约 1344 光年 · 恒星育婴室', icon: '☁', color: '#f0abfc' },
  { id: 'galactic-center', name: '银心距离', meters: 2.5e20, desc: '约 2.6 万光年', icon: '◎', color: '#a78bfa' },
  { id: 'milkyway', name: '银河系', meters: 9.5e20, desc: '直径约 10 万光年', icon: '◌', color: '#c4b5fd' },
  { id: 'local-group', name: '本星系群', meters: 1e23, desc: '直径约 1000 万光年', icon: '⁂', color: '#e9d5ff' },
  { id: 'laniakea', name: '拉尼亚凯亚超星系团', meters: 5e24, desc: '直径约 5.2 亿光年', icon: '✺', color: '#f5d0fe' },
  { id: 'observable', name: '可观测宇宙', meters: 8.8e26, desc: '直径约 930 亿光年', icon: '⊚', color: '#fdf4ff' },
];

/** 数量级 → 主刻度文本。 */
export function decadeLabel(log10: number): string {
  const n = Math.round(log10);
  const names: Record<number, string> = {
    [-35]: '10⁻³⁵', [-30]: '10⁻³⁰', [-25]: '10⁻²⁵', [-20]: '10⁻²⁰',
    [-15]: '10⁻¹⁵', [-10]: '10⁻¹⁰', [-5]: '10⁻⁵', [0]: '1 m',
    [5]: '10⁵', [10]: '10¹⁰', [15]: '10¹⁵', [20]: '10²⁰', [25]: '10²⁵',
  };
  return names[n] ?? `10^${n}`;
}

/** 米 → 人类可读（自动选单位）。 */
export function humanMeters(m: number): string {
  if (m < 1e-12) return `${m.toExponential(1)} m`;
  if (m < 1e-6) return `${(m * 1e9).toFixed(1)} nm`;
  if (m < 1e-3) return `${(m * 1e6).toFixed(1)} μm`;
  if (m < 1) return `${(m * 100).toFixed(1)} cm`;
  if (m < 1e3) return `${m.toFixed(2)} m`;
  if (m < 1e6) return `${(m / 1e3).toFixed(1)} km`;
  if (m < 1e9) return `${(m / 1e6).toFixed(1)} 百万 km`;
  if (m < 1e12) return `${(m / 1e9).toFixed(2)} 百万 km`;
  if (m < 1e16) return `${(m / 1.496e11).toFixed(2)} AU`;
  if (m < 1e20) return `${(m / 9.461e15).toFixed(1)} 光年`;
  if (m < 1e24) return `${(m / 9.461e15 / 1e3).toFixed(1)} 千光年`;
  return `${(m / 9.461e15 / 1e6).toFixed(2)} 百万光年`;
}
