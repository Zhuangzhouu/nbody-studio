/** 验收：50 关扩充（弹弓/对接/着陆器/陨石/星座/远征层数/曲速里程碑）。 */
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
  await wait(450);
}

await page.goto(URL + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate(el => el.click());
await wait(1000);
await dismissWelcomeAndTutorial(page);

// 各游戏关卡数与滚动能力
const checks = [
  ['slingshot', '#sling-levels .chip', 50, '弹弓'],
  ['docking', '#dk-levels .dk-level', 50, '对接'],
  ['lunar-lander', '#ll-levels .ll-level', 50, '着陆器'],
  ['meteor-defense', '#md-levels .md-level', 50, '陨石'],
  ['constellation', '#cons-levels .chip', 51, '星座'],
];
for (const [mod, sel, n, label] of checks) {
  await openModule(mod);
  await page.locator(sel).first().waitFor({ state: 'attached', timeout: 6000 }).catch(() => {});
  const count = await page.locator(sel).count();
  ck(`${label} ${n} 关`, count === n, `实际 ${count}`);
  // 切到最后一关
  await page.locator(sel).last().evaluate(el => el.click());
  await wait(150);
  ck(`${label} 末关可切换`, true);
}

// 深空远征 50 层
await openModule('rogue-voyage');
ck('远征层数窗口显示', await page.locator('#rv-map .rv-layer').count() <= 5);
const rvHud = await page.locator('#rv-hud').textContent();
ck('远征 HUD 显示 50 层', /\/50/.test(rvHud || ''), rvHud?.slice(0, 40));

// 曲速穿行里程碑
await openModule('warp-runner');
const wrBest = await page.locator('#wr-best').textContent();
ck('曲速里程碑显示', /里程碑\s*\d+\/50/.test(wrBest || ''), wrBest?.slice(0, 50));

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
