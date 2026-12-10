/** 验收：第六期体验增强（波纹 / HUD 箭头 / 呼吸灯 / 动效开关）。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';

const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`CONSOLE: ${m.text()}`); });
const ck = (n, ok, d = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' · ' + d : ''}`);
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(URL + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate((el) => el.click());
await wait(1400);
await dismissWelcomeAndTutorial(page);

// 模块页 20 卡 + 新卡
await page.locator('#btn-modules').click();
await wait(150);
const cardCount = await page.locator('#module-grid .module-card').count();
ck('模块页 20 张卡', cardCount === 20, `实际 ${cardCount}`);
ck('ux-polish 卡存在', await page.locator('[data-module="ux-polish"]').count() === 1);
await page.locator('[data-module="ux-polish"]').evaluate((el) => el.click());
await wait(400);

ck('体验增强面板出现', await page.locator('#ux-polish-panel').count() === 1);
ck('启动即写入动效变量', await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--ux-motion-scale').trim()) === '1');

// 波纹：点演示按钮，立即检查 .ux-ripple 注入
await page.locator('#uxp-demo-btn').click();
const rippleCount = await page.locator('.ux-ripple').count();
ck('按钮点击生成波纹', rippleCount >= 1, `波纹数 ${rippleCount}`);

// HUD 箭头：点数值+42，检查 .ux-arrow 与高亮类
await page.locator('#uxp-demo-bump').click();
await wait(60);
const arrowCount = await page.locator('#uxp-demo .ux-arrow.ux-up').count();
const flashCount = await page.locator('#uxp-demo-num.ux-flash-up').count();
ck('数值增加显示 ▲ 箭头', arrowCount === 1, `箭头 ${arrowCount}`);
ck('数值增加高亮', flashCount === 1);

// 动效速度滑杆：改到 2×，检查 CSS 变量
await page.locator('#uxp-speed').evaluate((el) => { el.value = '2'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(80);
const scale = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--ux-motion-scale').trim());
ck('动效速度写入变量', scale === '2', `--ux-motion-scale=${scale}`);

// 减少动效：勾选后 body.reduce-motion，且波纹/箭头开关被联动关闭
await page.locator('#uxp-reduceMotion').check();
await wait(80);
ck('减少动效写入 body 类', await page.evaluate(() => document.body.classList.contains('reduce-motion')));
ck('减少动效联动关闭波纹', !(await page.locator('#uxp-ripple').isChecked()));

// 持久化：刷新后设置仍在
await page.reload({ waitUntil: 'networkidle' });
await wait(600);
const persisted = await page.evaluate(() => document.body.dataset.uxRipple);
ck('设置在刷新后持久化', persisted === 'false', `uxRipple=${persisted}`);
const scale2 = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--ux-motion-scale').trim());
ck('动效速度刷新后保留', scale2 === '2', `--ux-motion-scale=${scale2}`);

// 恢复默认：重新打开面板点恢复
await dismissWelcomeAndTutorial(page);
await page.locator('#uxp-reset').click().catch(() => {});
await wait(80);

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
