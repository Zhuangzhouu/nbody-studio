import { dismissWelcome } from './welcome-helper.mjs';
/** 移动端视口验收：布局、触控目标、面板抽屉与提示条不重叠。 */
import { chromium } from 'playwright';

const BASE = process.env.URL || 'https://zhuangzhouu.github.io/nbody-studio/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const check = (name, ok, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);

await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline', { timeout: 20000 });
await dismissWelcome(page);
await page.waitForTimeout(1200);

// 教程在手机上的可操作性
check('教程弹窗可见', await page.locator('#tutorial-overlay').isVisible());
const skip = await page.locator('#tutorial-skip').boundingBox();
check('教程跳过按钮在视口内且触控尺寸足够', !!skip && skip.x >= 0 && skip.x + skip.width <= 390 && skip.y + skip.height <= 844 && skip.height >= 30, JSON.stringify(skip));
await page.locator('#tutorial-skip').click();

// 无横向溢出
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('无横向溢出', overflow <= 1, `${overflow}px`);

// 面板抽屉布局
const panel = await page.locator('#panel').boundingBox();
const topbar = await page.locator('.topbar').boundingBox();
check('面板为底部抽屉且不遮顶栏', !!panel && !!topbar && panel.y > topbar.y + topbar.height, JSON.stringify({ panel, topbar }));
check('面板高度适中', !!panel && panel.height >= 250 && panel.height <= 520, `${panel?.height}px`);

// 关键按钮在视口内
for (const sel of ['#btn-play', '#btn-sound', '#btn-tutorial']) {
  const b = await page.locator(sel).boundingBox();
  check(`${sel} 可见`, !!b && b.x >= 0 && b.x + b.width <= 390 && b.y >= 0 && b.y + b.height <= 844, JSON.stringify(b));
}

check('录制按钮标注 MP4', /MP4/.test(await page.locator('#btn-record').textContent() || ''));

// 静态提示条不能压在抽屉上
const notice = await page.locator('#static-notice').count() ? await page.locator('#static-notice').boundingBox() : null;
check('在线提示不遮挡面板', !notice || !panel || notice.y + notice.height <= panel.y + 2, JSON.stringify({ notice, panelY: panel?.y }));

// 时间轴可滚动到并可见
await page.locator('#evo-timeline').scrollIntoViewIfNeeded();
check('时间轴在抽屉内可滚动到', await page.locator('#evo-timeline').isVisible());

// 触控画布：长按创建天体
await page.locator('#btn-play').click(); // 暂停，避免并合影响计数
const before = (await page.locator('#hud-n').textContent() || '').trim();
const box = await page.locator('#stage').boundingBox();
if (box) {
  await page.touchscreen.tap(box.x + box.width / 2, Math.min(box.y + 120, panel?.y ?? 300) - 10);
  await page.waitForTimeout(400);
}
const after = (await page.locator('#hud-n').textContent() || '').trim();
check('触控画布可交互（无报错）', errors.length === 0, `n ${before} -> ${after}`);

// 宣传片交互页
await page.goto(new URL('showcase/index.html', BASE).href, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('宣传片页无横向溢出', overflow2 <= 1, `${overflow2}px`);

check('控制台零报错', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
