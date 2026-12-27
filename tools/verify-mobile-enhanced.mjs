/** 移动端增强验收：比例、常驻下拉框、抽屉档位、图层顺序与无重叠。 */
import { chromium } from 'playwright';
import { preparePage } from './welcome-helper.mjs';

const BASE = process.env.URL || 'http://localhost:5173/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
let failed = 0;
const ck = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);
  if (!ok) failed++;
};
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' });
  await preparePage(page);
  await page.waitForTimeout(500);

  const box = async (sel) => {
    const loc = page.locator(sel);
    return (await loc.count()) ? loc.boundingBox() : null;
  };
  const top = await box('.topbar');
  const panel = await box('#panel');
  const hud = await box('#hud');
  const toast = await box('#toast-host');
  const quick = await box('#mobile-quick-select');
  const secSel = await box('#console-section-select');
  const grip = await box('#panel-grip');

  ck(`${name} 顶栏压缩为单行`, !!top && top.height <= 60, `${top?.height}px`);
  ck(`${name} 快捷模块下拉框常驻可见`, !!quick && quick.x >= 0 && quick.x + quick.width <= width && quick.height >= 34, JSON.stringify(quick));
  ck(`${name} 控制台分区下拉框常驻可见`, !!secSel && secSel.x >= 0 && secSel.x + secSel.width <= width && secSel.height >= 36, JSON.stringify(secSel));
  ck(`${name} 抽屉档位按钮可见`, !!grip && grip.width > 0);
  ck(`${name} 下拉框选项充足`,
    (await page.locator('#mobile-quick-select option').count()) >= 20 &&
    (await page.locator('#console-section-select option').count()) >= 8);

  if (height > width) {
    ck('竖屏底部抽屉高度占比 ≤ 50%', !!panel && panel.height <= height * 0.5, `${panel?.height}px`);
    ck('竖屏抽屉与上栏不重叠', !overlap(panel, top) && !overlap(panel, hud));
    ck('竖屏 HUD 与顶栏不重叠', !overlap(hud, top));
  } else {
    ck('横屏改右侧抽屉', !!panel && panel.x > width * 0.5 && panel.height > height * 0.7, JSON.stringify(panel));
    ck('横屏画布主区 ≥ 50% 宽', !!panel && panel.x >= width * 0.5);
    ck('横屏 toast 在视口内', !!toast && toast.x >= 0 && toast.x + toast.width <= width, JSON.stringify(toast));
  }
  ck(`${name} 提示条不压抽屉`, !overlap(toast, panel));
  ck(`${name} 提示条不压顶栏/HUD`, !overlap(toast, top) && !overlap(toast, hud));

  // 分区下拉：跳转并展开目标分区
  const secValue = await page.locator('#console-section-select option').nth(2).getAttribute('value');
  await page.locator('#console-section-select').selectOption(secValue);
  await page.waitForTimeout(150);
  ck(`${name} 分区下拉可展开目标分区`, await page.locator(`#${secValue}`).getAttribute('data-collapsed') === 'false', secValue);

  // 抽屉档位切换
  const h0 = (await box('#panel')).height;
  await page.locator('#panel-grip').click(); // compact
  await page.waitForTimeout(120);
  const h1 = (await box('#panel')).height;
  await page.locator('#panel-grip').click(); // expanded
  await page.waitForTimeout(120);
  const h2 = (await box('#panel')).height;
  await page.locator('#panel-grip').click(); // normal
  if (height > width) {
    ck('抽屉三档高度有效且有序', h1 < h0 && h2 > h0, `${Math.round(h1)} < ${Math.round(h0)} < ${Math.round(h2)}`);
  } else {
    ck('横屏档位切换不报错', h1 > 0 && h2 > 0);
  }

  // 图层顺序
  const z = await page.evaluate(() => {
    const val = (s) => {
      const e = document.querySelector(s);
      return e ? Number(getComputedStyle(e).zIndex) || 0 : -1;
    };
    return {
      vignette: val('.vignette'), label: val('#body-label-layer'), field: val('#field-overlay'),
      topbar: val('.topbar'), hud: val('#hud'), panel: val('#panel'),
      toast: val('#toast-host'), notice: val('#static-notice'),
      tutorial: val('.tutorial-overlay'), welcome: val('.welcome-overlay'), module: val('.module-overlay'),
    };
  });
  ck(`${name} 图层层级单调递增`,
    z.vignette < z.label && z.label < z.field && z.field < z.topbar && z.topbar < z.hud &&
    z.hud < z.panel && z.panel < z.toast &&
    (z.notice < 0 || (z.toast < z.notice && z.notice < z.tutorial)) &&
    z.tutorial < z.welcome && z.welcome < z.module, JSON.stringify(z));

  ck(`${name} 无横向溢出`, await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1);
  ck(`${name} 控制台零报错`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
