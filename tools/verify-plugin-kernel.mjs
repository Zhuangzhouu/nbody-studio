/** 插件内核受控桥接端到端验收：安装示例插件 → 启用 → 注入物理 Worker → 恢复内置内核。 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { preparePage } from './welcome-helper.mjs';

const BASE = process.env.URL || 'http://localhost:5173/';
const root = new URL('../', import.meta.url);
const manifest = readFileSync(new URL('examples/plugins/custom-solver/manifest.json', root), 'utf8');
const code = readFileSync(new URL('examples/plugins/custom-solver/plugin.mjs', root), 'utf8');

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let failed = 0;
const ck = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);
  if (!ok) failed++;
};

await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' });
await preparePage(page);
await page.evaluate(() => {
  const s = document.getElementById('mobile-quick-select');
  if (s) { s.value = 'plugins'; s.dispatchEvent(new Event('change', { bubbles: true })); }
});
await page.locator('#wb-plugins').waitFor({ state: 'visible', timeout: 8000 });

await page.locator('#wb-plugins .wb-tabs button', { hasText: '安装插件' }).last().click();
const areas = page.locator('#wb-plugins textarea.wb-textarea');
await areas.nth(0).fill(manifest);
await areas.nth(1).fill(code);
await page.locator('#wb-plugins button', { hasText: '安装源码插件' }).click();
await page.locator('#wb-plugins .wb-list-item', { hasText: 'custom-solver' }).waitFor({ timeout: 8000 });
ck('安装 custom-solver 示例插件', true);

await page.locator('#wb-plugins button', { hasText: '启用' }).click();
await page.waitForTimeout(600);
const detailText = await page.locator('#wb-plugins .wb-detail').innerText();
ck('沙箱激活并注册力核 spec', detailText.includes('forceModels: inverse-power-2.6') && detailText.includes('solvers: velocity-verlet-custom'));

await page.locator('#wb-plugins .wb-tabs button', { hasText: '物理内核' }).click();
const kernelText = await page.locator('#wb-plugins .wb-content').innerText();
ck('物理内核页显示可用内核', kernelText.includes('inverse-power') && kernelText.includes('custom-solver'));

await page.locator('#wb-plugins input[type=checkbox]').first().check();
await page.waitForTimeout(600);
const toastText = await page.locator('#toast-host').innerText().catch(() => '');
ck('Worker 返回插件内核注入成功', /力核 inverse-power/.test(toastText) || /插件内核/.test(toastText), toastText.slice(-120));

// 确认模拟仍在推进、无 Worker 异常
const playing = await page.locator('#btn-play').innerText().catch(() => '');
ck('主界面控件可用', playing.length > 0, playing);
ck('控制台零报错', errors.length === 0, errors.slice(0, 3).join(' | '));

await page.locator('#wb-plugins input[type=checkbox]').first().uncheck();
await page.waitForTimeout(400);
const restored = await page.locator('#toast-host').innerText().catch(() => '');
ck('可恢复内置物理内核', /已恢复内置物理内核/.test(restored), restored.slice(-120));
await browser.close();
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
