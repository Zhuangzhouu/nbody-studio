import { dismissWelcome, dismissWelcomeAndTutorial } from './welcome-helper.mjs';
/** 验收：音效开关 + 新手教程。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
const URL = process.env.URL || await findDevServer();
const b = await chromium.launch({ channel:'msedge', headless:true, args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
const ck=(n,ok,d='')=>console.log(`${ok?'PASS':'FAIL'} ${n}${d?' · '+d:''}`);

await p.goto(URL+'?t='+Date.now(),{waitUntil:'networkidle'});
await p.waitForSelector('#evo-timeline');
await dismissWelcome(p);
await p.waitForTimeout(1200);

// 教程首次自动出现
ck('首次打开教程自动出现', await p.locator('#tutorial-overlay').isVisible());
ck('教程标题显示', /欢迎/.test(await p.locator('#tutorial-title').textContent()||''));
ck('教程步骤计数 1/7', (await p.locator('.tutorial-step').textContent()||'').includes('1 / 7'));

// 下一步 → 高亮画布
await p.locator('#tutorial-next').click();
await p.waitForTimeout(100);
ck('第 2 步高亮画布', await p.locator('#stage.tutorial-highlight').count()===1);
ck('步骤计数 2/7', (await p.locator('.tutorial-step').textContent()||'').includes('2 / 7'));

// 跳过
await p.locator('#tutorial-skip').click();
await p.waitForTimeout(100);
ck('跳过后教程隐藏', !(await p.locator('#tutorial-overlay').isVisible()));
const done = await p.evaluate(()=>localStorage.getItem('nbody.tutorial.done'));
ck('跳过标记持久化', done==='1', `值=${done}`);

// 刷新后不再自动出现
await p.reload({waitUntil:'networkidle'});
await p.waitForTimeout(1200);
ck('再次打开不自动弹教程', !(await p.locator('#tutorial-overlay').isVisible()));

// 教程重开按钮
await p.locator('#btn-tutorial').click();
await p.waitForTimeout(100);
ck('教程按钮可重开', await p.locator('#tutorial-overlay').isVisible());
await p.locator('#tutorial-skip').click();

// 音效开关
await p.locator('#btn-sound').click();
await p.waitForTimeout(100);
ck('音效开关切换为静音', /静音/.test(await p.locator('#btn-sound').textContent()||''));
await p.locator('#btn-sound').click();
await p.waitForTimeout(100);
ck('再点切回音效开启', /音效/.test(await p.locator('#btn-sound').textContent()||''));

ck('控制台零报错', errs.length===0, errs.slice(0,2).join(' | '));
await b.close();
