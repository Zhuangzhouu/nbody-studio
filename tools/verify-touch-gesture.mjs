import { dismissWelcome } from './welcome-helper.mjs';
/** 验收：触屏滑动相机手势不应误触发长按创建天体。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await p.goto((await findDevServer()), { waitUntil: 'networkidle' });
await p.waitForSelector('#evo-timeline');
// 教程在页面加载 900ms 后才启动（app.ts:278），必须等它出现再跳过，
// 否则会在教程弹出前误判为「无需跳过」，随后被遮罩拦截点击。
await dismissWelcome(p);
await p.waitForSelector('#tutorial-overlay', { timeout: 5000 }).catch(() => {});
if (await p.locator('#tutorial-overlay').count()) {
  await p.locator('#tutorial-skip').click({ timeout: 5000 }).catch(() => {});
  await p.waitForFunction(() => {
    const el = document.querySelector('#tutorial-overlay');
    return !el || el.style.display === 'none';
  }, null, { timeout: 5000 }).catch(() => {});
}
await p.locator('#btn-play').click(); // 暂停，避免并合影响计数
const n0 = (await p.locator('#hud-n').textContent() || '').trim();
const box = await p.locator('#stage').boundingBox();
const x = box.x + box.width / 2, y = box.y + 120;
// 模拟按下 → 滑动 60px → 停留 700ms → 抬起（旧代码会在 500ms 误创建）
await p.evaluate(async ({ x, y }) => {
  const c = document.querySelector('#stage');
  c.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
  c.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, pointerType: 'touch', clientX: x + 60, clientY: y + 30, bubbles: true }));
  await new Promise(r => setTimeout(r, 700));
  c.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: x + 60, clientY: y + 30, bubbles: true }));
}, { x, y });
await p.waitForTimeout(200);
const n1 = (await p.locator('#hud-n').textContent() || '').trim();
console.log(`${n0 === n1 ? 'PASS' : 'FAIL'} 触屏滑动不误创建天体 · n ${n0} -> ${n1}`);
await b.close();
