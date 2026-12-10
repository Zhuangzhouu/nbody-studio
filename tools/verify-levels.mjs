/** 验收：关卡扩充（弹弓11 / 对接12 / 着陆器8 / 陨石5 / 星座12）。 */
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

async function openModule(id) {
  const visible = await page.locator('#module-launcher').isVisible().catch(() => false);
  if (!visible) { await page.locator('#btn-modules').evaluate(el => el.click()); await wait(150); }
  await page.locator(`[data-module="${id}"]`).evaluate(el => el.click());
  await page.waitForTimeout(400); // 线上动态 import 稍慢
}

await page.goto(URL + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate(el => el.click());
await wait(1000);
await dismissWelcomeAndTutorial(page);

// === 引力弹弓 11 关 ===
await openModule('slingshot');
const slingN = await page.locator('#sling-levels .chip').count();
ck('弹弓 11 关', slingN === 11, `实际 ${slingN}`);
await page.locator('#sling-levels .chip').nth(10).evaluate(el => el.click());
await wait(120);
ck('弹弓切到终章关', /终章/.test(await page.locator('#sling-levels .chip.is-active').textContent() || ''));

// === 轨道对接 12 关 ===
await openModule('docking');
const dockN = await page.locator('#dk-levels .dk-level').count();
ck('对接 12 关', dockN === 12, `实际 ${dockN}`);
await page.locator('#dk-levels .dk-level').nth(11).evaluate(el => el.click());
await wait(120);
ck('对接切到终章关', /终章/.test(await page.locator('#dk-levels .dk-level.is-active').textContent() || ''));

// === 月面着陆器 8 关 ===
await openModule('lunar-lander');
const landerN = await page.locator('#ll-levels .ll-level').count();
ck('着陆器 8 关', landerN === 8, `实际 ${landerN}`);
await page.locator('#ll-levels .ll-level').nth(2).evaluate(el => el.click());
await wait(120);
const llStatus = await page.locator('#ll-status').textContent();
ck('着陆器切关并更新提示', /低重力小行星/.test(llStatus || ''), llStatus?.slice(0, 30));
// 自动演示跑一关
await page.locator('#ll-levels .ll-level').nth(0).evaluate(el => el.click());
await wait(80);
await page.locator('#ll-auto').evaluate(el => el.click());
await wait(17000);
ck('着陆器自动演示可通关', /着陆成功/.test(await page.locator('#ll-status').textContent() || ''));

// === 陨石拦截 5 关 ===
await openModule('meteor-defense');
const defN = await page.locator('#md-levels .md-level').count();
ck('陨石拦截 5 关', defN === 5, `实际 ${defN}`);
await page.locator('#md-levels .md-level').nth(3).evaluate(el => el.click());
await wait(120);
ck('陨石切到流星暴雨关', /流星暴雨/.test(await page.locator('#md-status').textContent() || ''));
await page.locator('#md-start').evaluate(el => el.click());
await wait(250);
const mdHud = await page.locator('#md-hud').textContent();
ck('陨石 HUD 显示关卡进度', /第 4\/5 关/.test(mdHud || ''), mdHud?.slice(0, 40));

// === 星座 12 关 ===
await openModule('constellation');
const consN = await page.locator('#cons-levels .chip').count();
ck('星座 12 关', consN === 12, `实际 ${consN}`);
await page.locator('#cons-levels .chip').nth(11).evaluate(el => el.click());
await wait(150);
ck('星座切到大犬座', /Canis Major/.test(await page.locator('#cons-knowledge').textContent() || '')
  && /大犬座/.test(await page.locator('#cons-levels .chip.is-current').textContent() || ''));

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
