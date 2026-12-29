/**
 * 物理 Worker：所有 O(N²)/O(N log N)/FFT 计算都在这里跑，主线程只负责渲染与交互。
 * 这样即使单步要 200ms，界面输入、拖拽、缩放也不会卡死。
 */

import { bodiesFromSet } from '../core/config/serialize';
import { createCheckpoint } from '../core/checkpoint';
import { World } from '../core/world';
import { createPluginForceSolver, validateForceSpec, validateIntegrator, type PluginForceSpec, type PluginIntegrator } from '../plugins/physics-bridge';
import type { ToWorker, FromWorker } from './protocol';

interface WorkerScope {
  postMessage(message: FromWorker): void;
  onmessage: ((ev: MessageEvent<ToWorker>) => void) | null;
}

const scope = globalThis as unknown as WorkerScope;

let world: World | null = null;
/** 插件注入的内核在重建世界后仍需保持，故在 Worker 侧留存。 */
let activeForce: PluginForceSpec | null = null;
let activeIntegrator: PluginIntegrator | null = null;

function post(msg: FromWorker): void {
  scope.postMessage(msg);
}

function applyPluginKernel(force: unknown, integrator: unknown): void {
  let message = '已恢复内置物理内核';
  let forceSpec: PluginForceSpec | null = null;
  let integratorSpec: PluginIntegrator | null = null;
  if (force !== null && force !== undefined) {
    const check = validateForceSpec(force);
    if (check.ok) forceSpec = check.spec;
    else message = `插件力核无效：${check.errors.join('；')}`;
  }
  if (integrator !== null && integrator !== undefined) {
    if (validateIntegrator(integrator)) integratorSpec = integrator;
    else message = `插件积分器无效：${String(integrator)}`;
  }
  activeForce = forceSpec;
  activeIntegrator = integratorSpec;
  if (world) {
    world.setPluginForce(forceSpec ? createPluginForceSolver(forceSpec, world.strategy.engine) : null);
    world.setIntegratorOverride(integratorSpec);
  }
  if (forceSpec || integratorSpec) {
    message = [
      forceSpec ? `力核 ${forceSpec.kernel}（≤${forceSpec.maxBodies ?? 64} 体）` : '',
      integratorSpec ? `积分器 ${integratorSpec}` : '',
    ].filter(Boolean).join(' + ') + ' 已接入物理 Worker';
  }
  post({ type: 'plugin-force-status', active: !!(forceSpec || integratorSpec), message });
}

let metricsCounter = 0;
let metricsStepTarget = 1;

function pushFrame(): void {
  if (!world) return;
  const diag = world.diagnostics();
  post({
    type: 'frame',
    snapshot: world.snapshot(),
    diagnostics: diag,
    strategy: world.strategy,
  });
  // C1：自适应采样，目标每秒约 20 条（Worker 不直接知道 fps，用步数节流）
  if (world.stellarEvents.length) {
    post({ type: 'events', items: world.stellarEvents.slice() });
    world.stellarEvents.length = 0;
    world.flashes.length = 0;
  }
  if (++metricsCounter >= metricsStepTarget) {
    metricsCounter = 0;
    post({ type: 'metrics', sample: world.metricsSample() });
    post({ type: 'perf', sample: world.perfSample() });
  }
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case 'init': {
        const t0 = performance.now();
        world = new World({
          init: msg.init,
          physics: msg.physics,
          view: msg.view,
          bodies: msg.bodies,
        });
        const buildMs = performance.now() - t0;
        if (activeForce || activeIntegrator) applyPluginKernel(activeForce, activeIntegrator);
        post({
          type: 'ready',
          strategy: world.strategy,
          snapshot: world.snapshot(),
          diagnostics: world.diagnostics(),
          buildMs,
        });
        break;
      }
      case 'advance': {
        if (!world) return;
        const steps = Math.max(0, Math.min(64, Math.floor(msg.steps)));
        try {
          for (let i = 0; i < steps; i++) world.step();
        } catch (err) {
          post({ type: 'error', message: `模拟步异常：${err instanceof Error ? err.message : String(err)}` });
          return;
        }
        pushFrame();
        break;
      }
      case 'physics': {
        if (!world) return;
        world.setPhysics(msg.physics);
        pushFrame();
        break;
      }
      case 'view': {
        if (!world) return;
        world.setView(msg.view);
        pushFrame();
        break;
      }
      case 'frame': {
        pushFrame();
        break;
      }
      case 'request-bodies': {
        if (!world) return;
        post({ type: 'bodies', bodies: bodiesFromSet(world.bodies) });
        break;
      }
      case 'request-checkpoint': {
        if (!world) return;
        post({ type: 'checkpoint', checkpoint: createCheckpoint(world) });
        break;
      }
      case 'add-bodies': {
        if (!world) return;
        world.addBodies(msg.bodies);
        pushFrame();
        break;
      }
      case 'remove-body': {
        if (!world) return;
        world.removeBody(msg.index);
        pushFrame();
        break;
      }
      case 'remove-drift': {
        if (!world) return;
        world.removeDrift(msg.centerPosition);
        pushFrame();
        break;
      }
      case 'request-field': {
        if (!world) return;
        const slice = world.fieldSlice();
        if (slice) post({ type: 'field', size: slice.size, data: slice.data });
        break;
      }
      case 'request-trail': {
        if (!world) return;
        const t = world.trailData(msg.indices);
        post({ type: 'trail', filled: t.filled, points: t.points, indices: msg.indices, data: t.data });
        break;
      }
      case 'plugin-kernel': {
        applyPluginKernel(msg.force, msg.integrator);
        pushFrame();
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
