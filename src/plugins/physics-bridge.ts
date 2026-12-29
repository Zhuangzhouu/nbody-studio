/**
 * 插件 ⇄ 物理 Worker 的受控数值桥接。
 *
 * 插件不直接接触核心物理对象：它在沙箱内通过 ctx.register('force-model' | 'solver', name, spec)
 * 声明一个受限的力核或积分器覆盖；宿主验证 spec 后，在物理 Worker 内把它编译为 ForceSolver
 * 并注入 World。表达式使用显式词法/语法解析器求值，不使用 eval / Function，兼容严格 CSP。
 */

import { DirectSolver } from '../core/forces/direct';
import type { ForceSolver } from '../core/forces/solver';
import type { BodySet } from '../core/bodies';
import type { EngineKind, PhysicsParams } from '../core/types';
import type { PluginRecord } from './types';

export const PLUGIN_KERNEL_VERSION = '1.0.0';
export const MAX_PLUGIN_FORCE_BODIES = 256;
export const MAX_PLUGIN_EXPRESSION_LEN = 240;
export const MAX_PLUGIN_EXPRESSION_NODES = 96;
const MAX_FACTOR = 1e6;

export type PluginForceKernel = 'newton' | 'inverse-power' | 'harmonic' | 'custom';
export type PluginIntegrator = PhysicsParams['integrator'];

export interface PluginForceSpec {
  kernel: PluginForceKernel;
  expression?: string;
  exponent?: number;
  strength?: number;
  maxBodies?: number;
}

export interface PluginKernelConfig {
  force: PluginForceSpec | null;
  integrator: PluginIntegrator | null;
  source: string;
}

const KERNELS: readonly PluginForceKernel[] = ['newton', 'inverse-power', 'harmonic', 'custom'];
const INTEGRATORS: readonly PluginIntegrator[] = ['verlet', 'rk4', 'yoshida4'];
const VARS = ['dx', 'dy', 'dz', 'r2', 'eps2', 'G', 'gmj', 'pi'] as const;
type VarName = typeof VARS[number];

type ExprNode = (v: Record<VarName, number>) => number;

interface Token { kind: 'num' | 'id' | 'op'; text: string; }

function tokenize(src: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) return null;
      out.push({ kind: 'num', text: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i));
      if (!m) return null;
      out.push({ kind: 'id', text: m[0] });
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(c)) {
      out.push({ kind: 'op', text: c });
      i++;
      continue;
    }
    return null;
  }
  return out.length && out.length <= MAX_PLUGIN_EXPRESSION_NODES ? out : null;
}

/** 受限表达式解析器：仅允许变量、数字、白名单函数与四则/幂运算。 */
export function compileForceExpression(expression: string): { ok: true; eval: ExprNode } | { ok: false; error: string } {
  if (typeof expression !== 'string' || !expression.trim()) return { ok: false, error: '表达式为空' };
  if (expression.length > MAX_PLUGIN_EXPRESSION_LEN) return { ok: false, error: '表达式超过长度上限' };
  const tokens = tokenize(expression);
  if (!tokens) return { ok: false, error: '表达式包含非法字符或过长' };
  let pos = 0;
  let nodes = 0;
  const count = (): boolean => ++nodes <= MAX_PLUGIN_EXPRESSION_NODES;
  const peek = (): Token | undefined => tokens[pos];
  const take = (): Token => tokens[pos++];
  const match = (text: string): boolean => { if (peek()?.text === text) { pos++; return true; } return false; };
  const expect = (text: string): boolean => match(text);

  const parseExpr = (): ExprNode | null => {
    let left = parseTerm();
    if (!left) return null;
    while (peek()?.text === '+' || peek()?.text === '-') {
      const op = take().text;
      const right = parseTerm();
      if (!right || !count()) return null;
      const a: ExprNode = left; const b: ExprNode = right;
      left = op === '+' ? (v): number => a(v) + b(v) : (v): number => a(v) - b(v);
    }
    return left;
  };
  const parseTerm = (): ExprNode | null => {
    let left = parsePower();
    if (!left) return null;
    while (peek()?.text === '*' || peek()?.text === '/') {
      const op = take().text;
      const right = parsePower();
      if (!right || !count()) return null;
      const a: ExprNode = left; const b: ExprNode = right;
      left = op === '*' ? (v): number => a(v) * b(v) : (v): number => a(v) / b(v);
    }
    return left;
  };
  const parsePower = (): ExprNode | null => {
    const base = parseUnary();
    if (!base) return null;
    if (match('^')) {
      const exp = parsePower();
      if (!exp || !count()) return null;
      return (v) => Math.pow(base(v), exp(v));
    }
    return base;
  };
  const parseUnary = (): ExprNode | null => {
    if (match('+')) return parseUnary();
    if (match('-')) {
      const inner = parseUnary();
      if (!inner || !count()) return null;
      return (v) => -inner(v);
    }
    return parsePrimary();
  };
  const parsePrimary = (): ExprNode | null => {
    const t = peek();
    if (!t) return null;
    if (t.kind === 'num') {
      take();
      const num = Number(t.text);
      if (!Number.isFinite(num)) return null;
      return () => num;
    }
    if (t.kind === 'id') {
      take();
      if (match('(')) {
        const args: ExprNode[] = [];
        if (!expect(')')) {
          do {
            const a = parseExpr();
            if (!a) return null;
            args.push(a);
          } while (match(','));
          if (!expect(')')) return null;
        }
        if (!count()) return null;
        switch (t.text) {
          case 'sqrt': return args.length === 1 ? (v) => Math.sqrt(args[0](v)) : null;
          case 'abs': return args.length === 1 ? (v) => Math.abs(args[0](v)) : null;
          case 'exp': return args.length === 1 ? (v) => Math.exp(args[0](v)) : null;
          case 'pow': return args.length === 2 ? (v) => Math.pow(args[0](v), args[1](v)) : null;
          case 'min': return args.length === 2 ? (v) => Math.min(args[0](v), args[1](v)) : null;
          case 'max': return args.length === 2 ? (v) => Math.max(args[0](v), args[1](v)) : null;
          default: return null;
        }
      }
      if (!(VARS as readonly string[]).includes(t.text)) return null;
      if (!count()) return null;
      const key = t.text as VarName;
      return (v) => v[key];
    }
    if (match('(')) {
      const inner = parseExpr();
      return inner && expect(')') ? inner : null;
    }
    return null;
  };

  const ast = parseExpr();
  if (!ast || pos !== tokens.length) return { ok: false, error: '表达式语法无效' };
  return { ok: true, eval: ast };
}

export function validateForceSpec(raw: unknown): { ok: true; spec: PluginForceSpec } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['力模型 spec 必须是对象'] };
  }
  const obj = raw as Record<string, unknown>;
  const kernel = obj.kernel as PluginForceKernel;
  if (!KERNELS.includes(kernel)) errors.push('未知力模型 kernel');
  let spec: PluginForceSpec = { kernel };
  if (kernel === 'inverse-power') {
    const exponent = obj.exponent === undefined ? 3 : Number(obj.exponent);
    if (!Number.isFinite(exponent) || exponent < 0.5 || exponent > 6) errors.push('exponent 须在 0.5–6 之间');
    spec = { ...spec, exponent };
  }
  if (kernel === 'harmonic') {
    const strength = obj.strength === undefined ? 1 : Number(obj.strength);
    if (!Number.isFinite(strength) || Math.abs(strength) > 100) errors.push('strength 须在 -100–100 之间');
    spec = { ...spec, strength };
  }
  if (kernel === 'custom') {
    if (typeof obj.expression !== 'string') errors.push('custom 力模型须提供 expression');
    else {
      const parsed = compileForceExpression(obj.expression);
      if (!parsed.ok) errors.push(parsed.error);
      else spec = { ...spec, expression: obj.expression.trim() };
    }
  }
  const maxBodies = obj.maxBodies === undefined ? 64 : Number(obj.maxBodies);
  if (!Number.isInteger(maxBodies) || maxBodies < 1 || maxBodies > MAX_PLUGIN_FORCE_BODIES) {
    errors.push(`maxBodies 须为 1–${MAX_PLUGIN_FORCE_BODIES} 的整数`);
  } else spec = { ...spec, maxBodies };
  return errors.length ? { ok: false, errors } : { ok: true, spec };
}

export function validateIntegrator(raw: unknown): raw is PluginIntegrator {
  return typeof raw === 'string' && (INTEGRATORS as readonly string[]).includes(raw);
}

/** 生成成对求力系数 f，满足 ax += f * gmj * dx（与 DirectSolver.invR3 同构）。 */
function makeFactor(spec: PluginForceSpec): (
  dx: number, dy: number, dz: number, r2: number, eps2: number, G: number, gmj: number,
) => number {
  if (spec.kernel === 'harmonic') {
    const strength = spec.strength ?? 1;
    return (_dx, _dy, _dz, _r2, _eps2, G) => G * strength;
  }
  if (spec.kernel === 'inverse-power') {
    const half = (spec.exponent ?? 3) * 0.5;
    return (_dx, _dy, _dz, _r2, eps2, G) => {
      const s = eps2 > 0 ? eps2 : 1e-12;
      return G * Math.pow(1 / (s + Math.max(0, _r2)), half);
    };
  }
  if (spec.kernel === 'custom') {
    const ast = compileForceExpression(spec.expression ?? '');
    if (!ast.ok) return () => 0;
    let vars: Record<VarName, number> = { dx: 0, dy: 0, dz: 0, r2: 0, eps2: 0, G: 0, gmj: 0, pi: Math.PI };
    return (dx, dy, dz, r2, eps2, G, gmj) => {
      vars.dx = dx; vars.dy = dy; vars.dz = dz; vars.r2 = r2;
      vars.eps2 = eps2; vars.G = G; vars.gmj = gmj;
      return ast.eval(vars);
    };
  }
  return (_dx, _dy, _dz, r2, eps2, G) => {
    const s = r2 + eps2;
    if (!(s > 0)) return 0;
    return G / (s * Math.sqrt(s));
  };
}

/** 把经过校验的插件力核编译为可直接替换 World.solver 的 ForceSolver。 */
export function createPluginForceSolver(spec: PluginForceSpec, baseKind: EngineKind): ForceSolver {
  const factor = makeFactor(spec);
  const maxBodies = spec.maxBodies ?? 64;
  const fallback = new DirectSolver();
  return {
    kind: baseKind,
    compute(b: BodySet, p: PhysicsParams): void {
      if (b.n > maxBodies) { fallback.compute(b, p); return; }
      const { x, y, z, ax, ay, az } = b;
      const n = b.n;
      const G = p.G;
      const eps2 = p.softening * p.softening;
      const useZ = b.dimensions === 3;
      const gm = new Float64Array(n);
      const ratio = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        gm[i] = b.gravMass(i);
        ratio[i] = b.gravRatio(i);
      }
      ax.fill(0, 0, n); ay.fill(0, 0, n); az.fill(0, 0, n);
      for (let i = 0; i < n; i++) {
        const gmi = gm[i];
        if (gmi === 0) continue;
        const ratioI = ratio[i];
        const xi = x[i]; const yi = y[i]; const zi = useZ ? z[i] : 0;
        let axi = 0; let ayi = 0; let azi = 0;
        for (let j = i + 1; j < n; j++) {
          const gmj = gm[j];
          if (gmj === 0) continue;
          const dx = x[j] - xi; const dy = y[j] - yi; const dz = useZ ? z[j] - zi : 0;
          const r2 = dx * dx + dy * dy + dz * dz;
          let f = factor(dx, dy, dz, r2, eps2, G, gmj);
          if (!Number.isFinite(f)) f = 0;
          else f = Math.max(-MAX_FACTOR, Math.min(MAX_FACTOR, f));
          const fx = f * gmj * dx; const fy = f * gmj * dy; const fz = f * gmj * dz;
          axi += fx; ayi += fy; azi += fz;
          const rj = ratio[j];
          ax[j] -= f * gmi * dx * rj;
          ay[j] -= f * gmi * dy * rj;
          if (useZ) az[j] -= f * gmi * dz * rj;
        }
        ax[i] += Number.isFinite(axi) ? axi * ratioI : 0;
        ay[i] += Number.isFinite(ayi) ? ayi * ratioI : 0;
        if (useZ) az[i] += Number.isFinite(azi) ? azi * ratioI : 0;
      }
    },
    report(): { escaped: number; note: string | null } {
      return { escaped: 0, note: `插件力核：${spec.kernel}（≤${maxBodies} 体）` };
    },
  };
}

/** 从已启用插件的注册 spec 中提取当前生效的物理内核配置。 */
export function extractKernelFromRecords(records: PluginRecord[]): {
  config: PluginKernelConfig | null;
  warnings: string[];
} {
  const warnings: string[] = [];
  let force: PluginForceSpec | null = null;
  let forceSource = '';
  let integrator: PluginIntegrator | null = null;
  let integratorSource = '';
  for (const r of records) {
    if (!r.enabled || r.status !== 'active') continue;
    const specs = r.specs ?? {};
    for (const [key, raw] of Object.entries(specs)) {
      if (key.startsWith('force-model:')) {
        const check = validateForceSpec(raw);
        if (check.ok) { force = check.spec; forceSource = `${r.manifest.id} / ${key.slice(12)}`; }
        else warnings.push(`${r.manifest.id} 力模型无效：${check.errors.join('；')}`);
      } else if (key.startsWith('solver:')) {
        const obj = raw as Record<string, unknown> | undefined;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          if (obj.integrator !== undefined) {
            if (validateIntegrator(obj.integrator)) { integrator = obj.integrator; integratorSource = `${r.manifest.id} / ${key.slice(7)}`; }
            else warnings.push(`${r.manifest.id} 积分器无效：${String(obj.integrator)}`);
          }
          if (obj.force !== undefined) {
            const check = validateForceSpec(obj.force);
            if (check.ok) { force = check.spec; forceSource = `${r.manifest.id} / ${key.slice(7)}`; }
            else warnings.push(`${r.manifest.id} 力模型无效：${check.errors.join('；')}`);
          }
        }
      }
    }
  }
  if (!force && !integrator) return { config: null, warnings };
  return {
    config: {
      force,
      integrator,
      source: [forceSource && `力核 ${forceSource}`, integratorSource && `积分器 ${integratorSource}`].filter(Boolean).join(' · '),
    },
    warnings,
  };
}
