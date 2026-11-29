/**
 * GitHub Pages 静态托管适配。
 *
 * 在线版没有本地 Node 服务：认证服务绑定 127.0.0.1:3101，
 * 协作服务绑定 127.0.0.1:3001。HTTPS 页面访问本地 HTTP 会被
 * 浏览器的 Mixed Content 策略拦截，因此直接禁用这两个入口，
 * 并给出明确说明，而不是让用户点击后看到含糊的连接错误。
 */

export function isStaticHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'github.io' || h.endsWith('.github.io');
}

const OFFLINE_HINT = '在线演示版不支持：请在本地运行 npm run auth（认证）或 npm run collab（协作），或使用桌面版。';

/** 禁用需要本地服务的控件，并显示一次性说明条。 */
export function applyStaticHostNotice(hostname: string): void {
  if (!isStaticHost(hostname)) return;

  for (const selector of ['#btn-login', '#collab-join', '#collab-leave', '#collab-claim']) {
    const btn = document.querySelector<HTMLButtonElement>(selector);
    if (btn) {
      btn.disabled = true;
      btn.title = OFFLINE_HINT;
      btn.classList.add('is-disabled-static');
    }
  }

  if (document.getElementById('static-notice')) return;
  const banner = document.createElement('div');
  banner.id = 'static-notice';
  banner.className = 'static-notice';
  banner.innerHTML = [
    '<strong>在线演示版</strong>',
    '<span>开发者登录与多人协作需本地服务；模拟、演化、预设、教程、音效全部可用。</span>',
    '<a href="showcase/canvas.html">宣传片</a>',
    '<button type="button" aria-label="关闭提示">×</button>',
  ].join('');
  banner.querySelector('button')?.addEventListener('click', () => banner.remove());
  (document.getElementById('app') ?? document.body).prepend(banner);
}
