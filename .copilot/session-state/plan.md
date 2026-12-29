# N-Body Studio 7 大功能实施计划与状态

## 1. 当前项目架构摘要

- **技术栈**：TypeScript 5.6 + Vite 5 + WebGL2 + Web Worker，零运行时依赖；Vitest 2 测试（基线 78 文件 / 625 通过）。
- **入口**：`src/main.ts` → `boot()` (`src/ui/app.ts`)；`ModuleLauncher` (`src/ui/module-launcher.ts`) 提供 27 张模块卡，`savedModule()` 记忆选择。
- **编排层**：`src/ui/app.ts`（1880 行）持有 `PhysicsClient`、`ControlPanel`、`Renderer`、`Camera`、`Hud`、`CollabClient`、`AuthClient`、`Recorder`、`ConfigHistory` 与各类 feature panel；`src/ui/app-enhanced.ts` 提供 `EnhancedHost`、`CanvasInteractions`、`ReplayBuffer`、`Recorder`、`ConfigHistory`。
- **物理内核**：`src/core/world.ts`、`src/core/bodies.ts`、`src/core/forces/*`（direct/barnes-hut/multipole/particle-mesh/treepm）、`src/core/integrator.ts`（verlet/rk4/yoshida4）、`src/core/stellar.ts`、`src/core/collision.ts`、`src/core/rng.ts`、`src/core/energy.ts`、`src/core/generator.ts`；Worker 协议 `src/worker/protocol.ts` + `src/worker/client.ts` + `src/worker/physics.worker.ts`。
- **配置与检查点**：`src/core/types.ts` (`SimulationConfig` v2)、`src/core/config/serialize.ts` (`configFromParams`/`parseConfigText`/`gzip`/`gunzip`/`downloadBlob`)、`validate.ts`、`stream.ts`、`src/core/checkpoint.ts` (`createCheckpoint`/`validateCheckpoint`/`restoreCheckpoint`)。
- **网络/桌面**：`src/net/collab.ts` + `server/collab.mjs`（现有协作中继）、`src/net/auth.ts` + `server/auth.mjs`、`electron/main.cjs`、`android/`、`ios/`、`harmony/`、`capacitor.config.ts`。
- **UI 控件**：`src/ui/widgets.ts` (`el`, `sectionId`)、`src/styles/main.css`（暗色主题）、`src/ui/module-launcher.ts`。

## 2. 现有功能清单

2D/3D、直接求和/Barnes-Hut/PM/TreePM、Verlet/RK4/Yoshida4、自适应步长、恒星演化与特殊星、碰撞并合、10 种初始分布、逐体配置编辑器、27 张模块卡、多人协作房间与检查点/快照、开发者登录、录制/回放、分享链接、JSON/gzip 配置导入导出、流式导入、物理检查点、势场热力图、天体标签、教程/欢迎页、音效/音乐、演示模式、15 个原创小游戏/教学模块。

## 3. 7 大功能依赖关系

```
[1 科研工作区 / Run Manifest / 版本 / ZIP]  ← 基础真源
   ├── [2 批量实验] 依赖配置、Manifest、结果持久化
   ├── [3 分析工作室] 依赖 Manifest、运行指标、事件
   ├── [4 协作 2.0] 依赖项目/配置哈希与检查点
   ├── [5 场景发布/画廊] 依赖项目与版本快照
   ├── [6 插件 SDK] 依赖受控上下文（项目/场景/运行/事件）
   └── [7 本地数据库/桌面工作台] 索引 [1..6] 的产物
```

## 4. 分阶段计划与验收标准

| 阶段 | 功能 | 核心模块 | UI 入口 | 验收标准 |
|---|---|---|---|---|
| 1 | 科研工作区与可复现运行 | `src/workspace/*` | 模块卡「科研工作区」 | 项目 CRUD/版本/ZIP 往返、Manifest 不可变与哈希、版本不符告警、复现一致 |
| 2 | 批量实验引擎 | `src/batch/*` + `batch.worker.ts` | 「批量实验」 | 扫描/MC 组合、并发池/暂停取消重试、停止条件、敏感性/最优、CSV/JSON |
| 3 | 分析工作室 | `src/analytics/*` | 「分析工作室」 | 时间序列与统计、SVG 图表/多运行叠加、事件时间轴、联动、CSV/JSON/PNG/SVG/PDF/脚本 |
| 4 | 协作 2.0 | `server/collab2.mjs` + `src/collab2/*` | 「协作 2.0」 | 5 角色权限、权威检查点/操作日志、限流、重连、状态哈希校验 |
| 5 | 发布/画廊/嵌入 | `server/gallery.mjs` + `src/community/*` | 「社区画廊」 | 发布/版本/评论/收藏/点赞/统计、审核与限流、iframe 参数与双向 postMessage |
| 6 | 插件 SDK | `src/plugins/*` | 「插件管理」 | 清单/权限/兼容性校验、Worker 沙箱、生命周期、示例插件、错误隔离 |
| 7 | 本地数据库/桌面工作台 | `src/storage/*` + `electron/*` | 「桌面工作台」 | IndexedDB 迁移/事务/完整性/分页/备份/重建、Electron SQLite 服务与原生文件接口 |

## 5. 架构冲突与最小兼容方案

1. `tests/module-launcher.test.ts` 断言 `LAUNCH_MODULES` 长度恒为 27。
   - **方案**：保持 `LAUNCH_MODULES` 不变，新增 `EXTRA_LAUNCH_MODULES` 扩展注册表；`ModuleLauncher` 与快捷下拉框合并两者渲染，新增 7 个入口，不修改/弱化任何既有测试。
2. 现有 CSP (`index.html`) 禁止 `eval` 与外部脚本，且零运行时依赖。
   - **方案**：ZIP 用纯 TypeScript STORE/gzip 实现；沙箱插件用 `Worker` + `postMessage` RPC；图表用原生 SVG Canvas；不引入新运行时依赖。
3. 浏览器版与桌面版数据库不能成为唯一真源。
   - **方案**：项目文件（`.nbs-project`，ZIP）为真源；IndexedDB/SQLite 仅作索引与缓存，支持从项目文件重建。
4. Electron 28 内置 Node 18 无 `node:sqlite`。
   - **方案**：Electron 主进程拉起本机 Node 22 的 `electron/db-service.cjs`（`node:sqlite`），通过 JSON-lines stdio 隔离，Chrome 渲染进程不直接访问数据库。
5. 现有 Worker 协议不得破坏。
   - **方案**：批量实验使用独立 `batch.worker.ts` 复用 `World`/`PhysicsClient` 同构内核；主物理 Worker 协议保持原样。

## 6. 阶段状态

- 基线：`npm run build` 通过；`npm test` 78 文件 / 625 通过（并发运行构建时出现 1 条临时目录 EPERM 未处理错误，串行复测确认）。
- 进行中：阶段一。
