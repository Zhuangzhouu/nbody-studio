/** 验收：第五期三个原创趣味功能（开普勒 / 拉格朗日 / 引力透镜）。 */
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

// 模块页：19 张卡、三个新功能卡存在
await page.waitForSelector('#module-grid .module-card');
const cardCount = await page.locator('#module-grid .module-card').count();
ck('模块页 19 张卡', cardCount === 19, `实际 ${cardCount}`);
for (const id of ['kepler', 'lagrange', 'lensing']) {
  ck(`新卡 ${id} 存在`, await page.locator(`[data-module="${id}"]`).count() === 1);
}

// 进入自由模拟并跳过教程
await page.locator('[data-module="simulate"]').evaluate((el) => el.click());
await wait(1400);
await dismissWelcomeAndTutorial(page);

// 辅助：从顶栏重开模块页 → 点指定卡 → 验证面板
async function openAndCheck(moduleId, panelSel, canvasSel, statSel, keyword) {
  await page.locator('#btn-modules').click();
  await wait(150);
  await page.locator(`[data-module="${moduleId}"]`).evaluate((el) => el.click());
  await wait(400);
  const panelOk = await page.locator(panelSel).count() === 1;
  const canvasOk = await page.locator(canvasSel).count() === 1;
  const stat = (await page.locator(statSel).textContent()) || '';
  ck(`${moduleId} 面板创建`, panelOk);
  ck(`${moduleId} 画布存在`, canvasOk);
  ck(`${moduleId} 读数含 ${keyword}`, stat.includes(keyword), stat.slice(0, 80));
  return stat;
}

// 开普勒实验室
const kStat = await openAndCheck('kepler', '#kepler-panel', '#kp-canvas', '#kp-stat', 'T =');
await page.locator('#kp-e').evaluate((el) => { el.value = '0.8'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(120);
const kStat2 = (await page.locator('#kp-stat').textContent()) || '';
ck('开普勒偏心率滑杆生效', kStat2 !== kStat && kStat2.includes('扫过面积'), kStat2.slice(0, 70));

// 拉格朗日点探索
const lStat = await openAndCheck('lagrange', '#lagrange-panel', '#lg-canvas', '#lg-stat', 'Routh');
ck('拉格朗日默认 L4 稳定', lStat.includes('L4 稳定'), lStat.slice(0, 90));
await page.locator('[data-point="L1"]').click();
await wait(120);
const lStat2 = (await page.locator('#lg-stat').textContent()) || '';
ck('拉格朗日切到 L1 不稳定', lStat2.includes('L1 不稳定'), lStat2.slice(0, 90));

// 引力透镜
const gStat = await openAndCheck('lensing', '#lensing-panel', '#ln-canvas', '#ln-stat', 'θ_E');
await page.locator('#ln-mass').evaluate((el) => { el.value = '15'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(120);
const gStat2 = (await page.locator('#ln-stat').textContent()) || '';
ck('引力透镜质量滑杆生效', gStat2 !== gStat && gStat2.includes('成像'), gStat2.slice(0, 80));

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
