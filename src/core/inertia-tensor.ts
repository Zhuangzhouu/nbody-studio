/**
 * fun(500) 第四轮：角动量张量与主轴分析。
 *
 * 现有 dynamics.ts 只给标量 |L|，无法判断转动轴方向与系统是否「扁」（盘状/球状）。
 * 本模块用惯性质量计算二阶矩张量 I = Σ m(r²δ − r⊗r)，特征值给出主轴惯量，
 * 并给出扁平率与三轴性。纯函数、零副作用、不依赖 WebGL。
 */

import type { BodySet } from './bodies';

export interface PrincipalAxes {
  /** 三个特征值（主惯量），从大到小。 */
  eigenvalues: [number, number, number];
  /** 扁平率 (I3−I1)/I3，0=球状，越接近 1 越扁（盘状）。 */
  flattening: number;
  /** 三轴性 (I2−I1)/I3，0=轴对称。 */
  triaxiality: number;
  /** 主轴方向单位向量（对应最大惯量，即盘面法线近似）。 */
  majorAxis: [number, number, number];
}

/**
 * 计算角动量二阶矩张量的主轴。
 * 对大 N 可采样（stride > 1）；stride=1 为精确值。
 */
export function principalAxes(b: BodySet, stride = 1): PrincipalAxes {
  const step = Math.max(1, Math.floor(stride));
  // 相对质心计算，避免整体平移带来的虚假惯量
  let cx = 0, cy = 0, cz = 0, mt = 0;
  for (let i = 0; i < b.n; i += step) {
    const m = b.mass[i];
    if (!(m > 0)) continue;
    cz += (b.dimensions === 3 ? b.z[i] : 0) * m;
    cx += b.x[i] * m; cy += b.y[i] * m; mt += m;
  }
  if (mt > 0) { cx /= mt; cy /= mt; cz /= mt; }

  // I = Σ m(r²δ − r⊗r)，对称矩阵 [Ixx,Ixy,Ixz; Ixy,Iyy,Iyz; Ixz,Iyz,Izz]
  let ixx = 0, iyy = 0, izz = 0, ixy = 0, ixz = 0, iyz = 0;
  for (let i = 0; i < b.n; i += step) {
    const m = b.mass[i];
    if (!(m > 0)) continue;
    const x = b.x[i] - cx, y = b.y[i] - cy, z = (b.dimensions === 3 ? b.z[i] : 0) - cz;
    const r2 = x * x + y * y + z * z;
    ixx += m * (r2 - x * x);
    iyy += m * (r2 - y * y);
    izz += m * (r2 - z * z);
    ixy -= m * x * y;
    ixz -= m * x * z;
    iyz -= m * y * z;
  }

  const eigen = symmetricEigenvalues(ixx, iyy, izz, ixy, ixz, iyz);
  const [a, c] = [eigen[0], eigen[2]];
  const span = Math.abs(c) > 1e-12 ? c : 1;
  return {
    eigenvalues: eigen,
    flattening: (c - a) / span,
    triaxiality: (eigen[1] - a) / span,
    majorAxis: eigenvectorFor(ixx, iyy, izz, ixy, ixz, iyz, eigen[2]),
  };
}

/** 对称 3×3 矩阵特征值（Jacobi 迭代），返回从大到小。 */
export function symmetricEigenvalues(
  axx: number, ayy: number, azz: number, axy: number, axz: number, ayz: number,
): [number, number, number] {
  const m = [
    [axx, axy, axz],
    [axy, ayy, ayz],
    [axz, ayz, azz],
  ];
  for (let iter = 0; iter < 64; iter++) {
    let p = 0, q = 1, max = Math.abs(m[0][1]);
    for (const [i, j] of [[0, 2], [1, 2]] as const) {
      const v = Math.abs(m[i][j]);
      if (v > max) { max = v; p = i; q = j; }
    }
    if (max < 1e-14) break;
    const app = m[p][p], aqq = m[q][q], apq = m[p][q];
    const theta = (aqq - app) / (2 * apq);
    const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
    const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) {
      const mkp = m[k][p], mkq = m[k][q];
      m[k][p] = c * mkp - s * mkq;
      m[k][q] = s * mkp + c * mkq;
    }
    for (let k = 0; k < 3; k++) {
      const mpk = m[p][k], mqk = m[q][k];
      m[p][k] = c * mpk - s * mqk;
      m[q][k] = s * mpk + c * mqk;
    }
  }
  return [m[0][0], m[1][1], m[2][2]].sort((x, y) => x - y) as [number, number, number];
}

/**
 * 求最大特征值对应的单位特征向量（幂法）。
 * lambda 参数保留用于接口兼容：最大特征值已知时直接对 A 迭代即可收敛到其方向。
 */
function eigenvectorFor(
  axx: number, ayy: number, azz: number, axy: number, axz: number, ayz: number,
  _lambda: number,
): [number, number, number] {
  let v: [number, number, number] = [0.31, 0.57, 0.76];
  for (let k = 0; k < 64; k++) {
    const x = axx * v[0] + axy * v[1] + axz * v[2];
    const y = axy * v[0] + ayy * v[1] + ayz * v[2];
    const z = axz * v[0] + ayz * v[1] + azz * v[2];
    const n = Math.hypot(x, y, z);
    if (!Number.isFinite(n) || n < 1e-14) break;
    const next: [number, number, number] = [x / n, y / n, z / n];
    // 收敛判据：方向不再改变
    if (Math.abs(next[0] - v[0]) + Math.abs(next[1] - v[1]) + Math.abs(next[2] - v[2]) < 1e-12) {
      v = next;
      break;
    }
    v = next;
  }
  const len = Math.hypot(...v);
  return len > 0 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 1];
}
