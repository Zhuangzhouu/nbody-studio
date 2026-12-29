# 阶段进度

## 阶段一：科研工作区与可复现运行系统（已完成）
- 新增：`src/workspace/hash.ts`、`zip.ts`、`manifest.ts`、`repro.ts`、`project.ts`；`src/ui/workbench-overlay.ts`、`src/ui/workspace-panel.ts`、`src/styles/workbench.css`；`tests/workspace.test.ts`、`tests/helpers/dom-stub.ts`。
- 修改：`src/ui/module-launcher.ts`（新增 EXTRA_LAUNCH_MODULES 7 入口，保持 LAUNCH_MODULES 27 项）、`src/ui/app.ts`（接线科研工作区与自动保存脏检查）。
- 验证：`tests/workspace.test.ts` 12 项 + `tests/module-launcher.test.ts` 6 项通过；`npm run build` 通过。
- 冲突处理：27 卡断言用扩展注册表解决；ZIP 零依赖实现；Web Crypto SHA-256。

## 阶段二：批量实验引擎（已完成）
- 新增：`src/batch/design.ts`、`stop.ts`、`metrics.ts`、`runner.ts`、`batch.worker.ts`、`pool.ts`；`src/ui/batch-panel.ts`；`tests/batch.test.ts`。
- 修改：`src/ui/app.ts`（接线批量实验入口，共享 `getCurrentConfig`/`applyConfig`）。
- 验证：`tests/batch.test.ts` 11 项通过；`npm run build` 通过；`npm test` 全量通过。
- 说明：独立 `batch.worker.ts` 不改动主物理 Worker 协议；支持扫描/MC/并发/暂停/取消/重试/超时/断点/停止条件/敏感性报告。

## 阶段三：分析工作室（已完成）
- 新增：`src/analytics/series.ts`、`events.ts`、`charts.ts`、`export.ts`；`src/ui/analytics-panel.ts`；`tests/analytics.test.ts`。
- 修改：`src/ui/metrics-panel.ts`（`getSamples()`）、`src/ui/controls.ts`（`recentEvents()`）、`src/ui/app.ts`（`seekToTime` 联动画布）。
- 验证：`tests/analytics.test.ts` 8 项通过；`npm run build` 通过；`npm test` 全量通过。
- 说明：原生 SVG 图表零依赖，支持 CSV/JSON/SVG/PNG/PDF/可复现脚本/报告导出。

## 阶段四：多人协作 2.0（已完成）
- 新增：`server/collab2-core.mjs`、`server/collab2.mjs`（独立 3002 端口，零依赖 RFC6455）、`server/collab2-core.d.mts`、`src/net/collab2.ts`、`src/ui/collab2-panel.ts`、`tests/collab2.test.ts`。
- 修改：`src/ui/app.ts`（接线协作 2.0，含权威配置同步、状态哈希、检查点捕获/恢复）、`tests/helpers/dom-stub.ts`（补 value/disabled/classList）。
- 验证：`tests/collab2.test.ts` 12 项通过（含 WebSocket 端到端握手与权威快照）；`npm run build` 通过；`npm test` 全量 83 文件 / 674 项通过。
- 设计：权威状态指纹为规范化 JSON 的 `hashState({ config, run })`，客户端以 `hashObject` 同构复算；操作日志哈希链逐条增量记录；权威检查点含可恢复数据（≤1MB 下发）；服务端口 3002 与旧中继 3001 并存不破坏旧协议。

## 阶段五：场景发布、社区画廊与可嵌入实验（已完成）
- 新增：`src/gallery/types.ts`、`validate.ts`、`store.ts`、`client.ts`；`src/embed/host.ts`、`client.ts`、`bootstrap.ts`；`server/gallery.mjs`；`src/ui/gallery-panel.ts`；`tests/gallery.test.ts`。
- 修改：`src/ui/app.ts`（接线画廊入口与 `?embed=1` 受控命令桥接）、`src/styles/workbench.css`（浮层与嵌入显示样式）。
- 验证：`tests/gallery.test.ts` 14 项通过（含 REST 端到端与 iframe 协议）；`npm run build` 通过；`npm test` 全量 84 文件 / 688 项通过。
- 设计：本地离线画廊（LocalStorage）与本地 REST 服务（3201 端口）双模式；仅显式发布才写入；审核状态 pending/published/rejected/unlisted；嵌入 iframe 通过 `nbody-embed/v1` postMessage 协议与来源白名单、操作允许列表通信。

## 阶段六：插件 SDK（已完成）
- 新增：`src/plugins/types.ts`、`permissions.ts`、`sandbox.ts`、`package.ts`、`manager.ts`；`src/ui/plugins-panel.ts`；`tests/plugins.test.ts`；`docs/PLUGIN_SDK.md`；`examples/plugins/` 下 4 个示例插件（hello-world、custom-panel、custom-analyzer、custom-solver）。
- 修改：`src/ui/app.ts`（接线插件管理入口、事件派发）、`src/ui/workspace-panel.ts`（暴露 `getCurrentProject()` 供插件上下文读取）。
- 验证：`tests/plugins.test.ts` 9 项通过；`npm run build` 通过。
- 设计：CSP 兼容的 Blob Worker 沙箱（禁用 eval/Function 与危险全局，postMessage 受控 API）；`.nbs-plugin` 零依赖 ZIP STORE 包与逐文件 SHA-256 校验；高风险权限默认不授予；超时与崩溃隔离；配置/状态持久化与更新检查。

## 阶段七：本地项目数据库与桌面版工作台（已完成）
- 新增：`server/db-engine.mjs`、`server/db-engine.d.mts`、`server/db-service.mjs`、`src/db/core.ts`、`browser.ts`、`client.ts`、`desktop.ts`、`src/ui/workbench-panel.ts`、`tests/db.test.ts`、`docs/DATABASE.md`、`electron/preload.cjs`。
- 修改：`src/ui/app.ts`（接线桌面工作台与 Electron 原生打开/保存桥接）、`electron/main.cjs`（原生文件 IPC、拖放、最近文件、窗口恢复、退出确认、自动备份、崩溃日志、独立 Node 22 SQLite 服务）、`src/workspace/project.ts`（修复无运行项目导出 ZIP 的占位 manifest 哈希）。
- 验证：`tests/db.test.ts` 10 项通过（含 Node 22 SQLite REST 端到端）；`npm run build` 通过；`npm test` 全量 88 文件 / 716 项通过。
- 设计：浏览器与 Node 共用 `server/db-engine.mjs`（schema v3 迁移、事务与崩溃日志、分页、锁定、垃圾箱、备份哈希校验、一致性检查、重建索引）；SQLite 服务仅监听 127.0.0.1:3301，Electron 28 内置 Node 18 无 `node:sqlite`，由主进程启动系统 Node 22 服务并在不可用时明确提示。

## 最终验证（全部完成）
- `npm run build`：TypeScript 零错误 + Vite 构建通过。
- `npm test`：88 文件 / 716 项全部通过（原有 631 项保留）。
- Node/Electron 语法检查：`electron/main.cjs`、`electron/preload.cjs`、全部 `server/*.mjs` 通过 `node --check`。
- Capacitor：`npx cap sync` 成功，Android/iOS Web 资源已同步至最新 dist；iOS 跳过 pod install（本机无 CocoaPods/xcodebuild）。
- Harmony：配置检查通过，未生成原生二进制（需 DevEco Studio）。
- 文档：`README.md`、`RELEASE_NOTES.md`、`CONTRIBUTING.md` 已更新；新增 `docs/PLATFORM-V4.2.md`、`docs/PLUGIN_SDK.md`、`docs/DATABASE.md`。

