/**
 * 验收辅助：关闭启动入口页（选访客）并跳过教程。
 * 供所有 Playwright 验收脚本共用，避免入口页遮罩拦截点击。
 */
/** 关闭启动模块选择页：选「自由模拟」直接进入。 */
export async function dismissModuleLauncher(page) {
  const launcher = page.locator('#module-launcher');
  if (await launcher.count()) {
    const visible = await launcher.evaluate((el) => getComputedStyle(el).display !== 'none');
    if (visible) {
      await page.locator('[data-module="simulate"]').evaluate((el) => el.click()).catch(() => {});
      await page.waitForFunction(() => {
        const el = document.querySelector('#module-launcher');
        return !el || getComputedStyle(el).display === 'none';
      }, null, { timeout: 5000 }).catch(() => {});
    }
  }
}

export async function dismissWelcome(page) {
  await dismissModuleLauncher(page);
  const welcome = page.locator('#welcome-overlay');
  if (await welcome.count()) {
    const visible = await welcome.evaluate((el) => getComputedStyle(el).display !== 'none');
    if (visible) {
      await page.locator('[data-welcome-tab="guest"]').click().catch(() => {});
      await page.locator('#welcome-go').click().catch(() => {});
      await page.waitForFunction(() => {
        const el = document.querySelector('#welcome-overlay');
        return !el || getComputedStyle(el).display === 'none';
      }, null, { timeout: 5000 }).catch(() => {});
    }
  }
}

/** 关闭入口页后等待教程出现并跳过（应对 600–900ms 延迟启动）。 */
export async function dismissWelcomeAndTutorial(page) {
  await dismissWelcome(page);
  await page.waitForSelector('#tutorial-overlay', { timeout: 5000 }).catch(() => {});
  if (await page.locator('#tutorial-overlay').count()) {
    await page.locator('#tutorial-skip').click({ timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => {
      const el = document.querySelector('#tutorial-overlay');
      return !el || el.style.display === 'none';
    }, null, { timeout: 5000 }).catch(() => {});
  }
}

/** 等待页面就绪后统一关闭入口页与教程。 */
export async function preparePage(page, { waitFor = '#evo-timeline' } = {}) {
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 20000 }).catch(() => {});
  await dismissWelcome(page);
  const tutorial = page.locator('#tutorial-overlay');
  if (await tutorial.count()) {
    await page.locator('#tutorial-skip').click().catch(() => {});
    await page.waitForFunction(() => {
      const el = document.querySelector('#tutorial-overlay');
      return !el || el.style.display === 'none';
    }, null, { timeout: 5000 }).catch(() => {});
  }
}
