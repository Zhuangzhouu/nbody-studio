import { dismissWelcome } from './welcome-helper.mjs';
/** 验证 GitHub Pages 子路径部署：主程序 + Worker + 宣传片资源。 */
import { chromium } from 'playwright';

// 默认验收线上 Pages；本地模拟时设 PAGES_URL=http://127.0.0.1:4188/nbody-studio/
const BASE = process.env.PAGES_URL || 'https://zhuangzhouu.github.io/nbody-studio/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
const check = (name, ok, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);

// 1. 主程序
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline', { timeout: 20000 });
await page.waitForTimeout(1500);
await dismissWelcome(page);
if (await page.locator('#tutorial-overlay').isVisible()) await page.locator('#tutorial-skip').click();
check('子路径首页可加载', (await page.title()).includes('N-Body Studio'));
check('Worker 已启动', !/初始化中/.test(await page.locator('#engine-badge').textContent() || ''), await page.locator('#engine-badge').textContent() || '');
const n = await page.locator('#hud-n').textContent().catch(() => '?');
check('天体数 HUD 有值', /\d/.test(n || ''), `n=${n}`);
const isGithub = (await page.evaluate(() => location.hostname)).endsWith('.github.io');
if (isGithub) {
  check('线上显示静态版提示', await page.locator('#static-notice').count() === 1);
  check('线上禁用登录按钮', await page.locator('#btn-login').isDisabled());
} else {
  check('本地域名不显示在线提示', await page.locator('#static-notice').count() === 0);
}

// 2. 交互：时间轴与单体演化都可用
await page.locator('#btn-single-star').click();
await page.waitForTimeout(600);
const cap = await page.locator('.evo-caption').textContent();
check('单体演化在子路径下可用', /M☉/.test(cap || ''), cap || '');

// 3. 宣传片页与图片
await page.goto(new URL('showcase/canvas.html', BASE).href, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__canvasPromo?.ready, null, { timeout: 20000 });
await page.evaluate(() => window.__canvasPromo.seek(24));
await page.waitForTimeout(180);
const bright = await page.evaluate(() => {
  const g = document.querySelector('#c').getContext('2d');
  const d = g.getImageData(120, 260, 200, 200).data;
  let c = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 180) c++;
  return c;
});
check('宣传片真实截图正常绘制', bright > 300, `亮像素=${bright}`);

// 4. 视频资源可访问
const res = await page.request.get(new URL('showcase/nbody-studio-v4-promo.mp4', BASE).href);
check('含音效宣传片可下载', res.ok(), `HTTP ${res.status()}, ${(res.headers()['content-length'] / 1048576 || 0).toFixed(1)} MB`);

check('控制台零报错', errors.length === 0, errors.join(' | '));
await browser.close();
