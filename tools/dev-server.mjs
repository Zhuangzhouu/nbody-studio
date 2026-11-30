/** 自动探测本机 Vite dev server 的根 URL，避免脚本写死端口（5173/5174 漂移）。 */
export async function findDevServer() {
  for (const port of [5173, 5174, 5175, 4173]) {
    try {
      const r = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(800) });
      if (r.ok) return `http://localhost:${port}/`;
    } catch { /* 端口未监听 */ }
  }
  throw new Error('未找到 dev server，请先运行 npm run dev');
}
