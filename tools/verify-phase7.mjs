/** 验收：第七期原创小游戏（月面着陆器 / 陨石拦截 / 光谱速配）。 */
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

async function openModule(id) {
  // 若模块页未显示则先打开（用 evaluate 绕过可能存在的 overlay 拦截）
  const visible = await page.locator('#module-launcher').isVisible().catch(() => false);
  if (!visible) {
    await page.locator('#btn-modules').evaluate((el) => el.click());
    await wait(150);
  }
  await page.locator(`[data-module="${id}"]`).evaluate((el) => el.click());
  await wait(350);
}

await page.goto(URL + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate((el) => el.click());
await wait(1200);
await dismissWelcomeAndTutorial(page);

// 模块页 23 卡 + 三张新卡
await page.locator('#btn-modules').click();
await wait(150);
const cardCount = await page.locator('#module-grid .module-card').count();
ck('模块页 23 张卡', cardCount === 23, `实际 ${cardCount}`);
for (const id of ['lunar-lander', 'meteor-defense', 'stellar-quiz']) {
  ck(`${id} 卡存在`, await page.locator(`[data-module="${id}"]`).count() === 1);
}

// === 月面着陆器 ===
await openModule('lunar-lander');
ck('着陆器面板出现', await page.locator('#lunar-lander-panel').count() === 1);
ck('着陆器画布存在', await page.locator('#ll-canvas').count() === 1);
// 推力滑杆交互
await page.locator('#ll-thrust').evaluate((el) => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(60);
ck('推力滑杆更新读数', (await page.locator('.ll-label .ll-val').first().textContent()).includes('60%'));
// 自动演示：点后应逐渐下降，等足够时间验证着陆结算
await page.locator('#ll-auto').click();
await wait(17000);
const llStatus = await page.locator('#ll-status').textContent();
ck('自动演示完成一局', /着陆成功|坠毁/.test(llStatus || ''), llStatus?.slice(0, 30));

// === 陨石拦截 ===
await openModule('meteor-defense');
ck('陨石面板出现', await page.locator('#meteor-defense-panel').count() === 1);
await page.locator('#md-start').click();
await wait(300);
const mdHud0 = await page.locator('#md-hud').textContent();
ck('游戏开始后 HUD 显示波次', /第\s*1\s*波/.test(mdHud0 || ''), mdHud0?.slice(0, 30));
// 点击画布发射脉冲（大范围扫一发）
const box = await page.locator('#md-canvas').boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await wait(120);
const mdStatus = await page.locator('#md-status').textContent();
ck('点击画布触发脉冲反馈', /拦截|落空/.test(mdStatus || ''), mdStatus?.slice(0, 30));
// 暂停
await page.locator('#md-pause').click();
await wait(100);
ck('暂停后状态待机', /待机/.test(await page.locator('#md-hud').textContent() || ''));

// === 光谱速配 ===
await openModule('stellar-quiz');
ck('速配面板出现', await page.locator('#stellar-quiz-panel').count() === 1);
ck('七个光谱按钮', await page.locator('.sq-choice').count() === 7);
await page.locator('#sq-start').click();
await wait(300);
const sqTemp = await page.locator('#sq-temp').textContent();
ck('出题显示温度', /K$/.test(sqTemp?.trim() || ''), sqTemp?.slice(0, 30));
// 连点 7 个按钮之一答题
await page.locator('.sq-choice').first().click();
await wait(120);
const sqFeedback = await page.locator('#sq-feedback').textContent();
ck('答题给出对错反馈', /正确|答错/.test(sqFeedback || ''), sqFeedback?.slice(0, 30));
const sqHud = await page.locator('#sq-hud').textContent();
ck('HUD 记录答题数', /1\/1|正确/.test(sqHud || ''), sqHud?.slice(0, 40));

// 零报错
const realErrs = errs.filter((e) => !/favicon|AudioContext|WebGL|SwiftShader/i.test(e));
ck('控制台零报错', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));

await browser.close();
