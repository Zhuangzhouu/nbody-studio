import { dismissWelcomeAndTutorial } from './welcome-helper.mjs';
/** 真实浏览器验收：三体预设 / 恒星时间轴 / 单体演化模式可见可用。 */
import { chromium } from 'playwright';
import { findDevServer } from './dev-server.mjs';

const URL = process.env.URL || await findDevServer();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('#panel-body', { timeout: 15000 });
await page.waitForTimeout(1200);
// v4：首次教程会遮挡点击，验收时先跳过（教程本身由 verify-onboarding.mjs 覆盖）
await dismissWelcomeAndTutorial(page);

// 1. 时间轴默认可见
const timeline = page.locator('#evo-timeline');
check('恒星演化时间轴可见', await timeline.isVisible());
const segCount = await page.locator('.evo-seg').count();
check('时间轴含相位分段', segCount >= 2, `${segCount} 段`);
const caption = await page.locator('.evo-caption').textContent();
check('时间轴显示质量/光谱/温度/寿命', /M☉/.test(caption || '') && /K/.test(caption || ''), caption || '');

// 光谱色带与 HR 图
const specCells = await page.locator('.evo-spec-cell').count();
check('光谱色带 OBAFGKM', specCells >= 7, `${specCells} 格`);
const hrPaths = await page.locator('#evo-hr line').count();
check('HR 图轨迹已绘制', hrPaths > 4, `${hrPaths} 条线`);
const phaseBadge = await page.locator('#evo-phase-badge').textContent();
check('相位徽标显示光谱型', /MS|型/.test(phaseBadge || ''), phaseBadge || '');

// 10 M☉ 恒星应出现蓝回圈：切质量后 HR 图有蓝色虚线
await page.locator('#evo-mass-slider').fill('10');
await page.waitForTimeout(150);
const loopSeg = await page.locator('.evo-label--loop').count();
check('10 M☉ 出现蓝回圈阶段', loopSeg >= 1, `${loopSeg} 个回圈标签`);
const dashed = await page.locator('#evo-hr line[stroke-dasharray]').count();
check('HR 图蓝回圈折返线', dashed >= 1, `${dashed} 条`);

// 60 M☉ 出生光谱必须是 O 型（bug 修复：旧版遗骸/原恒星误标成 M 型）
await page.locator('#evo-mass-slider').fill('60');
await page.waitForTimeout(150);
const cap60 = await page.locator('.evo-caption').textContent();
check('60 M☉ 出生光谱为 O 型', /出生 O 型/.test(cap60 || ''), cap60 || '');
const currentSpec = await page.locator('.evo-spec-cell.is-current').textContent();
check('光谱色带高亮 O 型（不随相位跳到 M）', currentSpec?.trim() === 'O', `高亮=${currentSpec}`);

// 金属丰度滑块
const zSlider = page.locator('#evo-metallicity-slider');
check('金属丰度滑块存在', await zSlider.count() === 1);
const capBeforeZ = await page.locator('.evo-caption').textContent();
await zSlider.fill('0.0001');
await page.waitForTimeout(150);
const capAfterZ = await page.locator('.evo-caption').textContent();
check('低 Z 改变寿命显示', capBeforeZ !== capAfterZ, (capAfterZ || '').slice(0, 60));

// F 型 bug 修复：点色带 F 格应跳到 F 型（旧版步长 0.5 完全选不中）
const fCell = page.locator('[data-spectral="F"]');
check('F 型色带格可点击', await fCell.isEnabled());
await fCell.click();
await page.waitForTimeout(150);
const capF = await page.locator('.evo-caption').textContent();
check('点 F 型跳到 F 型质量', /出生 F 型/.test(capF || ''), capF || '');
const massVal = await page.locator('#evo-mass-slider').inputValue();
check('滑块同步到 F 型代表质量 1.2', Number(massVal) >= 1.04 && Number(massVal) < 1.4, `滑块=${massVal}`);

// M 型红矮星：auto 不推导，但色带点击走显式通道应可选
const mCell = page.locator('[data-spectral="M"]');
check('M 型色带格可点击（不再禁用）', await mCell.isEnabled());
await mCell.click();
await page.waitForTimeout(150);
const capM = await page.locator('.evo-caption').textContent();
check('点 M 型跳到 M 型红矮星', /出生 M 型/.test(capM || ''), capM || '');
const massM = await page.locator('#evo-mass-slider').inputValue();
check('M 型代表质量 0.3', Math.abs(Number(massM) - 0.3) < 0.02, `滑块=${massM}`);

// 特殊/假想天体：分类筛选 + 紫矮星多相位演化
const catBtns = await page.locator('#evo-special-cats .chip').allTextContents();
check('假想星分类芯片（矮星/简并/致密/奇异）', catBtns.length >= 5, catBtns.join('/'));
await page.locator('[data-cat="exotic"]').click();
const exoticCount = await page.locator('#evo-special-chips .chip').count();
check('奇异星分类筛选生效', exoticCount >= 2 && exoticCount < 10, `${exoticCount} 颗`);
const strangeBtn = page.locator('[data-special="strangeStar"]');
check('新增奇异星芯片存在', await strangeBtn.count() === 1);
await page.locator('[data-cat="all"]').click();

const violetBtn = page.locator('[data-special="violetDwarf"]');
check('紫矮星芯片存在', await violetBtn.count() === 1);
await violetBtn.click();
await page.waitForTimeout(150);
const violetCap = await page.locator('.evo-caption').textContent();
check('假想星显示名称且多相位演化（非永驻）', /紫矮星/.test(violetCap || '') && !/永驻/.test(violetCap || ''), violetCap || '');
const violetSegs = await page.locator('.evo-seg').count();
check('紫矮星有 4 个演化相位', violetSegs === 4, `${violetSegs} 段`);
const simN = await page.locator('#hud-n').textContent();
check('假想星用代理质量载入模拟', simN?.trim() === '1', `天体数=${simN}`);
// 假想星相位事件应出现在时间轴打点上
const evoDots = await page.locator('#evo-timeline .evo-event').count();
check('假想星相位事件已打点', evoDots >= 4, `${evoDots} 个点`);

// 切回真实恒星：假想星高亮必须清除（状态残留 bug）
await page.locator('#evo-mass-slider').fill('1');
await page.waitForTimeout(150);
const stillCurrent = await page.locator('#evo-special-chips .chip.is-current').count();
check('切回真实星后假想星高亮清除', stillCurrent === 0, `残留 ${stillCurrent} 个高亮`);
// 再切回假想星继续后续检查
await violetBtn.click();
await page.waitForTimeout(100);

// 2. 预设下拉含新增场景
const options = await page.locator('#preset-select option').allTextContents();
check('毕达哥拉斯三体预设', options.some((o) => o.includes('毕达哥拉斯')), `${options.length} 个预设`);
check('层级三体预设', options.some((o) => o.includes('层级三体')));
check('单体演化预设', options.some((o) => o.includes('单体演化')));
check('双星圆轨道预设', options.some((o) => o.includes('双星（圆轨道）')), `${options.length} 个预设`);
check('双星椭圆预设', options.some((o) => o.includes('椭圆')));
check('欧拉共线三体预设', options.some((o) => o.includes('欧拉共线')));
check('Butterfly 三体预设', options.some((o) => o.includes('蝴蝶')));
check('3D 拉格朗日三体预设', options.some((o) => o.includes('3D 倾斜拉格朗日')));

// 颜色/大小 bug：单体演化必须自动切到恒星光谱配色，否则渲染层忽略 starTypes
await page.locator('#evo-mass-slider').fill('15');
await page.locator('#btn-single-star').click();
await page.waitForTimeout(400);
const modes = await page.evaluate(() => Array.from(document.querySelectorAll('select'))
  .map((x) => x.value).filter((v) => ['speed', 'mass', 'radius', 'stellar'].includes(v)));
check('单体演化自动切换恒星光谱配色', modes.includes('stellar'), `模式=${modes.join(',')}`);

// 3. 滑块改变质量后时间轴 caption 随之变化
const slider = page.locator('#evo-mass-slider');
const before = await page.locator('.evo-caption').textContent();
await slider.fill('30');
await page.waitForTimeout(150);
const after = await page.locator('.evo-caption').textContent();
check('质量滑块即时更新生命线', before !== after && /(blackHole|黑洞)/.test(after || ''), after || '');

// 4. 单体演化按钮可点击并载入
await page.locator('#btn-single-star').click();
await page.waitForTimeout(1000);
const hudN = await page.locator('#hud-n').textContent();
check('单体演化载入 1 体', hudN?.trim() === '1', `天体数=${hudN}`);
const toast = await page.locator('#toast-host').textContent();
check('单体演化提示出现', /单体演化/.test(toast || ''), (toast || '').slice(0, 60));

// 5. 载入毕达哥拉斯三体预设
await page.locator('#preset-select').selectOption('pythagorean');
await page.locator('#preset-apply').click();
await page.waitForTimeout(800);
const n3 = await page.locator('#hud-n').textContent();
check('毕达哥拉斯三体载入 3 体', n3?.trim() === '3', `天体数=${n3}`);

check('控制台零报错', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
