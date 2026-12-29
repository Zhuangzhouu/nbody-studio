# 贡献指南

## 开发环境

- Node.js 18+（项目零运行时依赖；本地 SQLite 数据库服务与协作/画廊服务需 Node 22+）
- 浏览器需支持 WebGL2 / Web Worker / `DecompressionStream`

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run build
```

## 代码结构

| 目录 | 职责 |
|---|---|
| `src/core/` | 物理引擎（direct / Barnes-Hut / PM / TreePM / 多极）、积分器、恒星演化、配置校验 |
| `src/render/` | WebGL2 点精灵、轨迹、HDR、相机 |
| `src/worker/` | 物理 Worker、背压客户端、消息协议 |
| `src/ui/` | 参数面板、HUD、1–10 体工作台、帮助、快捷键、防护 |
| `src/net/` | 协作客户端（服务端见 `server/collab.mjs`、`server/collab2.mjs`） |
| `src/workspace/`、`src/batch/`、`src/analytics/` | 科研工作区、批量实验、分析工作室 |
| `src/gallery/`、`src/embed/`、`src/plugins/` | 社区画廊、嵌入协议、插件 SDK |
| `src/db/`、`server/db-engine.mjs`、`server/db-service.mjs` | 本地项目数据库（浏览器 IndexedDB / Node SQLite） |
| `electron/` | 桌面主进程与预加载桥接 |
| `tests/` | Vitest 单元测试 |
| `tools/` | 基准、真实浏览器验证、录制、资源同步 |

## 改动准则

1. **物理口径**：引力参数统一使用 `gravRatio = grav / mass`，不要再改回 `grav` 直接相乘。
2. **数值**：新增工具函数必须带边界与异常路径单测（NaN / Infinity / 空输入 / 负数）。
3. **安全**：任何来自 URL、文件、网络的输入都要过 `src/ui/guard.ts` 对应的闸。
4. **文档**：改动版本号、快捷键数或测试数后，运行
   `node tools/check-consistency.mjs`，确保 `package.json` / `README.md` /
   `RELEASE_NOTES.md` 不漂移。
5. **多平台**：改源码后先 `npm run build`，再 `npx cap sync` 或
   `node tools/sync-harmony.mjs`，否则原生工程内是旧资源。

## 验证清单

```bash
npm test                       # 全量单测
npm run build                  # 类型检查 + 生产构建（须零警告）
node tools/check-consistency.mjs
node tools/verify2.mjs         # 2D 端到端（需先 dev server）
node tools/verify3.mjs         # 3D 端到端
node tools/verify-shortcuts.mjs
```

## 提交与发布

- 提交信息用 `feat:` / `fix:` / `chore:` 前缀。
- 发布流程：改 `package.json` 版本 → 跑完整验证 → 更新文档 →
  `npm run dist:win` 重打安装包 → 把产物放入 `dist-packages/` 并更新
  `checksums.txt` → 提交并推送 `main` → 在 GitHub Release 上传资产。

> 注意：Windows 上无法生成 iOS IPA、HarmonyOS HAP、AppImage 或 deb，
> 只交付完整工程与构建脚本，不要伪造二进制产物。
