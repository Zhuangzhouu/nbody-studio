import { dismissWelcome } from './welcome-helper.mjs';
/** 验收：开发者登录 + 假想星相位色。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
const URL = process.env.URL || await findDevServer();
const b = await chromium.launch({ channel:'msedge', headless:true, args:['--enable-unsafe-swiftshader'] });
const p = await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
const ck=(n,ok,d='')=>console.log(`${ok?'PASS':'FAIL'} ${n}${d?' · '+d:''}`);

await p.addInitScript(() => { try { sessionStorage.setItem('nbody.module.selected', 'simulate'); } catch {} });
await p.goto(URL+'?t='+Date.now(),{waitUntil:'networkidle'});
await p.waitForSelector('#evo-timeline');
// 首次教程会遮挡按钮，先跳过（这是预期行为）
await p.waitForTimeout(1100);
await dismissWelcome(p);
if (await p.locator('#tutorial-overlay').isVisible()) await p.locator('#tutorial-skip').click();

// 登录按钮
ck('顶栏有开发者登录按钮', await p.locator('#btn-login').count()===1);
await p.locator('#btn-login').click();
await p.waitForTimeout(150);
ck('登录弹窗可见', await p.locator('#login-overlay').isVisible());
ck('预填 admin 账户', await p.locator('#login-name').inputValue()==='admin');

// 错误密码
await p.locator('#login-password').fill('wrong');
await p.locator('#login-submit').click();
await p.waitForTimeout(400);
const err = await p.locator('#login-error').textContent();
ck('错误密码显示提示', /错误/.test(err||''), err||'');

// 正确密码
await p.locator('#login-password').fill('adminpassword');
await p.locator('#login-submit').click();
await p.waitForTimeout(700);
const badge = await p.locator('#btn-login').textContent();
ck('登录后徽标显示账户名', /admin/.test(badge||''), badge||'');
ck('开发者控制台解锁', await p.locator('#dev-section').count()===1);
ck('解除采样上限按钮存在', await p.locator('#dev-unlock-sampling').count()===1);

// 假想星相位色：点紫矮星后 LUT 应被覆盖为紫色
await p.locator('[data-special="violetDwarf"]').click();
await p.waitForTimeout(400);
const starColor = await p.evaluate(()=>document.body.dataset.starColor || '');
ck('假想星按自己相位注入紫色', starColor === '#c084fc', `渲染色=${starColor}`);

ck('控制台零报错', errs.length===0, errs.slice(0,2).join(' | '));
await b.close();
