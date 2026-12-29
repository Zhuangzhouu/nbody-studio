/** v4.2 平台增量验收：7 个新模块入口、浮层渲染、移动端快捷下拉与图层回归。 */
import { chromium } from 'playwright';
import { preparePage } from './welcome-helper.mjs';

const BASE = process.env.URL || 'http://localhost:5173/';
const MODULES = [
  ['workspace', 'wb-workspace'],
  ['batch', 'wb-batch'],
  ['analytics', 'wb-analytics'],
  ['collab2', 'wb-collab2'],
  ['gallery', 'wb-gallery'],
  ['plugins', 'wb-plugins'],
  ['workbench', 'wb-workbench'],
];

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
let failed = 0;
const ck = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);
  if (!ok) failed++;
};

for (const [name, width, height] of [['desktop', 1440, 810], ['mobile', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: name === 'mobile', hasTouch: name === 'mobile', deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' });
  await preparePage(page);
  await page.waitForTimeout(400);

  const options = await page.locator('#mobile-quick-select option').evaluateAll((els) => els.map((e) => e.value));
  ck(`${name} 快捷下拉含全部 34 个模块`, options.length >= 34 && MODULES.every(([id]) => options.includes(id)), `${options.length} 项`);

  for (const [id, overlayId] of MODULES) {
    if (name === 'mobile') {
      await page.locator('#mobile-quick-select').selectOption(id);
    } else {
      await page.evaluate((v) => {
        const s = document.getElementById('mobile-quick-select');
        if (s) { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }
      }, id);
    }
    try {
      await page.locator(`#${overlayId}`).waitFor({ state: 'visible', timeout: 6000 });
    } catch { /* 下面统一断言 */ }
    const vis = await page.locator(`#${overlayId}`).isVisible().catch(() => false);
    const bodyLen = vis ? (await page.locator(`#${overlayId} .wb-body`).innerText().catch(() => '')).trim().length : 0;
    ck(`${name} 打开 ${id} 浮层`, vis && bodyLen > 10, `visible=${vis} body=${bodyLen}`);
    if (vis) await page.locator(`#${overlayId} .wb-close`).click();
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ck(`${name} 无横向溢出`, overflow <= 1, `${overflow}px`);
  ck(`${name} 控制台零报错`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
