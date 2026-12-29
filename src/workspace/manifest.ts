/**
 * Run Manifest：不可变运行清单。
 * 记录一次运行的完整输入哈希、求解配置、版本与结果哈希，作为复现与审计的唯一凭据。
 */

import type { SimulationConfig } from '../core/types';
import { hashObject, sha256Hex } from './hash';

export const APP_VERSION = '4.2.0';
export const WORKER_VERSION = 'nbody-physics-worker/v1';
export const MANIFEST_FORMAT = 'nbody-studio/run-manifest/v1';

export type RunStatus = 'success' | 'failed' | 'stopped' | 'reproduced';

export interface RunManifest {
  readonly format: typeof MANIFEST_FORMAT;
  readonly run_id: string;
  readonly project_id: string;
  readonly project_version: number;
  readonly scene_hash: string;
  readonly config_hash: string;
  readonly solver: string;
  readonly integrator: string;
  readonly time_step: number;
  readonly softening: number;
  readonly random_seed: number;
  readonly body_count: number;
  readonly dimensions: 2 | 3;
  readonly engine: string;
  readonly app_version: string;
  readonly worker_version: string;
  readonly start_time: string;
  readonly end_time: string;
  readonly duration: number;
  readonly result_hash: string;
  readonly status: RunStatus;
  readonly error: string | null;
}

export interface ManifestInput {
  project_id: string;
  project_version: number;
  config: SimulationConfig;
  scene_hash?: string;
  config_hash?: string;
  result_hash?: string;
  start_time?: string;
  end_time?: string;
  duration?: number;
  status?: RunStatus;
  error?: string | null;
  app_version?: string;
  worker_version?: string;
  run_id?: string;
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(obj);
  }
  return obj;
}

/** 初始化场景哈希：显式天体用逐体数据，生成器用 init 参数。 */
export async function sceneHashOf(config: SimulationConfig): Promise<string> {
  return hashObject({ bodies: config.bodies ?? null, init: config.init, dimensions: config.dimensions });
}

/** 求解相关配置哈希（不含 view/run/meta，避免显示设置影响复现判定）。 */
export async function configHashOf(config: SimulationConfig): Promise<string> {
  return hashObject({
    schema: config.schema,
    version: config.version,
    dimensions: config.dimensions,
    physics: config.physics,
    init: config.init,
    stellar: config.stellar ?? null,
    bodies: config.bodies ?? null,
  });
}

/** 生成唯一 run_id（时间 + 输入哈希 + 随机熵，防止同毫秒重复）。 */
export async function makeRunId(configHash: string): Promise<string> {
  const entropy = `${Date.now()}-${Math.random()}-${globalThis.crypto?.randomUUID?.() ?? ''}`;
  return `run-${(await sha256Hex(entropy)).slice(0, 8)}-${configHash.slice(0, 12)}`;
}

/** 创建并冻结 Run Manifest；创建后任何修改都会抛错或静默无效（严格模式抛错）。 */
export async function createRunManifest(input: ManifestInput): Promise<RunManifest> {
  const cfg = input.config;
  const configHash = input.config_hash ?? await configHashOf(cfg);
  const sceneHash = input.scene_hash ?? await sceneHashOf(cfg);
  const startTime = input.start_time ?? new Date().toISOString();
  const endTime = input.end_time ?? startTime;
  const manifest: RunManifest = {
    format: MANIFEST_FORMAT,
    run_id: input.run_id ?? await makeRunId(configHash),
    project_id: input.project_id,
    project_version: input.project_version,
    scene_hash: sceneHash,
    config_hash: configHash,
    solver: cfg.physics.engine,
    integrator: cfg.physics.integrator,
    time_step: cfg.physics.dt,
    softening: cfg.physics.softening,
    random_seed: cfg.init.seed,
    body_count: cfg.bodies?.length ?? cfg.init.count,
    dimensions: cfg.physics.dimensions,
    engine: cfg.physics.engine,
    app_version: input.app_version ?? APP_VERSION,
    worker_version: input.worker_version ?? WORKER_VERSION,
    start_time: startTime,
    end_time: endTime,
    duration: input.duration ?? 0,
    result_hash: input.result_hash ?? '',
    status: input.status ?? 'success',
    error: input.error ?? null,
  };
  return deepFreeze(manifest);
}

const HASH_RE = /^[0-9a-f]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** 严格校验外部输入的 Manifest；返回错误列表而非抛错，便于 UI 展示。 */
export function validateRunManifest(raw: unknown): { ok: boolean; manifest: RunManifest | null; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, manifest: null, errors: ['Run Manifest 根节点必须是 JSON 对象'] };
  }
  const m = raw as Record<string, unknown>;
  if (m.format !== MANIFEST_FORMAT) errors.push(`format 必须为 ${MANIFEST_FORMAT}`);
  for (const k of ['run_id', 'project_id', 'scene_hash', 'config_hash', 'solver', 'integrator', 'engine', 'app_version', 'worker_version', 'start_time', 'end_time', 'result_hash'] as const) {
    if (typeof m[k] !== 'string' || !(m[k] as string).trim()) errors.push(`${k} 必须是非空字符串`);
  }
  for (const k of ['scene_hash', 'config_hash', 'result_hash'] as const) {
    if (typeof m[k] === 'string' && !HASH_RE.test(m[k] as string)) errors.push(`${k} 必须是 64 位 SHA-256 十六进制摘要`);
  }
  for (const k of ['start_time', 'end_time'] as const) {
    if (typeof m[k] === 'string' && !ISO_RE.test(m[k] as string)) errors.push(`${k} 必须是 ISO 时间字符串`);
  }
  if (!Number.isInteger(m.project_version) || (m.project_version as number) < 1) errors.push('project_version 必须是正整数');
  for (const k of ['time_step', 'softening', 'duration'] as const) {
    if (typeof m[k] !== 'number' || !Number.isFinite(m[k])) errors.push(`${k} 必须是有限数字`);
  }
  if (typeof m.time_step === 'number' && m.time_step <= 0) errors.push('time_step 必须大于 0');
  if (typeof m.softening === 'number' && m.softening < 0) errors.push('softening 不能为负');
  if (typeof m.duration === 'number' && m.duration < 0) errors.push('duration 不能为负');
  if (!Number.isInteger(m.random_seed) || !Number.isInteger(m.body_count) || (m.body_count as number) < 0) {
    errors.push('random_seed 与 body_count 必须是整数且 body_count >= 0');
  }
  if (m.dimensions !== 2 && m.dimensions !== 3) errors.push('dimensions 必须是 2 或 3');
  if (!['success', 'failed', 'stopped', 'reproduced'].includes(String(m.status))) errors.push('status 非法');
  if (m.error !== null && typeof m.error !== 'string') errors.push('error 必须是字符串或 null');
  if (errors.length) return { ok: false, manifest: null, errors };
  return { ok: true, manifest: deepFreeze({ ...m } as unknown as RunManifest), errors: [] };
}

export function manifestToJSON(m: RunManifest, pretty = true): string {
  return JSON.stringify(m, null, pretty ? 2 : 0);
}

export function parseRunManifest(text: string): { ok: boolean; manifest: RunManifest | null; errors: string[] } {
  try {
    return validateRunManifest(JSON.parse(text));
  } catch (err) {
    return { ok: false, manifest: null, errors: [`Run Manifest JSON 语法错误：${err instanceof Error ? err.message : String(err)}`] };
  }
}

/** 语义化版本比较：-1 小于、0 相等、1 大于。 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const pa = a.split('.').map((s) => Number.parseInt(s, 10) || 0);
  const pb = b.split('.').map((s) => Number.parseInt(s, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

export interface ReproCheck {
  ok: boolean;
  warnings: string[];
  errors: string[];
}

/** 复现前检查环境版本一致性；版本不同返回明确警告，不可复现条件返回错误。 */
export function checkReproEnvironment(
  manifest: RunManifest,
  appVersion = APP_VERSION,
  workerVersion = WORKER_VERSION,
): ReproCheck {
  const warnings: string[] = [];
  const errors: string[] = [];
  if (appVersion !== manifest.app_version) {
    warnings.push(`应用版本不同：清单 ${manifest.app_version}，当前 ${appVersion}；结果哈希可能不复现。`);
  }
  if (workerVersion !== manifest.worker_version) {
    errors.push(`物理内核版本不兼容：清单 ${manifest.worker_version}，当前 ${workerVersion}；无法保证复现。`);
  }
  if (manifest.status === 'failed') {
    errors.push(`该运行原本失败：${manifest.error ?? '未知错误'}，不能作为成功基线复现。`);
  }
  if (!manifest.result_hash || !HASH_RE.test(manifest.result_hash)) {
    errors.push('清单缺少有效 result_hash，无法验证复现结果。');
  }
  return { ok: errors.length === 0, warnings, errors };
}
