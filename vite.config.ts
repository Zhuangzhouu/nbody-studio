import { defineConfig } from 'vite';
// 访问 IP 记录：dev server 挂中间件，仅记录页面文档请求（跳过海量静态资源）
import { recordAccess } from './server/access-log.mjs';

/**
 * 生产构建默认关闭 sourcemap：
 * 线上 .js.map 会暴露完整 TS 源码（含注释与内部实现），且 DevTools 可直接还原。
 * 需要调试生产问题时用 `npm run build:dev-map` 显式生成。
 */
export default defineConfig({
  base: './',
  plugins: [{
    name: 'access-ip-log',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        res.once('finish', () => recordAccess(req, res, 'dev', { onlyHtml: true }));
        next();
      });
    },
  }],
  server: {
    port: 5173,
    strictPort: false,
    // 内网穿透域名与局域网 IP 放行，避免 Vite 403
    allowedHosts: [
      '.lhr.life', '.trycloudflare.com',
      /^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./,
    ],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    // fun(250) 后续：隐藏线上源码；开发环境 vite dev 仍保留完整源码映射
    sourcemap: process.env.EMIT_SOURCEMAP === '1',
    // 移除生产代码里的 debugger 与 console 调用（保留 warn/error 便于排障）
    minify: 'esbuild',
    chunkSizeWarningLimit: 900,
  },
  esbuild: {
    drop: process.env.EMIT_SOURCEMAP === '1' ? [] : ['debugger'],
  },
});
