/** 截取新增功能的真实界面截图。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: 1 });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('#evo-timeline', { timeout: 15000 });
await page.waitForTimeout(1500);
await page.locator('#panel').screenshot({ path: 'shots4/05-evolution-timeline.png' });
await page.screenshot({ path: 'shots4/06-full-with-timeline.png' });
console.log('saved shots4/05-evolution-timeline.png, shots4/06-full-with-timeline.png');
await browser.close();
