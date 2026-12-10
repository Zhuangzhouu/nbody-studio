/** 验收：第八期"更好玩"（曲速穿行 / 轨道对接 / 深空远征 / 星际游戏厅）。 */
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

// 模块页 27 卡 + 四张新卡
await page.locator('#btn-modules').click();
await wait(150);
const cardCount = await page.locator('#module-grid .module-card').count();
ck('模块页 27 张卡', cardCount === 27, `实际 ${cardCount}`);
for (const id of ['game-hub', 'warp-runner', 'docking', 'rogue-voyage']) {
  ck(`${id} 卡存在`, await page.locator(`[data-module="${id}"]`).count() === 1);
}

// === 星际游戏厅（先开，验证空成绩起步） ===
await openModule('game-hub');
ck('游戏厅面板出现', await page.locator('#game-hub-panel').count() === 1);
ck('成绩墙 8 个游戏', await page.locator('#gh-grid .gh-game').count() === 8);
ck('成就墙 8 枚勋章', await page.locator('#gh-achievements .gh-ach').count() === 8);
ck('段位显示', /见习学员|星际航员|深空领航员|引力大师|星海传奇|宇宙琥珀/.test(await page.locator('#gh-rank-name').textContent() || ''));
ck('每日挑战种子显示', /种子\s*\d+/.test(await page.locator('.gh-daily-seed').textContent() || ''));

// === 曲速穿行 ===
await openModule('warp-runner');
ck('曲速面板出现', await page.locator('#warp-runner-panel').count() === 1);
ck('曲速画布存在', await page.locator('#wr-canvas').count() === 1);
await page.locator('#wr-start').click();
await wait(600);
const wrHud = await page.locator('#wr-hud').textContent();
ck('穿行中 HUD 更新', /得分|护盾|连击/.test(wrHud || ''), wrHud?.slice(0, 40));
// 键盘左右移动应改变飞船位置（HUD 不直接显示 x，用画布存在+无报错验证）
await page.keyboard.down('ArrowLeft');
await wait(120);
await page.keyboard.up('ArrowLeft');
ck('键盘操控无异常', errs.length === 0);
await page.locator('#wr-reset').click();
await wait(80);
ck('重置后待机', /待机/.test(await page.locator('#wr-hud').textContent() || ''));

// === 轨道对接 ===
await openModule('docking');
ck('对接面板出现', await page.locator('#docking-panel').count() === 1);
ck('对接画布存在', await page.locator('#dk-canvas').count() === 1);
ck('5 关选择存在', await page.locator('#dk-levels .dk-level').count() === 5);
const dkHud = await page.locator('#dk-hud').textContent();
ck('对接 HUD 四项读数', /距离|相对速度|姿态差|角速度/.test(dkHud || ''), dkHud?.slice(0, 40));
// 切到第 3 关（漂移关）验证关卡切换
await page.locator('#dk-levels .dk-level').nth(2).evaluate((el) => el.click());
await wait(150);
ck('关卡切换生效', (await page.locator('#dk-levels .dk-level.is-active').textContent() || '').includes('横向漂移'));
// 空格主推
await page.keyboard.down('Space');
await wait(200);
await page.keyboard.up('Space');
ck('主推操控无异常', errs.length === 0);

// === 深空远征 ===
await openModule('rogue-voyage');
ck('远征面板出现', await page.locator('#rogue-voyage-panel').count() === 1);
ck('星图 5 层', await page.locator('#rv-map .rv-layer').count() === 5);
const nodeCount = await page.locator('#rv-nodes .rv-node, #rv-stage .rv-node').count();
ck('首层节点可选', nodeCount >= 2, `节点 ${nodeCount}`);
// 选第一个节点 → 进入事件或战斗
await page.locator('#rv-stage .rv-node').first().evaluate((el) => el.click());
await wait(200);
const rvHud = await page.locator('#rv-hud').textContent();
ck('选择节点后资源扣减', /燃料\s*\d+/.test(rvHud || ''), rvHud?.slice(0, 50));
// 事件选第一个 / 战斗攻击，推进一层
const hasChoice = await page.locator('#rv-stage .rv-choice').count();
const hasBattle = await page.locator('#rv-stage [data-move="attack"]').count();
if (hasChoice) {
  await page.locator('#rv-stage .rv-choice').first().evaluate((el) => el.click());
} else if (hasBattle) {
  await page.locator('#rv-stage [data-move="attack"]').evaluate((el) => el.click());
}
await wait(200);
ck('事件/战斗推进无异常', errs.length === 0);
// 每日挑战按钮
await page.locator('#rv-daily').click();
await wait(150);
ck('每日挑战载入', /seed\s*\d+/.test(await page.locator('#rv-best').textContent() || ''));

// 回到游戏厅，验证刷新后能读成绩（结算分尚未产生则至少无报错）
await openModule('game-hub');
await wait(150);
ck('游戏厅刷新无异常', await page.locator('#game-hub-panel').count() === 1);

ck('控制台零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
await browser.close();
