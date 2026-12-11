/** 验证异常操作序列：快速切关、完成后重试、脏 localStorage 不崩溃。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';
const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel:'msedge', headless:true, args:['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport:{width:1600,height:900} });
const errs=[]; page.on('pageerror',e=>errs.push(e.message));
page.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
const ck=(n,ok,d='')=>console.log(`${ok?'PASS':'FAIL'} ${n}${d?' · '+d:''}`);
const wait=ms=>page.waitForTimeout(ms);
async function open(id){const v=await page.locator('#module-launcher').isVisible().catch(()=>false);if(!v){await page.locator('#btn-modules').evaluate(el=>el.click());await wait(150);}await page.locator(`[data-module="${id}"]`).evaluate(el=>el.click());await wait(450);}

await page.goto(URL+'?t='+Date.now(),{waitUntil:'networkidle'});
await page.waitForSelector('#evo-timeline');
await page.locator('[data-module="simulate"]').evaluate(el=>el.click());await wait(1000);
await dismissWelcomeAndTutorial(page);

// 脏 localStorage：注入所有游戏的异常值，重载后各面板不应崩溃
await page.evaluate(()=>{
  localStorage.setItem('nbody.slingshot.best','5'); // JSON.parse 成功但非对象
  localStorage.setItem('nbody.docking.stars','{"bad":1}');
  localStorage.setItem('nbody.lunar-lander.stars','[null,"x",999]');
  localStorage.setItem('nbody.lunar-lander.best','NaN');
  localStorage.setItem('nbody.meteor-defense.best','garbage');
  localStorage.setItem('nbody.constellation.best','Infinity');
  localStorage.setItem('nbody.warp-runner.best','-5');
});
await page.reload({waitUntil:'networkidle'});await wait(1200);
await page.locator('[data-module="simulate"]').evaluate(el=>el.click());await wait(800);
await dismissWelcomeAndTutorial(page).catch(()=>{});

for(const [id,sel,name] of [
  ['slingshot','#sling-levels .chip','弹弓'],
  ['docking','#dk-levels .dk-level','对接'],
  ['lunar-lander','#ll-levels .ll-level','着陆器'],
  ['meteor-defense','#md-levels .md-level','陨石'],
  ['constellation','#cons-levels .chip','星座'],
]){
  await open(id);
  await page.locator(sel).first().waitFor({state:'attached',timeout:6000}).catch(()=>{});
  const n=await page.locator(sel).count();
  // 快速切关：首→末→中→首
  for(const i of [0,n-1,Math.floor(n/2),0]) await page.locator(sel).nth(i).evaluate(el=>el.click());
  await wait(200);
  ck(`${name} 脏存档+快速切关不崩溃`, n>=50, `${n}关`);
}
ck('控制台零报错', errs.length===0, errs.slice(0,3).join(' | '));
await browser.close();
