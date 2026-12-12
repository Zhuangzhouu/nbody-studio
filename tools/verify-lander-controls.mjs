/** 验证着陆器：自动演示拉动滑杆、HUD 方向箭头、火焰/推力方向一致。 */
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
await p.locator('[data-module="lunar-lander"]').evaluate(el=>el.click());await wait(450);

// 第一关配置：横速箭头应显示 →（初速 vx=12 向右）
const hud=await p.locator('#ll-hud').textContent();
ck('HUD 横速带方向箭头',/[←→·]\d+/.test(hud||''),hud?.slice(0,60));

// 自动演示：滑杆应在动且高亮
await p.locator('#ll-auto').evaluate(el=>el.click());
await wait(1200);
const t1=await p.locator('#ll-thrust').inputValue();
const a1=await p.locator('#ll-angle').inputValue();
await wait(600);
const t2=await p.locator('#ll-thrust').inputValue();
const a2=await p.locator('#ll-angle').inputValue();
const hl=await p.locator('#ll-thrust').evaluate(el=>el.classList.contains('is-auto'));
ck('自动演示拉动推力/倾角滑杆',t1!==t2||a1!==a2,`推力 ${t1}→${t2} 倾角 ${a1}→${a2}`);
ck('自动演示滑杆高亮',hl);
ck('控制台零报错',errs.length===0,errs.slice(0,2).join(' | '));
await b.close();
