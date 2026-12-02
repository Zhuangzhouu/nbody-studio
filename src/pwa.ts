/**
 * PWA 注册：仅在支持 Service Worker 且非 file:// 环境下启用。
 * 子路径部署用相对路径 './sw.js'，与 vite 的 base:'./' 保持一致。
 */
export function registerPWA(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // 离线能力是增强项，注册失败不影响主应用
    });
  });
}
