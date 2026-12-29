/**
 * 可复现运行执行器：在纯逻辑 World 上按 Manifest 执行确定性推演，
 * 以最终逐体状态 + 诊断摘要计算 result_hash，并校验环境版本一致性。
 */

import { validateConfig } from '../core/config/validate';
import type { MetricsSample, SimulationConfig, StellarEvent } from '../core/types';
import { World } from '../core/world';
import { hashObject } from './hash';
import {
  APP_VERSION,
  WORKER_VERSION,
  checkReproEnvironment,
  createRunManifest,
  type RunManifest,
} from './manifest';

export interface ReproOptions {
  project_id: string;
  project_version: number;
  steps: number;
  manifest?: RunManifest;
  app_version?: string;
  worker_version?: string;
  start_time?: string;
}

export interface ReproOutcome {
  ok: boolean;
  manifest: RunManifest | null;
  config: SimulationConfig | null;
  metrics: MetricsSample[];
  events: StellarEvent[];
  errors: string[];
  warnings: string[];
  /** 与基线 Manifest 的 result_hash 是否一致（未提供基线时为 null）。 */
  hashMatches: boolean | null;
}

function finiteState(world: World): boolean {
  const b = world.bodies;
  for (let i = 0; i < b.n; i++) {
    if (![b.x[i], b.y[i], b.z[i], b.vx[i], b.vy[i], b.vz[i], b.mass[i], b.grav[i]]
      .every(Number.isFinite)) return false;
  }
  return true;
}

/** 从运行时状态计算确定性结果摘要。 */
export async function resultHashOf(world: World): Promise<string> {
  const b = world.bodies;
  const bodies: Array<[number, number, number, number, number, number, number, number, number]> = [];
  for (let i = 0; i < b.n; i++) {
    bodies.push([
      b.x[i], b.y[i], b.z[i], b.vx[i], b.vy[i], b.vz[i],
      b.mass[i], b.grav[i], b.starType[i],
    ]);
  }
  const d = world.diagnostics();
  return hashObject({
    step: world.stepCount,
    time: world.time,
    bodies,
    totalEnergy: d.totalEnergy,
    angularMomentum: d.angularMomentum,
    collisions: d.collisions,
    merged: d.merged,
  });
}

/** 执行一次确定性运行；校验输入、版本与数值健康，任何失败均明确返回错误。 */
export async function executeReproducibleRun(
  rawConfig: SimulationConfig,
  options: ReproOptions,
): Promise<ReproOutcome> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = validateConfig(rawConfig);
  if (!parsed.ok || !parsed.config) {
    return { ok: false, manifest: null, config: null, metrics: [], events: [], errors: parsed.errors, warnings, hashMatches: null };
  }
  const config = parsed.config;
  const appVersion = options.app_version ?? APP_VERSION;
  const workerVersion = options.worker_version ?? WORKER_VERSION;
  const startTime = options.start_time ?? new Date().toISOString();

  if (!Number.isInteger(options.steps) || options.steps < 0 || options.steps > 100_000) {
    return { ok: false, manifest: null, config, metrics: [], events: [], errors: ['steps 必须是 0..100000 的整数'], warnings, hashMatches: null };
  }

  if (options.manifest) {
    const check = checkReproEnvironment(options.manifest, appVersion, workerVersion);
    warnings.push(...check.warnings);
    if (!check.ok) {
      return { ok: false, manifest: null, config, metrics: [], events: [], errors: check.errors, warnings, hashMatches: false };
    }
  }

  let world: World;
  try {
    world = new World(config);
  } catch (err) {
    return {
      ok: false, manifest: null, config, metrics: [], events: [],
      errors: [`创建 World 失败：${err instanceof Error ? err.message : String(err)}`],
      warnings, hashMatches: null,
    };
  }

  const metrics: MetricsSample[] = [world.metricsSample()];
  const events: StellarEvent[] = [];
  const startedAt = performance.now();
  for (let s = 0; s < options.steps; s++) {
    try {
      world.step();
    } catch (err) {
      const msg = `第 ${s + 1} 步物理计算失败：${err instanceof Error ? err.message : String(err)}`;
      const manifest = await createRunManifest({
        project_id: options.project_id,
        project_version: options.project_version,
        config,
        start_time: startTime,
        end_time: new Date().toISOString(),
        duration: performance.now() - startedAt,
        status: 'failed',
        error: msg,
        app_version: appVersion,
        worker_version: workerVersion,
      });
      return { ok: false, manifest, config, metrics, events, errors: [msg], warnings, hashMatches: false };
    }
    metrics.push(world.metricsSample());
    if (world.stellarEvents.length) events.push(...world.stellarEvents);
    if (!finiteState(world)) {
      const msg = `第 ${s + 1} 步出现 NaN/Infinity 数值异常，运行已中止`;
      const manifest = await createRunManifest({
        project_id: options.project_id,
        project_version: options.project_version,
        config,
        start_time: startTime,
        end_time: new Date().toISOString(),
        duration: performance.now() - startedAt,
        status: 'failed',
        error: msg,
        app_version: appVersion,
        worker_version: workerVersion,
      });
      return { ok: false, manifest, config, metrics, events, errors: [msg], warnings, hashMatches: false };
    }
  }

  const resultHash = await resultHashOf(world);
  const manifest = await createRunManifest({
    project_id: options.project_id,
    project_version: options.project_version,
    config,
    result_hash: resultHash,
    start_time: startTime,
    end_time: new Date().toISOString(),
    duration: performance.now() - startedAt,
    status: options.manifest ? 'reproduced' : 'success',
    app_version: appVersion,
    worker_version: workerVersion,
  });

  const hashMatches = options.manifest ? (resultHash === options.manifest.result_hash) : null;
  if (hashMatches === false) {
    errors.push(`结果哈希不一致：清单 ${options.manifest!.result_hash.slice(0, 16)}…，实际 ${resultHash.slice(0, 16)}…；环境版本或输入可能已变化。`);
  }
  if (options.manifest && options.manifest.config_hash !== manifest.config_hash) {
    errors.push('当前配置哈希与清单 config_hash 不一致，无法复现当时的初始场景。');
  }
  return {
    ok: errors.length === 0,
    manifest,
    config,
    metrics,
    events,
    errors,
    warnings,
    hashMatches,
  };
}
