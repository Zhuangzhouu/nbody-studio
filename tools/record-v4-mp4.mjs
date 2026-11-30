import { chromium } from 'playwright';
import fs from 'node:fs';

// 自动探测 Vite 端口（5173/5174/...），避免写死端口导致录制失败
async function findDevServer() {
  for (const port of [5173, 5174, 5175, 4173]) {
    try {
      const r = await fetch(`http://localhost:${port}/showcase/canvas.html`, { signal: AbortSignal.timeout(800) });
      if (r.ok) return `http://localhost:${port}/showcase/canvas.html`;
    } catch { /* 端口未监听 */ }
  }
  throw new Error('未找到 dev server，请先运行 npm run dev');
}
const url = await findDevServer();
console.log('dev server:', url);

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__canvasPromo?.ready, null, { timeout: 20000 });
const total = await page.evaluate(() => window.__canvasPromo.total);
const mime = await page.evaluate(() => {
  return ['video/mp4;codecs=avc1.42E01E','video/mp4;codecs=avc1','video/mp4']
    .find(m => MediaRecorder.isTypeSupported(m));
});
console.log('录制格式', mime, '时长', total, '秒');

await page.evaluate(() => {
  window.__recordReady = false;
  window.__recordDone = window.__canvasPromo.startRecording('mp4');
});
await page.waitForFunction(() => window.__recordReady === true, null, { timeout: 30000 });
await page.waitForTimeout((total + 1.2) * 1000);
await page.evaluate(() => window.__canvasPromo.stopRecording());
const b64 = await page.evaluate(() => window.__recordDone);
const out = 'showcase/nbody-studio-v4-promo.mp4';
fs.writeFileSync(out, Buffer.from(b64, 'base64'));
console.log('视频已保存', out, (fs.statSync(out).size / 1024 / 1024).toFixed(2), 'MB');
console.log('errors', errors.length ? errors : '(无)');
await browser.close();
