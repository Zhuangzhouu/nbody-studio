/** 验收：宣传片录制版打开即播放，且有可用的播放控制条（含移动端）。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';

const BASE = process.env.URL || (await findDevServer()) + 'showcase/canvas.html';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
const check = (name, ok, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);

async function run(viewport, label) {
  const page = await browser.newPage({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  page.on('pageerror', (e) => errors.push(`${label} PAGE ${String(e)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label} ${m.text()}`); });
  await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__canvasPromo?.ready, null, { timeout: 20000 });

  const t0 = await page.evaluate(() => window.__canvasPromo.current);
  await page.waitForTimeout(1400);
  const t1 = await page.evaluate(() => window.__canvasPromo.current);
  check(`${label} 打开即自动播放`, t1 - t0 > 0.8, `${t0.toFixed(2)} -> ${t1.toFixed(2)}`);

  const bar = await page.locator('#pc-controls').boundingBox();
  check(`${label} 控制条在视口内`, !!bar && bar.x >= 0 && bar.x + bar.width <= viewport.width + 1 && bar.y + bar.height <= viewport.height + 1, JSON.stringify(bar));

  await page.locator('#pc-play').click();
  const paused = await page.evaluate(() => window.__canvasPromo.current);
  await page.waitForTimeout(500);
  const still = await page.evaluate(() => window.__canvasPromo.current);
  check(`${label} 暂停生效`, Math.abs(still - paused) < 0.15, `${paused.toFixed(2)} -> ${still.toFixed(2)}`);

  await page.locator('#pc-play').click();
  await page.waitForTimeout(500);
  const resumed = await page.evaluate(() => window.__canvasPromo.current);
  check(`${label} 继续播放`, resumed - still > 0.2, `${still.toFixed(2)} -> ${resumed.toFixed(2)}`);

  await page.locator('#pc-chapters-btn').click();
  await page.locator('#pc-chapter-list button').nth(4).click();
  await page.waitForTimeout(200);
  const jumped = await page.evaluate(() => window.__canvasPromo.current);
  check(`${label} 分镜跳转`, jumped >= 28.5 && jumped <= 30.5, `t=${jumped.toFixed(2)}`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${label} 无横向溢出`, overflow <= 1, `${overflow}px`);
  await page.close();
}

await run({ width: 1440, height: 810 }, '桌面');
await run({ width: 390, height: 844 }, '手机');
check('控制台零报错', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
