/**
 * 人类可玩性验收：用「正确策略 + 0.2s 反应延迟 + 操作量化」模拟真人操控，
 * 而非完美 autopilot。验证着陆器/对接在人类反应速度下的通关率不低于阈值。
 */
import { LANDER_LEVELS, createLevelState, step, autopilot } from '../src/features/lunar-lander/sim.ts';
import { DOCK_LEVELS, createDock, stepDock, portPosition, wrapAngle, DOCK_CONFIG } from '../src/features/docking/sim.ts';

const REACTION_TICKS = 12; // 0.2s @60fps
const THRUST_STEP = 0.05;
const ANGLE_STEP = 5;
const CTRL_STEP = 0.25;

function landerRun(li) {
  const cfg = LANDER_LEVELS[li].config;
  let s = createLevelState(li), t = 0, cur = { thrust: 0, angle: 0 };
  while (s.status === 'flying' && t < 60 * 90) {
    if (t % REACTION_TICKS === 0) {
      const a = autopilot(s, cfg);
      cur = { thrust: Math.round(a.thrust / THRUST_STEP) * THRUST_STEP, angle: Math.round(a.angle / ANGLE_STEP) * ANGLE_STEP };
    }
    s = step(s, cfg, cur.thrust, cur.angle, 1 / 60); t++;
  }
  return s;
}

function dockAuto(s) {
  const p = portPosition(s), dx = p.x - s.x, dy = p.y - s.y, dist = Math.hypot(dx, dy);
  const desired = Math.atan2(dy, dx), ts = Math.min(6, dist * 0.35);
  const evx = Math.cos(desired) * ts - s.vx, evy = Math.sin(desired) * ts - s.vy;
  const c = Math.cos(s.theta), sn = Math.sin(s.theta);
  return {
    thrust: Math.max(-1, Math.min(1, (evx * c + evy * sn) / DOCK_CONFIG.thrustAccel * 6)),
    strafe: Math.max(-1, Math.min(1, (-evx * sn + evy * c) / DOCK_CONFIG.strafeAccel * 6)),
    rotate: Math.max(-1, Math.min(1, (wrapAngle((dist < 30 ? s.targetAngle : desired) - s.theta) * 2
      - (s.omega - DOCK_LEVELS[s.level].targetSpin) * 1.2) / DOCK_CONFIG.angularAccel)),
  };
}

function dockRun(lv) {
  let s = createDock(lv), t = 0, cur = { thrust: 0, strafe: 0, rotate: 0 };
  while (s.status === 'flying' && t < 60 * 100) {
    if (t % REACTION_TICKS === 0) {
      const a = dockAuto(s);
      cur = { thrust: Math.round(a.thrust / CTRL_STEP) * CTRL_STEP,
        strafe: Math.round(a.strafe / CTRL_STEP) * CTRL_STEP,
        rotate: Math.round(a.rotate / CTRL_STEP) * CTRL_STEP };
    }
    s = stepDock(s, cur, 1 / 60); t++;
  }
  return s;
}

let ok = true;
const ll = Array.from({ length: 50 }, (_, i) => landerRun(i).status === 'landed').filter(Boolean).length;
const dk = Array.from({ length: 50 }, (_, i) => dockRun(i).status === 'docked').filter(Boolean).length;
console.log(`着陆器 人类0.2s反应: ${ll}/50 着陆 ${ll >= 45 ? 'PASS' : 'FAIL'}`);
console.log(`对接   人类0.2s反应: ${dk}/50 成功 ${dk >= 44 ? 'PASS' : 'FAIL'}`);
ok = ll >= 45 && dk >= 44;
process.exit(ok ? 0 : 1);
