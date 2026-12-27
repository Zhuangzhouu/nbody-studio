import { describe, it, expect } from 'vitest';
import { Camera } from '../src/render/camera';

describe('移动端相机视口偏移（offsetX / offsetY）', () => {
  it('2D 投影与反投影在偏移下互逆', () => {
    const cam = new Camera();
    cam.cx = 3;
    cam.cy = -2;
    cam.zoom = 12;
    cam.offsetX = -164;
    cam.offsetY = -162;
    const w = 844, h = 390;
    for (const [wx, wy] of [[0, 0], [3, -2], [-5.2, 8.7]]) {
      const p = cam.project(wx, wy, 0, w, h);
      const back = cam.screenToWorldPlane(p.x, p.y, w, h);
      expect(back.x).toBeCloseTo(wx, 8);
      expect(back.y).toBeCloseTo(wy, 8);
    }
  });

  it('3D 投影与反投影在偏移下互逆', () => {
    const cam = new Camera();
    cam.dimensions = 3;
    cam.targetX = 1;
    cam.targetY = -1;
    cam.targetZ = 0.5;
    cam.zoom = 9;
    cam.distance = 40;
    cam.offsetX = -120;
    cam.offsetY = 24;
    // screenToWorldPlane 投影到过 target 的视平面：取该平面上的点才严格互逆
    const q = cam.project(1, -1, 0.5, 844, 390);
    const back = cam.screenToWorldPlane(q.x, q.y, 844, 390);
    expect(back.x).toBeCloseTo(1, 6);
    expect(back.y).toBeCloseTo(-1, 6);
  });

  it('fit / fit3 按可见区域缩放，避免被抽屉遮挡', () => {
    const cam = new Camera();
    cam.offsetY = -120;
    cam.fit([-10, -10, 10, 10], 844, 390);
    const scaleFull = new Camera();
    scaleFull.fit([-10, -10, 10, 10], 844, 390);
    expect(cam.zoom).toBeLessThan(scaleFull.zoom);
    expect(cam.zoom).toBeGreaterThan(0);

    const cam3 = new Camera();
    cam3.offsetX = -260;
    cam3.fit3([-10, -10, -10, 10, 10, 10], 844, 390);
    const full3 = new Camera();
    full3.fit3([-10, -10, -10, 10, 10, 10], 844, 390);
    expect(cam3.zoom).toBeLessThan(full3.zoom);
  });

  it('zoomAt 在偏移下保持锚点不动', () => {
    const cam = new Camera();
    cam.cx = 2;
    cam.cy = -1;
    cam.zoom = 10;
    cam.offsetX = -80;
    cam.offsetY = -160;
    const before = cam.screenToWorldPlane(195, 200, 390, 844);
    cam.zoomAt(195, 200, 1.5, 390, 844);
    const after = cam.screenToWorldPlane(195, 200, 390, 844);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 8);
  });
});
