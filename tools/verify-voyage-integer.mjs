/** 验证深空远征资源显示无浮点尾数。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';
const URL=process.env.URL||await findDevServer();
const b=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1600,height:900}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));
const ck=(n,ok,d='')=>console.log(`${ok?'PASS':'FAIL'} ${n}${d?' · '+d:''}`);
const wait=ms=>p.waitForTimeout(ms);
await p.goto(URL+'?t='+Date.now(),{waitUntil:'networkidle'});
await p.waitForSelector('#evo-timeline');
await p.locator('[data-module="simulate"]').evaluate(el=>el.click());await wait(1000);
await dismissWelcomeAndTutorial(p);
await p.locator('#btn-modules').evaluate(el=>el.click());await wait(150);
await p.locator('[data-module="rogue-voyage"]').evaluate(el=>el.click());await wait(450);
// 玩若干回合，每步检查 HUD 资源显示无小数
let bad=null;
for(let i=0;i<12;i++){
  const hud=await p.locator('#rv-hud').textContent();
  const m=hud.match(/燃料 ([-\d.]+).*船体 ([-\d.]+).*护盾 ([-\d.]+)/);
  if(m&&m.slice(1).some(v=>v.includes('.'))){bad=hud;break;}
  const node=p.locator('[data-node]').first();
  if(await node.count()===0)break;
  await node.evaluate(el=>el.click());await wait(120);
  // 处理事件/战斗
  const choice=p.locator('[data-choice]').first(),move=p.locator('[data-move]').first();
  if(await choice.count())await choice.evaluate(el=>el.click());
  else if(await move.count())await move.evaluate(el=>el.click());
  await wait(100);
}
ck('远征 HUD 资源显示无浮点尾数',!bad,bad||'全程整数');
ck('控制台零报错',errs.length===0,errs.slice(0,2).join(' | '));
await b.close();
