/**
 * 从宣传片抽取关键帧生成 README 动图（开发依赖 gif-encoder-2）。
 * Edge 解码 MP4 → Canvas 缩放 → GIF89a。仅构建时运行，不影响运行时零依赖。
 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';
import fs from 'node:fs';
import GIFEncoder from 'gif-encoder-2';

const SRC = process.env.SRC || 'showcase/nbody-studio-v4-promo.mp4';
const OUT = process.env.OUT || 'shots2/nbody-demo.gif';
const W = 480, H = 270;
const times = [1.5, 8, 15, 23, 31, 40, 48, 57, 64, 70];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(await findDevServer(), { waitUntil: 'domcontentloaded' });
const b64 = fs.readFileSync(SRC).toString('base64');
const frames = await page.evaluate(async ({ b64, times, W, H }) => {
  const v = document.createElement('video');
  v.src = 'data:video/mp4;base64,' + b64;
  await new Promise(r => { v.onloadedmetadata = r; v.onerror = r; setTimeout(r, 5000); });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  const out = [];
  for (const t of times) {
    v.currentTime = t;
    await new Promise(r => { v.onseeked = r; setTimeout(r, 1500); });
    g.drawImage(v, 0, 0, W, H);
    out.push(Array.from(g.getImageData(0, 0, W, H).data));
  }
  return out;
}, { b64, times, W, H });
await browser.close();

const gif = new GIFEncoder(W, H, 'neuquant', true, frames.length);
gif.setDelay(750);
gif.setRepeat(0);
gif.setQuality(12);
gif.setTransparent(null);
gif.createReadStream ? null : null;
gif.start();
for (const rgba of frames) gif.addFrame(Buffer.from(rgba));
gif.finish();
const buf = gif.out.getData();
fs.mkdirSync('shots2', { recursive: true });
fs.writeFileSync(OUT, buf);
console.log('gif saved', OUT, (buf.length / 1024).toFixed(0) + ' KB', frames.length + ' frames');
