/** 验证星座完成后交互锁定：完成后点提示/画布不改变得分。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';
import { CONSTELLATIONS } from '../src/features/constellation/data.ts';

const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const ck = (n, ok, d='') => console.log(`${ok?'PASS':'FAIL'} ${n}${d?' · '+d:''}`);
const wait = ms => page.waitForTimeout(ms);

await page.goto(URL+'?t='+Date.now(),{waitUntil:'networkidle'});
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate(el=>el.click()); await wait(1000);
await dismissWelcomeAndTutorial(page);
await page.locator('#btn-modules').evaluate(el=>el.click()); await wait(150);
await page.locator('[data-module="constellation"]').evaluate(el=>el.click()); await wait(450);

const c = CONSTELLATIONS[0];
const cv = page.locator('#cons-canvas');
const box = await cv.boundingBox();
// 先连完所有边
for (const [a,b] of c.edges) {
  for (const i of [a,b]) {
    await cv.evaluate((el,arg)=>{
      const r=el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('click',{bubbles:true,
        clientX:r.left+arg.x*r.width, clientY:r.top+arg.y*r.height}));
    }, {x:c.stars[i][0], y:c.stars[i][1]});
  }
}
await wait(200);
const s1 = await page.locator('#cons-status').textContent();
ck('星座可完成', /完成/.test(s1||''), (s1||'').slice(0,40));

// 完成后狂点提示按钮 + 画布
for (let i=0;i<5;i++) {
  await page.locator('#cons-hint').evaluate(el=>el.click());
  await cv.evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:0,clientY:0})));
}
await wait(200);
const s2 = await page.locator('#cons-status').textContent();
ck('完成后交互锁定（得分文本不变）', s1===s2, `${(s1||'').slice(0,30)} | ${(s2||'').slice(0,30)}`);
ck('控制台零报错', errs.length===0, errs.slice(0,2).join(' | '));
await browser.close();
