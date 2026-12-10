/** 验收：游戏大屏舞台——画布放大占屏、交互保持、ESC 退出、零报错。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';

const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`CONSOLE: ${m.text()}`); });
const ck = (n, ok, d = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' · ' + d : ''}`);
const wait = (ms) => page.waitForTimeout(ms);
const vp = page.viewportSize();

async function openModule(id) {
  const visible = await page.locator('#module-launcher').isVisible().catch(() => false);
  if (!visible) { await page.locator('#btn-modules').evaluate(el => el.click()); await wait(120); }
  await page.locator(`[data-module="${id}"]`).evaluate(el => el.click());
  await wait(350);
}

await page.goto(URL + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate(el => el.click());
await wait(1000);
await dismissWelcomeAndTutorial(page);

async function testGame(cardId, canvasSel, btnSel) {
  await openModule(cardId);
  // 线上动态 import 较慢，显式等按钮挂载后再断言（避免固定 sleep 竞态）
  await page.locator(btnSel).waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
  ck(`${cardId}: 大屏按钮存在`, await page.locator(btnSel).count() === 1);
  const before = await page.locator(canvasSel).boundingBox();
  const beforeRatio = (before.width * before.height / (vp.width * vp.height) * 100).toFixed(1);
  // 逻辑宽高比：侧栏里画布被 CSS 压扁，大屏应按 canvas 内部宽高比还原
  const logical = await page.locator(canvasSel).evaluate(el => ({ w: el.width, h: el.height }));
  const logicalRatio = logical.w / logical.h;

  await page.locator(btnSel).evaluate(el => el.click());
  await wait(300);
  ck(`${cardId}: 覆盖层显示`, await page.locator('#game-stage-overlay').isVisible());
  const after = await page.locator(canvasSel).boundingBox();
  const afterRatio = (after.width * after.height / (vp.width * vp.height) * 100).toFixed(1);
  ck(`${cardId}: 画布放大`, after.width > before.width * 1.5, `${Math.round(before.width)}→${Math.round(after.width)}px, 占屏 ${beforeRatio}%→${afterRatio}%`);
  ck(`${cardId}: 画布不溢出视口`, after.width <= vp.width && after.height <= vp.height);
  // 大屏按画布逻辑宽高比显示（不再像侧栏那样被压扁）
  const ratioAfter = after.width / after.height;
  ck(`${cardId}: 逻辑宽高比正确`, Math.abs(ratioAfter - logicalRatio) < 0.02,
    `显示 ${ratioAfter.toFixed(2)} vs 逻辑 ${logicalRatio.toFixed(2)}`);

  // ESC 退出
  await page.keyboard.press('Escape');
  await wait(250);
  ck(`${cardId}: ESC 退出`, !(await page.locator('#game-stage-overlay').isVisible()));
  const restored = await page.locator(canvasSel).boundingBox();
  ck(`${cardId}: 尺寸恢复`, Math.abs(restored.width - before.width) < 3, `${Math.round(restored.width)} vs ${Math.round(before.width)}`);
}

await testGame('warp-runner', '#wr-canvas', '#gs-btn-warp-runner-panel');
await testGame('docking', '#dk-canvas', '#gs-btn-docking-panel');
await testGame('meteor-defense', '#md-canvas', '#gs-btn-meteor-defense-panel');

// 大屏下交互仍生效：曲速穿行点开始 + 键盘移动
await openModule('warp-runner');
await page.locator('#gs-btn-warp-runner-panel').evaluate(el => el.click());
await wait(200);
await page.locator('#wr-start').evaluate(el => el.click());
await wait(500);
const hud = await page.locator('#wr-hud').textContent();
ck('大屏下游戏 HUD 运行', /得分|护盾/.test(hud || ''), hud?.slice(0, 30));
await page.keyboard.down('ArrowRight'); await wait(120); await page.keyboard.up('ArrowRight');
ck('大屏下键盘交互无异常', errs.length === 0);
// 退出按钮
await page.locator('#gs-exit').evaluate(el => el.click());
await wait(200);
ck('退出按钮生效', !(await page.locator('#game-stage-overlay').isVisible()));

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
